// Push notification qua Firebase Cloud Messaging (FCM).
//
// Đường đi: backend → Google (FCM) → điện thoại. Backend chứng minh mình là ai bằng khóa service account
// (biến FIREBASE_SERVICE_ACCOUNT, base64 của file JSON). Điện thoại được nhận dạng bằng FCM token
// mà app gửi lên qua POST /me/devices sau khi đăng nhập.
//
// Quy tắc: push KHÔNG BAO GIỜ làm hỏng hay làm chậm request chính. Mọi hàm ở đây bắt hết lỗi,
// và nơi gọi dùng `void sendPush(...)` (không await) để trả response ngay.
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getMessaging, type MulticastMessage } from "firebase-admin/messaging";
import { env } from "../config/env.js";
import { prisma } from "./prisma.js";

export const pushEnabled = Boolean(env.FIREBASE_SERVICE_ACCOUNT);

let app: App | null = null;

function firebaseApp(): App {
  if (app) return app;
  const json = Buffer.from(env.FIREBASE_SERVICE_ACCOUNT!, "base64").toString("utf8");
  app = getApps()[0] ?? initializeApp({ credential: cert(JSON.parse(json)) });
  return app;
}

/** Nội dung một push: tiêu đề, dòng chữ, và data (chuỗi) để app mở đúng màn. */
export type PushPayload = {
  title: string;
  body: string;
  /** Mọi giá trị phải là chuỗi (FCM bắt buộc). Luôn có `type`, kèm matchId / conversationId / ... */
  data: Record<string, string> & { type: string };
  /** Kênh thông báo Android (mặc định cupid_default; cuộc gọi đến dùng cupid_call). */
  channelId?: string;
  /** FCM bỏ push nếu chưa tới máy sau ngần này ms (vd cuộc gọi đến đã hết đổ chuông). Mặc định không giới hạn. */
  ttlMs?: number;
  /**
   * Push chỉ có `data` (không có `notification`): Android KHÔNG tự hiện thông báo mà luôn gọi `onMessageReceived`
   * của app, kể cả khi app đã tắt. Dùng cho cuộc gọi, để app tự bật màn gọi và tự tắt chuông.
   * `title`, `body` được chép vào `data`; `channelId` bị bỏ qua (app tự chọn kênh khi hiện).
   */
  dataOnly?: boolean;
};

/** Message FCM (chưa có danh sách token) dựng từ payload. */
export function buildPushMessage(payload: PushPayload): Omit<MulticastMessage, "tokens"> {
  const ttl = payload.ttlMs !== undefined ? { ttl: payload.ttlMs } : {};
  if (payload.dataOnly) {
    return {
      data: { ...payload.data, title: payload.title, body: payload.body },
      android: { priority: "high", ...ttl },
    };
  }
  return {
    notification: { title: payload.title, body: payload.body },
    data: payload.data,
    android: {
      priority: "high",
      ...ttl,
      notification: { channelId: payload.channelId ?? "cupid_default", sound: "default" },
    },
  };
}

type PushListener = (userIds: string[], message: Omit<MulticastMessage, "tokens">) => void;
const listeners = new Set<PushListener>();

/**
 * Nghe mọi push sắp gửi (kể cả khi chưa cấu hình Firebase). Chỉ dùng trong test để kiểm tra nội dung push.
 * Trả hàm hủy đăng ký.
 */
export function onPush(listener: PushListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// FCM báo token này không còn dùng được (app gỡ, token đổi, token rác): xóa khỏi DB để lần sau không gửi nữa.
const DEAD_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
  "messaging/invalid-argument",
]);

export type PushResult = { sent: number; failed: number; removedTokens: number };
const NOTHING: PushResult = { sent: 0, failed: 0, removedTokens: 0 };

/** Gửi push tới mọi thiết bị của các người dùng. Không ném lỗi. */
export async function sendPush(userIds: string[], payload: PushPayload): Promise<PushResult> {
  try {
    const targets = [...new Set(userIds)];
    if (targets.length === 0) return NOTHING;
    const message = buildPushMessage(payload);
    for (const l of listeners) l(targets, message);
    if (!pushEnabled) {
      console.log(`[push] bỏ qua (chưa cấu hình FIREBASE_SERVICE_ACCOUNT): ${payload.data.type} → ${targets.length} người`);
      return NOTHING;
    }
    const devices = await prisma.deviceToken.findMany({ where: { userId: { in: targets } }, select: { token: true } });
    if (devices.length === 0) return NOTHING;
    const tokens = devices.map((d) => d.token);

    const result = await getMessaging(firebaseApp()).sendEachForMulticast({ tokens, ...message }, env.PUSH_DRY_RUN);

    const dead = result.responses.flatMap((r, i) => (!r.success && r.error && DEAD_TOKEN_CODES.has(r.error.code) ? [tokens[i]] : []));
    if (dead.length > 0) await prisma.deviceToken.deleteMany({ where: { token: { in: dead } } });
    for (const r of result.responses) {
      if (!r.success && r.error && !DEAD_TOKEN_CODES.has(r.error.code)) console.error("[push] FCM lỗi:", r.error.code, r.error.message);
    }
    return { sent: result.successCount, failed: result.failureCount, removedTokens: dead.length };
  } catch (err) {
    console.error("[push] lỗi:", err);
    return NOTHING;
  }
}

/**
 * Kiểm tra khóa service account dùng được: xin access token từ Google bằng khóa đó.
 * Không gửi gì tới điện thoại. Dùng trong test và khi kiểm tra sau deploy.
 */
export async function verifyPushCredential(): Promise<{ expiresIn: number }> {
  if (!pushEnabled) throw new Error("Chưa cấu hình FIREBASE_SERVICE_ACCOUNT");
  const credential = firebaseApp().options.credential!;
  const token = await credential.getAccessToken();
  if (!token.access_token) throw new Error("Google không trả access token");
  return { expiresIn: token.expires_in };
}
