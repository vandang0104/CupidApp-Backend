# Giải thích chi tiết: thuật toán Khám phá (`discover.service.ts`)

File được giải thích: [src/modules/discover/discover.service.ts](../src/modules/discover/discover.service.ts) (127 dòng).
Đây là "bộ não" của nửa trên màn Home: chọn ra **ai** được hiện cho người dùng vuốt, **thứ tự** hiện thế nào, và mỗi thẻ chứa **những gì**.

Cách đọc tài liệu này:

1. Đọc mục 1–2 để biết hàm phải làm gì và chia làm mấy giai đoạn.
2. Mở file code bên cạnh, đọc mục 3–6 theo từng dòng.
3. Mục 7 chạy thử bằng tay một ví dụ có số liệu thật. **Mục này quan trọng nhất**, nên làm theo bằng giấy bút.
4. Mục 10 có câu hỏi tự kiểm tra. Trả lời được hết thì bạn đã hiểu file này.

---

## 1. Bài toán

**Đầu vào:**

| Tham số | Ý nghĩa | Ví dụ |
|---|---|---|
| `userId` | Người đang mở màn Khám phá (lấy từ token qua `currentUserId`) | id của Linh |
| `limit` | Mỗi trang lấy bao nhiêu thẻ (1–30, mặc định 10) | `10` |
| `offset` | Bỏ qua bao nhiêu thẻ đầu (để lấy trang sau) | `0` |

**Đầu ra:**

```jsonc
{
  "preferences": { "minAge": 20, "maxAge": 30, "maxDistanceKm": 15 }, // để hiện chip ở Home
  "items": [ /* các thẻ người được gợi ý, đã xếp theo điểm giảm dần */ ],
  "hasMore": true                                                       // còn trang sau không
}
```

**Yêu cầu nghiệp vụ** (theo phạm vi chức năng P0 và Figma):

- Chỉ gợi ý người **khớp bộ lọc** của mình: giới tính muốn gặp, độ tuổi, chiều cao, khoảng cách, sở thích.
- **Không** gợi ý: chính mình, người chưa làm xong hồ sơ, người mình đã vuốt, người có chặn (block) với mình theo **cả hai chiều**.
- Mỗi người có **điểm tương hợp 0–100**, và người điểm cao hiện trước (ranking).

---

## 2. Bức tranh tổng thể: 3 giai đoạn

```
┌─ Giai đoạn 1: Chuẩn bị (dòng 19–21) ─────────────────────────────┐
│  Hồ sơ đã đủ chưa? Lấy bộ lọc của tôi.                             │
└──────────────────────────────────────────────────────────────────┘
                 ↓
┌─ Giai đoạn 2: Một câu SQL (dòng 23–77) ──────────────────────────┐
│  Trong DATABASE: lọc ứng viên → tính khoảng cách → chấm điểm       │
│  → sắp xếp → cắt đúng một trang.                                   │
│  Kết quả: chỉ có [id, tuổi, khoảng cách, điểm] của ~10 người.      │
└──────────────────────────────────────────────────────────────────┘
                 ↓
┌─ Giai đoạn 3: Ghép thẻ bằng JavaScript (dòng 79–126) ─────────────┐
│  Lấy thêm tên, ảnh, sở thích của ~10 người đó → đánh dấu sở thích  │
│  chung → trả về đúng dạng DiscoverResponse.                        │
└──────────────────────────────────────────────────────────────────┘
```

**Vì sao tách giai đoạn 2 và 3?** Giai đoạn 2 phải làm việc với **tất cả** người dùng (lọc, tính, sắp xếp), nên chỉ lấy vài cột nhỏ cho nhẹ. Giai đoạn 3 chỉ làm với **10 người** đã được chọn, nên lấy thêm dữ liệu nặng (ảnh, sở thích) cũng không tốn kém. Đây là một nguyên tắc chung khi làm việc với DB: **lọc trước trên dữ liệu nhỏ, lấy chi tiết sau trên số ít**.

---

## 3. Đầu file

```ts
import { prisma } from "../../lib/prisma.js";
import { getPreferences, requireCompletedProfile } from "../profile/profile.service.js";
```

- `prisma`: client kết nối PostgreSQL, dùng chung cho cả app.
- Hai hàm lấy từ module **profile**: Khám phá không tự đọc bảng `preferences` mà **dùng lại** logic của module hồ sơ. Luật "thế nào là hồ sơ hoàn tất" và "bộ lọc mặc định" chỉ được viết ở **một chỗ**.

```ts
type Row = { id: string; age: number; distanceKm: number | null; compatibility: number };
```

Đây là **kiểu dữ liệu của mỗi dòng** mà câu SQL ở giai đoạn 2 trả về. `$queryRaw` không tự biết SQL trả về gì, nên mình phải tự khai báo cho TypeScript. Lưu ý: đây chỉ là **lời hứa** với TypeScript, không có gì kiểm tra lúc chạy. Nếu sửa SQL mà quên sửa `Row`, TypeScript sẽ không phát hiện ra.

---

## 4. Giai đoạn 1: Chuẩn bị (dòng 18–21)

```ts
export async function discover(userId: string, limit: number, offset: number) {
  await requireCompletedProfile(userId);
```

**Cửa chặn đầu tiên.** Nếu hồ sơ chưa có ngày sinh **hoặc** giới tính thì ném `409 PROFILE_INCOMPLETE`, và hàm dừng ở đây. Lý do: thiếu tuổi thì không biết tuổi của mình để tính độ chênh tuổi, thiếu giới tính thì không có bộ lọc mặc định. Hàm này còn **tự tạo bộ lọc mặc định** (tuổi ±5, trong 15 km, Nam↔Nữ) nếu người dùng chưa từng có bộ lọc.

```ts
  const pref = await getPreferences(userId);
```

Lấy bộ lọc đã lưu, có dạng:

```js
pref = {
  minAge: 20, maxAge: 30,
  minHeightCm: null, maxHeightCm: null,   // null = không lọc chiều cao
  maxDistanceKm: 15,
  interestedIn: ["MALE"],                  // giới tính muốn gặp
  interests: [{ id: 3, name: "du lịch", icon: ... }], // sở thích trong BỘ LỌC
}
```

```ts
  const filterIds = pref.interests.map((i) => i.id);
```

Chỉ lấy **id** của các sở thích trong bộ lọc, ví dụ `[{id:3,...},{id:7,...}]` thành `[3, 7]`. SQL ở dưới chỉ cần id để so sánh.

