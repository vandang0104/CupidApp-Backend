import { Router } from "express";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAdmin, requireAuth } from "../../middlewares/auth.js";
import {
  AdminCommentList,
  AdminMatchList,
  AdminMe,
  AdminPostList,
  AdminStats,
  AdminUserDetail,
  AdminUserList,
  CommentIdParams,
  LockBody,
  MatchIdParams,
  PageQuery,
  PostIdParams,
  PostsQuery,
  StatsQuery,
  UserIdParams,
  UsersQuery,
} from "./admin.schemas.js";
import * as admin from "./admin.service.js";

// API cho web admin (https://<tên miền>/admin). Đăng nhập bằng POST /auth/login như app, rồi GET /admin/me:
// 200 là admin, 403 FORBIDDEN là tài khoản thường.
export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

const tags = ["Admin"];
const security = [{ [bearerAuth.name]: [] }];
const baseErrors = { 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN", 403: "FORBIDDEN (không phải admin), ACCOUNT_LOCKED" };
const noContent = { description: "Thành công, không có nội dung" };
const body = (schema: z.ZodType) => ({ body: { content: { "application/json": { schema } } } });

adminRouter.get("/me", async (_req, res) => {
  res.json(await admin.getAdminMe(currentUserId(res)));
});
registry.registerPath({
  method: "get",
  path: "/admin/me",
  tags,
  security,
  summary: "Kiểm tra tài khoản đang đăng nhập có quyền quản trị",
  description: "Web admin gọi ngay sau POST /auth/login: 200 thì vào trang, 403 FORBIDDEN thì báo \"Không có quyền quản trị\".",
  responses: { 200: json(AdminMe), ...errors(baseErrors) },
});

adminRouter.get("/stats", async (req, res) => {
  const { days } = StatsQuery.parse(req.query);
  res.json(await admin.getStats(days));
});
registry.registerPath({
  method: "get",
  path: "/admin/stats",
  tags,
  security,
  summary: "Màn Tổng quan: số liệu tổng và số người đăng ký mới theo ngày",
  request: { query: StatsQuery },
  responses: { 200: json(AdminStats), ...errors({ ...baseErrors, 400: "VALIDATION_ERROR" }) },
});

// ── Người dùng ──

adminRouter.get("/users", async (req, res) => {
  const { q, status, limit, offset } = UsersQuery.parse(req.query);
  res.json(await admin.listUsers(q, status, limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/admin/users",
  tags,
  security,
  summary: "Danh sách người dùng (tìm kiếm không dấu, lọc trạng thái, phân trang), mới đăng ký trước",
  request: { query: UsersQuery },
  responses: { 200: json(AdminUserList), ...errors({ ...baseErrors, 400: "VALIDATION_ERROR" }) },
});

adminRouter.get("/users/:userId", async (req, res) => {
  const { userId } = UserIdParams.parse(req.params);
  res.json(await admin.getUserDetail(userId));
});
registry.registerPath({
  method: "get",
  path: "/admin/users/{userId}",
  tags,
  security,
  summary: "Chi tiết một người dùng: hồ sơ, ảnh, số match / bạn / bài viết, trạng thái khóa",
  request: { params: UserIdParams },
  responses: { 200: json(AdminUserDetail), ...errors({ ...baseErrors, 404: "USER_NOT_FOUND" }) },
});

adminRouter.post("/users/:userId/lock", async (req, res) => {
  const { userId } = UserIdParams.parse(req.params);
  const { reason } = LockBody.parse(req.body ?? {});
  res.json(await admin.lockUser(currentUserId(res), userId, reason));
});
registry.registerPath({
  method: "post",
  path: "/admin/users/{userId}/lock",
  tags,
  security,
  summary: "Khóa tài khoản",
  description:
    "Thu hồi mọi phiên đăng nhập và ngắt socket ngay. Sau đó người này nhận 403 ACCOUNT_LOCKED (details.reason) ở " +
    "đăng nhập, refresh, mọi API cần đăng nhập và khi kết nối socket; họ biến khỏi Khám phá, tìm kiếm, bảng tin của " +
    "người khác. Không khóa được admin (kể cả chính mình). Khóa lại người đã khóa thì chỉ cập nhật lý do.",
  request: { params: UserIdParams, ...body(LockBody) },
  responses: {
    200: json(AdminUserDetail, "Đã khóa"),
    ...errors({ ...baseErrors, 400: "VALIDATION_ERROR, CANNOT_LOCK_ADMIN", 404: "USER_NOT_FOUND" }),
  },
});

adminRouter.post("/users/:userId/unlock", async (req, res) => {
  const { userId } = UserIdParams.parse(req.params);
  res.json(await admin.unlockUser(userId));
});
registry.registerPath({
  method: "post",
  path: "/admin/users/{userId}/unlock",
  tags,
  security,
  summary: "Mở khóa tài khoản (người dùng đăng nhập lại bình thường)",
  request: { params: UserIdParams },
  responses: { 200: json(AdminUserDetail, "Đã mở khóa"), ...errors({ ...baseErrors, 404: "USER_NOT_FOUND" }) },
});

// ── Bài viết, bình luận ──

adminRouter.get("/posts", async (req, res) => {
  const { authorId, limit, offset } = PostsQuery.parse(req.query);
  res.json(await admin.listPosts(authorId, limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/admin/posts",
  tags,
  security,
  summary: "Danh sách bài viết mới nhất, lọc theo tác giả",
  request: { query: PostsQuery },
  responses: { 200: json(AdminPostList), ...errors({ ...baseErrors, 400: "VALIDATION_ERROR" }) },
});

adminRouter.get("/posts/:postId/comments", async (req, res) => {
  const { postId } = PostIdParams.parse(req.params);
  const { limit, offset } = PageQuery.parse(req.query);
  res.json(await admin.listPostComments(postId, limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/admin/posts/{postId}/comments",
  tags,
  security,
  summary: "Bình luận của một bài, cũ nhất trước",
  request: { params: PostIdParams, query: PageQuery },
  responses: { 200: json(AdminCommentList), ...errors({ ...baseErrors, 404: "POST_NOT_FOUND" }) },
});

adminRouter.delete("/posts/:postId", async (req, res) => {
  const { postId } = PostIdParams.parse(req.params);
  await admin.deletePost(postId);
  res.status(204).end();
});
registry.registerPath({
  method: "delete",
  path: "/admin/posts/{postId}",
  tags,
  security,
  summary: "Xóa bài viết của bất kỳ ai (xóa luôn ảnh trên Cloudinary, bình luận, cảm xúc)",
  request: { params: PostIdParams },
  responses: { 204: noContent, ...errors({ ...baseErrors, 404: "POST_NOT_FOUND" }) },
});

adminRouter.delete("/comments/:commentId", async (req, res) => {
  const { commentId } = CommentIdParams.parse(req.params);
  await admin.deleteComment(commentId);
  res.status(204).end();
});
registry.registerPath({
  method: "delete",
  path: "/admin/comments/{commentId}",
  tags,
  security,
  summary: "Xóa bình luận",
  request: { params: CommentIdParams },
  responses: { 204: noContent, ...errors({ ...baseErrors, 404: "COMMENT_NOT_FOUND" }) },
});

// ── Match ──

adminRouter.get("/matches", async (req, res) => {
  const { limit, offset } = PageQuery.parse(req.query);
  res.json(await admin.listMatches(limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/admin/matches",
  tags,
  security,
  summary: "Danh sách match còn hiệu lực, mới nhất trước",
  request: { query: PageQuery },
  responses: { 200: json(AdminMatchList), ...errors({ ...baseErrors, 400: "VALIDATION_ERROR" }) },
});

adminRouter.delete("/matches/:matchId", async (req, res) => {
  const { matchId } = MatchIdParams.parse(req.params);
  await admin.cancelMatch(matchId);
  res.status(204).end();
});
registry.registerPath({
  method: "delete",
  path: "/admin/matches/{matchId}",
  tags,
  security,
  summary: "Hủy match (hai người không còn thấy match; không chat được nữa nếu không phải bạn bè)",
  request: { params: MatchIdParams },
  responses: { 204: noContent, ...errors({ ...baseErrors, 404: "MATCH_NOT_FOUND" }) },
});
