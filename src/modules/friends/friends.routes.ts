import { Router } from "express";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import { UserCard } from "../users/user-card.js";
import * as friends from "./friends.service.js";

export const friendsRouter = Router();
friendsRouter.use(requireAuth);

const tags = ["Kết bạn"];
const security = [{ [bearerAuth.name]: [] }];
const authErrors = { 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN" };
const noContent = { description: "Thành công, không có nội dung" };
const body = (schema: z.ZodType) => ({ body: { content: { "application/json": { schema } } } });

export const FriendStatusEnum = z.enum(["NONE", "OUTGOING", "INCOMING", "FRIENDS"]).openapi("FriendStatus", {
  description: "NONE = chưa có gì, OUTGOING = tôi đã gửi lời mời, INCOMING = họ đã gửi cho tôi, FRIENDS = đã là bạn",
});

const UserIdBody = z.object({ userId: z.uuid() }).openapi("FriendRequestBody");
const UserIdParams = z.object({ userId: z.uuid() });
const RequestIdParams = z.object({ requestId: z.uuid() });
const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

const FriendshipItem = z
  .object({
    id: z.uuid().openapi({ description: "friendshipId" }),
    status: z.enum(["PENDING", "ACCEPTED"]),
    requesterId: z.uuid().openapi({ description: "Ai gửi lời mời" }),
    user: UserCard.nullable().openapi({ description: "Người kia" }),
    createdAt: z.string(),
    acceptedAt: z.string().nullable(),
  })
  .openapi("FriendshipItem");

const RequestItem = z
  .object({ id: z.uuid(), requesterId: z.uuid(), user: UserCard, createdAt: z.string() })
  .openapi("FriendRequestItem");
const RequestList = z.object({ items: z.array(RequestItem), hasMore: z.boolean() }).openapi("FriendRequestList");

const FriendItem = z
  .object({ friendshipId: z.uuid(), user: UserCard, since: z.string().openapi({ description: "Ngày thành bạn" }) })
  .openapi("FriendItem");
const FriendList = z.object({ items: z.array(FriendItem), hasMore: z.boolean() }).openapi("FriendList");

// ── Lời mời ──

friendsRouter.post("/requests", async (req, res) => {
  const { userId } = UserIdBody.parse(req.body);
  const { created, item } = await friends.sendRequest(currentUserId(res), userId);
  res.status(created ? 201 : 200).json(item);
});
registry.registerPath({
  method: "post",
  path: "/friends/requests",
  tags,
  security,
  summary: "Gửi lời mời kết bạn",
  description:
    "Trả 201 với status PENDING. Nếu người kia đã gửi lời mời cho tôi trước thì tự chấp nhận: trả 200 với status ACCEPTED. " +
    "Người nhận có thông báo + push FRIEND_REQUEST (hoặc FRIEND_ACCEPTED).",
  request: body(UserIdBody),
  responses: {
    201: json(FriendshipItem, "Đã gửi lời mời"),
    200: json(FriendshipItem, "Hai người đã thành bạn (họ mời trước)"),
    ...errors({
      ...authErrors,
      400: "VALIDATION_ERROR, CANNOT_FRIEND_SELF",
      404: "USER_NOT_FOUND (không tồn tại hoặc có chặn)",
      409: "ALREADY_FRIENDS, REQUEST_ALREADY_SENT",
    }),
  },
});

const RequestsQuery = ListQuery.extend({
  direction: z.enum(["incoming", "outgoing"]).default("incoming").openapi({ description: "incoming = người khác mời tôi, outgoing = tôi đã mời" }),
});
friendsRouter.get("/requests", async (req, res) => {
  const { direction, limit, offset } = RequestsQuery.parse(req.query);
  res.json(await friends.listRequests(currentUserId(res), direction, limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/friends/requests",
  tags,
  security,
  summary: "Lời mời đang chờ: đến (incoming) hoặc đi (outgoing)",
  request: { query: RequestsQuery },
  responses: { 200: json(RequestList), ...errors(authErrors) },
});

friendsRouter.post("/requests/:requestId/accept", async (req, res) => {
  const { requestId } = RequestIdParams.parse(req.params);
  res.json(await friends.acceptRequest(currentUserId(res), requestId));
});
registry.registerPath({
  method: "post",
  path: "/friends/requests/{requestId}/accept",
  tags,
  security,
  summary: "Chấp nhận lời mời người khác gửi cho tôi",
  description: "Sau đó hai người chat được với nhau (luật: match HOẶC bạn bè). Người gửi nhận FRIEND_ACCEPTED.",
  request: { params: RequestIdParams },
  responses: { 200: json(FriendshipItem), ...errors({ ...authErrors, 404: "REQUEST_NOT_FOUND" }) },
});

friendsRouter.delete("/requests/:requestId", async (req, res) => {
  const { requestId } = RequestIdParams.parse(req.params);
  await friends.deleteRequest(currentUserId(res), requestId);
  res.status(204).end();
});
registry.registerPath({
  method: "delete",
  path: "/friends/requests/{requestId}",
  tags,
  security,
  summary: "Từ chối (nếu tôi là người nhận) hoặc hủy (nếu tôi là người gửi) lời mời",
  request: { params: RequestIdParams },
  responses: { 204: noContent, ...errors({ ...authErrors, 404: "REQUEST_NOT_FOUND" }) },
});

// ── Bạn bè ──

friendsRouter.get("/", async (req, res) => {
  const { limit, offset } = ListQuery.parse(req.query);
  res.json(await friends.listFriends(currentUserId(res), limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/friends",
  tags,
  security,
  summary: "Danh sách bạn bè, mới kết bạn trước",
  request: { query: ListQuery },
  responses: { 200: json(FriendList), ...errors(authErrors) },
});

friendsRouter.delete("/:userId", async (req, res) => {
  const { userId } = UserIdParams.parse(req.params);
  await friends.removeFriend(currentUserId(res), userId);
  res.status(204).end();
});
registry.registerPath({
  method: "delete",
  path: "/friends/{userId}",
  tags,
  security,
  summary: "Xóa bạn",
  description: "Sau đó không chat được nữa, trừ khi hai người đang match. Lịch sử chat vẫn còn.",
  request: { params: UserIdParams },
  responses: { 204: noContent, ...errors({ ...authErrors, 404: "FRIEND_NOT_FOUND" }) },
});
