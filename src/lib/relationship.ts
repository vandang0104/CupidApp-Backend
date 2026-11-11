// Luật quan hệ giữa 2 người, dùng chung cho swipe, match, chặn, chat, bạn bè.
import { prisma } from "./prisma.js";

type Db = Pick<typeof prisma, "block" | "match" | "friendship">;

/**
 * Bảng matches, friendships, conversations lưu mỗi cặp 1 dòng với userAId < userBId,
 * nên A–B và B–A luôn ra cùng một dòng.
 */
export const orderPair = (a: string, b: string) => (a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a });

/** Có ai chặn ai không (xét cả 2 chiều). */
export async function isBlockedEither(a: string, b: string, db: Db = prisma) {
  const block = await db.block.findFirst({
    where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] },
    select: { blockerId: true },
  });
  return block !== null;
}

/** Match còn hiệu lực (chưa unmatch) giữa 2 người, null nếu không có. */
export const findActiveMatch = (a: string, b: string, db: Db = prisma) =>
  db.match.findFirst({ where: { ...orderPair(a, b), unmatchedAt: null } });

/** Luật chat (chốt 14/10/2026): không ai chặn ai, VÀ (đang match HOẶC đã là bạn bè). */
export async function canChat(a: string, b: string, db: Db = prisma) {
  if (a === b || (await isBlockedEither(a, b, db))) return false;
  if (await findActiveMatch(a, b, db)) return true;
  const friendship = await db.friendship.findFirst({ where: { ...orderPair(a, b), status: "ACCEPTED" } });
  return friendship !== null;
}
