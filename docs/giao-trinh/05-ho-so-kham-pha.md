# Chương 5. Hồ sơ và Khám phá

## Vì sao cần chương này

Khám phá (trang Home) là tính năng thầy chắc chắn hỏi sâu: "em lọc theo gì", "khoảng cách tính thế nào", "điểm tương hợp là gì". Đây cũng là đoạn code khó nhất của backend: một câu SQL tay dài 60 dòng. Chương này giảng bộ lọc trước, rồi đi câu SQL từng khối với **một bộ số thật**.

Giải thích từng dòng, kèm chạy tay từ đầu đến cuối, đã có ở [giai-thich-discover.md](../giai-thich-discover.md). Ở đây tóm tắt và bổ sung hai thay đổi ngày 13/11 (ẩn người không có vị trí, tuổi mặc định tối đa 60).

## 1. Hồ sơ: hoàn tất là gì

Profile được tạo rỗng lúc đăng ký (chỉ có họ tên). Onboarding điền dần qua `PATCH /me` từng trường: ngày sinh (4.1), giới tính (4.2), thành phố (4.3), sở thích (`PUT /me/interests`, 4.4), chiều cao (4.5). Hồ sơ **hoàn tất** = có ngày sinh **và** giới tính ([profile.service.ts](../../src/modules/profile/profile.service.ts), `onboardingCompleted`). Chưa hoàn tất thì:

- không hiện trong Khám phá của người khác (`WHERE p.birth_date IS NOT NULL` và `p.gender = ANY(...)`),
- gọi `/discover`, `/me/preferences`, `/swipes` bị 409 `PROFILE_INCOMPLETE` → Android đưa về onboarding.

Ảnh lên Cloudinary (≤ 6, ≤ 5 MB, `position 0` là ảnh chính); sở thích là **danh sách cố định 75 mục** (không tạo mới), chọn tối đa 5; vị trí GPS gửi qua `PUT /me/location`, không có GPS thì dùng toạ độ thành phố.

## 2. Bộ lọc (`preferences`)

