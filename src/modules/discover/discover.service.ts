import { prisma } from "../../lib/prisma.js";
import { getPreferences, requireCompletedProfile } from "../profile/profile.service.js";

type Row = { id: string; age: number; distanceKm: number | null; compatibility: number };

/**
 * Gợi ý người phù hợp cho màn Khám phá, theo bộ lọc đã lưu của người dùng.
 *
 * Loại: chính mình, hồ sơ chưa hoàn tất, người đã swipe, người có block với mình (2 chiều),
 * người không khớp giới tính / tuổi / chiều cao / khoảng cách / sở thích trong bộ lọc.
 *
 * Khoảng cách: Haversine giữa 2 toạ độ; toạ độ = GPS nếu có, không thì toạ độ thành phố.
 * Ai thiếu cả hai thì không lọc được khoảng cách (vẫn hiện, distanceKm = null).
 * Người chưa nhập chiều cao vẫn hiện khi có lọc chiều cao.
 *
 * Điểm tương hợp (0–100) = 50 * tỉ lệ sở thích chung + 35 * độ gần + 15 * độ gần tuổi.
 */
export async function discover(userId: string, limit: number, offset: number) {
  await requireCompletedProfile(userId);
  const pref = await getPreferences(userId);
  const filterIds = pref.interests.map((i) => i.id);

  const rows = await prisma.$queryRaw<Row[]>`
    WITH me AS (
      SELECT COALESCE(p.latitude, c.latitude) AS lat,
             COALESCE(p.longitude, c.longitude) AS lng,
             date_part('year', age(p.birth_date))::int AS age,
             (SELECT count(*) FROM user_interests WHERE user_id = p.user_id)::int AS interest_count
      FROM profiles p LEFT JOIN cities c ON c.id = p.city_id
      WHERE p.user_id = ${userId}::uuid
    ),
    cand AS (
      SELECT p.user_id AS id,
             date_part('year', age(p.birth_date))::int AS age,
             CASE WHEN me.lat IS NULL OR COALESCE(p.latitude, c.latitude) IS NULL THEN NULL
             ELSE 2 * 6371 * asin(sqrt(
                    power(sin(radians(COALESCE(p.latitude, c.latitude) - me.lat) / 2), 2)
                    + cos(radians(me.lat)) * cos(radians(COALESCE(p.latitude, c.latitude)))
                    * power(sin(radians(COALESCE(p.longitude, c.longitude) - me.lng) / 2), 2)))
             END AS distance_km,
             (SELECT count(*) FROM user_interests ui
               WHERE ui.user_id = p.user_id
                 AND ui.interest_id IN (SELECT interest_id FROM user_interests WHERE user_id = ${userId}::uuid)
             )::int AS common,
             me.age AS my_age,
             me.interest_count
      FROM profiles p
      LEFT JOIN cities c ON c.id = p.city_id
      CROSS JOIN me
      WHERE p.user_id <> ${userId}::uuid
        AND p.birth_date IS NOT NULL
        AND p.gender = ANY(${pref.interestedIn}::"Gender"[])
        AND (${pref.minHeightCm}::int IS NULL OR p.height_cm IS NULL OR p.height_cm >= ${pref.minHeightCm}::int)
        AND (${pref.maxHeightCm}::int IS NULL OR p.height_cm IS NULL OR p.height_cm <= ${pref.maxHeightCm}::int)
        AND (cardinality(${filterIds}::int[]) = 0 OR EXISTS (
              SELECT 1 FROM user_interests ui
              WHERE ui.user_id = p.user_id AND ui.interest_id = ANY(${filterIds}::int[])))
        AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_id = ${userId}::uuid AND s.target_id = p.user_id)
        AND NOT EXISTS (SELECT 1 FROM blocks b
              WHERE (b.blocker_id = ${userId}::uuid AND b.blocked_id = p.user_id)
                 OR (b.blocker_id = p.user_id AND b.blocked_id = ${userId}::uuid))
    )
    SELECT id,
           age,
           round(distance_km::numeric, 1)::float AS "distanceKm",
           round(
             CASE WHEN interest_count = 0 THEN 0 ELSE 50.0 * common / interest_count END
             + CASE WHEN distance_km IS NULL THEN 0
                    ELSE 35.0 * greatest(0, 1 - distance_km / ${pref.maxDistanceKm}) END
             + 15.0 * greatest(0, 1 - abs(age - my_age)::numeric
                 / greatest(1, ${pref.maxAge}::int - my_age, my_age - ${pref.minAge}::int))
           )::int AS compatibility
    FROM cand
    WHERE age BETWEEN ${pref.minAge} AND ${pref.maxAge}
      AND (distance_km IS NULL OR distance_km <= ${pref.maxDistanceKm})
    ORDER BY compatibility DESC, id
    LIMIT ${limit + 1} OFFSET ${offset}
  `;

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const ids = page.map((r) => r.id);

  const [profiles, myInterests] = await Promise.all([
    prisma.profile.findMany({
      where: { userId: { in: ids } },
      include: {
        city: { select: { id: true, name: true } },
        user: {
          select: {
            photos: { orderBy: { position: "asc" }, select: { id: true, url: true, position: true } },
            interests: { select: { interest: { select: { id: true, name: true, icon: true } } } },
          },
        },
      },
    }),
    prisma.userInterest.findMany({ where: { userId }, select: { interestId: true } }),
  ]);
  const byId = new Map(profiles.map((p) => [p.userId, p]));
  const mine = new Set(myInterests.map((i) => i.interestId));

  const items = page.map((row) => {
    const p = byId.get(row.id)!;
    const interests = p.user.interests
      .map((ui) => ({ ...ui.interest, isCommon: mine.has(ui.interest.id) }))
      // Sở thích chung lên trước để thẻ (chỉ hiện ~3 chip) ưu tiên điểm chung.
      .sort((a, b) => Number(b.isCommon) - Number(a.isCommon));
    return {
      id: row.id,
      displayName: p.displayName,
      age: row.age,
      gender: p.gender!,
      bio: p.bio,
      heightCm: p.heightCm,
      city: p.city,
      distanceKm: row.distanceKm,
      compatibility: row.compatibility,
      photos: p.user.photos.map((photo) => ({ ...photo, isMain: photo.position === 0 })),
      interests,
    };
  });

  return {
    preferences: { minAge: pref.minAge, maxAge: pref.maxAge, maxDistanceKm: pref.maxDistanceKm },
    items,
    hasMore,
  };
}
