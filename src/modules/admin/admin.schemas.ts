import { z } from "../../lib/zod.js";
import { CityRef, GenderEnum } from "../profile/profile.schemas.js";

// ── Đầu vào ──

export const PageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const UsersQuery = PageQuery.extend({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .openapi({ description: "Tìm theo email, username, tên hiển thị (không phân biệt hoa thường, dấu) hoặc UUID" }),
  status: z.enum(["all", "active", "locked"]).default("all").openapi({ description: "Lọc theo trạng thái khóa" }),
});

export const StatsQuery = z.object({
  days: z.coerce.number().int().min(7).max(90).default(30).openapi({ description: "Số ngày của biểu đồ đăng ký mới" }),
});

export const PostsQuery = PageQuery.extend({
  authorId: z.uuid().optional().openapi({ description: "Chỉ lấy bài của một người" }),
});

export const UserIdParams = z.object({ userId: z.uuid() });
export const PostIdParams = z.object({ postId: z.uuid() });
export const CommentIdParams = z.object({ commentId: z.uuid() });
export const MatchIdParams = z.object({ matchId: z.uuid() });

export const LockBody = z
  .object({
    reason: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((v) => v || undefined)
      .openapi({ example: "Đăng nội dung không phù hợp", description: "Lý do, app hiện cho người bị khóa" }),
  })
  .openapi("AdminLockBody");

// ── Đầu ra ──

export const AdminUserMini = z
  .object({
    id: z.uuid(),
    email: z.string(),
    username: z.string(),
    displayName: z.string(),
    avatarUrl: z.string().nullable(),
    lockedAt: z.string().nullable(),
  })
  .openapi("AdminUserMini");
export type AdminUserMini = z.infer<typeof AdminUserMini>;

export const AdminUser = AdminUserMini.extend({
  role: z.enum(["USER", "ADMIN"]),
  gender: GenderEnum.nullable(),
  age: z.number().nullable(),
  lockedReason: z.string().nullable(),
  createdAt: z.string(),
  lastActiveAt: z.string().nullable(),
}).openapi("AdminUser");

export const AdminUserList = z
  .object({ items: z.array(AdminUser), total: z.number(), hasMore: z.boolean() })
  .openapi("AdminUserList");

export const AdminUserDetail = AdminUser.extend({
  bio: z.string().nullable(),
  birthDate: z.string().nullable(),
  heightCm: z.number().nullable(),
  city: CityRef.nullable(),
  photos: z.array(z.object({ id: z.uuid(), url: z.string(), position: z.number() })),
  interests: z.array(z.string()),
  counts: z.object({
    matches: z.number().openapi({ description: "Match còn hiệu lực" }),
    friends: z.number(),
    posts: z.number(),
    swipes: z.number(),
    messagesSent: z.number(),
  }),
}).openapi("AdminUserDetail");

export const AdminMe = z
  .object({ id: z.uuid(), email: z.string(), username: z.string(), displayName: z.string(), role: z.literal("ADMIN") })
  .openapi("AdminMe");

export const AdminStats = z
  .object({
    totals: z.object({
      users: z.number().openapi({ description: "Người dùng thường (không tính admin)" }),
      activeMatches: z.number(),
      messages: z.number(),
      posts: z.number(),
      lockedUsers: z.number(),
    }),
    signups: z
      .array(z.object({ date: z.string().openapi({ example: "2026-12-02" }), count: z.number() }))
      .openapi({ description: "Số người đăng ký mới mỗi ngày (giờ Việt Nam), cũ đến mới, đủ `days` ngày" }),
  })
  .openapi("AdminStats");

export const AdminPost = z
  .object({
    id: z.uuid(),
    author: AdminUserMini,
    content: z.string().nullable(),
    images: z.array(z.object({ id: z.uuid(), url: z.string(), position: z.number() })),
    commentCount: z.number(),
    reactionCount: z.number(),
    createdAt: z.string(),
  })
  .openapi("AdminPost");

export const AdminPostList = z
  .object({ items: z.array(AdminPost), total: z.number(), hasMore: z.boolean() })
  .openapi("AdminPostList");

export const AdminComment = z
  .object({ id: z.uuid(), author: AdminUserMini, content: z.string(), createdAt: z.string() })
  .openapi("AdminComment");

export const AdminCommentList = z
  .object({ items: z.array(AdminComment), total: z.number(), hasMore: z.boolean() })
  .openapi("AdminCommentList");

export const AdminMatch = z
  .object({ id: z.uuid(), createdAt: z.string(), userA: AdminUserMini, userB: AdminUserMini })
  .openapi("AdminMatch");

export const AdminMatchList = z
  .object({ items: z.array(AdminMatch), total: z.number(), hasMore: z.boolean() })
  .openapi("AdminMatchList");
