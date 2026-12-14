// Cuộc gọi video / thoại: báo hiệu (mời, nghe, từ chối, hủy, kết thúc) qua REST + Socket.IO của backend.
// Hình và tiếng do ZEGOCLOUD lo: backend chỉ cấp token (lib/zego-token.ts) để app vào phòng `call_<callId>`.
//
// GIỚI HẠN: trạng thái cuộc gọi chỉ GIỮ TRONG BỘ NHỚ (không có bảng DB, không migration). Đúng vì API chạy đúng
// 1 tiến trình (1 container). Hệ quả: khởi động lại API là mất các cuộc gọi đang diễn ra (app nhận lỗi 404 khi bấm,
// tự đóng màn gọi), và không có lịch sử cuộc gọi. Chạy nhiều tiến trình thì phải chuyển sang DB hoặc Redis.
//
// Hẹn giờ (setTimeout): đổ chuông quá CALL_RING_TIMEOUT_MS (30 giây) → MISSED; một bên rời cuộc gọi quá
// CALL_RECONNECT_GRACE_MS (15 giây) → ENDED / DISCONNECTED. Timer được xóa ngay khi trạng thái đổi.
//
// "Rời cuộc gọi" xét theo THIẾT BỊ đang ở trong phòng, không theo cả tài khoản: vào phòng ZEGO thì app gửi socket
// `call:join { callId }`, server nhớ socket đó. Socket đó ngắt thì đếm giờ, kể cả khi người đó còn máy khác đang
// mở app; chỉ `call:join` từ socket mới (máy đó nối lại, hoặc mở lại app và vào lại phòng) mới dừng đếm giờ.
// App chưa gửi call:join (bản cũ, hoặc đang đổ chuông) thì xét như trước: mất hết kết nối mới đếm giờ.
import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { sendPush } from "../../lib/push.js";
import { canChat } from "../../lib/relationship.js";
import { generateToken04 } from "../../lib/zego-token.js";
import { emitToUser, isOnline, isSocketConnected, onPresenceChange, onSocketConnection } from "../../realtime/socket.js";
import { loadCards, type UserCard } from "../users/user-card.js";
import type { Call, CallStatus, CallType, EndedReason, ZegoConfig } from "./calls.schemas.js";

const TOKEN_TTL_SECONDS = 3600;
/** Cuộc gọi đã kết thúc còn giữ trong bộ nhớ bao lâu, để bấm muộn (vd nghe sau khi đã hủy) nhận 409 thay vì 404. */
const KEEP_FINISHED_MS = 10 * 60_000;
/** Push CALL_CANCELLED chỉ có ích trong lúc máy còn đang đổ chuông: quá 60 giây chưa tới thì FCM bỏ. */
const CANCELLED_PUSH_TTL_MS = 60_000;

type CallRecord = {
  id: string;
  type: CallType;
  status: CallStatus;
  callerId: string;
  calleeId: string;
  createdAt: Date;
  acceptedAt: Date | null;
  endedAt: Date | null;
  endedReason: EndedReason | null;
  /** Thẻ người gọi nhìn từ người nhận, và ngược lại. Dựng 1 lần lúc tạo. */
  callerCard: UserCard | null;
  calleeCard: UserCard | null;
  callerName: string;
  ringTimer: NodeJS.Timeout | null;
  /** Timer chờ kết nối lại, theo userId của người đang mất kết nối. */
  graceTimers: Map<string, NodeJS.Timeout>;
  /** Socket của thiết bị đang ở trong phòng, theo userId (app gửi call:join khi vào phòng). */
  roomSockets: Map<string, string>;
};

/** Mọi cuộc gọi còn trong bộ nhớ, theo id. */
const calls = new Map<string, CallRecord>();
/** Cuộc gọi CHƯA kết thúc (RINGING / ACCEPTED) của từng người. Mỗi người tối đa 1. */
const activeByUser = new Map<string, string>();

const isActive = (c: CallRecord) => c.status === "RINGING" || c.status === "ACCEPTED";
const otherParty = (c: CallRecord, userId: string) => (c.callerId === userId ? c.calleeId : c.callerId);

