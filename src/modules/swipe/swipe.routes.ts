import { Router } from "express";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import { UserCard } from "../users/user-card.js";
import * as swipes from "./swipe.service.js";

export const swipeRouter = Router();
swipeRouter.use(requireAuth);

const tags = ["Vuốt & Match"];
const security = [{ [bearerAuth.name]: [] }];
const authErrors = { 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN" };

// SUPER_LIKE có trong DB nhưng là P2, chưa mở ở API.
const SwipeActionEnum = z.enum(["LIKE", "PASS"]).openapi("SwipeAction", {
  description: "LIKE = Thích (nút trái tim), PASS = Bỏ qua (nút X)",
});

const SwipeBody = z
  .object({ targetId: z.uuid().openapi({ description: "id của thẻ ở GET /discover" }), action: SwipeActionEnum })
  .openapi("SwipeBody");

export const MatchSummary = z
  .object({ id: z.uuid(), createdAt: z.string().openapi({ example: "2026-11-12T08:30:00.000Z" }), user: UserCard })
  .openapi("MatchSummary");

const SwipeResponse = z
  .object({
    matched: z.boolean().openapi({ description: "true: hai người đã thích nhau, hiện dialog “It’s a match!”" }),
    match: MatchSummary.nullable().openapi({ description: "Chỉ có khi matched = true" }),
  })
  .openapi("SwipeResponse");

swipeRouter.post("/", async (req, res) => {
  const { targetId, action } = SwipeBody.parse(req.body);
  res.status(201).json(await swipes.swipe(currentUserId(res), targetId, action));
});
registry.registerPath({
  method: "post",
  path: "/swipes",
  tags,
  security,
  summary: "Thích / Bỏ qua một người ở màn Khám phá",
  description:
    "Người đã vuốt sẽ không hiện lại ở GET /discover. Thích mà người kia đã thích mình thì thành match: " +
    "trả `matched: true` kèm thông tin match, và cả hai nhận thông báo NEW_MATCH. " +
    "Thích mà người kia chưa vuốt mình thì họ nhận push `NEW_LIKE` và thấy mình ở GET /likes/received.",
  request: { body: { content: { "application/json": { schema: SwipeBody } } } },
  responses: {
    201: json(SwipeResponse, "Đã lưu lượt vuốt"),
    ...errors({
      ...authErrors,
      400: "VALIDATION_ERROR, CANNOT_SWIPE_SELF",
      404: "USER_NOT_FOUND (không tồn tại, chưa xong hồ sơ, hoặc có chặn)",
      409: "ALREADY_SWIPED, PROFILE_INCOMPLETE",
    }),
  },
});

const HistoryQuery = z.object({
  action: SwipeActionEnum.optional().openapi({ description: "Bỏ trống để lấy cả hai" }),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
const HistoryResponse = z
  .object({
    items: z.array(z.object({ action: SwipeActionEnum, createdAt: z.string(), user: UserCard })),
    hasMore: z.boolean(),
  })
  .openapi("SwipeHistory");

swipeRouter.get("/history", async (req, res) => {
  const { action, limit, offset } = HistoryQuery.parse(req.query);
  res.json(await swipes.history(currentUserId(res), action, limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/swipes/history",
  tags,
  security,
  summary: "Lịch sử vuốt của tôi, mới nhất trước",
  request: { query: HistoryQuery },
  responses: { 200: json(HistoryResponse), ...errors(authErrors) },
});

// ── Ai đã thích bạn: /likes ──

export const likesRouter = Router();
likesRouter.use(requireAuth);

const ReceivedLikesQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
const ReceivedLikesResponse = z
  .object({
    items: z.array(
      z.object({
        likedAt: z.string().openapi({ example: "2026-12-11T08:30:00.000Z", description: "Lúc người đó bấm Thích mình" }),
        user: UserCard,
      }),
    ),
    hasMore: z.boolean().openapi({ description: "true: gọi tiếp với offset += limit" }),
    total: z.number().int().openapi({ example: 3, description: "Tổng số người đang chờ mình trả lời (badge)" }),
  })
  .openapi("ReceivedLikes");

likesRouter.get("/received", async (req, res) => {
  const { limit, offset } = ReceivedLikesQuery.parse(req.query);
  res.json(await swipes.receivedLikes(currentUserId(res), limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/likes/received",
  tags,
  security,
  summary: "Ai đã thích bạn: người đã Thích mình mà mình chưa vuốt, mới nhất trước",
  description:
    "Chấp nhận = `POST /swipes { targetId: user.id, action: \"LIKE\" }` (ra `matched: true`); " +
    "Bỏ qua = `POST /swipes { targetId: user.id, action: \"PASS\" }`. Sau khi vuốt, người đó biến khỏi danh sách. " +
    "Không gồm người có chặn (2 chiều), bị khóa, chưa xong hồ sơ.",
  request: { query: ReceivedLikesQuery },
  responses: {
    200: json(ReceivedLikesResponse),
    ...errors({ ...authErrors, 400: "VALIDATION_ERROR (limit 1–50)", 409: "PROFILE_INCOMPLETE" }),
  },
});
