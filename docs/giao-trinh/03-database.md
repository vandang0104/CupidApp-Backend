# Chương 3. Database

## Vì sao cần chương này

Mọi tính năng cuối cùng đều là **đọc và ghi vài bảng**. Hiểu bảng nào nối với bảng nào, cột nào là khóa, ràng buộc nào chặn dữ liệu sai, thì đọc code service sẽ dễ gấp đôi, và câu hỏi "em thiết kế database thế nào" trở thành câu dễ nhất.

Sơ đồ Mermaid đầy đủ và các quyết định thiết kế đã có ở [ERD.md](../ERD.md). Chương này giảng cách **đọc** nó và cách **nối** nó với code.

## 1. Bản đồ 22 bảng theo nhóm

```
          ┌────────────── Auth ──────────────┐
          │ users ─┬─ refresh_tokens          │       email_otps (không nối users: lúc đăng ký chưa có user)
          │        ├─ device_tokens  (FCM)    │
          │        └─ profiles ─── cities     │
          │             preferences ── preference_interests ── interests ── user_interests
          │             user_photos                                            │
          └──────────────────────────────────┘                             (users)
   Quan hệ 2 người                 Chat                         Nội dung
   swipes (swiper→target)          conversations (a,b)          posts ── post_images
   matches (a<b)                   └─ messages                  posts ── comments
   blocks (blocker→blocked)                                     posts ── reactions
   friendships (a<b, requester)    notifications (user, actor)
```

| Nhóm | Bảng | Một dòng nghĩa là |
|---|---|---|
| Auth | `users` | một tài khoản: email, username (tự sinh `cupid_12345678`), mật khẩu đã băm |
| | `refresh_tokens` | một phiên đăng nhập trên một máy (lưu SHA-256 của token, `revoked_at` khi đăng xuất) |
| | `email_otps` | một mã OTP đã gửi cho một email, cho mục đích đăng ký hoặc đặt lại mật khẩu |
| Hồ sơ | `profiles` | phần công khai của user: tên, ngày sinh, giới tính, chiều cao, bio, thành phố, GPS |
| | `preferences`, `preference_interests` | bộ lọc Khám phá của một người |
| | `user_photos` | một ảnh trên Cloudinary; `position = 0` là ảnh chính |
| | `interests`, `user_interests`, `cities` | danh mục cố định (nạp bằng migration) và bảng nối |
| Quan hệ | `swipes` | A đã Thích / Bỏ qua B |
| | `matches` | A và B đã thích nhau; `unmatched_at` khác null = đã hủy |
| | `blocks` | A chặn B |
| | `friendships` | lời mời (`PENDING`) hoặc bạn bè (`ACCEPTED`), `requester_id` là người mời |
| Chat | `conversations`, `messages` | hội thoại 1–1 và từng tin; `read_at` = đã xem |
| Thông báo | `device_tokens` | một FCM token của một máy |
| | `notifications` | một dòng ở màn Thông báo (match, kết bạn, bình luận, cảm xúc; tin nhắn không lưu) |
| Bài viết | `posts`, `post_images`, `comments`, `reactions` | bài, ảnh của bài, bình luận, cảm xúc (mỗi người 1 / bài) |

Bảng thứ 23 là `_prisma_migrations`, Prisma tự tạo để nhớ migration nào đã áp.

## 2. Bốn loại ràng buộc và chúng chặn gì

Mở [prisma/schema.prisma](../../prisma/schema.prisma) và tìm các chữ này:

| Trong Prisma | Trong SQL | Ví dụ | Chặn điều gì |
|---|---|---|---|
| `@id` / `@@id([a, b])` | PRIMARY KEY | `reactions @@id([postId, userId])` | Mỗi người **đúng một** cảm xúc trên mỗi bài. Thả lần 2 là `upsert` đổi loại, không phải thêm dòng |
| `@unique` / `@@unique([a, b])` | UNIQUE | `swipes @@unique([swiperId, targetId])` | Vuốt lại cùng người → DB báo lỗi P2002 → service đổi thành 409 `ALREADY_SWIPED` |
| `@relation(... onDelete: Cascade)` | FOREIGN KEY ... ON DELETE CASCADE | `messages.sender → users` | Xóa user thì xóa luôn tin nhắn, ảnh, swipe… của họ. Không còn dòng "mồ côi" trỏ vào id không tồn tại |
| `@@index([a, b])` | CREATE INDEX | `messages @@index([conversationId, createdAt])` | Không chặn gì, chỉ **tăng tốc**: lấy 30 tin mới nhất của một hội thoại không phải quét cả bảng |

**`onDelete: SetNull`** dùng khi muốn giữ dòng nhưng bỏ liên kết: `notifications.actor` → xóa người gây ra thông báo thì thông báo vẫn còn, `actor_id = null`, app hiện "Một người dùng".