> Đừng nhầm: `filterIds` là sở thích **trong bộ lọc** ("tôi muốn gặp người thích gì"), lấy từ bảng `preference_interests`. Còn sở thích **của tôi** ("tôi thích gì") nằm ở bảng `user_interests`, và SQL tự đọc bảng đó để chấm điểm.

---

## 5. Giai đoạn 2: Câu SQL (dòng 23–77)

### 5.1. Vì sao viết SQL tay mà không dùng `prisma.profile.findMany`?

Prisma viết được các điều kiện lọc đơn giản, nhưng **không** làm được:

- **tính toán** trên từng dòng (công thức Haversine, công thức điểm);
- **sắp xếp theo một giá trị vừa tính ra** (`ORDER BY compatibility`);
- rồi mới cắt trang (`LIMIT/OFFSET`).

Nếu cố dùng Prisma, ta phải tải **tất cả** ứng viên về Node, tính bằng JavaScript, sắp xếp, rồi mới cắt lấy 10 người. Có 10.000 người dùng là tải về 10.000 dòng chỉ để dùng 10. Viết SQL thì DB làm hết, và chỉ gửi về đúng 11 dòng.

### 5.2. `$queryRaw` và các `${...}`: an toàn trước SQL injection

```ts
const rows = await prisma.$queryRaw<Row[]>`  ...SQL...  WHERE p.user_id = ${userId}::uuid  ...`;
```

Dấu `` ` `` mở đầu một **tagged template** (chuỗi mẫu gắn hàm). Nhìn thì giống ghép chuỗi, nhưng Prisma **không** ghép giá trị vào câu SQL. Nó biến mỗi `${...}` thành một **tham số** (`$1`, `$2`, …) và gửi giá trị **riêng**:

```
Câu gửi DB:  ... WHERE p.user_id = $1::uuid ...
Tham số:     $1 = "c7d1-...-uuid-của-Linh"
```

Nhờ vậy, kể cả khi giá trị chứa ký tự nguy hiểm như `'; DROP TABLE users; --`, DB vẫn chỉ coi đó là **dữ liệu**, không bao giờ chạy nó như lệnh. Đây gọi là **truy vấn có tham số** (parameterized query), cách chống SQL injection chuẩn.

> ⚠️ Prisma còn có `$queryRawUnsafe(chuỗi)`. Đừng bao giờ dùng nó với chuỗi tự ghép từ dữ liệu người dùng.

`<Row[]>` báo cho TypeScript biết kết quả là một mảng `Row`.

### 5.3. Cấu trúc: CTE 3 tầng

Câu SQL có dạng:

```sql
WITH me   AS ( ... ),      -- tầng 1: thông tin của TÔI (1 dòng)
     cand AS ( ... )       -- tầng 2: các ỨNG VIÊN đã qua lọc cứng + các giá trị tính sẵn
SELECT ... FROM cand ...   -- tầng 3: chấm điểm, lọc tuổi/khoảng cách, sắp xếp, cắt trang
```

`WITH ... AS (...)` là **CTE** (Common Table Expression): đặt tên cho một kết quả trung gian, giống khai báo một biến bảng tạm, để tầng sau dùng lại.

**Vì sao phải chia tầng?** Vì một luật của SQL: **tên tạm (alias) đặt trong `SELECT` không dùng được trong `WHERE` cùng tầng.**

```sql
-- ✗ SAI: distance_km chưa tồn tại lúc WHERE chạy
SELECT 2 * 6371 * asin(...) AS distance_km FROM profiles WHERE distance_km <= 15;

-- ✔ ĐÚNG: tính ở tầng trong, lọc ở tầng ngoài
WITH cand AS (SELECT 2 * 6371 * asin(...) AS distance_km FROM profiles)
SELECT * FROM cand WHERE distance_km <= 15;
```

Nếu không chia tầng, công thức Haversine dài 4 dòng sẽ phải viết lặp lại ở `SELECT`, `WHERE` và trong công thức điểm.

### 5.4. Tầng 1: `me`, thông tin của tôi (dòng 24–31)

```sql
WITH me AS (
  SELECT COALESCE(p.latitude, c.latitude)   AS lat,
         COALESCE(p.longitude, c.longitude) AS lng,
         date_part('year', age(p.birth_date))::int AS age,
         (SELECT count(*) FROM user_interests WHERE user_id = p.user_id)::int AS interest_count
  FROM profiles p LEFT JOIN cities c ON c.id = p.city_id
  WHERE p.user_id = ${userId}::uuid
),
```

Đọc từ dưới lên, vì SQL thực chất chạy `FROM`/`WHERE` trước rồi mới tới `SELECT`:

| Dòng | Ý nghĩa |
|---|---|
| `FROM profiles p` | Lấy từ bảng hồ sơ, gọi tắt là `p` |
| `LEFT JOIN cities c ON c.id = p.city_id` | Ghép thêm thành phố của tôi (gọi tắt `c`). **LEFT** JOIN: không có thành phố thì vẫn giữ dòng hồ sơ, các cột của `c` là `NULL`. Nếu là JOIN thường (INNER), người không chọn thành phố sẽ **biến mất** |
| `WHERE p.user_id = ${userId}::uuid` | Chỉ lấy dòng của **tôi** → `me` có đúng **1 dòng** |
| `COALESCE(p.latitude, c.latitude) AS lat` | `COALESCE(a, b)` = lấy giá trị đầu tiên không `NULL` (giống `??` trong JS). Có GPS thì dùng GPS, không có thì dùng tọa độ trung tâm thành phố, không có cả hai thì `NULL` |
| `date_part('year', age(p.birth_date))::int` | `age(ngày sinh)` trả về khoảng thời gian, ví dụ "25 năm 7 tháng 21 ngày". `date_part('year', ...)` lấy **số năm tròn**: 25. Đúng cách tính tuổi thật (chưa tới sinh nhật thì chưa được tính thêm tuổi) |
| `(SELECT count(*) FROM user_interests ...) AS interest_count` | Tôi có **bao nhiêu sở thích**. Đây là một truy vấn con (subquery), dùng làm mẫu số của điểm sở thích |

### 5.5. Tầng 2: `cand`, ứng viên (dòng 32–62)

#### Phần `FROM`: lấy từ đâu

```sql
FROM profiles p
LEFT JOIN cities c ON c.id = p.city_id
CROSS JOIN me
```

