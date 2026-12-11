import { Router } from "express";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import { UserCard } from "../users/user-card.js";
import * as matches from "./match.service.js";

const security = [{ [bearerAuth.name]: [] }];
const authErrors = { 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN" };
const noContent = { description: "Thành công, không có nội dung" };

// ── Match ──

export const matchRouter = Router();
matchRouter.use(requireAuth);
const matchTags = ["Vuốt & Match"];

const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
const MatchItem = z
  .object({
    id: z.uuid(),
    createdAt: z.string().openapi({ example: "2026-11-12T08:30:00.000Z" }),
    user: UserCard,
    conversationId: z.uuid().nullable().openapi({ description: "null nếu hai người chưa nhắn tin" }),
  })
  .openapi("MatchItem");
const MatchList = z.object({ items: z.array(MatchItem), hasMore: z.boolean() }).openapi("MatchList");
const MatchIdParams = z.object({ matchId: z.uuid() });

matchRouter.get("/", async (req, res) => {
  const { limit, offset } = ListQuery.parse(req.query);
  res.json(await matches.listMatches(currentUserId(res), limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/matches",
  tags: matchTags,
  security,
  summary: "Danh sách match còn hiệu lực, mới nhất trước",
  request: { query: ListQuery },
  responses: { 200: json(MatchList), ...errors(authErrors) },
});

matchRouter.delete("/:matchId", async (req, res) => {
  const { matchId } = MatchIdParams.parse(req.params);
  await matches.unmatch(currentUserId(res), matchId);
  res.status(204).end();
});
registry.registerPath({
  method: "delete",
  path: "/matches/{matchId}",
  tags: matchTags,
  security,
  summary: "Hủy match (unmatch)",
  description:
    "Hai người biến khỏi danh sách match của nhau. Lượt vuốt giữa hai người bị xóa (cũng mất khỏi /swipes/history), " +
    "nên họ **lại hiện ở Khám phá của nhau** (nếu qua bộ lọc) như chưa từng vuốt; thích nhau lại thì match lại " +
    "(cùng matchId cũ, cùng hội thoại cũ). Hội thoại và tin nhắn giữ nguyên.",
  request: { params: MatchIdParams },
  responses: { 204: noContent, ...errors({ ...authErrors, 404: "MATCH_NOT_FOUND" }) },
});

// ── Chặn ──

export const blockRouter = Router();
blockRouter.use(requireAuth);
const blockTags = ["Chặn"];

const BlockBody = z.object({ userId: z.uuid() }).openapi("BlockBody");
const UserIdParams = z.object({ userId: z.uuid() });
const BlockList = z
  .object({ items: z.array(z.object({ createdAt: z.string(), user: UserCard })) })
  .openapi("BlockList");

blockRouter.post("/", async (req, res) => {
  const { userId } = BlockBody.parse(req.body);
  await matches.block(currentUserId(res), userId);
  res.status(204).end();
});
registry.registerPath({
  method: "post",
  path: "/blocks",
  tags: blockTags,
  security,
  summary: "Chặn một người",
  description:
    "Tự hủy match, xóa quan hệ bạn bè (kể cả lời mời đang chờ) và xóa lượt vuốt giữa hai người (mất khỏi " +
    "/swipes/history). Trong lúc chặn, hai bên không thấy nhau ở Khám phá, không xem được hồ sơ, không vuốt và " +
    "không nhắn tin được. Chặn lại người đã chặn thì vẫn trả 204.",
  request: { body: { content: { "application/json": { schema: BlockBody } } } },
  responses: { 204: noContent, ...errors({ ...authErrors, 400: "VALIDATION_ERROR, CANNOT_BLOCK_SELF", 404: "USER_NOT_FOUND" }) },
});

blockRouter.delete("/:userId", async (req, res) => {
  const { userId } = UserIdParams.parse(req.params);
  await matches.unblock(currentUserId(res), userId);
  res.status(204).end();
});
registry.registerPath({
  method: "delete",
  path: "/blocks/{userId}",
  tags: blockTags,
  security,
  summary: "Bỏ chặn",
  description:
    "Bỏ chặn xong hai người là **người lạ hoàn toàn**: lại hiện ở Khám phá của nhau (nếu qua bộ lọc), " +
    "mySwipe = null, vuốt / kết bạn lại được. Match và bạn bè đã mất khi chặn **không** tự quay lại; " +
    "thích nhau lại thì match lại (cùng matchId cũ, cùng hội thoại cũ).",
  request: { params: UserIdParams },
  responses: { 204: noContent, ...errors({ ...authErrors, 404: "BLOCK_NOT_FOUND" }) },
});

blockRouter.get("/", async (_req, res) => {
  res.json(await matches.listBlocks(currentUserId(res)));
});
registry.registerPath({
  method: "get",
  path: "/blocks",
  tags: blockTags,
  security,
  summary: "Danh sách người tôi đã chặn",
  responses: { 200: json(BlockList), ...errors(authErrors) },
});
