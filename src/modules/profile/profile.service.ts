import type { Gender } from "../../generated/prisma/client.js";
import { deleteImage, uploadImage } from "../../lib/cloudinary.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { MAX_PHOTOS, ageFromDate, type PreferencesBody, type UpdateProfileBody } from "./profile.schemas.js";
import type { z } from "../../lib/zod.js";

const interestSelect = { id: true, name: true, icon: true } as const;

export const toDateString = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

async function getProfileOrThrow(userId: string) {
  const profile = await prisma.profile.findUnique({ where: { userId } });
  if (!profile) throw new HttpError(404, "PROFILE_NOT_FOUND", "Không tìm thấy hồ sơ");
  return profile;
}

export async function getMe(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      username: true,
      profile: { include: { city: { select: { id: true, name: true } } } },
      photos: { orderBy: { position: "asc" }, select: { id: true, url: true, position: true } },
      interests: { select: { interest: { select: interestSelect } } },
    },
  });
  const p = user.profile;
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    displayName: p?.displayName ?? "",
    birthDate: toDateString(p?.birthDate ?? null),
    age: p?.birthDate ? ageFromDate(p.birthDate) : null,
    gender: p?.gender ?? null,
    bio: p?.bio ?? null,
    heightCm: p?.heightCm ?? null,
    city: p?.city ?? null,
    location: p?.latitude != null && p.longitude != null ? { latitude: p.latitude, longitude: p.longitude } : null,
    photos: user.photos.map((photo) => ({ ...photo, isMain: photo.position === 0 })),
    interests: user.interests.map((ui) => ui.interest),
    onboardingCompleted: Boolean(p?.birthDate && p.gender),
  };
}

// ── Thông tin hồ sơ ──

export async function updateProfile(userId: string, input: z.infer<typeof UpdateProfileBody>) {
  const { username, birthDate, ...profileData } = input;

  if (username !== undefined) {
    const taken = await prisma.user.findFirst({ where: { username, id: { not: userId } }, select: { id: true } });
    if (taken) throw new HttpError(409, "USERNAME_TAKEN", "Tên tài khoản đã có người dùng");
    await prisma.user.update({ where: { id: userId }, data: { username } });
  }
  if (profileData.cityId != null) {
    const city = await prisma.city.findUnique({ where: { id: profileData.cityId }, select: { id: true } });
    if (!city) throw new HttpError(400, "CITY_NOT_FOUND", "Thành phố không tồn tại");
  }

  const profile = await prisma.profile.update({
    where: { userId },
    data: { ...profileData, ...(birthDate !== undefined && { birthDate: new Date(birthDate) }) },
  });
  if (profile.birthDate && profile.gender) {
    await ensureDefaultPreferences(userId, profile.birthDate, profile.gender);
  }
  return getMe(userId);
}

export async function setLocation(userId: string, latitude: number, longitude: number) {
  await prisma.profile.update({
    where: { userId },
    data: { latitude, longitude, locationUpdatedAt: new Date() },
  });
}

async function assertInterestsExist(ids: number[]) {
  const count = await prisma.interest.count({ where: { id: { in: ids } } });
  if (count !== ids.length) throw new HttpError(400, "INTEREST_NOT_FOUND", "Có sở thích không tồn tại");
}

export async function setInterests(userId: string, interestIds: number[]) {
  await assertInterestsExist(interestIds);
  await prisma.$transaction([
    prisma.userInterest.deleteMany({ where: { userId } }),
    prisma.userInterest.createMany({ data: interestIds.map((interestId) => ({ userId, interestId })) }),
  ]);
  return getMe(userId);
}

// ── Ảnh ──

export async function addPhoto(userId: string, file: Express.Multer.File) {
  const count = await prisma.userPhoto.count({ where: { userId } });
  if (count >= MAX_PHOTOS) {
    throw new HttpError(400, "PHOTO_LIMIT", `Tối đa ${MAX_PHOTOS} ảnh`);
  }
  const uploaded = await uploadImage(file.buffer, `cupid/users/${userId}`);
  await prisma.userPhoto.create({
    data: { userId, url: uploaded.secure_url, publicId: uploaded.public_id, position: count },
  });
  return getMe(userId);
}