Bộ test có một ca kiểm tra cascade: xóa user rồi gọi API bằng token cũ → 401 `INVALID_TOKEN` (chương 4).

## 3. Vì sao cặp 2 người lưu `userAId < userBId`

Ba bảng `matches`, `friendships`, `conversations` mô tả quan hệ **không có chiều** giữa 2 người. Nếu lưu tự do, A–B và B–A là hai dòng khác nhau: unique không chặn được trùng, truy vấn phải `WHERE (a=X AND b=Y) OR (a=Y AND b=X)`.

Quy ước: luôn đặt id nhỏ hơn (so chuỗi UUID) vào `user_a_id`. Một hàm làm việc đó cho cả app:

```ts
// src/lib/relationship.ts:14
export const orderPair = (a, b) => (a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a });
```

Nhờ vậy:
- `@@unique([userAId, userBId])` chặn trùng ngay trong DB, kể cả khi 2 request tới cùng lúc.
- Tìm hội thoại của A và B chỉ là `findUnique({ where: { userAId_userBId: orderPair(a, b) } })` ([chat.service.ts](../../src/modules/chat/chat.service.ts), hàm `getOrCreateConversation`).
- `friendships` cần thêm `requester_id` vì lời mời **có chiều** (ai mời ai) dù quan hệ bạn bè thì không.

Bảng có chiều rõ ràng (`swipes`, `blocks`) thì **không** sắp: A thích B khác B thích A.

## 4. Đọc một truy vấn Prisma có `include` / `select` lồng nhau