- `profiles p`: **mọi** hồ sơ trong hệ thống (sẽ được lọc bớt ở `WHERE`).
- `LEFT JOIN cities c`: thành phố của **ứng viên** (khác với `c` ở tầng `me`, vì mỗi CTE có phạm vi tên riêng).
- `CROSS JOIN me`: ghép **mọi** dòng với **mọi** dòng của `me`. `me` chỉ có 1 dòng, nên tác dụng là **gắn thông tin của tôi vào từng ứng viên**. Nhờ vậy mỗi dòng ứng viên đều có sẵn `me.lat`, `me.age`… để tính khoảng cách và độ chênh tuổi.

```
Trước CROSS JOIN:   [Minh | 27 | ...]   [Tuấn | 24 | ...]
Sau CROSS JOIN:     [Minh | 27 | ... | me.lat | me.age=25 | ...]
                    [Tuấn | 24 | ... | me.lat | me.age=25 | ...]
```

#### Phần `WHERE`: lọc cứng, ai bị loại (dòng 50–61)

Mỗi điều kiện nối bằng `AND`, nên ứng viên phải qua **tất cả** mới được giữ lại.

```sql
WHERE p.user_id <> ${userId}::uuid
```
Loại **chính mình**. `<>` nghĩa là "khác".

```sql
  AND p.birth_date IS NOT NULL
```
Loại người **chưa có ngày sinh**, tức là chưa xong onboarding.

```sql
  AND p.gender = ANY(${pref.interestedIn}::"Gender"[])
```
Giới tính của ứng viên phải nằm trong danh sách tôi muốn gặp. `x = ANY(mảng)` nghĩa là "x bằng **một phần tử bất kỳ** trong mảng", giống `mảng.includes(x)` trong JS.
- `::"Gender"[]`: ép mảng JS `["MALE"]` thành **mảng enum `Gender`** của PostgreSQL. Phải có dấu nháy kép vì tên enum có chữ hoa: PostgreSQL tự đổi tên không có nháy thành chữ thường.
- Mẹo ngầm: người **chưa có giới tính** (`gender = NULL`) cũng bị loại ở đây, vì `NULL = ANY(...)` cho ra `NULL`, mà `WHERE` chỉ giữ những dòng `TRUE`. Như vậy hai dòng này loại hết người chưa xong hồ sơ.

```sql
  AND (${pref.minHeightCm}::int IS NULL OR p.height_cm >= ${pref.minHeightCm}::int)
  AND (${pref.maxHeightCm}::int IS NULL OR p.height_cm <= ${pref.maxHeightCm}::int)
```
Lọc chiều cao, mỗi dòng là một chuỗi `OR` gồm 2 vế. Chỉ cần **một** vế đúng là qua:

| Vế | Đúng khi | Ý nghĩa |
|---|---|---|
| `minHeightCm IS NULL` | Tôi **không đặt** chiều cao tối thiểu | Không lọc |
| `p.height_cm >= minHeightCm` | Ứng viên đủ cao | Qua |

Ứng viên **chưa nhập** chiều cao (bỏ qua màn 4.5) có `height_cm = NULL`. So sánh `NULL >= 155` cho ra `NULL`, mà `WHERE` chỉ giữ dòng `TRUE`, nên người này bị loại khi tôi có đặt chiều cao, và vẫn hiện khi tôi không đặt. Android gửi `null` cả hai đầu khi để nguyên khoảng 140–200, nên người chưa từng chỉnh thanh chiều cao không bị mất ai.

`::int` cần có vì khi tham số là `null`, PostgreSQL không đoán được kiểu của nó, nên phải nói rõ "đây là số nguyên".

```sql
  AND (cardinality(${filterIds}::int[]) = 0 OR EXISTS (
        SELECT 1 FROM user_interests ui
        WHERE ui.user_id = p.user_id AND ui.interest_id = ANY(${filterIds}::int[])))
```
Lọc theo **sở thích trong bộ lọc**:
- `cardinality(mảng)` = số phần tử. Bằng 0 nghĩa là bộ lọc không chọn sở thích nào, nên **không lọc**.
- Ngược lại, `EXISTS (...)` hỏi: ứng viên có **ít nhất một** sở thích nằm trong `filterIds` không? `EXISTS` dừng ngay khi tìm thấy dòng đầu tiên, nên rất nhanh. `SELECT 1` vì chỉ cần biết "có hay không", không cần lấy dữ liệu.

```sql
  AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_id = ${userId}::uuid AND s.target_id = p.user_id)
```
Loại người **tôi đã vuốt** (Thích hoặc Bỏ qua). Chỉ xét **một chiều**: người đã vuốt **tôi** vẫn hiện bình thường. Phải như vậy, vì nếu họ đã thích tôi thì tôi càng cần thấy họ để có thể match. Câu này chạy nhanh nhờ index duy nhất `(swiper_id, target_id)`.

```sql
  AND NOT EXISTS (SELECT 1 FROM blocks b
        WHERE (b.blocker_id = ${userId}::uuid AND b.blocked_id = p.user_id)
           OR (b.blocker_id = p.user_id AND b.blocked_id = ${userId}::uuid))
```
Loại người có chặn liên quan tới tôi, **cả hai chiều**: tôi chặn họ, **hoặc** họ chặn tôi. Người đã bị chặn thì không được thấy nhau nữa, dù ai là người bấm chặn.

#### Phần `SELECT`: các giá trị tính sẵn cho mỗi ứng viên (dòng 33–46)

```sql
SELECT p.user_id AS id,
       date_part('year', age(p.birth_date))::int AS age,
```
id và tuổi của ứng viên, cách tính giống tầng `me`.

```sql
       CASE WHEN me.lat IS NULL OR COALESCE(p.latitude, c.latitude) IS NULL THEN NULL
       ELSE 2 * 6371 * asin(sqrt(
              power(sin(radians(COALESCE(p.latitude, c.latitude) - me.lat) / 2), 2)
              + cos(radians(me.lat)) * cos(radians(COALESCE(p.latitude, c.latitude)))
              * power(sin(radians(COALESCE(p.longitude, c.longitude) - me.lng) / 2), 2)))
       END AS distance_km,
```
**Khoảng cách (km)** giữa tôi và ứng viên. `CASE WHEN ... THEN ... ELSE ... END` là `if/else` của SQL:
- Nếu **tôi** hoặc **ứng viên** không có tọa độ (cả GPS lẫn thành phố) thì `NULL`, tức là không biết khoảng cách.
- Ngược lại, tính bằng **công thức Haversine** (giải thích kỹ ở mục 5.7).

Tọa độ của ứng viên cũng dùng `COALESCE`: có GPS thì dùng GPS, không có thì dùng tọa độ thành phố.

