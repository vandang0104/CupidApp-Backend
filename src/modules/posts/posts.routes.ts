import { Router } from "express";
import multer from "multer";
import { HttpError } from "../../lib/http-error.js";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import {
  CommentBody,
  CommentIdParams,
  CommentItem,
  CommentList,
  CommentListQuery,
  CreatePostFields,
  CreatePostMultipart,
  MAX_POST_IMAGES,
  PostCursorQuery,
  PostIdParams,
  PostItem,
  PostPage,
  ReactionBody,
  ReactionSummary,
} from "./posts.schemas.js";
import * as posts from "./posts.service.js";

const tags = ["Bài viết"];
const security = [{ [bearerAuth.name]: [] }];
const authErrors = { 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN" };
const noContent = { description: "Thành công, không có nội dung" };
const body = (schema: z.ZodType) => ({ body: { content: { "application/json": { schema } } } });

const MAX_IMAGE_MB = 5;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_MB * 1024 * 1024, files: MAX_POST_IMAGES },
  fileFilter: (_req, file, cb) =>
    /^image\/(jpeg|png|webp|heic|heif|gif)$/.test(file.mimetype)
      ? cb(null, true)
      : cb(new HttpError(400, "INVALID_FILE_TYPE", "Chỉ nhận ảnh JPEG, PNG, WEBP, GIF hoặc HEIC")),
});

// ── /posts ──

export const postsRouter = Router();
postsRouter.use(requireAuth);

postsRouter.post("/", upload.array("images", MAX_POST_IMAGES), async (req, res) => {
  const { content } = CreatePostFields.parse(req.body ?? {});
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  res.status(201).json(await posts.createPost(currentUserId(res), content, files));
});
registry.registerPath({
  method: "post",
  path: "/posts",
  tags,
  security,
  summary: `Đăng bài: chữ và/hoặc tối đa ${MAX_POST_IMAGES} ảnh`,
  description: "multipart/form-data: field `content` (chữ) và field `images` lặp cho từng ảnh (≤ 5 MB/ảnh). Phải có chữ hoặc ít nhất 1 ảnh.",
  request: { body: { content: { "multipart/form-data": { schema: CreatePostMultipart } } } },
  responses: {
    201: json(PostItem, "Đã đăng"),
    ...errors({ ...authErrors, 400: "EMPTY_POST, TOO_MANY_FILES, FILE_TOO_LARGE, INVALID_FILE_TYPE, VALIDATION_ERROR", 503: "UPLOAD_NOT_CONFIGURED" }),
  },
});

postsRouter.get("/:postId", async (req, res) => {
  const { postId } = PostIdParams.parse(req.params);
  res.json(await posts.getPost(currentUserId(res), postId));
});
registry.registerPath({
  method: "get",
  path: "/posts/{postId}",
  tags,
  security,
  summary: "Một bài viết (mở từ thông báo POST_COMMENT / POST_REACTION)",
  request: { params: PostIdParams },
  responses: { 200: json(PostItem), ...errors({ ...authErrors, 404: "POST_NOT_FOUND (không tồn tại hoặc có chặn với tác giả)" }) },
});

postsRouter.delete("/:postId", async (req, res) => {
  const { postId } = PostIdParams.parse(req.params);
  await posts.deletePost(currentUserId(res), postId);
  res.status(204).end();
});
registry.registerPath({
  method: "delete",
  path: "/posts/{postId}",
  tags,
  security,
  summary: "Xóa bài viết của tôi (xóa luôn ảnh, bình luận, cảm xúc)",
  request: { params: PostIdParams },
  responses: { 204: noContent, ...errors({ ...authErrors, 403: "FORBIDDEN (không phải tác giả)", 404: "POST_NOT_FOUND" }) },
});

// Bình luận

