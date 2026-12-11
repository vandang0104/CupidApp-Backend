// Luật quan hệ giữa 2 người, dùng chung cho swipe, match, chặn, chat, bạn bè.
//
// Tài khoản bị admin khóa được coi như "chặn tất cả": isBlockedEither trả true, chatPartnerIds bỏ họ ra,
// loadCards (users/user-card.ts) không dựng thẻ cho họ. Hai câu SQL tay (Khám phá, tìm kiếm) lọc thêm
// users.locked_at IS NULL. Đó là toàn bộ các chỗ xét khóa; module khác không cần tự kiểm tra.
import { prisma } from "./prisma.js";

type Db = Pick<typeof prisma, "block" | "match" | "friendship" | "user">;

/** Người kia trong một cặp (match, friendship, conversation). */
export const otherOf = (pair: { userAId: string; userBId: string }, me: string) =>
  pair.userAId === me ? pair.userBId : pair.userAId;

/**
 * Bảng matches, friendships, conversations lưu mỗi cặp 1 dòng với userAId < userBId,
 * nên A–B và B–A luôn ra cùng một dòng.
 */
export const orderPair = (a: string, b: string) => (a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a });

/**
 * Khóa theo cặp trong transaction (pg_advisory_xact_lock, tự nhả khi transaction xong). Vuốt, hủy match và chặn của
 * cùng một cặp chạy lần lượt: hai người bấm Thích cùng lúc không mất match, hủy match / chặn không chen giữa lúc đang
 * tạo match.
 */
export async function lockPair(tx: Pick<typeof prisma, "$executeRaw">, a: string, b: string) {
  const pair = orderPair(a, b);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${pair.userAId + ":" + pair.userBId}::text))`;
}

/** Có ai chặn ai không (xét cả 2 chiều), hoặc một trong hai đã bị admin khóa. */
export async function isBlockedEither(a: string, b: string, db: Db = prisma) {
  const [block, locked] = await Promise.all([
    db.block.findFirst({
      where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] },
      select: { blockerId: true },
    }),
    db.user.count({ where: { id: { in: [a, b] }, lockedAt: { not: null } } }),
  ]);
  return block !== null || locked > 0;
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

/**
 * Những người đang có quyền chat với `userId`: match còn hiệu lực hoặc bạn bè, trừ người có chặn.
 * Dùng để phát trạng thái online/offline đúng người, và để xét phạm vi bảng tin.
 */
export async function chatPartnerIds(userId: string, db: Db = prisma): Promise<string[]> {
  const [matches, friendships, blocks] = await Promise.all([
    db.match.findMany({
      where: { unmatchedAt: null, OR: [{ userAId: userId }, { userBId: userId }] },
      select: { userAId: true, userBId: true },
    }),
    db.friendship.findMany({
      where: { status: "ACCEPTED", OR: [{ userAId: userId }, { userBId: userId }] },
      select: { userAId: true, userBId: true },
    }),
    db.block.findMany({
      where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      select: { blockerId: true, blockedId: true },
    }),
  ]);
  const blocked = new Set(blocks.map((b) => (b.blockerId === userId ? b.blockedId : b.blockerId)));
  const ids = [...new Set([...matches, ...friendships].map((pair) => otherOf(pair, userId)))].filter(
    (id) => !blocked.has(id),
  );
  if (ids.length === 0) return ids;
  const locked = await db.user.findMany({ where: { id: { in: ids }, lockedAt: { not: null } }, select: { id: true } });
  const lockedIds = new Set(locked.map((u) => u.id));
  return ids.filter((id) => !lockedIds.has(id));
}