```sql
       (SELECT count(*) FROM user_interests ui
         WHERE ui.user_id = p.user_id
           AND ui.interest_id IN (SELECT interest_id FROM user_interests WHERE user_id = ${userId}::uuid)
       )::int AS common,
```
**Số sở thích chung**: đếm những sở thích của ứng viên (`ui.user_id = p.user_id`) **mà cũng nằm trong** danh sách sở thích của tôi (`IN (...)`). Đây là phép **giao** hai tập hợp.

```
Tôi:      {du lịch, cà phê, đọc sách, gym}
Minh:     {du lịch, cà phê, bóng đá}
common  = |{du lịch, cà phê}| = 2
```

```sql
       me.age AS my_age,
       me.interest_count
```
Mang tuổi của tôi và số sở thích của tôi theo xuống tầng 3 để dùng trong công thức điểm.

### 5.6. Tầng 3: chấm điểm, lọc, sắp xếp, cắt trang (dòng 63–76)

Câu `SELECT` cuối cùng chạy trên `cand`. Theo thứ tự SQL thực sự chạy:

**① `FROM cand` + `WHERE`: lọc tuổi và khoảng cách**

```sql
FROM cand
WHERE age BETWEEN ${pref.minAge} AND ${pref.maxAge}
  AND (distance_km IS NULL OR distance_km <= ${pref.maxDistanceKm})
```
- `BETWEEN a AND b` tính **cả hai đầu**: `20 ≤ age ≤ 30`.
- Khoảng cách: **không biết** khoảng cách (`NULL`) thì vẫn giữ, chứ không loại người chỉ vì họ chưa bật GPS hay chưa chọn thành phố. Biết thì phải trong phạm vi.
- Hai điều kiện này nằm ở tầng 3 (không nằm ở `cand`) vì `age` và `distance_km` là tên tạm vừa đặt ở `cand`. Đây chính là luật alias ở mục 5.3.

**② `SELECT`: tính các cột trả về**

```sql
SELECT id,
       age,
       round(distance_km::numeric, 1)::float AS "distanceKm",
```
Làm tròn khoảng cách còn **1 chữ số thập phân** (`9.3184...` thành `9.3`). Có 3 chi tiết kỹ thuật ở dòng này:
- `::numeric`: hàm `round(x, 1)` (làm tròn tới n chữ số) trong PostgreSQL **chỉ** nhận kiểu `numeric`, không nhận số thực `double`. Nên phải đổi kiểu trước.
- `::float`: đổi lại thành số thực. Nếu để `numeric`, Prisma sẽ trả về object `Decimal` thay vì `number` thường của JS.
- `"distanceKm"` có nháy kép: để **giữ chữ K hoa**. Không có nháy thì PostgreSQL đổi thành `distancekm`, không khớp với `Row.distanceKm` trong TypeScript.

```sql
       round(
         CASE WHEN interest_count = 0 THEN 0 ELSE 50.0 * common / interest_count END
         + CASE WHEN distance_km IS NULL THEN 0
                ELSE 35.0 * greatest(0, 1 - distance_km / ${pref.maxDistanceKm}) END
         + 15.0 * greatest(0, 1 - abs(age - my_age)::numeric
             / greatest(1, ${pref.maxAge}::int - my_age, my_age - ${pref.minAge}::int))
       )::int AS compatibility
```
**Điểm tương hợp**, giải thích kỹ ở mục 5.8.

**③ `ORDER BY`: sắp xếp**

```sql
ORDER BY compatibility DESC, id
```
Điểm **cao trước** (`DESC` = giảm dần). Hai người **bằng điểm** thì xếp theo `id`. Thêm `id` vào là để thứ tự **luôn cố định**: nếu chỉ `ORDER BY compatibility`, những người bằng điểm có thể bị DB xếp **khác nhau** giữa các lần chạy, và phân trang bằng `OFFSET` sẽ lặp hoặc sót người.

**④ `LIMIT` / `OFFSET`: cắt trang**

```sql
LIMIT ${limit + 1} OFFSET ${offset}
```
Bỏ qua `offset` dòng đầu, rồi lấy `limit + 1` dòng. Lấy **dư 1 dòng** là mẹo để biết còn trang sau không (mục 6.1).

### 5.7. Công thức Haversine: tính khoảng cách trên mặt cầu

**Vấn đề:** Tọa độ GPS là **góc** (độ), không phải mét. Trái Đất lại **cong**, nên không dùng Pythagoras trên mặt phẳng được, nhất là khi hai điểm ở xa nhau.

**Công thức** (coi Trái Đất là hình cầu bán kính R = 6371 km; φ là vĩ độ, λ là kinh độ, tính bằng **radian**):

```
a = sin²(Δφ / 2) + cos(φ₁) · cos(φ₂) · sin²(Δλ / 2)
d = 2 · R · arcsin(√a)
```

Đối chiếu với SQL:

| Toán | SQL |
|---|---|
| Đổi độ sang radian | `radians(...)`: các hàm `sin`/`cos` làm việc với radian (180° = π rad) |
| `sin²(Δφ/2)` | `power(sin(radians(lat2 - lat1) / 2), 2)` |
| `cos(φ₁)·cos(φ₂)` | `cos(radians(me.lat)) * cos(radians(lat2))` |
| `sin²(Δλ/2)` | `power(sin(radians(lng2 - me.lng) / 2), 2)` |
| `2·R·arcsin(√a)` | `2 * 6371 * asin(sqrt(...))` |

**Hiểu bằng trực giác:**
- Phần `sin²(Δφ/2)` đo độ lệch theo hướng **Bắc–Nam**.
- Phần `sin²(Δλ/2)` đo độ lệch theo hướng **Đông–Tây**, nhưng được **nhân với `cos(vĩ độ)`**. Lý do: các đường kinh tuyến **chụm lại** khi đi về hai cực. Ở xích đạo, 1° kinh độ ≈ 111 km. Ở vĩ độ của Việt Nam (~10–21°) thì ≈ 104–109 km. Ở gần Bắc Cực thì gần bằng 0.
- `arcsin` và nhân `2R` đổi kết quả từ "góc ở tâm Trái Đất" thành **độ dài cung** trên bề mặt.

**Ví dụ tính tay:** Linh ở (10.7769, 106.7009), Minh ở (10.8039, 106.7009), cùng kinh độ:

```
Δφ = 10.8039 − 10.7769 = 0.0270° = 0.0270 × π/180 = 0.000471 rad
Δλ = 0  →  vế thứ hai = 0
a  = sin²(0.000471 / 2) = sin²(0.0002356) ≈ 5.55 × 10⁻⁸
√a ≈ 0.0002356 ;  arcsin(0.0002356) ≈ 0.0002356
d  = 2 × 6371 × 0.0002356 ≈ 3.0 km
```

