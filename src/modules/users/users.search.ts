// Tìm người theo UID hoặc tên tài khoản / tên hiển thị (P1, màn Tìm bạn).
import { prisma } from "../../lib/prisma.js";
import { friendStatusMap } from "../friends/friends.service.js";
import { loadCards } from "./user-card.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Khớp chính xác UUID, hoặc username / displayName CHỨA q.
 * Không phân biệt hoa thường và dấu nhờ extension `unaccent` của PostgreSQL (migration search_unaccent):
 * unaccent(lower('Thảo Linh')) = 'thao linh', nên gõ "thao" vẫn tìm được.
 * Ẩn chính mình, người có chặn (2 chiều) và người bị admin khóa. Sắp: username khớp đúng trước, rồi theo tên.
 */
export async function searchUsers(viewerId: string, q: string, limit: number, offset: number) {
  const rows = UUID_RE.test(q)
    ? await prisma.$queryRaw<{ id: string; username: string }[]>`
        SELECT u.id, u.username FROM users u
        WHERE u.id = ${q}::uuid AND u.id <> ${viewerId}::uuid AND u.locked_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM blocks b
                WHERE (b.blocker_id = ${viewerId}::uuid AND b.blocked_id = u.id)
                   OR (b.blocker_id = u.id AND b.blocked_id = ${viewerId}::uuid))`
    : await prisma.$queryRaw<{ id: string; username: string }[]>`
        SELECT u.id, u.username FROM users u JOIN profiles p ON p.user_id = u.id
        WHERE u.id <> ${viewerId}::uuid AND u.locked_at IS NULL
          AND (u.username LIKE '%' || unaccent(lower(${q})) || '%'
               OR unaccent(lower(p.display_name)) LIKE '%' || unaccent(lower(${q})) || '%')
          AND NOT EXISTS (SELECT 1 FROM blocks b
                WHERE (b.blocker_id = ${viewerId}::uuid AND b.blocked_id = u.id)
                   OR (b.blocker_id = u.id AND b.blocked_id = ${viewerId}::uuid))
        ORDER BY (u.username = lower(${q})) DESC, p.display_name ASC, u.id ASC
        LIMIT ${limit + 1} OFFSET ${offset}`;

  const page = rows.slice(0, limit);
  const ids = page.map((r) => r.id);
  const [cards, statuses] = await Promise.all([loadCards(viewerId, ids), friendStatusMap(viewerId, ids)]);
  return {
    items: page.flatMap((r) => {
      const card = cards.get(r.id);
      if (!card) return [];
      const friend = statuses.get(r.id)!;
      return [{ ...card, username: r.username, friendStatus: friend.status, friendshipId: friend.friendshipId }];
    }),
    hasMore: rows.length > limit,
  };
}
