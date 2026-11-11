import { Router } from "express";
import { HttpError } from "../../lib/http-error.js";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { prisma } from "../../lib/prisma.js";
import { findActiveMatch, isBlockedEither } from "../../lib/relationship.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import { UserCard, loadCards } from "./user-card.js";

export const usersRouter = Router();
usersRouter.use(requireAuth);

const UserIdParams = z.object({ userId: z.uuid() });
const UserProfile = UserCard.extend({
  username: z.string().openapi({ example: "cupid_83920417" }),
  matchId: z.uuid().nullable().openapi({ description: "Đang match với tôi thì có id, dùng cho nút Hủy match" }),
  mySwipe: z.enum(["LIKE", "PASS", "SUPER_LIKE"]).nullable().openapi({ description: "Tôi đã vuốt người này thế nào, null nếu chưa" }),
}).openapi("UserProfile");

/** Hồ sơ của một người, nhìn từ góc người xem. Có chặn (bất kỳ chiều nào) thì như không tồn tại. */
async function getUserProfile(viewerId: string, userId: string) {
  const notFound = new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { username: true } });
  if (!user || (await isBlockedEither(viewerId, userId))) throw notFound;
  const [cards, match, swipe] = await Promise.all([
    loadCards(viewerId, [userId]),
    findActiveMatch(viewerId, userId),
    prisma.swipe.findUnique({ where: { swiperId_targetId: { swiperId: viewerId, targetId: userId } }, select: { action: true } }),
  ]);
  const card = cards.get(userId);
  if (!card) throw notFound;
  return { ...card, username: user.username, matchId: match?.id ?? null, mySwipe: swipe?.action ?? null };
}

usersRouter.get("/:userId", async (req, res) => {
  const { userId } = UserIdParams.parse(req.params);
  res.json(await getUserProfile(currentUserId(res), userId));
});
registry.registerPath({
  method: "get",
  path: "/users/{userId}",
  tags: ["Người dùng"],
  security: [{ [bearerAuth.name]: [] }],
  summary: "Xem hồ sơ của người khác (mở từ match, chat, tìm kiếm)",
  description: "Hai người có chặn nhau (bất kỳ chiều nào) thì trả 404 như không tồn tại.",
  request: { params: UserIdParams },
  responses: { 200: json(UserProfile), ...errors({ 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN", 404: "USER_NOT_FOUND" }) },
});