Sai số vì Trái Đất thực ra hơi dẹt (không tròn hẳn) chỉ khoảng 0,5%, nên với app hẹn hò thì không đáng kể.

### 5.8. Điểm tương hợp (0–100)

```
điểm = điểm sở thích (tối đa 50) + điểm khoảng cách (tối đa 35) + điểm tuổi (tối đa 15)
```

| Phần | Công thức SQL | Ý nghĩa | Trường hợp đặc biệt |
|---|---|---|---|
| **Sở thích** (50) | `50.0 * common / interest_count` | Tỉ lệ sở thích **của tôi** mà người kia cũng có. Có cả 4/4 thì được 50 | Tôi chưa có sở thích nào (`interest_count = 0`) thì 0 điểm, và nhờ vậy cũng **tránh được phép chia cho 0** |
| **Khoảng cách** (35) | `35.0 * greatest(0, 1 - distance_km / maxDistanceKm)` | Ở **ngay cạnh** thì được 35 điểm, ở đúng **mép phạm vi** thì 0 điểm, giảm **đều** theo khoảng cách | Không biết khoảng cách thì 0 điểm. `greatest(0, …)` chặn số âm (thực ra ở bước ① đã loại người quá xa rồi, đây là lớp phòng hờ) |
| **Tuổi** (15) | `15.0 * greatest(0, 1 - abs(age - my_age)::numeric / greatest(1, maxAge - my_age, my_age - minAge))` | Bằng tuổi thì 15 điểm, giảm **đều** tới 0 điểm ở người xa tuổi mình nhất mà bộ lọc cho phép. Tôi 25 tuổi lọc 18–45 thì mốc là 20 năm, nên người 35 tuổi được 7.5 điểm | `abs()` = giá trị tuyệt đối, nên lớn hơn hay nhỏ hơn tuổi mình thì như nhau. `greatest(1, ...)` chặn phép chia cho 0 khi bộ lọc chỉ gồm đúng tuổi của mình (ví dụ 25–25) |

Biểu đồ của phần khoảng cách (với `maxDistanceKm = 15`):

```
điểm
 35 ┤●
    │  ●
    │     ●
17.5┤        ●            ← cách 7.5 km
    │           ●
    │              ●
  0 ┼────────────────●───→ km
    0              15
```

**Ba chi tiết dễ sai** trong công thức:

1. **`50.0` mà không phải `50`, và `abs(...)::numeric`.** Trong SQL, `số nguyên / số nguyên` là **chia lấy phần nguyên**: `2 / 4 = 0`. Viết `50.0` (số thập phân) thì cả phép tính thành số thập phân: `50.0 * 2 / 4 = 25.0`. Phần tuổi chia hai số nguyên nên phải ép `::numeric`. Nếu bỏ đi thì chênh 5 tuổi với mốc 10 ra `5 / 10 = 0`, tức là "không chênh", và được trọn 15 điểm. Lỗi này **không báo gì cả**, chỉ cho ra kết quả sai.
2. **`round(...)::int` ở ngoài cùng:** cộng 3 phần xong mới làm tròn **một lần**, rồi đổi sang số nguyên để app nhận số đẹp như `65`. Tổng này có kiểu số thực `double` (vì `distance_km` là `double`), nên giá trị đúng `.5` được làm tròn về **số chẵn gần nhất**: `63.5` thành `64`, còn `48.5` thành `48`.
3. **Tỉ lệ sở thích tính theo phía tôi:** mẫu số là số sở thích **của tôi**. Vì vậy điểm **không đối xứng**: Linh nhìn Minh có thể được 65, còn Minh nhìn Linh có thể được số khác. Đây là thiết kế "đối với **tôi**, người này hợp bao nhiêu", chấp nhận được với app gợi ý.

### 5.9. Tổng hợp các phép ép kiểu `::`

`::kiểu` là cách ép kiểu trong PostgreSQL. File này dùng nhiều vì 2 lý do: tham số từ JS gửi vào thường **không rõ kiểu**, và kiểu PostgreSQL trả về **không khớp** với kiểu của JS.

| Ép | Ở đâu | Vì sao |
|---|---|---|
| `::uuid` | `${userId}::uuid` | Tham số gửi vào là chuỗi, còn cột `user_id` có kiểu `uuid`. Phải cùng kiểu mới so sánh được |
| `::"Gender"[]` | `interestedIn` | Mảng chuỗi từ JS đổi thành mảng enum |
| `::int[]` | `filterIds` | Mảng số từ JS đổi thành mảng số nguyên |
| `::int` (tham số) | `minHeightCm` | Tham số có thể là `null`, phải nói rõ kiểu |
| `::int` (kết quả) | `count(*)::int`, `date_part(...)::int`, `round(...)::int` | `count(*)` trả về `bigint`, `date_part` trả về `double`. Prisma đổi `bigint` thành **`BigInt`** của JS, một kiểu số đặc biệt, **không** đưa vào `res.json()` được (sẽ báo lỗi). Ép về `int` thì nhận được `number` thường |
| `::numeric` / `::float` | `distance_km` | Để dùng được `round(x, 1)`, rồi trả về `number` thường thay vì `Decimal` |

---

## 6. Giai đoạn 3: Ghép thẻ bằng JavaScript (dòng 79–126)

Đến đây `rows` có tối đa `limit + 1` dòng, mỗi dòng chỉ có `{ id, age, distanceKm, compatibility }`, **đã xếp đúng thứ tự**.

### 6.1. Phân trang: `hasMore` (dòng 79–81)

```ts
const hasMore = rows.length > limit;   // xin 11 mà nhận đủ 11 → còn trang sau
const page = rows.slice(0, limit);     // cắt bỏ dòng thứ 11, chỉ trả 10
const ids = page.map((r) => r.id);     // danh sách id của trang này
```

Mẹo **"lấy dư 1"**: muốn biết còn dữ liệu không mà không phải chạy thêm `COUNT(*)`, chỉ cần xin thêm 1 dòng.

```
limit = 10, còn 25 người:  nhận 11 dòng → hasMore = true,  trả 10
limit = 10, còn  7 người:  nhận  7 dòng → hasMore = false, trả 7
limit = 10, còn 10 người:  nhận 10 dòng → hasMore = false, trả 10   ← chính xác, không báo "còn" sai
```

### 6.2. Lấy chi tiết song song: `Promise.all` (dòng 83–97)