const CALL_NOT_FOUND = () => new HttpError(404, "CALL_NOT_FOUND", "Không tìm thấy cuộc gọi");
const CALL_STATE_INVALID = (c: CallRecord) =>
  new HttpError(409, "CALL_STATE_INVALID", "Cuộc gọi không còn ở trạng thái phù hợp", { status: c.status });

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Cuộc gọi nhìn từ phía `viewerId`: `peer` là thẻ người kia. */
function toDto(c: CallRecord, viewerId: string): Call {
  return {
    id: c.id,
    type: c.type,
    status: c.status,
    callerId: c.callerId,
    calleeId: c.calleeId,
    createdAt: c.createdAt.toISOString(),
    acceptedAt: iso(c.acceptedAt),
    endedAt: iso(c.endedAt),
    endedReason: c.endedReason,
    peer: viewerId === c.callerId ? c.calleeCard : c.callerCard,
  };
}

function emitCall(userId: string, event: string, c: CallRecord) {
  emitToUser(userId, event, { call: toDto(c, userId) });
}

function zegoConfigured() {
  return env.ZEGO_APP_ID !== undefined && env.ZEGO_SERVER_SECRET !== undefined;
}

async function zegoFor(c: CallRecord, userId: string): Promise<ZegoConfig> {
  const userName =
    userId === c.callerId
      ? c.callerName
      : ((await prisma.profile.findUnique({ where: { userId }, select: { displayName: true } }))?.displayName ?? "");
  return {
    appId: env.ZEGO_APP_ID!,
    token: generateToken04(env.ZEGO_APP_ID!, userId, env.ZEGO_SERVER_SECRET!, TOKEN_TTL_SECONDS),
    roomId: `call_${c.id}`,
    userId,
    userName,
    expiresIn: TOKEN_TTL_SECONDS,
    ...(env.ZEGO_APP_SIGN && { appSign: env.ZEGO_APP_SIGN }),
  };
}

/** Lấy cuộc gọi mà `userId` là một bên; không có hoặc người ngoài thì 404 (không lộ là cuộc gọi có tồn tại). */
function getOwnCall(callId: string, userId: string) {
  const c = calls.get(callId);
  if (!c || (c.callerId !== userId && c.calleeId !== userId)) throw CALL_NOT_FOUND();
  return c;
}

/** Đưa cuộc gọi sang trạng thái kết thúc, dọn timer và chỗ "đang bận" của cả hai. Đồng bộ, không await. */
function finish(c: CallRecord, status: Exclude<CallStatus, "RINGING" | "ACCEPTED">, reason: EndedReason | null = null) {
  c.status = status;
  c.endedAt = new Date();
  c.endedReason = status === "ENDED" ? reason : null;
  if (c.ringTimer) clearTimeout(c.ringTimer);
  c.ringTimer = null;
  for (const t of c.graceTimers.values()) clearTimeout(t);
  c.graceTimers.clear();
  c.roomSockets.clear();
  for (const id of [c.callerId, c.calleeId]) if (activeByUser.get(id) === c.id) activeByUser.delete(id);
  setTimeout(() => calls.delete(c.id), KEEP_FINISHED_MS).unref();
}

function onRingTimeout(c: CallRecord) {
  if (c.status !== "RINGING") return;
  finish(c, "MISSED");
  emitCall(c.callerId, "call:missed", c);
  emitCall(c.calleeId, "call:missed", c);
  void sendPush([c.calleeId], {
    title: "Cuộc gọi nhỡ",
    body: `Cuộc gọi nhỡ từ ${c.callerName}`,
    data: { type: "MISSED_CALL", callId: c.id, callerId: c.callerId, callerName: c.callerName },
    dataOnly: true,
  });
}

// ── API ──

