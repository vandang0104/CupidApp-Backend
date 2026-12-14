// Socket.IO: kênh realtime cho chat (tin mới, đã xem, đang gõ, online/offline).
//
// Nguyên tắc: client GỬI qua REST (POST /conversations/:id/messages), server PHÁT qua socket.
// Socket chỉ nhận từ client các sự kiện nhẹ: typing:start / typing:stop, và call:join (module calls tự gắn).
//
// Mỗi người dùng có một room `user:<id>`; một người mở app trên nhiều máy thì mọi máy đều nằm trong room đó,
// nên emitToUser() tới được tất cả. Online = còn ít nhất 1 kết nối (đếm trong bộ nhớ, không lưu DB).
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { HttpError } from "../lib/http-error.js";
import { prisma } from "../lib/prisma.js";
import { canChat, chatPartnerIds } from "../lib/relationship.js";
import { authenticate } from "../middlewares/auth.js";

type SocketData = { userId: string };

let io: Server<any, any, any, SocketData> | null = null;

/** Số kết nối đang mở của từng người. Không có trong Map = offline. */
const connections = new Map<string, number>();

/**
 * Nơi khác (module calls) đăng ký nghe khi một người có kết nối đầu tiên (online) hoặc mất kết nối cuối cùng (offline).
 * Dùng cách đăng ký thay vì import thẳng module đó để socket.ts không phụ thuộc vòng vào module nghiệp vụ.
 */
type PresenceListener = (userId: string, online: boolean) => void;
const presenceListeners: PresenceListener[] = [];
export function onPresenceChange(listener: PresenceListener) {
  presenceListeners.push(listener);
}
function notifyPresence(userId: string, online: boolean) {
  for (const listener of presenceListeners) {
    try {
      listener(userId, online);
    } catch (err) {
      console.error("[socket] presence listener lỗi:", err);
    }
  }
}

/**
 * Module khác (calls) gắn thêm sự kiện riêng cho từng kết nối, cùng lý do đăng ký như onPresenceChange.
 * Gọi sau khi kết nối đã được đếm, nên trong listener isOnline(userId) đã là true.
 */
type ConnectionListener = (socket: Socket, userId: string) => void;
const connectionListeners: ConnectionListener[] = [];
export function onSocketConnection(listener: ConnectionListener) {
  connectionListeners.push(listener);
}

export const userRoom = (userId: string) => `user:${userId}`;
export const isOnline = (userId: string) => (connections.get(userId) ?? 0) > 0;
/** Một kết nối cụ thể (theo socket.id) còn mở không. Lúc sự kiện "disconnect" chạy, socket đó đã bị gỡ nên trả false. */
export const isSocketConnected = (socketId: string) => io?.sockets.sockets.get(socketId)?.connected ?? false;

/** Phát một sự kiện tới mọi máy của một người. Không có io (vd script chạy rời) thì bỏ qua. */
export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(userRoom(userId)).emit(event, payload);
}

/** Ngắt mọi kết nối socket của một người (admin vừa khóa tài khoản). Client nhận disconnect "io server disconnect". */
export function disconnectUser(userId: string) {
  io?.in(userRoom(userId)).disconnectSockets(true);
}

const TypingPayload = (conversationId: unknown) => (typeof conversationId === "string" ? conversationId : null);

export function initSocket(server: HttpServer) {
  io = new Server<any, any, any, SocketData>(server, {
    cors: { origin: "*" }, // app Android không cần CORS; để mở cho trang web test nếu có
    // Caddy giữ kết nối WebSocket lâu; ping định kỳ để phát hiện máy mất mạng đột ngột.
    pingInterval: 25_000,
    pingTimeout: 20_000,
  });

  // Xác thực lúc bắt tay: client gửi { auth: { token: "<accessToken>" } }. Sai thì nhận connect_error.
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      socket.data.userId = await authenticate(typeof token === "string" ? token : undefined);
      next();
    } catch (err) {
      // err.message phía client = mã lỗi (UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN, ACCOUNT_LOCKED).
      const code = err instanceof HttpError ? err.code : "INVALID_TOKEN";
      const error = new Error(code) as Error & { data?: unknown };
      error.data = {
        code,
        message: err instanceof Error ? err.message : "Không xác thực được",
        ...(err instanceof HttpError && err.details !== undefined && { details: err.details }),
      };
      next(error);
    }
  });

  io.on("connection", (socket) => void onConnection(socket));
  return io;
}

async function onConnection(socket: Socket<any, any, any, SocketData>) {
  const { userId } = socket.data;
  await socket.join(userRoom(userId));

  const count = (connections.get(userId) ?? 0) + 1;
  connections.set(userId, count);
  if (count === 1) {
    notifyPresence(userId, true);
    void broadcastPresence(userId, true);
  }

  // Người dùng đang gõ trong hội thoại: chuyển cho người kia nếu còn quyền chat.
  socket.on("typing:start", (payload: { conversationId?: unknown } | undefined) => void relayTyping(userId, payload?.conversationId, true));
  socket.on("typing:stop", (payload: { conversationId?: unknown } | undefined) => void relayTyping(userId, payload?.conversationId, false));

  socket.on("disconnect", () => {
    const left = (connections.get(userId) ?? 1) - 1;
    if (left > 0) {
      connections.set(userId, left);
      return;
    }
    connections.delete(userId);
    notifyPresence(userId, false);
    void broadcastPresence(userId, false);
  });

  for (const listener of connectionListeners) {
    try {
      listener(socket, userId);
    } catch (err) {
      console.error("[socket] connection listener lỗi:", err);
    }
  }
}

/** Báo online/offline cho những người đang có quyền chat với người này (match hoặc bạn bè, không chặn). */
async function broadcastPresence(userId: string, online: boolean) {
  try {
    const lastActiveAt = new Date();
    if (!online) await prisma.user.update({ where: { id: userId }, data: { lastActiveAt } });
    const partners = await chatPartnerIds(userId);
    const payload = { userId, online, lastActiveAt: lastActiveAt.toISOString() };
    for (const id of partners) emitToUser(id, "presence", payload);
  } catch (err) {
    console.error("[socket] presence lỗi:", err);
  }
}

async function relayTyping(userId: string, rawConversationId: unknown, isTyping: boolean) {
  try {
    const conversationId = TypingPayload(rawConversationId);
    if (!conversationId) return;
    const conv = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { userAId: true, userBId: true },
    });
    if (!conv || (conv.userAId !== userId && conv.userBId !== userId)) return;
    const otherId = conv.userAId === userId ? conv.userBId : conv.userAId;
    if (!(await canChat(userId, otherId))) return;
    emitToUser(otherId, "typing", { conversationId, userId, isTyping });
  } catch (err) {
    console.error("[socket] typing lỗi:", err);
  }
}

/** Đóng mọi kết nối (dùng khi tắt server). */
export function closeSocket() {
  io?.close();
  io = null;
  connections.clear();
}
