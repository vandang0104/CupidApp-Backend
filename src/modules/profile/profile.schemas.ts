import { z } from "../../lib/zod.js";

export const GenderEnum = z.enum(["MALE", "FEMALE", "OTHER"]).openapi("Gender", {
  description: "MALE = Nam, FEMALE = Nữ, OTHER = Khác",
});

export const MIN_AGE = 18;
export const MAX_INTERESTS = 5;
export const MAX_PHOTOS = 6;
// Khớp wheel màn 4.5 và thanh chiều cao màn 5.1, để ai có chiều cao cũng nằm trong khoảng lọc được.
export const MIN_HEIGHT_CM = 140;
export const MAX_HEIGHT_CM = 200;

const heightCm = z.number().int().min(MIN_HEIGHT_CM).max(MAX_HEIGHT_CM);

const birthDate = z.iso
  .date("Ngày sinh dạng YYYY-MM-DD")
  .refine((value) => ageOn(value) >= MIN_AGE, `Cupid dành cho người từ ${MIN_AGE} tuổi trở lên`)
  .refine((value) => ageOn(value) <= 100, "Ngày sinh không hợp lệ")
  .openapi({ example: "1999-06-12" });

function ageOn(isoDate: string) {
  const birth = new Date(isoDate);
  const now = new Date();
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    now.getUTCMonth() < birth.getUTCMonth() ||
    (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) age--;
  return age;
}

export const ageFromDate = (date: Date) => ageOn(date.toISOString().slice(0, 10));

export const UpdateProfileBody = z
  .object({
    displayName: z.string().trim().min(1).max(50),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_.]{3,30}$/, "Tên tài khoản 3–30 ký tự, chỉ gồm chữ thường không dấu, số, dấu _ và .")
      .openapi({ example: "thaolinh.99" }),
    birthDate,
    gender: GenderEnum,
    bio: z.string().trim().max(500).nullable(),
    heightCm: heightCm.nullable().openapi({
      example: 170,
      description: `Chiều cao (cm), ${MIN_HEIGHT_CM}–${MAX_HEIGHT_CM}. Không bắt buộc: "Bỏ qua" ở màn 4.5 thì không gửi trường này.`,
    }),
    cityId: z.number().int().positive().nullable().openapi({ description: "id từ GET /cities" }),
  })
  .partial()
  .openapi("UpdateProfileBody", {
    description: "Chỉ gửi những trường muốn đổi. Gửi null để xóa trường không bắt buộc.",
  });

export const LocationBody = z
  .object({
    latitude: z.number().min(-90).max(90).openapi({ example: 10.7769 }),
    longitude: z.number().min(-180).max(180).openapi({ example: 106.7009 }),
  })
  .openapi("LocationBody");

const interestIds = z
  .array(z.number().int().positive())
  .max(MAX_INTERESTS, `Chọn tối đa ${MAX_INTERESTS} sở thích`)
  .refine((ids) => new Set(ids).size === ids.length, "Sở thích bị trùng");

export const SetInterestsBody = z.object({ interestIds }).openapi("SetInterestsBody");

export const PhotoIdParams = z.object({ photoId: z.uuid() });

export const PreferencesBody = z
  .object({
    minAge: z.number().int().min(MIN_AGE).max(99).openapi({ example: 23 }),
    maxAge: z.number().int().min(MIN_AGE).max(99).openapi({ example: 30 }),
    minHeightCm: heightCm.nullable().openapi({ example: 155 }),
    maxHeightCm: heightCm.nullable().openapi({ example: 180 }),
    maxDistanceKm: z.number().int().min(1).max(100).openapi({ example: 15 }),
    interestedIn: z
      .array(GenderEnum)
      .min(1, "Chọn ít nhất 1 giới tính muốn gặp")
      .refine((g) => new Set(g).size === g.length, "Giới tính bị trùng"),
    interestIds,
  })
  .refine((p) => p.minAge <= p.maxAge, { message: "Tuổi tối thiểu phải ≤ tuổi tối đa", path: ["minAge"] })
  .refine((p) => p.minHeightCm == null || p.maxHeightCm == null || p.minHeightCm <= p.maxHeightCm, {
    message: "Chiều cao tối thiểu phải ≤ chiều cao tối đa",
    path: ["minHeightCm"],
  })
  .openapi("PreferencesBody", {
    description:
      "Gửi đủ mọi trường (thay toàn bộ bộ lọc). minHeightCm và maxHeightCm = null: không lọc chiều cao. " +
      "Có lọc chiều cao thì người chưa nhập chiều cao sẽ không hiện.",
  });

// ── Response ──

export const CityRef = z.object({ id: z.number(), name: z.string() }).openapi("CityRef");
export const InterestRef = z
  .object({ id: z.number(), name: z.string(), icon: z.string().nullable() })
  .openapi("Interest");
export const Photo = z
  .object({
    id: z.uuid(),
    url: z.string(),
    position: z.number(),
    isMain: z.boolean().openapi({ description: "Ảnh chính (position = 0)" }),
  })
  .openapi("Photo");

export const MeResponse = z
  .object({
    id: z.uuid(),
    email: z.string(),
    username: z.string(),
    displayName: z.string(),
    birthDate: z.string().nullable().openapi({ example: "1999-06-12" }),
    age: z.number().nullable(),
    gender: GenderEnum.nullable(),
    bio: z.string().nullable(),
    heightCm: z.number().nullable(),
    city: CityRef.nullable(),
    location: LocationBody.nullable().openapi({ description: "Toạ độ GPS gần nhất, null nếu chưa gửi" }),
    photos: z.array(Photo),
    interests: z.array(InterestRef),
    onboardingCompleted: z.boolean(),
  })
  .openapi("Me");

export const PreferencesResponse = z
  .object({
    minAge: z.number(),
    maxAge: z.number(),
    minHeightCm: z.number().nullable(),
    maxHeightCm: z.number().nullable(),
    maxDistanceKm: z.number(),
    interestedIn: z.array(GenderEnum),
    interests: z.array(InterestRef),
  })
  .openapi("Preferences");
