// Nghiệp vụ trang quản trị: thống kê, người dùng (khóa / mở khóa), bài viết, bình luận, match.
// Mọi hàm ở đây chỉ được gọi qua route đã có requireAuth + requireAdmin.
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { disconnectUser } from "../../realtime/socket.js";
import { endCallsOfUser } from "../calls/calls.service.js";
import { removePost } from "../posts/posts.service.js";
import { ageFromDate } from "../profile/profile.schemas.js";
import type { AdminUserMini } from "./admin.schemas.js";

const USER_NOT_FOUND = () => new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng");
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

// ── Thông tin rút gọn của người dùng (kể cả người bị khóa, khác với loadCards) ──

const miniSelect = {
  id: true,
  email: true,
  username: true,
  lockedAt: true,
  profile: { select: { displayName: true } },
  photos: { where: { position: 0 }, select: { url: true }, take: 1 },
} as const;

type MiniRow = {
  id: string;
  email: string;
  username: string;
  lockedAt: Date | null;
  profile: { displayName: string } | null;
  photos: { url: string }[];
};

const toMini = (u: MiniRow): AdminUserMini => ({
  id: u.id,
  email: u.email,
  username: u.username,
  displayName: u.profile?.displayName ?? "",
  avatarUrl: u.photos[0]?.url ?? null,
  lockedAt: iso(u.lockedAt),
});

async function loadMinis(ids: string[]) {
  if (ids.length === 0) return new Map<string, AdminUserMini>();
  const rows = await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: miniSelect });
  return new Map(rows.map((u) => [u.id, toMini(u)]));
}

// ── Tài khoản admin hiện tại ──

export async function getAdminMe(userId: string) {
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, email: true, username: true, profile: { select: { displayName: true } } },
  });
  return { id: u.id, email: u.email, username: u.username, displayName: u.profile?.displayName ?? "", role: "ADMIN" as const };
}

// ── Thống kê ──

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
/** Ngày theo giờ Việt Nam (UTC+7, không đổi giờ theo mùa) dạng YYYY-MM-DD. */
const vnDate = (d: Date) => new Date(d.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

export async function getStats(days: number) {
  // Mốc 0h giờ Việt Nam của ngày đầu tiên trong khoảng.
  const todayVn = vnDate(new Date());
  const start = new Date(Date.parse(`${todayVn}T00:00:00.000Z`) - VN_OFFSET_MS - (days - 1) * 86_400_000);

  const [users, activeMatches, messages, posts, lockedUsers, recent] = await Promise.all([
    prisma.user.count({ where: { role: "USER" } }),
    prisma.match.count({ where: { unmatchedAt: null } }),
    prisma.message.count(),
    prisma.post.count(),
    prisma.user.count({ where: { lockedAt: { not: null } } }),
    prisma.user.findMany({ where: { role: "USER", createdAt: { gte: start } }, select: { createdAt: true } }),
  ]);

  const byDay = new Map<string, number>();
  for (const u of recent) byDay.set(vnDate(u.createdAt), (byDay.get(vnDate(u.createdAt)) ?? 0) + 1);
  const signups = Array.from({ length: days }, (_, i) => {
    const date = vnDate(new Date(start.getTime() + i * 86_400_000));
    return { date, count: byDay.get(date) ?? 0 };
  });

  return { totals: { users, activeMatches, messages, posts, lockedUsers }, signups };
}

// ── Người dùng ──

const userSelect = {
  ...miniSelect,
  role: true,
  lockedReason: true,
  createdAt: true,
  lastActiveAt: true,
  profile: { select: { displayName: true, gender: true, birthDate: true } },
} as const;

type UserRow = MiniRow & {
  role: "USER" | "ADMIN";
  lockedReason: string | null;
  createdAt: Date;
  lastActiveAt: Date | null;
  profile: { displayName: string; gender: "MALE" | "FEMALE" | "OTHER" | null; birthDate: Date | null } | null;
};

const toAdminUser = (u: UserRow) => ({
  ...toMini(u),
  role: u.role,
  gender: u.profile?.gender ?? null,
  age: u.profile?.birthDate ? ageFromDate(u.profile.birthDate) : null,
  lockedReason: u.lockedReason,
  createdAt: u.createdAt.toISOString(),
  lastActiveAt: iso(u.lastActiveAt),
});

/**
 * Danh sách người dùng, mới đăng ký trước. `q` khớp UUID chính xác, hoặc email / username / tên hiển thị CHỨA q,
 * không phân biệt hoa thường và dấu (cùng cách với GET /users/search, dùng extension unaccent).
 */
export async function listUsers(q: string | undefined, status: "all" | "active" | "locked", limit: number, offset: number) {
  const term = (q ?? "").trim();
  const search = (take: number, skip: number) => prisma.$queryRaw<{ id: string; total: number }[]>`
    SELECT u.id, (count(*) OVER ())::int AS total
    FROM users u LEFT JOIN profiles p ON p.user_id = u.id
    WHERE (${term} = ''
           OR u.id::text = lower(${term})
           OR unaccent(lower(u.email)) LIKE '%' || unaccent(lower(${term})) || '%'
           OR u.username LIKE '%' || unaccent(lower(${term})) || '%'
           OR unaccent(lower(coalesce(p.display_name, ''))) LIKE '%' || unaccent(lower(${term})) || '%')
      AND (${status} = 'all'
           OR (${status} = 'locked' AND u.locked_at IS NOT NULL)
           OR (${status} = 'active' AND u.locked_at IS NULL))
    ORDER BY u.created_at DESC, u.id
    LIMIT ${take} OFFSET ${skip}`;

  const rows = await search(limit, offset);
  // Trang vượt quá cuối thì không có dòng nào mang total: đếm lại từ đầu cho đúng.
  const total = rows[0]?.total ?? (offset > 0 ? ((await search(1, 0))[0]?.total ?? 0) : 0);
  const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: userSelect });
  const byId = new Map(users.map((u) => [u.id, toAdminUser(u)]));
  const items = rows.flatMap((r) => (byId.has(r.id) ? [byId.get(r.id)!] : []));
  return { items, total, hasMore: offset + items.length < total };
}