export async function createCall(callerId: string, calleeId: string, type: CallType) {
  if (calleeId === callerId) throw new HttpError(400, "CANNOT_CALL_SELF", "Không thể tự gọi cho mình");
  if (!zegoConfigured()) throw new HttpError(503, "CALL_NOT_CONFIGURED", "Server chưa cấu hình cuộc gọi video");
  const exists = await prisma.user.findUnique({ where: { id: calleeId }, select: { id: true } });
  if (!exists) throw new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng");
  if (!(await canChat(callerId, calleeId))) {
    throw new HttpError(
      403,
      "CHAT_NOT_ALLOWED",
      "Hai bạn chỉ gọi được khi đang match hoặc là bạn bè, và không ai chặn ai",
    );
  }

  const [calleeView, callerView, callerProfile] = await Promise.all([
    loadCards(callerId, [calleeId]),
    loadCards(calleeId, [callerId]),
    prisma.profile.findUnique({ where: { userId: callerId }, select: { displayName: true } }),
  ]);

  // Kiểm tra bận và giữ chỗ liền nhau, không có await ở giữa: Node chạy 1 luồng nên hai request gọi cùng lúc
  // không thể cùng lọt qua đây.
  if (activeByUser.has(callerId) || activeByUser.has(calleeId)) {
    throw new HttpError(409, "USER_BUSY", "Một trong hai người đang có cuộc gọi khác");
  }
  const c: CallRecord = {
    id: randomUUID(),
    type,
    status: "RINGING",
    callerId,
    calleeId,
    createdAt: new Date(),
    acceptedAt: null,
    endedAt: null,
    endedReason: null,
    callerCard: callerView.get(callerId) ?? null,
    calleeCard: calleeView.get(calleeId) ?? null,
    callerName: callerProfile?.displayName ?? "",
    ringTimer: null,
    graceTimers: new Map(),
    roomSockets: new Map(),
  };
  calls.set(c.id, c);
  activeByUser.set(callerId, c.id);
  activeByUser.set(calleeId, c.id);
  c.ringTimer = setTimeout(() => onRingTimeout(c), env.CALL_RING_TIMEOUT_MS);
  c.ringTimer.unref();

  emitCall(calleeId, "call:incoming", c);
  if (!isOnline(calleeId)) {
    // Data-only: app đang tắt vẫn nhận ở onMessageReceived, tự bật màn Cuộc gọi đến và tự tắt chuông lúc expiresAt.
    void sendPush([calleeId], {
      title: c.callerName,
      body: type === "VIDEO" ? "Đang gọi video cho bạn" : "Đang gọi thoại cho bạn",
      data: {
        type: "INCOMING_CALL",
        callId: c.id,
        callerId,
        callerName: c.callerName,
        callType: type,
        expiresAt: new Date(c.createdAt.getTime() + env.CALL_RING_TIMEOUT_MS).toISOString(),
      },
      ttlMs: env.CALL_RING_TIMEOUT_MS,
      dataOnly: true,
    });
  }

  return { call: toDto(c, callerId), zego: await zegoFor(c, callerId) };
}

export async function acceptCall(userId: string, callId: string) {
  const c = getOwnCall(callId, userId);
  if (c.callerId === userId) throw new HttpError(403, "FORBIDDEN", "Chỉ người nhận mới nghe được cuộc gọi");
  if (c.status !== "RINGING") throw CALL_STATE_INVALID(c);
  c.status = "ACCEPTED";
  c.acceptedAt = new Date();
  if (c.ringTimer) clearTimeout(c.ringTimer);
  c.ringTimer = null;
  emitCall(c.callerId, "call:accepted", c);
  return { call: toDto(c, userId), zego: await zegoFor(c, userId) };
}

export function rejectCall(userId: string, callId: string) {
  const c = getOwnCall(callId, userId);
  if (c.callerId === userId) throw new HttpError(403, "FORBIDDEN", "Người gọi không từ chối được, hãy dùng hủy");
  if (c.status !== "RINGING") throw CALL_STATE_INVALID(c);
  finish(c, "REJECTED");
  emitCall(c.callerId, "call:rejected", c);
  return { call: toDto(c, userId) };
}

export function cancelCall(userId: string, callId: string) {
  const c = getOwnCall(callId, userId);
  if (c.calleeId === userId) throw new HttpError(403, "FORBIDDEN", "Người nhận không hủy được, hãy dùng từ chối");
  if (c.status !== "RINGING") throw CALL_STATE_INVALID(c);
  finish(c, "CANCELLED");
  emitCall(c.calleeId, "call:cancelled", c);
  // Luôn push (không xét online): máy người nhận có thể đang đổ chuông từ push INCOMING_CALL mà chưa có socket.
  // App nhận trùng với socket call:cancelled thì bỏ qua lần sau.
  void sendPush([c.calleeId], {
    title: "Cuộc gọi nhỡ",
    body: `Cuộc gọi nhỡ từ ${c.callerName}`,
    data: { type: "CALL_CANCELLED", callId: c.id, callerId: c.callerId, callerName: c.callerName },
    ttlMs: CANCELLED_PUSH_TTL_MS,
    dataOnly: true,
  });
  return { call: toDto(c, userId) };
}