```ts
const [profiles, myInterests] = await Promise.all([
  prisma.profile.findMany({ where: { userId: { in: ids } }, include: { ...city, ảnh, sở thích... } }),
  prisma.userInterest.findMany({ where: { userId }, select: { interestId: true } }),
]);
```

- **Truy vấn 1:** hồ sơ đầy đủ của **10 người** trong trang: thành phố, ảnh (xếp theo `position`), sở thích. `{ in: ids }` tương đương `WHERE user_id IN (...)` trong SQL.
- **Truy vấn 2:** id các sở thích **của tôi**, để lát nữa đánh dấu `isCommon`.

**`Promise.all([A, B])`** chạy A và B **cùng lúc**, rồi đợi **cả hai** xong. Hai truy vấn không phụ thuộc nhau, nên không có lý do gì để chạy lần lượt:

```
Lần lượt:   [── A: 8ms ──][── B: 3ms ──]       = 11ms
Song song:  [── A: 8ms ──]
            [─ B: 3ms ─]                        = 8ms
```

`const [profiles, myInterests] = ...` là **tách mảng**: phần tử 0 thành `profiles`, phần tử 1 thành `myInterests`, theo đúng thứ tự trong `Promise.all`. Nếu một trong hai truy vấn lỗi, `await` ném lỗi đó ra, và lỗi đi theo đúng đường về `errorHandler`.

### 6.3. Tra cứu nhanh: `Map` và `Set` (dòng 98–99)

```ts
const byId = new Map(profiles.map((p) => [p.userId, p]));
const mine = new Set(myInterests.map((i) => i.interestId));
```

**Vì sao cần `byId`?** `findMany({ in: ids })` **không giữ thứ tự** của `ids`. DB trả về theo thứ tự nào tiện cho nó. Mà thứ tự đúng (theo điểm) đang nằm trong `page`. Vì vậy ta duyệt `page` theo đúng thứ tự, rồi **tra** hồ sơ theo id:

```
page     = [Minh(65), Tuấn(64)]        ← thứ tự đúng
profiles = [Tuấn, Minh]                ← thứ tự lộn xộn
byId     = Map { "minh-id" → hồ sơ Minh, "tuan-id" → hồ sơ Tuấn }
```

`Map` tra cứu theo khóa **ngay lập tức**, không phải duyệt cả mảng như `profiles.find(...)`.

**`Set`** là tập hợp không trùng lặp, và `mine.has(id)` kiểm tra "có trong tập không" cũng ngay lập tức. Ví dụ: `mine = Set {3, 7, 9, 12}`.

### 6.4. Dựng từng thẻ (dòng 101–120)

```ts
const items = page.map((row) => {
  const p = byId.get(row.id)!;
```
Lấy hồ sơ đầy đủ của người này. Dấu `!` báo cho TypeScript "chắc chắn có", vì id lấy từ chính DB ở giai đoạn 2. (Trường hợp cực hiếm: người đó **xóa tài khoản** đúng trong vài mili-giây giữa giai đoạn 2 và 3. Khi đó `p` là `undefined`, và dòng sau sẽ lỗi 500. Có thể bỏ qua với đồ án.)

```ts
  const interests = p.user.interests
    .map((ui) => ({ ...ui.interest, isCommon: mine.has(ui.interest.id) }))
    .sort((a, b) => Number(b.isCommon) - Number(a.isCommon));
```
Xử lý sở thích của người này, qua 2 bước:
1. **`.map`**: với mỗi sở thích, chép `{ id, name, icon }` (`...ui.interest`) rồi thêm `isCommon`, nghĩa là sở thích này **có trong tập của tôi không**.
2. **`.sort`**: sở thích **chung lên trước**. Hàm so sánh trả số âm thì `a` đứng trước, dương thì `b` đứng trước. `Number(true) = 1`, `Number(false) = 0`:

   | a | b | `Number(b) - Number(a)` | Kết quả |
   |---|---|---|---|
   | chung | không chung | 0 − 1 = −1 | a lên trước |
   | không chung | chung | 1 − 0 = 1 | b lên trước |
   | giống nhau | giống nhau | 0 | Giữ nguyên thứ tự cũ (`sort` của JS là **ổn định**) |

   Lý do (theo comment): thẻ trên Figma chỉ đủ chỗ cho khoảng 3 chip, nên phải ưu tiên hiện **điểm chung** để người dùng thấy ngay "à, cùng thích du lịch".

```ts
  return {
    id: row.id,
    displayName: p.displayName,
    age: row.age,                 // lấy từ SQL, không trả ngày sinh để giữ riêng tư
    gender: p.gender!,            // "!": chắc chắn có, vì SQL đã loại người chưa có giới tính
    bio: p.bio,
    heightCm: p.heightCm,
    city: p.city,
    distanceKm: row.distanceKm,   // từ SQL
    compatibility: row.compatibility, // từ SQL
    photos: p.user.photos.map((photo) => ({ ...photo, isMain: photo.position === 0 })),
    interests,
  };
});
```
Ghép thành đúng dạng `DiscoverCard` (khai báo trong `discover.routes.ts` cho Swagger). Lấy từ 2 nguồn: `row` (kết quả tính toán của SQL) và `p` (dữ liệu hồ sơ). Ảnh `position = 0` được đánh dấu `isMain`, tức là ảnh chính.

### 6.5. Trả kết quả (dòng 122–126)

```ts
return {
  preferences: { minAge: pref.minAge, maxAge: pref.maxAge, maxDistanceKm: pref.maxDistanceKm },
  items,
  hasMore,
};
```
`preferences` chỉ gồm 3 số, đủ để Home hiện 2 chip "20–30 tuổi" và "Trong 15 km" mà không cần gọi thêm `GET /me/preferences`.

---

## 7. Chạy thử bằng tay từ đầu đến cuối

**Tôi là Linh:** Nữ, 25 tuổi, có GPS ở trung tâm TP.HCM (10.7769, 106.7009), sở thích `{du lịch, cà phê, đọc sách, gym}` → `interest_count = 4`.
**Bộ lọc của Linh:** muốn gặp `["MALE"]`, 18–35 tuổi, trong 15 km, không lọc chiều cao, không lọc sở thích.

**Các hồ sơ trong hệ thống:**