export async function getUserDetail(userId: string) {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...userSelect,
      profile: {
        select: {
          displayName: true,
          gender: true,
          birthDate: true,
          bio: true,
          heightCm: true,
          city: { select: { id: true, name: true } },
        },
      },
      photos: { orderBy: { position: "asc" }, select: { id: true, url: true, position: true } },
      interests: { select: { interest: { select: { name: true } } } },
      _count: { select: { posts: true, swipesMade: true, messagesSent: true } },
    },
  });
  if (!u) throw USER_NOT_FOUND();
  const either = { OR: [{ userAId: userId }, { userBId: userId }] };
  const [matches, friends] = await Promise.all([
    prisma.match.count({ where: { ...either, unmatchedAt: null } }),
    prisma.friendship.count({ where: { ...either, status: "ACCEPTED" } }),
  ]);
  return {
    ...toAdminUser(u),
    bio: u.profile?.bio ?? null,
    birthDate: u.profile?.birthDate ? u.profile.birthDate.toISOString().slice(0, 10) : null,
    heightCm: u.profile?.heightCm ?? null,
    city: u.profile?.city ?? null,
    photos: u.photos,
    interests: u.interests.map((i) => i.interest.name),
    counts: { matches, friends, posts: u._count.posts, swipes: u._count.swipesMade, messagesSent: u._count.messagesSent },
  };
}

/**
 * Khóa tài khoản. Trong 1 transaction: ghi lockedAt / lockedReason, thu hồi mọi refresh token, xóa FCM token
 * (máy của họ không nhận push nữa). Sau đó kết thúc cuộc gọi đang có (nếu có) và ngắt mọi socket đang mở. Từ đây mọi request của họ nhận 403 ACCOUNT_LOCKED
 * (xem authenticate, login, refresh) và họ biến khỏi Khám phá, tìm kiếm, bảng tin của người khác (xem lib/relationship.ts).
 */