postsRouter.get("/:postId/comments", async (req, res) => {
  const { postId } = PostIdParams.parse(req.params);
  const { limit, offset } = CommentListQuery.parse(req.query);
  res.json(await posts.listComments(currentUserId(res), postId, limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/posts/{postId}/comments",
  tags,
  security,
  summary: "Bình luận của một bài, cũ nhất trước",
  request: { params: PostIdParams, query: CommentListQuery },
  responses: { 200: json(CommentList), ...errors({ ...authErrors, 404: "POST_NOT_FOUND" }) },
});

postsRouter.post("/:postId/comments", async (req, res) => {
  const { postId } = PostIdParams.parse(req.params);
  const { content } = CommentBody.parse(req.body);
  res.status(201).json(await posts.addComment(currentUserId(res), postId, content));
});
registry.registerPath({
  method: "post",
  path: "/posts/{postId}/comments",
  tags,
  security,
  summary: "Bình luận",
  description: "Tác giả bài nhận thông báo + push POST_COMMENT (không báo khi tự bình luận bài mình).",
  request: { params: PostIdParams, ...body(CommentBody) },
  responses: { 201: json(CommentItem, "Đã bình luận"), ...errors({ ...authErrors, 400: "VALIDATION_ERROR", 404: "POST_NOT_FOUND" }) },
});

// Cảm xúc

postsRouter.put("/:postId/reaction", async (req, res) => {
  const { postId } = PostIdParams.parse(req.params);
  const { type } = ReactionBody.parse(req.body);
  res.json(await posts.setReaction(currentUserId(res), postId, type));
});
registry.registerPath({
  method: "put",
  path: "/posts/{postId}/reaction",
  tags,
  security,
  summary: "Thả hoặc đổi cảm xúc (mỗi người 1 cảm xúc / bài)",
  description: "Gọi lại với type khác để đổi. Tác giả nhận thông báo POST_REACTION ở lần thả đầu.",
  request: { params: PostIdParams, ...body(ReactionBody) },
  responses: { 200: json(ReactionSummary), ...errors({ ...authErrors, 400: "VALIDATION_ERROR", 404: "POST_NOT_FOUND" }) },
});

postsRouter.delete("/:postId/reaction", async (req, res) => {
  const { postId } = PostIdParams.parse(req.params);
  res.json(await posts.removeReaction(currentUserId(res), postId));
});
registry.registerPath({
  method: "delete",
  path: "/posts/{postId}/reaction",
  tags,
  security,
  summary: "Bỏ cảm xúc",
  request: { params: PostIdParams },
  responses: { 200: json(ReactionSummary), ...errors({ ...authErrors, 404: "POST_NOT_FOUND" }) },
});

// ── /feed ──

export const feedRouter = Router();
feedRouter.use(requireAuth);

feedRouter.get("/", async (req, res) => {
  const { before, limit } = PostCursorQuery.parse(req.query);
  res.json(await posts.listFeed(currentUserId(res), before, limit));
});
registry.registerPath({
  method: "get",
  path: "/feed",
  tags,
  security,
  summary: "Bảng tin: bài của tôi, bạn bè và người đang match; mới nhất trước",
  description: "Phân trang con trỏ: lần đầu không `before`, trang sau gửi `before = nextCursor`.",
  request: { query: PostCursorQuery },
  responses: { 200: json(PostPage), ...errors({ ...authErrors, 400: "INVALID_CURSOR" }) },
});

// ── /comments ──

export const commentsRouter = Router();
commentsRouter.use(requireAuth);

commentsRouter.delete("/:commentId", async (req, res) => {
  const { commentId } = CommentIdParams.parse(req.params);
  await posts.deleteComment(currentUserId(res), commentId);
  res.status(204).end();
});
registry.registerPath({
  method: "delete",
  path: "/comments/{commentId}",
  tags,
  security,
  summary: "Xóa bình luận (tác giả bình luận hoặc chủ bài viết)",
  request: { params: CommentIdParams },
  responses: { 204: noContent, ...errors({ ...authErrors, 403: "FORBIDDEN", 404: "COMMENT_NOT_FOUND" }) },
});
