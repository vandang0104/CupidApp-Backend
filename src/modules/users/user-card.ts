// "Thẻ người": thông tin hồ sơ của người khác, dùng chung cho Khám phá, match, chặn, xem hồ sơ.
import { prisma } from "../../lib/prisma.js";
import { z } from "../../lib/zod.js";
import { CityRef, GenderEnum, InterestRef, Photo, ageFromDate } from "../profile/profile.schemas.js";

export const UserCard = z
  .object({
    id: z.uuid(),
    displayName: z.string().openapi({ example: "Thảo Linh" }),
    age: z.number().nullable().openapi({ example: 25 }),
    gender: GenderEnum.nullable(),
    bio: z.string().nullable().openapi({ example: "Một ly cà phê ngon và một câu chuyện vui?" }),
    heightCm: z.number().nullable(),
    city: CityRef.nullable(),
    photos: z.array(Photo),
    interests: z.array(
      InterestRef.extend({ isCommon: z.boolean().openapi({ description: "Trùng với sở thích của tôi" }) }),
    ),
  })
  .openapi("UserCard");
export type UserCard = z.infer<typeof UserCard>;

/**
 * Dựng thẻ cho danh sách id, nhìn từ góc người xem (để đánh dấu sở thích chung).
 * Trả về Map theo id: findMany không giữ thứ tự của `ids`, nên nơi gọi tự sắp lại theo thứ tự mình cần.
 * Id không còn hồ sơ (vd tài khoản vừa bị xóa) thì không có trong Map.
 */
export async function loadCards(
  viewerId: string,
  ids: string[],
  { includeLocked = false }: { includeLocked?: boolean } = {},
): Promise<Map<string, UserCard>> {
  if (ids.length === 0) return new Map();
  const [profiles, myInterests] = await Promise.all([
    prisma.profile.findMany({
      // Người bị admin khóa không có thẻ: biến khỏi match, chat, bạn bè, bình luận... (chỉ admin xem được).
      where: { userId: { in: ids }, ...(!includeLocked && { user: { lockedAt: null } }) },
      include: {
        city: { select: { id: true, name: true } },
        user: {
          select: {
            photos: { orderBy: { position: "asc" }, select: { id: true, url: true, position: true } },
            interests: { select: { interest: { select: { id: true, name: true, icon: true } } } },
          },
        },
      },
    }),
    prisma.userInterest.findMany({ where: { userId: viewerId }, select: { interestId: true } }),
  ]);
  const mine = new Set(myInterests.map((i) => i.interestId));

  return new Map(
    profiles.map((p) => {
      const interests = p.user.interests
        .map((ui) => ({ ...ui.interest, isCommon: mine.has(ui.interest.id) }))
        // Sở thích chung lên trước để thẻ (chỉ hiện ~3 chip) ưu tiên điểm chung.
        .sort((a, b) => Number(b.isCommon) - Number(a.isCommon));
      const card: UserCard = {
        id: p.userId,
        displayName: p.displayName,
        age: p.birthDate ? ageFromDate(p.birthDate) : null,
        gender: p.gender,
        bio: p.bio,
        heightCm: p.heightCm,
        city: p.city,
        photos: p.user.photos.map((photo) => ({ ...photo, isMain: photo.position === 0 })),
        interests,
      };
      return [p.userId, card];
    }),
  );
}

/** Thẻ theo đúng thứ tự `ids`, bỏ qua id không còn hồ sơ. */
export async function loadCardList(viewerId: string, ids: string[]) {
  const cards = await loadCards(viewerId, ids);
  return ids.flatMap((id) => {
    const card = cards.get(id);
    return card ? [card] : [];
  });
}
