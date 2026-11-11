import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { orderPair } from "../../lib/relationship.js";
import { loadCards } from "../users/user-card.js";

const otherOf = (m: { userAId: string; userBId: string }, me: string) => (m.userAId === me ? m.userBId : m.userAId);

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

/** Hủy match. Không xóa dòng: giữ lại để biết ai hủy, và hai người không vuốt lại nhau được nữa. */
export async function unmatch(userId: string, matchId: string) {
  const { count } = await prisma.match.updateMany({
    where: { id: matchId, unmatchedAt: null, OR: [{ userAId: userId }, { userBId: userId }] },
    data: { unmatchedAt: new Date(), unmatchedById: userId },
  });
  if (count === 0) throw new HttpError(404, "MATCH_NOT_FOUND", "Không tìm thấy match");
}

// ── Chặn ──

/** Chặn: tự hủy match và xóa quan hệ bạn bè (kể cả lời mời đang chờ). Chặn lại người đã chặn thì không lỗi. */
export async function block(userId: string, targetId: string) {
  if (targetId === userId) throw new HttpError(400, "CANNOT_BLOCK_SELF", "Không thể tự chặn chính mình");
  const exists = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true } });
  if (!exists) throw new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng");

  const pair = orderPair(userId, targetId);
  await prisma.$transaction([
    prisma.block.createMany({ data: [{ blockerId: userId, blockedId: targetId }], skipDuplicates: true }),
    prisma.match.updateMany({
      where: { ...pair, unmatchedAt: null },
      data: { unmatchedAt: new Date(), unmatchedById: userId },
    }),
    prisma.friendship.deleteMany({ where: pair }),
  ]);
}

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