Tạo **tự động** khi hồ sơ vừa đủ ngày sinh + giới tính ([profile.service.ts:145-160](../../src/modules/profile/profile.service.ts#L145-L160)):

| Trường | Mặc định | Thanh lọc màn 5.1 |
|---|---|---|
| `minAge`, `maxAge` | tuổi − 5 (≥ 18), tuổi + 5 (**≤ 60**, đổi 13/11 cho khớp thanh 18–60) | 18–60 |
| `maxDistanceKm` | 15 | 1–50 |
| `interestedIn` | Nam → Nữ, Nữ → Nam, Khác → tất cả (Figma chưa có chỗ chọn) | |
| `minHeightCm`, `maxHeightCm` | null = không lọc | 140–200; Android gửi null khi để cả khoảng |
| sở thích | rỗng = không lọc | ≤ 5 |

`upsert … update: {}`: chỉ tạo nếu chưa có, không ghi đè bộ lọc người dùng đã sửa.

## 3. Câu SQL Khám phá, từng khối

[discover.service.ts:26-82](../../src/modules/discover/discover.service.ts#L26-L82). Ví dụ số: người xem là **Ngọc Trâm** (nữ, 21 tuổi, GPS cách UIT 0,6 km, sở thích Lập trình / Cà phê / Ẩm thực, bộ lọc 18–30, 15 km, thích Nam).

### Khối `me`: thông tin của tôi, tính một lần

```sql
WITH me AS (
  SELECT COALESCE(p.latitude, c.latitude) AS lat,       -- GPS, không có thì toạ độ thành phố
         COALESCE(p.longitude, c.longitude) AS lng,
         date_part('year', age(p.birth_date))::int AS age,
         (SELECT count(*) FROM user_interests WHERE user_id = p.user_id)::int AS interest_count
  FROM profiles p LEFT JOIN cities c ON c.id = p.city_id
  WHERE p.user_id = $1
)
```

- `COALESCE(a, b)`: giá trị đầu không null. Có GPS thì dùng GPS, không thì thành phố.
- `age(birth_date)` trả khoảng thời gian (interval) kiểu "21 years 5 mons 3 days"; `date_part('year', …)` lấy số năm → **21**. Tính trong SQL để lọc được bằng `WHERE`, không phải kéo hết về rồi lọc bằng JS.
- `::int` là ép kiểu PostgreSQL (count trả bigint, Prisma sẽ nhận thành BigInt khó dùng).

Trâm: `lat 10.8754, lng 106.8031, age 21, interest_count 3`.

### Khối `cand`: ứng viên và các số tính sẵn

```sql
cand AS (
  SELECT p.user_id AS id,
         date_part('year', age(p.birth_date))::int AS age,
         CASE WHEN me.lat IS NULL OR COALESCE(p.latitude, c.latitude) IS NULL THEN NULL
              ELSE 2 * 6371 * asin(sqrt( power(sin(radians(lat2 - lat1)/2), 2)
                   + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1)/2), 2) ))
         END AS distance_km,                                           -- Haversine
         (SELECT count(*) FROM user_interests ui WHERE ui.user_id = p.user_id
            AND ui.interest_id IN (SELECT interest_id FROM user_interests WHERE user_id = $1))::int AS common,
         me.age AS my_age, me.interest_count
  FROM profiles p LEFT JOIN cities c ON c.id = p.city_id CROSS JOIN me
  WHERE p.user_id <> $1
    AND p.birth_date IS NOT NULL                                       -- hồ sơ hoàn tất
    AND p.gender = ANY($interestedIn)                                  -- đúng giới tính muốn gặp
    AND ($minHeight IS NULL OR p.height_cm >= $minHeight)              -- có lọc chiều cao thì người chưa nhập bị loại
    AND ($maxHeight IS NULL OR p.height_cm <= $maxHeight)
    AND (cardinality($filterIds) = 0 OR EXISTS (SELECT 1 FROM user_interests ui
          WHERE ui.user_id = p.user_id AND ui.interest_id = ANY($filterIds)))   -- lọc sở thích nếu có
    AND (me.lat IS NULL OR COALESCE(p.latitude, c.latitude) IS NOT NULL)        -- (13/11) tôi có vị trí → ẩn người không có
    AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_id = $1 AND s.target_id = p.user_id)   -- chưa vuốt
    AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = p.user_id)
                                              OR (b.blocker_id = p.user_id AND b.blocked_id = $1))  -- không chặn 2 chiều
)
```

**Haversine** là công thức khoảng cách giữa 2 điểm trên mặt cầu bán kính R = 6371 km theo kinh / vĩ độ (radian). Sai số dưới 0,5% cho khoảng cách vài chục km, quá đủ cho "trong 15 km". Tính trong SQL vì chỉ thế mới `WHERE distance_km <= 15` được.

**`NULL` trong `WHERE`**: mọi so sánh với NULL cho "không biết", và `WHERE` chỉ giữ dòng **đúng**. Nên `p.height_cm >= 160` tự loại người chưa nhập chiều cao khi có lọc; còn `$minHeight IS NULL OR …` cho qua hết khi không lọc. Đó là cách cùng một câu SQL phục vụ cả "có lọc" và "không lọc" mà không phải ghép chuỗi.

**`cardinality(mảng)`**: số phần tử. Bộ lọc sở thích rỗng → `cardinality = 0` → điều kiện đúng với mọi người (không lọc). Có sở thích → phải có ít nhất 1 trùng.

**Dòng mới 13/11**: nếu **tôi** có vị trí mà ứng viên không có GPS lẫn thành phố, trước đây họ vẫn hiện (distance null) ở mọi nơi trên cả nước. Giờ họ bị ẩn; chỉ khi tôi cũng không có vị trí thì mới thấy nhau (test "ứng viên không có vị trí").

Với Trâm, ứng viên **Hoàng Phúc** (nam, 22, cách UIT 0,5 km, Lập trình / Game / Nấu ăn): `age 22, distance_km ≈ 1.0, common 1`.

### Khối cuối: chấm điểm, lọc tuổi / khoảng cách, sắp, cắt trang

```sql
SELECT id, age, round(distance_km::numeric, 1)::float AS "distanceKm",
       round( CASE WHEN interest_count = 0 THEN 0 ELSE 50.0 * common / interest_count END
            + CASE WHEN distance_km IS NULL THEN 0 ELSE 35.0 * greatest(0, 1 - distance_km / $maxDistance) END
            + 15.0 * greatest(0, 1 - abs(age - my_age)::numeric / greatest(1, $maxAge - my_age, my_age - $minAge))
       )::int AS compatibility
FROM cand
WHERE age BETWEEN $minAge AND $maxAge
  AND (distance_km IS NULL OR distance_km <= $maxDistance)
ORDER BY compatibility DESC, id
LIMIT $limit + 1 OFFSET $offset
```

## 4. Điểm tương hợp 50 / 35 / 15 với số thật

| Thành phần | Công thức | Hoàng Phúc | Nhật Minh (22, 4,1 km, chung 1: Cà phê) |
|---|---|---|---|
| Sở thích (50) | 50 × (chung / số sở thích của tôi) | 50 × 1/3 = **16,7** | 50 × 1/3 = 16,7 |
| Khoảng cách (35) | 35 × (1 − d / maxDistance), không âm | 35 × (1 − 1,0/15) = **32,7** | 35 × (1 − 4,1/15) = 25,4 |
| Tuổi (15) | 15 × (1 − \|tuổi − tuổi tôi\| / biên), biên = max(1, maxAge − tôi, tôi − minAge) = max(1, 9, 3) = 9 | 15 × (1 − 1/9) = **13,3** | 13,3 |
| **Tổng** | | **63** | 55 |

Phúc gần hơn nên đứng trước dù chung sở thích bằng nhau. Trong seed ngày 13/11, Khám phá của Trâm trả `Minh Khang 74đ 1,5 km` đầu bảng vì chung 2/3 sở thích (33,3 điểm) bù lại xa hơn.

Vì sao chia cho **số sở thích của tôi** mà không phải của họ: để người chọn ít sở thích không bị thiệt, và điểm phản ánh "bao nhiêu phần sở thích của **tôi** được họ chia sẻ".

## 5. Ghép với thẻ và phân trang

SQL chỉ trả `id, age, distanceKm, compatibility` (nhẹ). Phần hồ sơ (tên, ảnh, sở thích kèm cờ `isCommon`) lấy bằng `loadCards(viewerId, ids)` ([user-card.ts](../../src/modules/users/user-card.ts)), dùng chung cho match, chat, tìm kiếm… Ghép lại theo thứ tự điểm ([discover.service.ts:84-96](../../src/modules/discover/discover.service.ts#L84-L96)).

`LIMIT limit + 1`: lấy **dư 1 dòng** chỉ để biết còn trang sau không (`hasMore = rows.length > limit`), rồi cắt bỏ. Rẻ hơn một câu `COUNT(*)` riêng. Mọi danh sách trong app dùng đúng kiểu này.

Khám phá dùng `offset` (không dùng con trỏ như chat) vì danh sách thay đổi theo từng lượt vuốt: người đã vuốt tự biến mất khỏi kết quả nên trang sau không lặp.

## Câu hỏi thầy có thể hỏi

**Gợi ý đối tượng lọc theo gì?**
Loại: chính mình, hồ sơ chưa hoàn tất, đã vuốt, có chặn (2 chiều), không có vị trí khi tôi có. Giữ: đúng giới tính muốn gặp, tuổi trong khoảng, chiều cao trong khoảng nếu có lọc, ≤ khoảng cách tối đa, có ít nhất 1 sở thích trùng nếu bộ lọc chọn sở thích.

**Khoảng cách tính thế nào, chính xác không?**
Haversine trên toạ độ GPS (hoặc toạ độ thành phố nếu không có GPS), ngay trong SQL. Sai số dưới 0,5%; toạ độ thành phố là tâm hành chính nên chỉ gần đúng.

**Điểm tương hợp?**
0–100 = 50 × tỉ lệ sở thích chung + 35 × độ gần + 15 × độ gần tuổi, tính lúc truy vấn, không lưu. Sắp giảm dần.

**Vì sao viết SQL tay thay vì Prisma?**
Prisma không có hàm lượng giác, `age()`, hay điều kiện tùy biến trên mảng. `$queryRaw` với `${}` vẫn tham số hóa nên không bị SQL injection.

**Người chưa nhập chiều cao có hiện không?**
Không lọc chiều cao: hiện. Có lọc: ẩn, vì không biết họ cao bao nhiêu để so (NULL không thỏa `>=`).

**Nếu nhiều người dùng thì câu SQL này có chậm không?**
Với vài nghìn hồ sơ vẫn vài chục ms nhờ index `(gender, birth_date)`, `(city_id)` và các `NOT EXISTS` dùng index của `swipes`, `blocks`. Lớn hơn thì cần PostGIS hoặc lọc theo ô lưới trước khi tính Haversine.
