import { Router } from "express";
import multer from "multer";
import { uploadImage } from "../../lib/cloudinary.js";
import { HttpError } from "../../lib/http-error.js";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import {
  ChatImageResponse,
  ConversationIdParams,
  ConversationItem,
  ConversationList,
  CreateConversationBody,
  ListQuery,
  Message,
  MessagePage,
  MessagesQuery,
  ReadResult,
  SendMessageBody,
} from "./chat.schemas.js";
import * as chat from "./chat.service.js";

const tags = ["Chat"];
const security = [{ [bearerAuth.name]: [] }];
const authErrors = { 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN" };
const body = (schema: z.ZodType) => ({ body: { content: { "application/json": { schema } } } });

// ── /conversations ──

export const conversationsRouter = Router();
conversationsRouter.use(requireAuth);

conversationsRouter.get("/", async (req, res) => {
  const { limit, offset } = ListQuery.parse(req.query);
  res.json(await chat.listConversations(currentUserId(res), limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/conversations",
  tags,
  security,
  summary: "Danh sách chat, hội thoại có tin mới nhất lên đầu",
  description:
    "Mỗi dòng có thẻ người kia, tin cuối, số tin chưa đọc, trạng thái online và `canChat`. " +
    "Hội thoại với người có chặn (bất kỳ chiều) không hiện. Sau đó nghe socket `message:new` để cập nhật.",
  request: { query: ListQuery },
  responses: { 200: json(ConversationList), ...errors(authErrors) },
});

conversationsRouter.post("/", async (req, res) => {
  const { userId } = CreateConversationBody.parse(req.body);
  const { created, item } = await chat.getOrCreateConversation(currentUserId(res), userId);
  res.status(created ? 201 : 200).json(item);
});
registry.registerPath({
  method: "post",
  path: "/conversations",
  tags,
  security,
  summary: "Mở hội thoại với một người (lấy cái đã có hoặc tạo mới)",
  description:
    "Gọi khi bấm “Nhắn tin” từ danh sách match / bạn bè / hồ sơ. Trả 200 nếu đã có, 201 nếu vừa tạo. " +
    "Chỉ khi hai người đang match HOẶC là bạn bè, và không ai chặn ai; không thì 403 CHAT_NOT_ALLOWED.",
  request: body(CreateConversationBody),
  responses: {
    200: json(ConversationItem, "Hội thoại đã có"),
    201: json(ConversationItem, "Vừa tạo"),
    ...errors({ ...authErrors, 400: "VALIDATION_ERROR, CANNOT_CHAT_SELF", 403: "CHAT_NOT_ALLOWED", 404: "USER_NOT_FOUND" }),
  },
});

conversationsRouter.get("/:conversationId/messages", async (req, res) => {
  const { conversationId } = ConversationIdParams.parse(req.params);
  const { before, limit } = MessagesQuery.parse(req.query);
  res.json(await chat.listMessages(currentUserId(res), conversationId, before, limit));
});
registry.registerPath({
  method: "get",
  path: "/conversations/{conversationId}/messages",
  tags,
  security,
  summary: "Lịch sử tin nhắn, mới nhất trước, phân trang bằng con trỏ",
  description:
    "Lần đầu gọi không có `before` để lấy 30 tin mới nhất. Kéo lên trên thì gọi lại với `before = nextCursor`. " +
    "Vẫn đọc được lịch sử sau khi hủy match (nhưng không gửi thêm được).",
  request: { params: ConversationIdParams, query: MessagesQuery },
  responses: { 200: json(MessagePage), ...errors({ ...authErrors, 400: "VALIDATION_ERROR, INVALID_CURSOR", 404: "CONVERSATION_NOT_FOUND" }) },
});

conversationsRouter.post("/:conversationId/messages", async (req, res) => {
  const { conversationId } = ConversationIdParams.parse(req.params);
  const input = SendMessageBody.parse(req.body);
  res.status(201).json(await chat.sendMessage(currentUserId(res), conversationId, input));
});
registry.registerPath({
  method: "post",
  path: "/conversations/{conversationId}/messages",
  tags,
  security,
  summary: "Gửi tin nhắn (chữ / emoji / ảnh)",
  description:
    "Emoji là chữ thường, gửi `type: TEXT`. Ảnh: tải lên trước bằng POST /chat/images rồi gửi `type: IMAGE` kèm `mediaUrl`. " +
    "Server lưu tin rồi phát socket `message:new` cho cả hai người (kể cả máy khác của người gửi); " +
    "người nhận không online thì nhận push. Quyền chat được kiểm tra mỗi lần gửi: bị chặn hoặc hủy match giữa chừng thì 403.",
  request: { params: ConversationIdParams, ...body(SendMessageBody) },
  responses: {
    201: json(Message, "Đã gửi"),
    ...errors({ ...authErrors, 400: "VALIDATION_ERROR", 403: "CHAT_NOT_ALLOWED", 404: "CONVERSATION_NOT_FOUND" }),
  },
});

conversationsRouter.post("/:conversationId/read", async (req, res) => {
  const { conversationId } = ConversationIdParams.parse(req.params);
  res.json(await chat.markRead(currentUserId(res), conversationId));
});
registry.registerPath({
  method: "post",
  path: "/conversations/{conversationId}/read",
  tags,
  security,
  summary: "Đánh dấu đã xem (seen) mọi tin của người kia",
  description:
    "Gọi khi mở màn chat và mỗi khi nhận `message:new` trong lúc đang mở. " +
    "Người kia nhận socket `message:read` để đổi trạng thái tin của họ thành “Đã xem”.",
  request: { params: ConversationIdParams },
  responses: { 200: json(ReadResult), ...errors({ ...authErrors, 404: "CONVERSATION_NOT_FOUND" }) },
});

// ── /chat ──

export const chatRouter = Router();
chatRouter.use(requireAuth);

const MAX_IMAGE_MB = 5;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    /^image\/(jpeg|png|webp|heic|heif|gif)$/.test(file.mimetype)
      ? cb(null, true)
      : cb(new HttpError(400, "INVALID_FILE_TYPE", "Chỉ nhận ảnh JPEG, PNG, WEBP, GIF hoặc HEIC")),
});

chatRouter.post("/images", upload.single("image"), async (req, res) => {
  if (!req.file) throw new HttpError(400, "FILE_REQUIRED", "Thiếu file ảnh (field \"image\")");
  const uploaded = await uploadImage(req.file.buffer, "cupid/chat");
  res.status(201).json({ url: uploaded.secure_url, width: uploaded.width, height: uploaded.height });
});
registry.registerPath({
  method: "post",
  path: "/chat/images",
  tags,
  security,
  summary: `Tải ảnh để gửi trong chat (≤ ${MAX_IMAGE_MB} MB)`,
  description: "multipart/form-data, field tên `image`. Lấy `url` trả về gửi làm `mediaUrl` của tin IMAGE.",
  request: {
    body: {
      content: {
        "multipart/form-data": { schema: z.object({ image: z.string().openapi({ type: "string", format: "binary" }) }) },
      },
    },
  },
  responses: {
    201: json(ChatImageResponse, "Đã tải lên"),
    ...errors({ ...authErrors, 400: "FILE_REQUIRED, FILE_TOO_LARGE, INVALID_FILE_TYPE", 503: "UPLOAD_NOT_CONFIGURED" }),
  },
});
