import type { Message as DbMessage, Prisma } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { sendPush } from "../../lib/push.js";
import { canChat, chatPartnerIds, orderPair, otherOf } from "../../lib/relationship.js";
import { emitToUser, isOnline } from "../../realtime/socket.js";
import { loadCards } from "../users/user-card.js";
import type { ConversationItem, Message, SendMessageBody } from "./chat.schemas.js";
import type { z } from "../../lib/zod.js";

const CONVERSATION_NOT_FOUND = () => new HttpError(404, "CONVERSATION_NOT_FOUND", "Không tìm thấy cuộc trò chuyện");
const CHAT_NOT_ALLOWED = () =>
  new HttpError(403, "CHAT_NOT_ALLOWED", "Hai bạn chỉ nhắn tin được khi đang match hoặc là bạn bè, và không ai chặn ai");

export const toMessage = (m: DbMessage): Message => ({
  id: m.id,
  conversationId: m.conversationId,
  senderId: m.senderId,
  type: m.type,
  content: m.content,
  mediaUrl: m.mediaUrl,
  createdAt: m.createdAt.toISOString(),
  readAt: m.readAt?.toISOString() ?? null,
});

type Conv = { id: string; userAId: string; userBId: string; lastMessageAt: Date | null; createdAt: Date };

/** Hội thoại mà tôi là thành viên; không phải thì 404. */
async function getOwnConversation(userId: string, conversationId: string): Promise<Conv> {
  const conv = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conv || (conv.userAId !== userId && conv.userBId !== userId)) throw CONVERSATION_NOT_FOUND();
  return conv;
}

/**
 * Dựng các dòng cho danh sách chat: thẻ người kia, tin cuối, số chưa đọc, online, còn quyền chat không,
 * đang match không. Gom thành vài truy vấn cho cả trang thay vì N truy vấn mỗi hội thoại.
 */