async function getOwnPhoto(userId: string, photoId: string) {
  const photo = await prisma.userPhoto.findFirst({ where: { id: photoId, userId } });
  if (!photo) throw new HttpError(404, "PHOTO_NOT_FOUND", "Không tìm thấy ảnh");
  return photo;
}

/** Xếp lại position liên tục 0..n-1 theo thứ tự cho trước. */
async function reorderPhotos(orderedIds: string[]) {
  await prisma.$transaction(
    orderedIds.map((id, position) => prisma.userPhoto.update({ where: { id }, data: { position } })),
  );
}

export async function deletePhoto(userId: string, photoId: string) {
  const photo = await getOwnPhoto(userId, photoId);
  await prisma.userPhoto.delete({ where: { id: photo.id } });
  await deleteImage(photo.publicId);
  const rest = await prisma.userPhoto.findMany({ where: { userId }, orderBy: { position: "asc" }, select: { id: true } });
  await reorderPhotos(rest.map((p) => p.id));
  return getMe(userId);
}

export async function setMainPhoto(userId: string, photoId: string) {
  await getOwnPhoto(userId, photoId);
  const photos = await prisma.userPhoto.findMany({ where: { userId }, orderBy: { position: "asc" }, select: { id: true } });
  await reorderPhotos([photoId, ...photos.map((p) => p.id).filter((id) => id !== photoId)]);
  return getMe(userId);
}

// ── Bộ lọc ──

/** Mặc định: Nam thấy Nữ, Nữ thấy Nam, Khác thấy tất cả (Figma chưa có chỗ chọn). */
const defaultInterestedIn = (gender: Gender): Gender[] =>
  gender === "MALE" ? ["FEMALE"] : gender === "FEMALE" ? ["MALE"] : ["MALE", "FEMALE", "OTHER"];

/** Bộ lọc mặc định tạo khi hồ sơ vừa đủ ngày sinh + giới tính: tuổi ±5 (trong khoảng 18–60 của thanh lọc 5.1), trong 15 km. */
async function ensureDefaultPreferences(userId: string, birthDate: Date, gender: Gender) {
  const age = ageFromDate(birthDate);
  await prisma.preference.upsert({
    where: { userId },
    update: {},
    create: {
      userId,
      minAge: Math.max(18, age - 5),
      maxAge: Math.min(60, age + 5),
      maxDistanceKm: 15,
      interestedIn: defaultInterestedIn(gender),
    },
  });
}

export async function requireCompletedProfile(userId: string) {
  const profile = await getProfileOrThrow(userId);
  if (!profile.birthDate || !profile.gender) {
    throw new HttpError(409, "PROFILE_INCOMPLETE", "Vui lòng hoàn tất ngày sinh và giới tính trước");
  }
  await ensureDefaultPreferences(userId, profile.birthDate, profile.gender);
  return profile;
}

export async function getPreferences(userId: string) {
  await requireCompletedProfile(userId);
  const pref = await prisma.preference.findUniqueOrThrow({
    where: { userId },
    include: { interests: { select: { interest: { select: interestSelect } } } },
  });
  return {
    minAge: pref.minAge,
    maxAge: pref.maxAge,
    minHeightCm: pref.minHeightCm,
    maxHeightCm: pref.maxHeightCm,
    maxDistanceKm: pref.maxDistanceKm,
    interestedIn: pref.interestedIn,
    interests: pref.interests.map((pi) => pi.interest),
  };
}

export async function updatePreferences(userId: string, input: z.infer<typeof PreferencesBody>) {
  await requireCompletedProfile(userId);
  const { interestIds, ...data } = input;
  await assertInterestsExist(interestIds);
  await prisma.$transaction([
    prisma.preference.update({ where: { userId }, data }),
    prisma.preferenceInterest.deleteMany({ where: { userId } }),
    prisma.preferenceInterest.createMany({ data: interestIds.map((interestId) => ({ userId, interestId })) }),
  ]);
  return getPreferences(userId);
}

