import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { lockPair, orderPair, otherOf } from "../../lib/relationship.js";
import { endCallBetween } from "../calls/calls.service.js";
import { loadCards } from "../users/user-card.js";

/** Danh sách match còn hiệu lực, mới nhất trước. Kèm conversationId nếu hai người đã có hội thoại. */
export async function listMatches(userId: string, limit: number, offset: number) {
  const rows = await prisma.match.findMany({
    where: { unmatchedAt: null, OR: [{ userAId: userId }, { userBId: userId }] },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: limit + 1,
    skip: offset,
  });
  const page = rows.slice(0, limit);
  const conversations = page.length
    ? await prisma.conversation.findMany({
        where: { OR: page.map((m) => ({ userAId: m.userAId, userBId: m.userBId })) },
        select: { id: true, userAId: true, userBId: true },
      })
    : [];
  const convByPair = new Map(conversations.map((c) => [`${c.userAId}:${c.userBId}`, c.id]));
  const cards = await loadCards(userId, page.map((m) => otherOf(m, userId)));

  return {
    items: page.flatMap((m) => {
      const user = cards.get(otherOf(m, userId));
      if (!user) return [];
      return [{
        id: m.id,
        createdAt: m.createdAt.toISOString(),
        user,
        conversationId: convByPair.get(`${m.userAId}:${m.userBId}`) ?? null,
      }];
    }),
    hasMore: rows.length > limit,
  };
}

const MATCH_NOT_FOUND = () => new HttpError(404, "MATCH_NOT_FOUND", "Không tìm thấy match");

/**
 * Hủy match (quyết định 11/12/2026: hủy xong được gặp lại). Không xóa dòng match: đánh dấu unmatchedAt / ai hủy,
 * và dòng này được hồi sinh nếu hai người thích nhau lại (swipe.service). Trong CÙNG transaction xóa 2 lượt vuốt
 * giữa hai người, nên họ lại hiện ở Khám phá của nhau như chưa từng vuốt. Hội thoại, tin nhắn giữ nguyên.
 * Chặn (block) cũng xóa lượt vuốt (xem block()). Admin hủy match KHÔNG đi qua đây: lượt vuốt còn, hai người không gặp lại.
 */
export async function unmatch(userId: string, matchId: string) {
  await prisma.$transaction(async (tx) => {
    const match = await tx.match.findFirst({
      where: { id: matchId, unmatchedAt: null, OR: [{ userAId: userId }, { userBId: userId }] },
      select: { userAId: true, userBId: true },
    });
    if (!match) throw MATCH_NOT_FOUND();
    await lockPair(tx, match.userAId, match.userBId);
    // Kiểm tra lại sau khi có khóa: người kia có thể vừa hủy cùng lúc.
    const { count } = await tx.match.updateMany({
      where: { id: matchId, unmatchedAt: null },
      data: { unmatchedAt: new Date(), unmatchedById: userId },
    });
    if (count === 0) throw MATCH_NOT_FOUND();
    await tx.swipe.deleteMany({
      where: {
        OR: [
          { swiperId: match.userAId, targetId: match.userBId },
          { swiperId: match.userBId, targetId: match.userAId },
        ],
      },
    });
  });
}

// ── Chặn ──

/**
 * Chặn: tự hủy match, xóa quan hệ bạn bè (kể cả lời mời đang chờ) và xóa 2 lượt vuốt giữa hai người, nên bỏ chặn
 * xong hai người là người lạ hoàn toàn: gặp lại ở Khám phá, vuốt / ghép đôi lại được (match lại thì hồi sinh dòng
 * match cũ, như sau khi hủy match). Chặn lại người đã chặn thì không lỗi.
 */
export async function block(userId: string, targetId: string) {
  if (targetId === userId) throw new HttpError(400, "CANNOT_BLOCK_SELF", "Không thể tự chặn chính mình");
  const exists = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true } });
  if (!exists) throw new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng");

  const pair = orderPair(userId, targetId);
  await prisma.$transaction(async (tx) => {
    // Khóa theo cặp: không chen giữa lúc người kia đang vuốt / hủy match (swipe kiểm tra chặn lại sau khi có khóa).
    await lockPair(tx, userId, targetId);
    await tx.block.createMany({ data: [{ blockerId: userId, blockedId: targetId }], skipDuplicates: true });
    await tx.match.updateMany({
      where: { ...pair, unmatchedAt: null },
      data: { unmatchedAt: new Date(), unmatchedById: userId },
    });
    await tx.friendship.deleteMany({ where: pair });
    await tx.swipe.deleteMany({
      where: {
        OR: [
          { swiperId: userId, targetId },
          { swiperId: targetId, targetId: userId },
        ],
      },
    });
  });
  endCallBetween(userId, targetId, "BLOCKED");
}

/** Bỏ chặn: chỉ xóa dòng chặn, không khôi phục bạn bè / match (lượt vuốt đã xóa lúc chặn). */

export async function unblock(userId: string, targetId: string) {
  const { count } = await prisma.block.deleteMany({ where: { blockerId: userId, blockedId: targetId } });
  if (count === 0) throw new HttpError(404, "BLOCK_NOT_FOUND", "Bạn chưa chặn người này");
}

/** Những người tôi đã chặn, mới nhất trước (để bỏ chặn ở màn Cài đặt). */
export async function listBlocks(userId: string) {
  const rows = await prisma.block.findMany({
    where: { blockerId: userId },
    orderBy: { createdAt: "desc" },
    select: { blockedId: true, createdAt: true },
  });
  const cards = await loadCards(userId, rows.map((r) => r.blockedId));
  return {
    items: rows.flatMap((r) => {
      const user = cards.get(r.blockedId);
      return user ? [{ createdAt: r.createdAt.toISOString(), user }] : [];
    }),
  };
}