export function endCall(userId: string, callId: string) {
  const c = getOwnCall(callId, userId);
  if (c.status !== "ACCEPTED") throw CALL_STATE_INVALID(c);
  finish(c, "ENDED", "HANGUP");
  emitCall(otherParty(c, userId), "call:ended", c);
  return { call: toDto(c, userId) };
}

export async function currentCall(userId: string) {
  const id = activeByUser.get(userId);
  const c = id ? calls.get(id) : undefined;
  if (!c || !isActive(c)) return { call: null };
  return { call: toDto(c, userId), ...(c.status === "ACCEPTED" && zegoConfigured() && { zego: await zegoFor(c, userId) }) };
}

// ── Kết thúc từ bên ngoài: chặn, khóa tài khoản, mất kết nối ──

/** Một bên chặn bên kia (POST /blocks): kết thúc ngay cuộc gọi giữa hai người nếu có, báo cả hai. */
export function endCallBetween(a: string, b: string, reason: EndedReason) {
  const id = activeByUser.get(a);
  const c = id ? calls.get(id) : undefined;
  if (!c || !isActive(c) || otherParty(c, a) !== b) return;
  finish(c, "ENDED", reason);
  emitCall(a, "call:ended", c);
  emitCall(b, "call:ended", c);
}

/** Admin khóa tài khoản: kết thúc ngay cuộc gọi của người đó nếu có, báo cả hai. */
export function endCallsOfUser(userId: string, reason: EndedReason) {
  const id = activeByUser.get(userId);
  const c = id ? calls.get(id) : undefined;
  if (!c || !isActive(c)) return;
  endCallBetween(userId, otherParty(c, userId), reason);
}

// ── Mất kết nối giữa cuộc gọi ──

function activeCallOf(userId: string) {
  const id = activeByUser.get(userId);
  const c = id ? calls.get(id) : undefined;
  return c && isActive(c) ? c : undefined;
}

/** Người này đã rời cuộc gọi chưa: đã báo socket trong phòng thì xét đúng socket đó, chưa thì xét còn kết nối nào không. */
function goneFromCall(c: CallRecord, userId: string) {
  const socketId = c.roomSockets.get(userId);
  return socketId ? !isSocketConnected(socketId) : !isOnline(userId);
}

/** Chờ CALL_RECONNECT_GRACE_MS; hết giờ mà người đó vẫn chưa quay lại thì kết thúc và báo người còn lại. */
function startGrace(c: CallRecord, userId: string) {
  if (c.graceTimers.has(userId)) return;
  const timer = setTimeout(() => {
    c.graceTimers.delete(userId);
    if (!isActive(c) || !goneFromCall(c, userId)) return;
    finish(c, "ENDED", "DISCONNECTED");
    emitCall(otherParty(c, userId), "call:ended", c);
  }, env.CALL_RECONNECT_GRACE_MS);
  timer.unref();
  c.graceTimers.set(userId, timer);
}

function cancelGrace(c: CallRecord, userId: string) {
  const t = c.graceTimers.get(userId);
  if (t) clearTimeout(t);
  c.graceTimers.delete(userId);
}

// Mất hết kết nối (offline) khi đang có cuộc gọi: bắt đầu đếm giờ. Người nhận offline ngay từ đầu (nhận qua push)
// không tính: chỉ xét lúc chuyển sang offline. Online lại chỉ dừng đếm giờ khi chưa báo socket trong phòng; đã báo
// thì máy khác online không tính, phải chờ call:join từ socket mới.
onPresenceChange((userId, online) => {
  const c = activeCallOf(userId);
  if (!c) return;
  if (!online) startGrace(c, userId);
  else if (!c.roomSockets.has(userId)) cancelGrace(c, userId);
});

// Theo dõi đúng thiết bị đang ở trong phòng: ngắt đúng socket đó là đếm giờ, dù người đó còn máy khác đang mở app.
onSocketConnection((socket, userId) => {
  socket.on("call:join", (payload: { callId?: unknown } | undefined) => {
    const callId = typeof payload?.callId === "string" ? payload.callId : null;
    const c = callId ? calls.get(callId) : undefined;
    if (!c || c.status !== "ACCEPTED" || (c.callerId !== userId && c.calleeId !== userId)) return;
    c.roomSockets.set(userId, socket.id);
    cancelGrace(c, userId);
  });
  socket.on("disconnect", () => {
    const c = activeCallOf(userId);
    if (c && c.roomSockets.get(userId) === socket.id) startGrace(c, userId);
  });
});