async function buildItems(userId: string, convs: Conv[]): Promise<ConversationItem[]> {
  if (convs.length === 0) return [];
  const ids = convs.map((c) => c.id);
  const otherIds = convs.map((c) => otherOf(c, userId));
  const [cards, lastMessages, unread, partners, others, matches] = await Promise.all([
    loadCards(userId, otherIds),
    // distinct theo conversationId sau khi sắp mới nhất trước = tin cuối của từng hội thoại
    prisma.message.findMany({
      where: { conversationId: { in: ids } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      distinct: ["conversationId"],
    }),
    prisma.message.groupBy({
      by: ["conversationId"],
      where: { conversationId: { in: ids }, senderId: { not: userId }, readAt: null },
      _count: { _all: true },
    }),
    chatPartnerIds(userId),
    prisma.user.findMany({ where: { id: { in: otherIds } }, select: { id: true, lastActiveAt: true } }),
    // Match còn hiệu lực với những người trong trang này (bạn bè chưa match thì không có).
    prisma.match.findMany({
      where: {
        unmatchedAt: null,
        OR: [
          { userAId: userId, userBId: { in: otherIds } },
          { userBId: userId, userAId: { in: otherIds } },
        ],
      },
      select: { userAId: true, userBId: true },
    }),
  ]);
  const lastByConv = new Map(lastMessages.map((m) => [m.conversationId, toMessage(m)]));
  const unreadByConv = new Map(unread.map((u) => [u.conversationId, u._count._all]));
  const partnerSet = new Set(partners);
  const lastActive = new Map(others.map((u) => [u.id, u.lastActiveAt]));
  const matchedSet = new Set(matches.map((m) => otherOf(m, userId)));

  return convs.flatMap((c) => {
    const otherId = otherOf(c, userId);
    const user = cards.get(otherId);
    if (!user) return [];
    return [
      {
        id: c.id,
        user,
        lastMessage: lastByConv.get(c.id) ?? null,
        unreadCount: unreadByConv.get(c.id) ?? 0,
        isOnline: isOnline(otherId),
        lastActiveAt: lastActive.get(otherId)?.toISOString() ?? null,
        canChat: partnerSet.has(otherId),
        // Bị chặn / bị khóa thì canChat=false, khi đó cũng không tính là đang match.
        isMatched: partnerSet.has(otherId) && matchedSet.has(otherId),
        lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
      },
    ];
  });
}

/** Danh sách chat, hội thoại có tin mới nhất lên đầu. Ẩn hội thoại với người có chặn (bất kỳ chiều). */
export async function listConversations(userId: string, limit: number, offset: number) {
  const notBlocked: Prisma.UserWhereInput = {
    blocksMade: { none: { blockedId: userId } },
    blocksReceived: { none: { blockerId: userId } },
  };
  const rows = await prisma.conversation.findMany({
    where: { OR: [{ userAId: userId }, { userBId: userId }], userA: notBlocked, userB: notBlocked },
    orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: limit + 1,
    skip: offset,
  });
  return { items: await buildItems(userId, rows.slice(0, limit)), hasMore: rows.length > limit };
}

/** Lấy hội thoại đã có với một người, hoặc tạo mới. Chỉ khi hai người đang được phép chat. */
export async function getOrCreateConversation(userId: string, otherId: string) {
  if (otherId === userId) throw new HttpError(400, "CANNOT_CHAT_SELF", "Không thể tự nhắn tin cho mình");
  const exists = await prisma.user.findUnique({ where: { id: otherId }, select: { id: true } });
  if (!exists) throw new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng");
  if (!(await canChat(userId, otherId))) throw CHAT_NOT_ALLOWED();

  const pair = orderPair(userId, otherId);
  let created = false;
  let conv = await prisma.conversation.findUnique({ where: { userAId_userBId: pair } });
  if (!conv) {
    // Hai người cùng bấm "Nhắn tin" một lúc: unique (userAId, userBId) chặn dòng thứ hai, đọc lại dòng đầu.
    conv = await prisma.conversation.upsert({ where: { userAId_userBId: pair }, update: {}, create: pair });
    created = true;
  }
  const [item] = await buildItems(userId, [conv]);
  return { created, item };
}

/** Trang tin nhắn, mới nhất trước, phân trang bằng con trỏ `before` (id tin cũ nhất đang có). */
export async function listMessages(userId: string, conversationId: string, before: string | undefined, limit: number) {
  await getOwnConversation(userId, conversationId);
  const cursor = before
    ? await prisma.message.findFirst({ where: { id: before, conversationId }, select: { id: true, createdAt: true } })
    : null;
  if (before && !cursor) throw new HttpError(400, "INVALID_CURSOR", "before không phải tin nhắn trong hội thoại này");

  const rows = await prisma.message.findMany({
    where: {
      conversationId,
      // Cũ hơn con trỏ: createdAt nhỏ hơn, hoặc bằng nhau thì so id để không trùng, không sót.
      ...(cursor && { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit).map(toMessage);
  const hasMore = rows.length > limit;
  return { items: page, hasMore, nextCursor: hasMore ? page[page.length - 1]!.id : null };
}

/**
 * Gửi tin. Kiểm tra quyền chat MỖI LẦN gửi (bị chặn / hủy match giữa chừng thì 403).
 * Lưu tin + cập nhật lastMessageAt trong 1 transaction, rồi phát message:new cho cả hai người
 * (cả người gửi, để máy khác của họ cũng thấy). Người nhận không online thì push.
 */
export async function sendMessage(userId: string, conversationId: string, input: z.infer<typeof SendMessageBody>) {
  const conv = await getOwnConversation(userId, conversationId);
  const otherId = otherOf(conv, userId);
  if (!(await canChat(userId, otherId))) throw CHAT_NOT_ALLOWED();

  const row = await prisma.$transaction(async (tx) => {
    const m = await tx.message.create({
      data: {
        conversationId,
        senderId: userId,
        type: input.type,
        content: input.type === "TEXT" ? input.content! : (input.content ?? null),
        mediaUrl: input.type === "IMAGE" ? input.mediaUrl! : null,
      },
    });
    await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: m.createdAt } });
    return m;
  });

  const message = toMessage(row);
  emitToUser(otherId, "message:new", message);
  emitToUser(userId, "message:new", message);
  if (!isOnline(otherId)) void pushNewMessage(userId, otherId, message);
  return message;
}

async function pushNewMessage(senderId: string, recipientId: string, message: Message) {
  const sender = await prisma.profile.findUnique({ where: { userId: senderId }, select: { displayName: true } });
  await sendPush([recipientId], {
    title: sender?.displayName ?? "Tin nhắn mới",
    body: message.type === "IMAGE" ? "Đã gửi một ảnh" : (message.content ?? ""),
    data: { type: "NEW_MESSAGE", conversationId: message.conversationId, senderId },
  });
}

/** Đánh dấu mọi tin của người kia là đã xem (seen) và báo cho người kia qua socket. */
export async function markRead(userId: string, conversationId: string) {
  const conv = await getOwnConversation(userId, conversationId);
  const readAt = new Date();
  const { count } = await prisma.message.updateMany({
    where: { conversationId, senderId: { not: userId }, readAt: null },
    data: { readAt },
  });
  if (count > 0) {
    const payload = { conversationId, readerId: userId, readAt: readAt.toISOString(), count };
    emitToUser(otherOf(conv, userId), "message:read", payload);
    emitToUser(userId, "message:read", payload);
  }
  return { markedCount: count, readAt: count > 0 ? readAt.toISOString() : null };
}
