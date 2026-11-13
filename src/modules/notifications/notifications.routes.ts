import { Router } from "express";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import { UserCard } from "../users/user-card.js";
import * as notifications from "./notifications.service.js";

const security = [{ [bearerAuth.name]: [] }];
const authErrors = { 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN" };
const body = (schema: z.ZodType) => ({ body: { content: { "application/json": { schema } } } });

// ── /me/devices: FCM token ──

export const devicesRouter = Router();
devicesRouter.use(requireAuth);
const deviceTags = ["Thông báo"];

const DeviceBody = z
  .object({ token: z.string().trim().min(10).max(4096).openapi({ description: "FCM registration token của máy này" }) })
  .openapi("DeviceBody");
const DeviceTokenParams = z.object({ token: z.string().min(1).max(4096) });

devicesRouter.post("/", async (req, res) => {
  const { token } = DeviceBody.parse(req.body);
  await notifications.registerDevice(currentUserId(res), token);
  res.status(204).end();
});
registry.registerPath({
  method: "post",
  path: "/me/devices",
  tags: deviceTags,
  security,
  summary: "Lưu FCM token của máy này để nhận push",
  description:
    "Gọi sau khi đăng nhập và mỗi khi Firebase cấp token mới (onNewToken). " +
    "Token đã thuộc tài khoản khác (đăng nhập tài khoản khác trên cùng máy) thì tự chuyển sang tài khoản này.",
  request: body(DeviceBody),
  responses: { 204: { description: "Đã lưu" }, ...errors({ ...authErrors, 400: "VALIDATION_ERROR" }) },
});

devicesRouter.delete("/:token", async (req, res) => {
  const { token } = DeviceTokenParams.parse(req.params);
  await notifications.removeDevice(currentUserId(res), token);
  res.status(204).end();
});
registry.registerPath({
  method: "delete",
  path: "/me/devices/{token}",
  tags: deviceTags,
  security,
  summary: "Xóa FCM token (gọi trước khi đăng xuất)",
  description: "Để máy này không còn nhận push của tài khoản vừa đăng xuất. Token không có cũng trả 204.",
  request: { params: DeviceTokenParams },
  responses: { 204: { description: "Đã xóa" }, ...errors(authErrors) },
});

// ── /notifications ──

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);
const tags = ["Thông báo"];

const NotificationTypeEnum = z
  .enum(["NEW_MATCH", "FRIEND_REQUEST", "FRIEND_ACCEPTED", "POST_COMMENT", "POST_REACTION"])
  .openapi("NotificationType", { description: "Tin nhắn mới chỉ push, không có trong danh sách này" });

const NotificationItem = z
  .object({
    id: z.uuid(),
    type: NotificationTypeEnum,
    data: z
      .record(z.string(), z.unknown())
      .nullable()
      .openapi({ description: "Id để mở đúng màn: matchId, friendshipId, postId, commentId...", example: { matchId: "8c1f…" } }),
    actor: UserCard.nullable().openapi({ description: "Người gây ra thông báo, null nếu đã xóa tài khoản" }),
    readAt: z.string().nullable(),
    createdAt: z.string(),
  })
  .openapi("NotificationItem");

const NotificationList = z
  .object({ items: z.array(NotificationItem), unreadCount: z.number(), hasMore: z.boolean() })
  .openapi("NotificationList");

const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

notificationsRouter.get("/", async (req, res) => {
  const { limit, offset } = ListQuery.parse(req.query);
  res.json(await notifications.listNotifications(currentUserId(res), limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/notifications",
  tags,
  security,
  summary: "Màn Thông báo: mới nhất trước, kèm số chưa đọc (cho chấm đỏ)",
  request: { query: ListQuery },
  responses: { 200: json(NotificationList), ...errors(authErrors) },
});

const ReadBody = z
  .object({ ids: z.array(z.uuid()).min(1).max(100).optional().openapi({ description: "Bỏ trống = đánh dấu tất cả" }) })
  .openapi("NotificationsReadBody");
const UnreadCount = z.object({ unreadCount: z.number() }).openapi("UnreadCount");

notificationsRouter.post("/read", async (req, res) => {
  const { ids } = ReadBody.parse(req.body ?? {});
  res.json(await notifications.markNotificationsRead(currentUserId(res), ids));
});
registry.registerPath({
  method: "post",
  path: "/notifications/read",
  tags,
  security,
  summary: "Đánh dấu đã đọc: tất cả (body rỗng) hoặc theo danh sách id",
  request: body(ReadBody),
  responses: { 200: json(UnreadCount), ...errors({ ...authErrors, 400: "VALIDATION_ERROR" }) },
});
