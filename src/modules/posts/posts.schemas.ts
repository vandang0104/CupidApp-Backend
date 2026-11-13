import { z } from "../../lib/zod.js";
import { UserCard } from "../users/user-card.js";

export const MAX_POST_LENGTH = 2000;
export const MAX_POST_IMAGES = 4;
export const MAX_COMMENT_LENGTH = 1000;

export const ReactionTypeEnum = z.enum(["LIKE", "LOVE", "HAHA", "WOW", "SAD", "ANGRY"]).openapi("ReactionType");
export type ReactionType = z.infer<typeof ReactionTypeEnum>;
export const REACTION_TYPES = ReactionTypeEnum.options;

export const PostImage = z.object({ id: z.uuid(), url: z.string(), position: z.number() }).openapi("PostImage");

export const ReactionCounts = z
  .object({ LIKE: z.number(), LOVE: z.number(), HAHA: z.number(), WOW: z.number(), SAD: z.number(), ANGRY: z.number() })
  .openapi("ReactionCounts");

export const PostItem = z
  .object({
    id: z.uuid(),
    author: UserCard,
    content: z.string().nullable().openapi({ example: "Cuối tuần đi Đà Lạt ☕" }),
    images: z.array(PostImage).openapi({ description: `Tối đa ${MAX_POST_IMAGES} ảnh` }),
    reactions: ReactionCounts.openapi({ description: "Số cảm xúc theo loại" }),
    reactionCount: z.number().openapi({ description: "Tổng cảm xúc" }),
    myReaction: ReactionTypeEnum.nullable().openapi({ description: "Cảm xúc tôi đã thả, null nếu chưa" }),
    commentCount: z.number(),
    createdAt: z.string(),
  })
  .openapi("Post");
export type PostItem = z.infer<typeof PostItem>;

export const PostPage = z
  .object({
    items: z.array(PostItem).openapi({ description: "Mới nhất trước" }),
    hasMore: z.boolean(),
    nextCursor: z.uuid().nullable().openapi({ description: "Gửi làm `before` để lấy trang cũ hơn" }),
  })
  .openapi("PostPage");

export const PostCursorQuery = z.object({
  before: z.uuid().optional().openapi({ description: "id bài cũ nhất đang có; bỏ trống lấy trang mới nhất" }),
  limit: z.coerce.number().int().min(1).max(30).default(10),
});

export const PostIdParams = z.object({ postId: z.uuid() });
export const CommentIdParams = z.object({ commentId: z.uuid() });

// multipart: content là text field, images là file field (lặp tối đa 4 lần)
export const CreatePostFields = z.object({
  content: z.string().trim().max(MAX_POST_LENGTH).optional().openapi({ example: "Cuối tuần đi Đà Lạt ☕" }),
});

export const CreatePostMultipart = z
  .object({
    content: z.string().optional().openapi({ description: `Chữ, tối đa ${MAX_POST_LENGTH} ký tự. Phải có chữ hoặc ít nhất 1 ảnh` }),
    images: z.array(z.string().openapi({ type: "string", format: "binary" })).optional().openapi({
      description: `Tối đa ${MAX_POST_IMAGES} file ảnh, mỗi file ≤ 5 MB, cùng tên field "images"`,
    }),
  })
  .openapi("CreatePostMultipart");

export const CommentItem = z
  .object({
    id: z.uuid(),
    postId: z.uuid(),
    author: UserCard,
    content: z.string().openapi({ example: "Đẹp quá!" }),
    createdAt: z.string(),
  })
  .openapi("Comment");

export const CommentBody = z
  .object({ content: z.string().trim().min(1, "Nhập nội dung bình luận").max(MAX_COMMENT_LENGTH).openapi({ example: "Đẹp quá!" }) })
  .openapi("CommentBody");

export const CommentListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
export const CommentList = z
  .object({ items: z.array(CommentItem).openapi({ description: "Cũ nhất trước (đọc như luồng hội thoại)" }), hasMore: z.boolean() })
  .openapi("CommentList");

export const ReactionBody = z.object({ type: ReactionTypeEnum }).openapi("ReactionBody");
export const ReactionSummary = z
  .object({ reactions: ReactionCounts, reactionCount: z.number(), myReaction: ReactionTypeEnum.nullable() })
  .openapi("ReactionSummary");