Prisma biến quan hệ thành **thuộc tính lồng**. Lấy ví dụ thẻ người dùng ([user-card.ts:31-44](../../src/modules/users/user-card.ts#L31-L44)):

```ts
prisma.profile.findMany({
  where: { userId: { in: ids } },
  include: {
    city: { select: { id: true, name: true } },          // profiles.city_id → cities
    user: {                                               // profiles.user_id → users
      select: {
        photos: { orderBy: { position: "asc" }, select: { id: true, url: true, position: true } },  // users ← user_photos
        interests: { select: { interest: { select: { id: true, name: true, icon: true } } } },     // users ← user_interests → interests
      },
    },
  },
});
```

Vẽ đường đi giữa các bảng:

```
profiles ──city_id──► cities              (1 thành phố)
profiles ──user_id──► users ◄──user_id── user_photos        (nhiều ảnh, sắp theo position)
                       users ◄──user_id── user_interests ──interest_id──► interests   (nhiều sở thích, qua bảng nối)
```

Kết quả là một object lồng đúng hình đó:

```json
{ "userId": "…", "displayName": "Ngọc Trâm", "birthDate": "2005-06-08", "heightCm": 158,
  "city": { "id": 1, "name": "TP. Hồ Chí Minh" },
  "user": { "photos": [ { "id": "…", "url": "https://res.cloudinary.com/…/uit-01-0.jpg", "position": 0 }, … ],
            "interests": [ { "interest": { "id": 3, "name": "Lập trình", "icon": "code" } }, … ] } }
```

Vì qua bảng nối, sở thích nằm sâu 2 tầng (`user.interests[i].interest`), nên code phải "bóc" bằng `.map((ui) => ui.interest)`.

Hai từ khóa khác nhau thế nào:

| | `include` | `select` |
|---|---|---|
| Lấy cột của bảng chính | tất cả | chỉ cột được liệt kê |
| Dùng khi | muốn cả dòng + thêm quan hệ | muốn tối thiểu (vd không bao giờ kéo `password_hash` ra) |
| Trộn | không dùng cả hai ở cùng một tầng | bên trong `select` có thể `select` tiếp |

`select: { id: true }` xuất hiện rất nhiều trong code (vd `requireAuth` chỉ cần biết user còn tồn tại không): kéo ít cột = nhanh hơn và không lộ nhầm dữ liệu.

**`groupBy`**: đếm theo nhóm trong một câu. Đếm tin chưa đọc của nhiều hội thoại ([chat.service.ts:51-55](../../src/modules/chat/chat.service.ts#L51-L55)):

```ts
prisma.message.groupBy({ by: ["conversationId"], where: { conversationId: { in: ids }, senderId: { not: userId }, readAt: null }, _count: { _all: true } })
// SQL: SELECT conversation_id, count(*) FROM messages WHERE … GROUP BY conversation_id
```

**`distinct` sau `orderBy`**: tin cuối của từng hội thoại trong một câu ([chat.service.ts:46-50](../../src/modules/chat/chat.service.ts#L46-L50)): sắp mới nhất trước rồi giữ dòng đầu của mỗi `conversationId`.

**`$queryRaw`**: khi Prisma không diễn tả được (Haversine, `unaccent`), viết SQL tay với `${biến}` được Prisma tự tham số hóa, chống SQL injection (chương 5 và 9).

## 5. Migration: lịch sử thay đổi schema

`prisma/migrations/` có 5 thư mục, mỗi cái là một file SQL **đã chạy và không sửa nữa**:

| Migration | Nội dung |
|---|---|
| `20261014152136_init` | Toàn bộ 22 bảng, enum, khóa, index theo ERD |
| `20261030074026_auth_profile_discover` | Chỉnh cho giai đoạn chấm giữa kỳ |
| `20261030074028_reference_data` | **Dữ liệu** danh mục: 34 tỉnh/thành + Đà Lạt kèm toạ độ, sở thích |
| `20261106120000_interests_fixed_list` | 75 sở thích cố định |
| `20261113160000_search_unaccent` | `CREATE EXTENSION unaccent` cho tìm kiếm không dấu |

Đổi schema trên máy dev: sửa `schema.prisma` → `npm run db:migrate -- --name ten_thay_doi` → Prisma sinh SQL và áp lên DB dev → commit cả hai. Trên VPS, `prisma migrate deploy` lúc container khởi động áp những file chưa có trong `_prisma_migrations`. Dữ liệu danh mục nằm trong migration để **mọi môi trường** (dev, test, VPS) tự có, không phải seed tay.

## 6. Tự truy vấn bằng `psql`

Trên VPS (hoặc máy dev thay `docker compose exec -T db` bằng `docker compose exec db`):

```bash
cd ~/cupid
docker compose exec db psql -U cupid -d cupid            # vào shell SQL; thoát bằng \q
```

```sql
\dt                                                       -- liệt kê bảng
\d messages                                               -- cột, kiểu, index, khóa ngoại của một bảng
select count(*) from users;
select email, username, created_at from users order by created_at desc limit 5;

-- Ai match với ai (đọc được tên)
select pa.display_name, pb.display_name, m.created_at
from matches m join profiles pa on pa.user_id = m.user_a_id join profiles pb on pb.user_id = m.user_b_id
where m.unmatched_at is null order by m.created_at desc limit 10;

-- Số tin chưa đọc theo hội thoại của một người
select c.id, count(*) filter (where ms.read_at is null and ms.sender_id <> u.id) as unread
from users u join conversations c on u.id in (c.user_a_id, c.user_b_id)
left join messages ms on ms.conversation_id = c.id
where u.email = 'demo.uit01@cupid.dev' group by c.id;

-- Migration đã áp
select migration_name, finished_at from _prisma_migrations order by finished_at;
```

Một dòng không cần vào shell: `docker compose exec -T db psql -U cupid -d cupid -tAc "select count(*) from users"` (`-t` bỏ tiêu đề, `-A` bỏ căn lề, `-c` lệnh).

## Câu hỏi thầy có thể hỏi

**Vì sao tách `users` và `profiles` khi quan hệ là 1–1?**
`users` chứa thứ bí mật (`password_hash`), `profiles` chứa thứ công khai. Mọi API trả thông tin người khác đọc từ `profiles`, nên không bao giờ kéo nhầm mật khẩu. Profile được tạo ngay lúc đăng ký (đã có họ tên); ngày sinh, giới tính điền sau ở onboarding.

**Khóa chính dùng gì, vì sao?**
UUID cho mọi bảng nghiệp vụ: không đoán được (không lộ số lượng user, không dò id người khác), sinh được ở bất kỳ đâu. Danh mục `cities`, `interests` dùng số tự tăng vì cố định và nhỏ.

**Vì sao `email_otps` không có khóa ngoại tới `users`?**
Lúc đăng ký chưa có user. Bảng lưu `email` + `purpose`; sau khi xác minh, token tạm mang `otp_id` để bước cuối đánh dấu `used_at`.

**Unmatch là xóa dòng hay đánh dấu?**
Đánh dấu `unmatched_at`, `unmatched_by_id` (soft delete). Giữ lịch sử, biết ai hủy. Từ 11/12/2026 người dùng tự hủy thì xóa 2 dòng `swipes` của cặp để hai người gặp lại ở Khám phá; thích nhau lại thì hồi sinh chính dòng `matches` đó (UNIQUE theo cặp nên không tạo dòng mới được). Chặn cũng xóa 2 dòng `swipes` (bỏ chặn xong là người lạ); chỉ admin hủy giữ `swipes`.

**Index đặt ở đâu và vì sao?**
Theo câu truy vấn hay chạy: `messages(conversation_id, created_at)` cho phân trang tin; `swipes(target_id, action)` cho "người kia đã thích mình chưa"; `notifications(user_id, created_at)`; `conversations(user_a_id, last_message_at)` cho danh sách chat.

**Chat có gắn với match không?**
Không. `conversations` độc lập; quyền gửi tin kiểm tra lúc gửi bằng `canChat` (match còn **hoặc** bạn bè, không chặn). Nhờ vậy bạn bè cũng chat được và hủy match vẫn giữ lịch sử.