export async function lockUser(adminId: string, userId: string, reason: string | undefined) {
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, lockedAt: true } });
  if (!target) throw USER_NOT_FOUND();
  if (userId === adminId || target.role === "ADMIN") {
    throw new HttpError(400, "CANNOT_LOCK_ADMIN", "Không thể khóa tài khoản quản trị");
  }
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { lockedAt: target.lockedAt ?? now, lockedReason: reason ?? null },
    }),
    prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
    prisma.deviceToken.deleteMany({ where: { userId } }),
  ]);
  endCallsOfUser(userId, "LOCKED");
  disconnectUser(userId);
  return getUserDetail(userId);
}

export async function unlockUser(userId: string) {
  const { count } = await prisma.user.updateMany({ where: { id: userId }, data: { lockedAt: null, lockedReason: null } });
  if (count === 0) throw USER_NOT_FOUND();
  return getUserDetail(userId);
}

// ── Bài viết, bình luận ──

export async function listPosts(authorId: string | undefined, limit: number, offset: number) {
  const where = authorId ? { authorId } : {};
  const [rows, total] = await Promise.all([
    prisma.post.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      skip: offset,
      include: {
        images: { orderBy: { position: "asc" }, select: { id: true, url: true, position: true } },
        _count: { select: { comments: true, reactions: true } },
      },
    }),
    prisma.post.count({ where }),
  ]);
  const authors = await loadMinis(rows.map((p) => p.authorId));
  const items = rows.flatMap((p) => {
    const author = authors.get(p.authorId);
    if (!author) return [];
    return [
      {
        id: p.id,
        author,
        content: p.content,
        images: p.images,
        commentCount: p._count.comments,
        reactionCount: p._count.reactions,
        createdAt: p.createdAt.toISOString(),
      },
    ];
  });
  return { items, total, hasMore: offset + rows.length < total };
}

export async function listPostComments(postId: string, limit: number, offset: number) {
  const post = await prisma.post.findUnique({ where: { id: postId }, select: { id: true } });
  if (!post) throw new HttpError(404, "POST_NOT_FOUND", "Không tìm thấy bài viết");
  const [rows, total] = await Promise.all([
    prisma.comment.findMany({ where: { postId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: limit, skip: offset }),
    prisma.comment.count({ where: { postId } }),
  ]);
  const authors = await loadMinis(rows.map((c) => c.authorId));
  const items = rows.flatMap((c) => {
    const author = authors.get(c.authorId);
    return author ? [{ id: c.id, author, content: c.content, createdAt: c.createdAt.toISOString() }] : [];
  });
  return { items, total, hasMore: offset + rows.length < total };
}

/** Xóa bài của bất kỳ ai: dùng chung removePost với tác giả (cascade + xóa ảnh Cloudinary). */
export const deletePost = (postId: string) => removePost(postId);

export async function deleteComment(commentId: string) {
  const { count } = await prisma.comment.deleteMany({ where: { id: commentId } });
  if (count === 0) throw new HttpError(404, "COMMENT_NOT_FOUND", "Không tìm thấy bình luận");
}

// ── Match ──

export async function listMatches(limit: number, offset: number) {
  const where = { unmatchedAt: null };
  const [rows, total] = await Promise.all([
    prisma.match.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: limit, skip: offset }),
    prisma.match.count({ where }),
  ]);
  const users = await loadMinis(rows.flatMap((m) => [m.userAId, m.userBId]));
  const items = rows.flatMap((m) => {
    const userA = users.get(m.userAId);
    const userB = users.get(m.userBId);
    return userA && userB ? [{ id: m.id, createdAt: m.createdAt.toISOString(), userA, userB }] : [];
  });
  return { items, total, hasMore: offset + rows.length < total };
}

/** Admin hủy match: ghi unmatchedAt, unmatchedById = null (người hủy không phải một trong hai người). */
export async function cancelMatch(matchId: string) {
  const { count } = await prisma.match.updateMany({
    where: { id: matchId, unmatchedAt: null },
    data: { unmatchedAt: new Date(), unmatchedById: null },
  });
  if (count === 0) throw new HttpError(404, "MATCH_NOT_FOUND", "Không tìm thấy match");
}
