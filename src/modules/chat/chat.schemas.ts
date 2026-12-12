import { z } from "../../lib/zod.js";
import { UserCard } from "../users/user-card.js";

export const MAX_MESSAGE_LENGTH = 2000;
export const MESSAGES_PAGE_MAX = 50;
const CLOUDINARY_PREFIX = "https://res.cloudinary.com/";

// AUDIO, FILE, STICKER có trong DB nhưng là P2, chưa mở ở API gửi.
export const SendableMessageType = z.enum(["TEXT", "IMAGE"]).openapi("SendableMessageType", {
  description: "TEXT = chữ (gồm cả emoji), IMAGE = ảnh đã tải lên qua POST /chat/images",
});
const MessageTypeEnum = z.enum(["TEXT", "IMAGE", "AUDIO", "FILE", "STICKER"]).openapi("MessageType");

export const Message = z
  .object({
    id: z.uuid(),
    conversationId: z.uuid(),
    senderId: z.uuid(),
    type: MessageTypeEnum,
    content: z.string().nullable().openapi({ example: "Chào bạn 👋" }),
    mediaUrl: z.string().nullable().openapi({ description: "URL ảnh (type = IMAGE)" }),
    createdAt: z.string().openapi({ example: "2026-11-16T09:12:00.000Z" }),
    readAt: z.string().nullable().openapi({ description: "Khác null = người nhận đã xem" }),
  })
  .openapi("Message");
export type Message = z.infer<typeof Message>;

export const SendMessageBody = z
  .object({
    type: SendableMessageType.default("TEXT"),
    content: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH).optional().openapi({ example: "Chào bạn 👋" }),
    // Chỉ nhận ảnh trên Cloudinary (nơi POST /chat/images lưu ảnh), không cho gửi link tùy ý
    // (http thường, ảnh theo dõi IP người xem...).
    mediaUrl: z
      .url()
      .max(500)
      .startsWith(CLOUDINARY_PREFIX, { message: "Ảnh phải tải lên bằng POST /chat/images" })
      .optional()
      .openapi({ description: "Bắt buộc khi type = IMAGE; URL lấy từ POST /chat/images (https://res.cloudinary.com/...)" }),
  })
  .refine((m) => m.type !== "TEXT" || m.content, { message: "Tin nhắn chữ cần có content", path: ["content"] })
  .refine((m) => m.type !== "IMAGE" || m.mediaUrl, { message: "Tin nhắn ảnh cần có mediaUrl", path: ["mediaUrl"] })
  .openapi("SendMessageBody");

export const ConversationItem = z
  .object({
    id: z.uuid(),
    user: UserCard.openapi({ description: "Người kia" }),
    lastMessage: Message.nullable(),
    unreadCount: z.number().openapi({ example: 2, description: "Số tin của người kia tôi chưa xem" }),
    isOnline: z.boolean().openapi({ description: "Người kia đang mở app (có kết nối socket)" }),
    lastActiveAt: z.string().nullable().openapi({ description: "Lần cuối online, để hiện “hoạt động 5 phút trước”" }),
    canChat: z
      .boolean()
      .openapi({ description: "false: đã hủy match và không là bạn bè, chỉ xem được lịch sử, gửi tin sẽ bị 403" }),
    isMatched: z.boolean().openapi({
      description:
        "true: đang match với người kia (và chat được). Bạn bè chưa match là false: tab Ghép đôi chỉ liệt kê hội thoại isMatched",
    }),
    lastMessageAt: z.string().nullable(),
    createdAt: z.string(),
  })
  .openapi("ConversationItem");
export type ConversationItem = z.infer<typeof ConversationItem>;

export const ConversationList = z
  .object({ items: z.array(ConversationItem), hasMore: z.boolean() })
  .openapi("ConversationList");

export const CreateConversationBody = z
  .object({ userId: z.uuid().openapi({ description: "Người muốn nhắn tin (đang match hoặc là bạn bè)" }) })
  .openapi("CreateConversationBody");

export const ConversationIdParams = z.object({ conversationId: z.uuid() });

export const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const MessagesQuery = z.object({
  before: z.uuid().optional().openapi({ description: "id tin cũ nhất đang có; bỏ trống để lấy trang mới nhất" }),
  limit: z.coerce.number().int().min(1).max(MESSAGES_PAGE_MAX).default(30),
});

export const MessagePage = z
  .object({
    items: z.array(Message).openapi({ description: "Mới nhất trước" }),
    hasMore: z.boolean(),
    nextCursor: z.uuid().nullable().openapi({ description: "Gửi làm `before` để lấy trang cũ hơn; null = hết" }),
  })
  .openapi("MessagePage");

export const ReadResult = z
  .object({
    markedCount: z.number().openapi({ description: "Số tin vừa được đánh dấu đã xem" }),
    readAt: z.string().nullable(),
  })
  .openapi("ReadResult");

export const ChatImageResponse = z
  .object({
    url: z.string().openapi({ example: "https://res.cloudinary.com/.../cupid/chat/abc.jpg" }),
    width: z.number(),
    height: z.number(),
  })
  .openapi("ChatImage");