| Người | Giới tính | Tuổi | Vị trí | Sở thích | Ghi chú |
|---|---|---|---|---|---|
| Minh | Nam | 27 | GPS (10.8039, 106.7009) | du lịch, cà phê, bóng đá | |
| Tuấn | Nam | 24 | Không GPS, không thành phố | du lịch, cà phê, đọc sách, gym | |
| Hùng | Nam | 29 | Không GPS, chọn Hà Nội | gym | |
| Quang | Nam | 38 | GPS gần Linh | du lịch | |
| Bảo | Nam | 26 | GPS gần Linh | cà phê | Bảo đã **chặn** Linh |
| Lan | Nữ | 25 | GPS gần Linh | du lịch | |
| Khoa | Nam | — | GPS gần Linh | — | Chưa nhập ngày sinh |

**Bước A, tầng 2 `WHERE` (lọc cứng):**

| Người | Kết quả | Lý do |
|---|---|---|
| Lan | ✗ loại | `gender = ANY(['MALE'])` sai |
| Khoa | ✗ loại | `birth_date IS NOT NULL` sai |
| Bảo | ✗ loại | `NOT EXISTS blocks` sai (Bảo đã chặn Linh) |
| Minh, Tuấn, Hùng, Quang | ✔ vào `cand` | |

**Bước B, tầng 2 `SELECT` (tính sẵn):**

| Người | age | distance_km | common |
|---|---|---|---|
| Minh | 27 | ≈ 3.0 (tính ở mục 5.7) | 2 (du lịch, cà phê) |
| Tuấn | 24 | `NULL` (không có tọa độ) | 4 |
| Hùng | 29 | ≈ 1140 (TP.HCM – Hà Nội) | 1 |
| Quang | 38 | ≈ 2 | 1 |

**Bước C, tầng 3 `WHERE` (lọc tuổi và khoảng cách):**

| Người | Kết quả | Lý do |
|---|---|---|
| Hùng | ✗ loại | 1140 > 15 km |
| Quang | ✗ loại | 38 nằm ngoài 18–35 |
| Minh | ✔ | |
| Tuấn | ✔ | Khoảng cách `NULL` thì vẫn giữ |

**Bước D, tầng 3 tính điểm.** Mốc của phần tuổi là `max(35 − 25, 25 − 18) = 10`:

```
Minh:  sở thích  50.0 × 2 / 4               = 25
       khoảng cách 35.0 × (1 − 3.0 / 15)    = 35 × 0.8 = 28
       tuổi      15.0 × (1 − |27 − 25| / 10) = 15 × 0.8 = 12
       tổng = 65  → round → 65

Tuấn:  sở thích  50.0 × 4 / 4               = 50
       khoảng cách: NULL                    = 0
       tuổi      15.0 × (1 − |24 − 25| / 10) = 15 × 0.9 = 13.5
       tổng = 63.5 → round → 64
```

**Bước E, sắp xếp và cắt trang:** `ORDER BY compatibility DESC` cho ra Minh (65), rồi Tuấn (64). `LIMIT 11` nhận về 2 dòng, nên `hasMore = false`.

**Bước F, JavaScript ghép thẻ** (ví dụ thẻ Minh):

```jsonc
{
  "id": "minh-id", "displayName": "Minh", "age": 27, "gender": "MALE",
  "distanceKm": 3.0, "compatibility": 65,
  "interests": [
    { "id": 3, "name": "du lịch", "isCommon": true },   // chung lên trước
    { "id": 7, "name": "cà phê",  "isCommon": true },
    { "id": 15, "name": "bóng đá", "isCommon": false }
  ],
  "photos": [ { "id": "...", "url": "...", "position": 0, "isMain": true } ]
}
```

**Điều đáng suy nghĩ:** Tuấn **không có vị trí** mà vẫn suýt đứng đầu (64 so với 65), nhờ trùng cả 4 sở thích. Nghĩa là người không bật GPS không bị loại, chỉ **mất 35 điểm khoảng cách**. Đây là một lựa chọn thiết kế: "thiếu thông tin thì không phạt nặng". Một app khác có thể chọn ngược lại.

---

## 8. Thuật toán tóm tắt (mã giả)

```
discover(tôi, limit, offset):
  nếu hồ sơ tôi thiếu ngày sinh hoặc giới tính → lỗi 409
  bộ_lọc ← bộ lọc của tôi (tự tạo mặc định nếu chưa có)

  ứng_viên ← mọi hồ sơ, TRỪ:
      chính tôi, người chưa có ngày sinh, người sai giới tính tôi muốn gặp,
      người ngoài chiều cao hoặc chưa nhập chiều cao (nếu tôi có đặt lọc chiều cao),
      người không có sở thích nào trong bộ lọc (nếu bộ lọc có chọn sở thích),
      người tôi đã vuốt, người có chặn với tôi (2 chiều)

  với mỗi ứng viên:
      vị_trí ← GPS, không có thì tọa độ thành phố
      khoảng_cách ← Haversine(vị trí tôi, vị trí họ)  (không đủ dữ liệu thì không biết)
      chung ← |sở thích tôi ∩ sở thích họ|

  giữ ứng viên có tuổi trong [minAge, maxAge] VÀ (không biết khoảng cách HOẶC khoảng cách ≤ max)

  điểm = 50·chung/|sở thích tôi| + 35·(1 − khoảng_cách/max) + 15·(1 − |chênh tuổi|/mốc_tuổi)
         (mốc_tuổi = max(1, maxAge − tuổi tôi, tuổi tôi − minAge))
         (mỗi phần không âm; thiếu dữ liệu thì phần đó = 0)

  xếp theo điểm giảm dần, cùng điểm thì theo id
  lấy limit + 1 người sau khi bỏ qua offset người
  hasMore ← có lấy được người thứ limit + 1 không

  với limit người đầu: ghép tên, ảnh, sở thích (đánh dấu và đưa sở thích chung lên trước)
  trả { preferences, items, hasMore }
```

**Phân loại thuật toán:** đây là **hệ gợi ý dựa trên nội dung, theo luật cố định** (rule-based, content-based). Điểm được tính từ **thuộc tính** của hai hồ sơ (sở thích, vị trí, tuổi) theo một công thức có trọng số do con người đặt ra. Nó **khác** với các hệ gợi ý học từ hành vi của nhiều người (collaborative filtering, kiểu "người giống bạn đã thích người này"). Ưu điểm là chạy được ngay khi chưa có dữ liệu vuốt nào, và **giải thích được** từng điểm số.

---

## 9. Hiệu năng

