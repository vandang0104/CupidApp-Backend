import { Router } from "express";
import { HttpError } from "../../lib/http-error.js";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { prisma } from "../../lib/prisma.js";
import { findActiveMatch, isBlockedEither } from "../../lib/relationship.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import { FriendStatusEnum } from "../friends/friends.routes.js";
import { friendStatusMap } from "../friends/friends.service.js";
import { listUserPosts } from "../posts/posts.service.js";
import { PostCursorQuery, PostPage } from "../posts/posts.schemas.js";
import { UserCard, loadCards } from "./user-card.js";
import { searchUsers } from "./users.search.js";

export const usersRouter = Router();
usersRouter.use(requireAuth);

const tags = ["Người dùng"];
const security = [{ [bearerAuth.name]: [] }];
const authErrors = { 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN" };
const notFoundError = new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng");

const UserIdParams = z.object({ userId: z.uuid() });

// ── Tìm kiếm (đặt trước /:userId để "search" không bị hiểu là id) ──

const SearchQuery = z.object({
  // Username lưu không có "@", nhưng người dùng hay gõ "@cupid_83920417": bỏ mọi "@" ở đầu rồi mới xét độ dài.
  q: z
    .string()
    .trim()
    .transform((s) => s.replace(/^@+/, "").trim())
    .pipe(z.string().min(1, "Nhập từ khóa").max(50))
    .openapi({
      example: "thao",
      description: "UID (uuid) chính xác, hoặc một phần tên tài khoản / tên hiển thị. Có thể gõ @tên_tài_khoản (bỏ @ ở đầu)",
    }),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
export const SearchResultItem = UserCard.extend({
  username: z.string().openapi({ example: "cupid_83920417" }),
  friendStatus: FriendStatusEnum,
  friendshipId: z.uuid().nullable().openapi({ description: "Để chấp nhận / hủy lời mời ngay từ kết quả tìm kiếm" }),
}).openapi("SearchResultItem");
const SearchResult = z.object({ items: z.array(SearchResultItem), hasMore: z.boolean() }).openapi("SearchResult");

usersRouter.get("/search", async (req, res) => {
  const { q, limit, offset } = SearchQuery.parse(req.query);
  res.json(await searchUsers(currentUserId(res), q, limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/users/search",
  tags,
  security,
  summary: "Tìm người theo UID hoặc tên tài khoản / tên hiển thị (màn Tìm bạn)",
  description:
    "q là uuid thì tìm đúng người đó. Không thì tìm username hoặc displayName CHỨA q, không phân biệt hoa thường và dấu " +
    "(\"thao\" tìm được \"Thảo Linh\"). Gõ được dạng @tên_tài_khoản: mọi dấu @ ở đầu q bị bỏ trước khi tìm " +
      "(\"@cupid_83920417\" = \"cupid_83920417\"); q chỉ có @ → 400. " +
      "Ẩn chính mình và người có chặn. Mỗi kết quả kèm friendStatus để hiện đúng nút.",
  request: { query: SearchQuery },
  responses: { 200: json(SearchResult), ...errors({ ...authErrors, 400: "VALIDATION_ERROR" }) },
});

// ── Hồ sơ người khác ──

const UserProfile = UserCard.extend({
  username: z.string().openapi({ example: "cupid_83920417" }),
  matchId: z.uuid().nullable().openapi({ description: "Đang match với tôi thì có id, dùng cho nút Hủy match" }),
  mySwipe: z.enum(["LIKE", "PASS", "SUPER_LIKE"]).nullable().openapi({ description: "Tôi đã vuốt người này thế nào, null nếu chưa" }),
  friendStatus: FriendStatusEnum,
  friendshipId: z.uuid().nullable().openapi({ description: "Khác null khi có lời mời đang chờ hoặc đã là bạn" }),
}).openapi("UserProfile");

/** Hồ sơ của một người, nhìn từ góc người xem. Có chặn (bất kỳ chiều nào) thì như không tồn tại. */
async function getUserProfile(viewerId: string, userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { username: true } });
  if (!user || (await isBlockedEither(viewerId, userId))) throw notFoundError;
  const [cards, match, swipe, friendStatuses] = await Promise.all([
    loadCards(viewerId, [userId]),
    findActiveMatch(viewerId, userId),
    prisma.swipe.findUnique({ where: { swiperId_targetId: { swiperId: viewerId, targetId: userId } }, select: { action: true } }),
    friendStatusMap(viewerId, [userId]),
  ]);
  const card = cards.get(userId);
  if (!card) throw notFoundError;
  const friend = friendStatuses.get(userId)!;
  return {
    ...card,
    username: user.username,
    matchId: match?.id ?? null,
    mySwipe: swipe?.action ?? null,
    friendStatus: friend.status,
    friendshipId: friend.friendshipId,
  };
}

usersRouter.get("/:userId", async (req, res) => {
  const { userId } = UserIdParams.parse(req.params);
  res.json(await getUserProfile(currentUserId(res), userId));
});
registry.registerPath({
  method: "get",
  path: "/users/{userId}",
  tags,
  security,
  summary: "Xem hồ sơ của người khác (mở từ match, chat, tìm kiếm)",
  description: "Hai người có chặn nhau (bất kỳ chiều nào) thì trả 404 như không tồn tại.",
  request: { params: UserIdParams },
  responses: { 200: json(UserProfile), ...errors({ ...authErrors, 404: "USER_NOT_FOUND" }) },
});

// ── Bài viết của một người ──

usersRouter.get("/:userId/posts", async (req, res) => {
  const { userId } = UserIdParams.parse(req.params);
  const { before, limit } = PostCursorQuery.parse(req.query);
  res.json(await listUserPosts(currentUserId(res), userId, before, limit));
});
registry.registerPath({
  method: "get",
  path: "/users/{userId}/posts",
  tags: ["Bài viết"],
  security,
  summary: "Bài viết của một người (kể cả của tôi), mới nhất trước",
  description: "Có chặn thì 404. Phân trang con trỏ giống /feed.",
  request: { params: UserIdParams, query: PostCursorQuery },
  responses: { 200: json(PostPage), ...errors({ ...authErrors, 400: "INVALID_CURSOR", 404: "USER_NOT_FOUND" }) },
});
