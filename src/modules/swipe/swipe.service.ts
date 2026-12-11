import { Prisma, type SwipeAction } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { sendPush } from "../../lib/push.js";
import { isBlockedEither, lockPair, orderPair } from "../../lib/relationship.js";
import { requireCompletedProfile } from "../profile/profile.service.js";
import { loadCards } from "../users/user-card.js";

const USER_NOT_FOUND = () => new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng");

/**
 * Thích hoặc bỏ qua một người. Mỗi người chỉ vuốt một người một lần (unique swiper + target).
 * Thích mà người kia đã thích mình từ trước thì thành match và cả hai nhận thông báo NEW_MATCH.
 * Thích mà người kia chưa vuốt mình thì họ nhận push NEW_LIKE (để mở "Ai đã thích bạn").
 */
export async function swipe(userId: string, targetId: string, action: SwipeAction) {
  await requireCompletedProfile(userId);
  if (targetId === userId) throw new HttpError(400, "CANNOT_SWIPE_SELF", "Không thể tự vuốt chính mình");

  const target = await prisma.profile.findUnique({ where: { userId: targetId }, select: { birthDate: true, gender: true } });
  // Người bị chặn hoặc chưa xong hồ sơ cũng trả 404, như thể không tồn tại.
  if (!target?.birthDate || !target.gender || (await isBlockedEither(userId, targetId))) throw USER_NOT_FOUND();

  const pair = orderPair(userId, targetId);
  const result = await prisma.$transaction(async (tx) => {
    // Khóa theo cặp: nếu 2 người bấm Thích cùng lúc, lần sau chờ lần trước xong mới kiểm tra,
    // nên không có chuyện cả hai đều không thấy lượt thích của nhau và mất match.
    await lockPair(tx, userId, targetId);
    // Kiểm tra chặn lại sau khi có khóa: nếu người kia vừa chặn (block() cũng khóa cặp và xóa lượt vuốt),
    // không được ghi lượt vuốt mới sót lại sau khi chặn.
    if (await isBlockedEither(userId, targetId, tx)) throw USER_NOT_FOUND();
    try {
      await tx.swipe.create({ data: { swiperId: userId, targetId, action } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new HttpError(409, "ALREADY_SWIPED", "Bạn đã vuốt người này rồi");
      }
      throw err;
    }
    if (action !== "LIKE") return { match: null, notifyLike: false };

    const theirs = await tx.swipe.findUnique({
      where: { swiperId_targetId: { swiperId: targetId, targetId: userId } },
      select: { action: true },
    });
    // Người kia chưa vuốt mình: báo "có người thích bạn". Họ đã Bỏ qua mình thì không báo (không thích lại được nữa).
    if (!theirs) return { match: null, notifyLike: true };
    if (theirs.action === "PASS") return { match: null, notifyLike: false };

    // Cặp này từng match rồi hủy (hủy match xóa lượt vuốt nên hai người vuốt lại được): hồi sinh dòng cũ,
    // vì matches có UNIQUE (user_a_id, user_b_id). Giữ matchId cũ; hội thoại gắn theo cặp nên vẫn là hội thoại cũ.
    const old = await tx.match.findUnique({ where: { userAId_userBId: pair }, select: { id: true } });
    const created = old
      ? await tx.match.update({
          where: { id: old.id },
          data: { unmatchedAt: null, unmatchedById: null, createdAt: new Date() },
        })
      : await tx.match.create({ data: pair });
    await tx.notification.createMany({
      data: [
        { userId, actorId: targetId, type: "NEW_MATCH", data: { matchId: created.id } },
        { userId: targetId, actorId: userId, type: "NEW_MATCH", data: { matchId: created.id } },
      ],
    });
    return { match: created, notifyLike: false };
  });

  if (!result.match) {
    if (result.notifyLike) void pushNewLike(userId, targetId);
    return { matched: false, match: null };
  }
  const match = result.match;
  const [cards, me] = await Promise.all([
    loadCards(userId, [targetId]),
    prisma.profile.findUnique({ where: { userId }, select: { displayName: true } }),
  ]);
  const card = cards.get(targetId)!;
  // Push cho cả hai (sau transaction, không chờ): người bấm sau đã thấy dialog, nhưng máy khác của họ thì chưa.
  const matchPush = (name: string, otherId: string) => ({
    title: "It’s a match! 💘",
    body: `Bạn và ${name} đã thích nhau. Nhắn tin ngay nhé!`,
    data: { type: "NEW_MATCH", matchId: match.id, userId: otherId },
  });
  void sendPush([targetId], matchPush(me?.displayName ?? "một người", userId));
  void sendPush([userId], matchPush(card.displayName, targetId));
  return { matched: true, match: { id: match.id, createdAt: match.createdAt.toISOString(), user: card } };
}

/**
 * Push NEW_LIKE cho người vừa được thích (chưa thành match). Chỉ push, không lưu bảng notifications.
 * Chạy nền (nơi gọi không await), không ném lỗi.
 */
async function pushNewLike(likerId: string, targetId: string) {
  try {
    const me = await prisma.profile.findUnique({ where: { userId: likerId }, select: { displayName: true } });
    const name = me?.displayName ?? "Một người";
    await sendPush([targetId], {
      title: "Có người vừa thích bạn 💘",
      body: `${name} đã thích bạn. Thích lại để match nhé!`,
      data: { type: "NEW_LIKE", userId: likerId },
    });
  } catch (err) {
    console.error("[push] NEW_LIKE lỗi:", err);
  }
}

/**
 * "Ai đã thích bạn": những người đã Thích mình (kể cả SUPER_LIKE cũ) mà mình CHƯA vuốt họ, mới nhất trước.
 * Mình Thích lại (POST /swipes LIKE) thì thành match; Bỏ qua (PASS) thì thôi; cả hai cách đều làm họ biến khỏi đây.
 * Loại: có chặn (2 chiều), tài khoản bị khóa, chưa xong hồ sơ. `total` đếm theo đúng điều kiện đó (badge trên app).
 */
export async function receivedLikes(userId: string, limit: number, offset: number) {
  await requireCompletedProfile(userId);
  const where = {
    targetId: userId,
    action: { in: ["LIKE", "SUPER_LIKE"] },
    swiper: {
      lockedAt: null,
      profile: { birthDate: { not: null }, gender: { not: null } },
      swipesReceived: { none: { swiperId: userId } },
      blocksMade: { none: { blockedId: userId } },
      blocksReceived: { none: { blockerId: userId } },
    },
  } satisfies Prisma.SwipeWhereInput;

  const [rows, total] = await Promise.all([
    prisma.swipe.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: limit + 1,
      skip: offset,
      select: { swiperId: true, createdAt: true },
    }),
    prisma.swipe.count({ where }),
  ]);
  const page = rows.slice(0, limit);
  const cards = await loadCards(userId, page.map((r) => r.swiperId));
  return {
    items: page.flatMap((r) => {
      const user = cards.get(r.swiperId);
      return user ? [{ likedAt: r.createdAt.toISOString(), user }] : [];
    }),
    hasMore: rows.length > limit,
    total,
  };
}

/** Lịch sử vuốt của tôi, mới nhất trước. Ẩn người đã chặn / chặn mình. */
export async function history(userId: string, action: SwipeAction | undefined, limit: number, offset: number) {
  const rows = await prisma.swipe.findMany({
    where: {
      swiperId: userId,
      ...(action && { action }),
      target: {
        blocksMade: { none: { blockedId: userId } },
        blocksReceived: { none: { blockerId: userId } },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: limit + 1,
    skip: offset,
    select: { targetId: true, action: true, createdAt: true },
  });
  const page = rows.slice(0, limit);
  const cards = await loadCards(userId, page.map((r) => r.targetId));
  return {
    items: page.flatMap((r) => {
      const user = cards.get(r.targetId);
      return user ? [{ action: r.action, createdAt: r.createdAt.toISOString(), user }] : [];
    }),
    hasMore: rows.length > limit,
  };
}
