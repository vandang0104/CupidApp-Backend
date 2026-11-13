import { Prisma, type Friendship } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { isBlockedEither, orderPair, otherOf } from "../../lib/relationship.js";
import { displayNameOf, notify } from "../notifications/notifications.service.js";
import { loadCards } from "../users/user-card.js";

export type FriendStatus = "NONE" | "OUTGOING" | "INCOMING" | "FRIENDS";

const USER_NOT_FOUND = () => new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng");
const REQUEST_NOT_FOUND = () => new HttpError(404, "REQUEST_NOT_FOUND", "Không tìm thấy lời mời kết bạn");

/** Trạng thái bạn bè nhìn từ `me` cho một dòng friendships (hoặc không có dòng nào). */
export function friendStatusOf(me: string, f: Pick<Friendship, "status" | "requesterId"> | null | undefined): FriendStatus {
  if (!f) return "NONE";
  if (f.status === "ACCEPTED") return "FRIENDS";
  return f.requesterId === me ? "OUTGOING" : "INCOMING";
}

/** Trạng thái bạn bè của tôi với nhiều người cùng lúc (cho tìm kiếm, hồ sơ). */
export async function friendStatusMap(me: string, otherIds: string[]) {
  if (otherIds.length === 0) return new Map<string, { status: FriendStatus; friendshipId: string | null }>();
  const rows = await prisma.friendship.findMany({
    where: { OR: otherIds.map((id) => orderPair(me, id)) },
    select: { id: true, userAId: true, userBId: true, status: true, requesterId: true },
  });
  const map = new Map(otherIds.map((id) => [id, { status: "NONE" as FriendStatus, friendshipId: null as string | null }]));
  for (const f of rows) map.set(otherOf(f, me), { status: friendStatusOf(me, f), friendshipId: f.id });
  return map;
}

async function toItem(me: string, f: Friendship) {
  const otherId = otherOf(f, me);
  const user = (await loadCards(me, [otherId])).get(otherId) ?? null;
  return {
    id: f.id,
    status: f.status,
    requesterId: f.requesterId,
    user,
    createdAt: f.createdAt.toISOString(),
    acceptedAt: f.acceptedAt?.toISOString() ?? null,
  };
}

async function acceptRow(me: string, f: Friendship, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const accepted = await db.friendship.update({
    where: { id: f.id },
    data: { status: "ACCEPTED", acceptedAt: new Date() },
  });
  await notify({
    userId: f.requesterId,
    actorId: me,
    type: "FRIEND_ACCEPTED",
    data: { friendshipId: f.id },
    push: { title: "Đã chấp nhận kết bạn", body: `${await displayNameOf(me)} đã chấp nhận lời mời kết bạn của bạn` },
  });
  return accepted;
}

/**
 * Gửi lời mời kết bạn. Người kia đã mời mình trước thì tự chấp nhận luôn (thành bạn ngay).
 * Khóa theo cặp để hai người cùng bấm "Kết bạn" một lúc không tạo 2 dòng / không ai bị lỗi.
 */
export async function sendRequest(me: string, targetId: string) {
  if (targetId === me) throw new HttpError(400, "CANNOT_FRIEND_SELF", "Không thể kết bạn với chính mình");
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true } });
  if (!target || (await isBlockedEither(me, targetId))) throw USER_NOT_FOUND();

  const pair = orderPair(me, targetId);
  const { row, created } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"friend:" + pair.userAId + ":" + pair.userBId}::text))`;
    const existing = await tx.friendship.findUnique({ where: { userAId_userBId: pair } });
    if (existing) {
      if (existing.status === "ACCEPTED") throw new HttpError(409, "ALREADY_FRIENDS", "Hai bạn đã là bạn bè");
      if (existing.requesterId === me) throw new HttpError(409, "REQUEST_ALREADY_SENT", "Bạn đã gửi lời mời rồi");
      return { row: await acceptRow(me, existing, tx), created: false };
    }
    const row = await tx.friendship.create({ data: { ...pair, requesterId: me } });
    return { row, created: true };
  });
  if (created) {
    await notify({
      userId: targetId,
      actorId: me,
      type: "FRIEND_REQUEST",
      data: { friendshipId: row.id },
      push: { title: "Lời mời kết bạn", body: `${await displayNameOf(me)} muốn kết bạn với bạn` },
    });
  }
  return { created, item: await toItem(me, row) };
}

/** Lời mời đang chờ: incoming = người khác gửi cho tôi, outgoing = tôi đã gửi. */
export async function listRequests(me: string, direction: "incoming" | "outgoing", limit: number, offset: number) {
  const rows = await prisma.friendship.findMany({
    where: {
      status: "PENDING",
      OR: [{ userAId: me }, { userBId: me }],
      requesterId: direction === "outgoing" ? me : { not: me },
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: limit + 1,
    skip: offset,
  });
  const page = rows.slice(0, limit);
  const cards = await loadCards(me, page.map((f) => otherOf(f, me)));
  return {
    items: page.flatMap((f) => {
      const user = cards.get(otherOf(f, me));
      return user ? [{ id: f.id, requesterId: f.requesterId, user, createdAt: f.createdAt.toISOString() }] : [];
    }),
    hasMore: rows.length > limit,
  };
}

/** Chấp nhận lời mời người khác gửi cho tôi. */
export async function acceptRequest(me: string, friendshipId: string) {
  const f = await prisma.friendship.findUnique({ where: { id: friendshipId } });
  if (!f || f.status !== "PENDING" || f.requesterId === me || (f.userAId !== me && f.userBId !== me)) throw REQUEST_NOT_FOUND();
  return toItem(me, await acceptRow(me, f));
}

/** Từ chối (người nhận) hoặc hủy (người gửi) lời mời đang chờ. */
export async function deleteRequest(me: string, friendshipId: string) {
  const { count } = await prisma.friendship.deleteMany({
    where: { id: friendshipId, status: "PENDING", OR: [{ userAId: me }, { userBId: me }] },
  });
  if (count === 0) throw REQUEST_NOT_FOUND();
}

/** Danh sách bạn bè, mới kết bạn trước. */
export async function listFriends(me: string, limit: number, offset: number) {
  const rows = await prisma.friendship.findMany({
    where: { status: "ACCEPTED", OR: [{ userAId: me }, { userBId: me }] },
    orderBy: [{ acceptedAt: "desc" }, { id: "asc" }],
    take: limit + 1,
    skip: offset,
  });
  const page = rows.slice(0, limit);
  const cards = await loadCards(me, page.map((f) => otherOf(f, me)));
  return {
    items: page.flatMap((f) => {
      const user = cards.get(otherOf(f, me));
      return user ? [{ friendshipId: f.id, user, since: f.acceptedAt!.toISOString() }] : [];
    }),
    hasMore: rows.length > limit,
  };
}

/** Xóa bạn. Sau đó hai người không chat được nữa trừ khi đang match. */
export async function removeFriend(me: string, otherId: string) {
  const { count } = await prisma.friendship.deleteMany({ where: { ...orderPair(me, otherId), status: "ACCEPTED" } });
  if (count === 0) throw new HttpError(404, "FRIEND_NOT_FOUND", "Hai bạn chưa là bạn bè");
}