- Câu SQL **tính lại toàn bộ** mỗi lần gọi (không lưu kết quả cũ). Với mỗi ứng viên, nó chạy vài truy vấn con (đếm sở thích chung, `EXISTS` swipe, `EXISTS` block). Nghĩa là thời gian chạy **tăng theo số người dùng**.
- Các truy vấn con chạy nhanh nhờ index có sẵn trong migration:

  | Truy vấn con | Index dùng |
  |---|---|
  | Sở thích của một người | Khóa chính `user_interests (user_id, interest_id)` |
  | Đã vuốt chưa | `swipes (swiper_id, target_id)` (unique) |
  | Có chặn không | Khóa chính `blocks (blocker_id, blocked_id)` + index `blocks (blocked_id)` |

- Với quy mô đồ án (vài chục tới vài trăm người) thì mỗi lần gọi chỉ tốn vài mili-giây. Ở quy mô lớn, người ta sẽ lọc theo vùng địa lý trước (ví dụ dùng extension **PostGIS** với index không gian) để khỏi phải tính Haversine cho cả nước, và/hoặc tính sẵn danh sách gợi ý rồi lưu lại.

---

## 10. Giới hạn cần nhớ

1. **Phân trang bằng `OFFSET` sẽ sót người khi đã có Swipe (T4).** Người đã vuốt bị loại khỏi kết quả, nên danh sách bị dồn lên, và `offset += limit` sẽ nhảy qua những người chưa xem. Hiện tại (chưa có Swipe) thì app dùng `offset += limit` + lọc trùng theo `id`. Sau T4 thì chuyển sang luôn gửi `offset = 0` + lọc trùng `id`, và sửa mô tả `hasMore` trong Swagger.
2. **Bộ lọc chỉ có một chiều.** Chỉ áp bộ lọc **của tôi**, không xét bộ lọc của người kia. Tôi có thể thấy một người mà họ sẽ không bao giờ thấy tôi.
3. **Điểm không đối xứng.** Phần sở thích chia cho số sở thích **của tôi**, nên A nhìn B và B nhìn A có thể ra điểm khác nhau.
4. **Không có vị trí thì không có điểm khoảng cách, nhưng cũng không bị loại.** Ai thiếu cả GPS lẫn thành phố vẫn hiện, với `distanceKm = null`.
5. **`Row` không được kiểm tra lúc chạy.** Sửa tên cột trong SQL thì phải sửa cả `Row` lẫn `DiscoverCard` (Swagger), vì không có gì tự báo lỗi.

---

## 11. Câu hỏi tự kiểm tra

<details>
<summary>1. Vì sao điều kiện tuổi và khoảng cách nằm ở câu SELECT cuối, không nằm cùng chỗ với điều kiện giới tính?</summary>

Vì `age` và `distance_km` là **tên tạm** (alias) được đặt trong `SELECT` của `cand`. SQL không cho dùng alias trong `WHERE` cùng tầng, nên phải lọc ở tầng ngoài. Giới tính thì là cột có sẵn (`p.gender`), lọc ở đâu cũng được.
</details>

<details>
<summary>2. Một người chưa chọn giới tính (gender = NULL) bị loại ở dòng nào?</summary>

Ở `p.gender = ANY(...)`. So sánh với `NULL` cho ra `NULL`, mà `WHERE` chỉ giữ dòng `TRUE`. Không cần viết thêm `p.gender IS NOT NULL`.
</details>

<details>
<summary>3. Nếu sửa `50.0 * common / interest_count` thành `50 * common / interest_count` thì chuyện gì xảy ra?</summary>

Vẫn đúng **trong trường hợp này**, vì `50 * common` được tính trước (ví dụ `50 * 2 = 100`), rồi `100 / 4 = 25` vừa hay chia hết. Nhưng nếu `50 * 1 / 3` thì ra `16` thay vì `16.67`, tức là bị **cắt phần thập phân** trước khi cộng. Còn nguy hiểm hơn là phần tuổi: nếu bỏ `::numeric` thì chênh 5 tuổi với mốc 10 ra `0`, và người chênh tới 9 tuổi vẫn được trọn 15 điểm. Luôn dùng số thập phân (`50.0`, `::numeric`) khi cần phép chia có phần lẻ.
</details>

<details>
<summary>4. Vì sao `ORDER BY` có thêm `id` phía sau `compatibility DESC`?</summary>

Để thứ tự **cố định** giữa các lần gọi. Nhiều người bằng điểm mà không có tiêu chí phụ thì DB có thể xếp họ khác nhau mỗi lần, và phân trang bằng `OFFSET` sẽ lặp hoặc sót người.
</details>

<details>
<summary>5. Tại sao lấy `limit + 1` dòng?</summary>

Để biết còn trang sau không (`hasMore`) mà không phải chạy thêm một câu `COUNT(*)`. Nhận đủ `limit + 1` dòng nghĩa là còn ít nhất 1 người nữa. Dòng dư đó bị cắt bỏ trước khi trả về.
</details>

<details>
<summary>6. Người đã bấm Thích tôi có hiện trong Khám phá của tôi không? Tôi đã bấm Thích họ thì sao?</summary>

Họ thích tôi: **vẫn hiện**, vì điều kiện swipe chỉ xét `swiper_id = tôi`. Tôi đã thích họ: **không hiện nữa**, vì `NOT EXISTS swipes` với `swiper_id = tôi` loại họ ra.
</details>

<details>
<summary>7. Vì sao giai đoạn 3 phải dùng `Map byId` thay vì dùng thẳng mảng `profiles`?</summary>

Vì `findMany({ where: { userId: { in: ids } } })` không trả về theo thứ tự của `ids`. Thứ tự đúng (theo điểm) nằm ở `page`, nên phải duyệt `page` rồi tra hồ sơ theo id.
</details>

<details>
<summary>8. Vì sao phải ép `count(*)::int`? Bỏ đi thì sao?</summary>

`count(*)` trả về kiểu `bigint`, mà Prisma đổi `bigint` thành `BigInt` của JavaScript. `res.json()` không biến `BigInt` thành JSON được (sẽ báo lỗi `Do not know how to serialize a BigInt`). Ép sang `int` thì nhận được `number` thường.
</details>

<details>
<summary>9. Tự tính: tôi 22 tuổi, có 5 sở thích; ứng viên 30 tuổi, trùng 1 sở thích, cách 12 km, bộ lọc 18–32 tuổi, maxDistanceKm = 20. Điểm bao nhiêu?</summary>

- Sở thích: `50 × 1 / 5 = 10`
- Khoảng cách: `35 × (1 − 12/20) = 35 × 0.4 = 14`
- Tuổi: mốc là `max(32 − 22, 22 − 18) = 10`, nên `15 × (1 − 8/10) = 15 × 0.2 = 3`
- Tổng: `27`
</details>
