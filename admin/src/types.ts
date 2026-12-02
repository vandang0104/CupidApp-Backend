// Kiểu dữ liệu trả về từ /api/v1/admin (khớp schema trong src/modules/admin/admin.schemas.ts của backend).

export type Gender = "MALE" | "FEMALE" | "OTHER";

export type AdminMe = { id: string; email: string; username: string; displayName: string; role: "ADMIN" };

export type UserMini = {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  lockedAt: string | null;
};

export type AdminUser = UserMini & {
  role: "USER" | "ADMIN";
  gender: Gender | null;
  age: number | null;
  lockedReason: string | null;
  createdAt: string;
  lastActiveAt: string | null;
};

export type AdminUserDetail = AdminUser & {
  bio: string | null;
  birthDate: string | null;
  heightCm: number | null;
  city: { id: number; name: string } | null;
  photos: { id: string; url: string; position: number }[];
  interests: string[];
  counts: { matches: number; friends: number; posts: number; swipes: number; messagesSent: number };
};

export type Stats = {
  totals: { users: number; activeMatches: number; messages: number; posts: number; lockedUsers: number };
  signups: { date: string; count: number }[];
};

export type AdminPost = {
  id: string;
  author: UserMini;
  content: string | null;
  images: { id: string; url: string; position: number }[];
  commentCount: number;
  reactionCount: number;
  createdAt: string;
};

export type AdminComment = { id: string; author: UserMini; content: string; createdAt: string };

export type AdminMatch = { id: string; createdAt: string; userA: UserMini; userB: UserMini };

export type Page<T> = { items: T[]; total: number; hasMore: boolean };
