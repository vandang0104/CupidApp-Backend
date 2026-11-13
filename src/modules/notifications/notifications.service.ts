import type { NotificationType, Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { sendPush, type PushPayload } from "../../lib/push.js";
import { loadCards } from "../users/user-card.js";

// ── Thiết bị (FCM token) ──

/** Lưu FCM token của máy này. Token đã thuộc người khác (đăng nhập tài khoản khác trên cùng máy) thì chuyển chủ. */
export async function registerDevice(userId: string, token: string) {
  await prisma.deviceToken.upsert({ where: { token }, update: { userId }, create: { userId, token } });
}

/** Xóa token (app gọi trước khi đăng xuất để máy này không nhận push của tài khoản cũ). Không có cũng không lỗi. */
export async function removeDevice(userId: string, token: string) {
  await prisma.deviceToken.deleteMany({ where: { token, userId } });
}

// ── Thông báo trong app ──

export async function listNotifications(userId: string, limit: number, offset: number) {
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: limit + 1,
      skip: offset,
    }),
    countUnread(userId),
  ]);
  const page = rows.slice(0, limit);
  const cards = await loadCards(userId, page.flatMap((n) => (n.actorId ? [n.actorId] : [])));
  return {
    items: page.map((n) => ({
      id: n.id,
      type: n.type,
      data: (n.data as Record<string, unknown> | null) ?? null,
      actor: (n.actorId && cards.get(n.actorId)) || null,
      readAt: n.readAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
    })),
    unreadCount,
    hasMore: rows.length > limit,
  };
}

export const countUnread = (userId: string) => prisma.notification.count({ where: { userId, readAt: null } });

/** Đánh dấu đã đọc: tất cả, hoặc chỉ các id gửi lên. */
export async function markNotificationsRead(userId: string, ids?: string[]) {
  await prisma.notification.updateMany({
    where: { userId, readAt: null, ...(ids && { id: { in: ids } }) },
    data: { readAt: new Date() },
  });
  return { unreadCount: await countUnread(userId) };
}

/**
 * Tạo thông báo trong app cho `userId` và gửi push (sau, không chờ).
 * Không tự báo cho chính mình (vd tự bình luận bài của mình).
 */
export async function notify(opts: {
  userId: string;
  actorId: string;
  type: NotificationType;
  data: Record<string, string>;
  push: Omit<PushPayload, "data">;
}) {
  if (opts.userId === opts.actorId) return;
  await prisma.notification.create({
    data: { userId: opts.userId, actorId: opts.actorId, type: opts.type, data: opts.data as Prisma.InputJsonObject },
  });
  void sendPush([opts.userId], { ...opts.push, data: { type: opts.type, actorId: opts.actorId, ...opts.data } });
}

/** Tên hiển thị để ghép vào câu push, vd "Thảo Linh đã thích bài viết của bạn". */
export async function displayNameOf(userId: string) {
  const p = await prisma.profile.findUnique({ where: { userId }, select: { displayName: true } });
  return p?.displayName ?? "Ai đó";
}
