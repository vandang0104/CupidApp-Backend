# ERD — CupidApp

Nguồn chuẩn là [`prisma/schema.prisma`](../prisma/schema.prisma). File này là bản vẽ và giải thích; nếu hai bên lệch nhau thì sửa theo schema.

Sơ đồ dưới đây vẽ bằng Mermaid, GitHub và VS Code (extension Markdown Preview Mermaid Support) hiển thị trực tiếp được. Muốn xuất ảnh cho báo cáo thì dán vào <https://mermaid.live>.

## Sơ đồ

```mermaid
erDiagram
    users ||--o| profiles : "có"
    users ||--o| preferences : "có"
    users ||--o{ user_photos : "có"
    users ||--o{ user_interests : ""
    interests ||--o{ user_interests : ""
    cities ||--o{ profiles : "ở"
    preferences ||--o{ preference_interests : "lọc theo"
    interests ||--o{ preference_interests : ""
    users ||--o{ refresh_tokens : ""
    users ||--o{ device_tokens : ""

    users ||--o{ swipes : "swipe (swiper / target)"
    users ||--o{ matches : "user_a / user_b"
    users ||--o{ blocks : "blocker / blocked"
    users ||--o{ friendships : "user_a / user_b / requester"

    users ||--o{ conversations : "user_a / user_b"
    conversations ||--o{ messages : "chứa"
    users ||--o{ messages : "gửi"

    users ||--o{ notifications : "nhận / gây ra"

    users ||--o{ posts : "đăng"
    posts ||--o{ post_images : ""
    posts ||--o{ comments : ""
    posts ||--o{ reactions : ""
    users ||--o{ comments : "viết"
    users ||--o{ reactions : "thả"

    users {
        uuid id PK
        string email UK
        string username UK
        string password_hash
        enum role
        datetime last_active_at
    }
    profiles {
        uuid user_id PK,FK
        string display_name
        date birth_date "null đến khi onboarding"
        enum gender "null đến khi onboarding"
        string bio
        int height_cm
        int city_id FK
        float latitude "GPS, có thể null"
        float longitude
    }
    cities {
        int id PK
        string name UK
        float latitude
        float longitude
        bool is_popular
    }
    preferences {
        uuid user_id PK,FK
        int min_age
        int max_age
        int min_height_cm
        int max_height_cm
        enum_array interested_in
        int max_distance_km
    }
    preference_interests {
        uuid user_id PK,FK
        int interest_id PK,FK
    }
    user_photos {
        uuid id PK
        uuid user_id FK
        string url
        string public_id
        int position
    }
    interests {
        int id PK
        string name UK
        string icon
    }
    user_interests {
        uuid user_id PK,FK
        int interest_id PK,FK
    }
    refresh_tokens {
        uuid id PK
        uuid user_id FK
        string token_hash UK
        datetime expires_at
        datetime revoked_at
    }
    email_otps {
        uuid id PK
        string email
        enum purpose "REGISTER / RESET_PASSWORD"
        string code_hash
        int attempts
        datetime expires_at
        datetime verified_at
        datetime used_at
    }
    device_tokens {
        uuid id PK
        uuid user_id FK
        string token UK
    }
    swipes {
        uuid id PK
        uuid swiper_id FK
        uuid target_id FK
        enum action
        datetime created_at
    }
    matches {
        uuid id PK
        uuid user_a_id FK
        uuid user_b_id FK
        datetime created_at
        datetime unmatched_at
        uuid unmatched_by_id FK
    }
    blocks {
        uuid blocker_id PK,FK
        uuid blocked_id PK,FK
        datetime created_at
    }
    friendships {
        uuid id PK
        uuid user_a_id FK
        uuid user_b_id FK
        uuid requester_id FK
        enum status
        datetime accepted_at
    }
    conversations {
        uuid id PK
        uuid user_a_id FK
        uuid user_b_id FK
        datetime last_message_at
    }
    messages {
        uuid id PK
        uuid conversation_id FK
        uuid sender_id FK
        enum type
        string content
        string media_url
        datetime created_at
        datetime read_at
    }
    notifications {
        uuid id PK
        uuid user_id FK
        uuid actor_id FK
        enum type
        json data
        datetime read_at
    }
    posts {
        uuid id PK
        uuid author_id FK
        string content
        datetime created_at
    }
    post_images {
        uuid id PK
        uuid post_id FK
        string url
        int position
    }
    comments {
        uuid id PK
        uuid post_id FK
        uuid author_id FK
        string content
    }
    reactions {
        uuid post_id PK,FK
        uuid user_id PK,FK
        enum type
    }
```

## Danh sách bảng

| Nhóm | Bảng | Mức | Vai trò |
|---|---|---|---|
| Auth | `users` | P0 | Tài khoản: email, username, mật khẩu đã hash, role |
| | `refresh_tokens` | P0 | Refresh token (lưu hash). Thu hồi khi logout hoặc đổi mật khẩu |
| | `email_otps` | P0 | OTP gửi qua email cho đăng ký (lúc đó chưa có user) và quên mật khẩu. Có hạn dùng, giới hạn nhập sai |
| Profile | `profiles` | P0 | Thông tin hiển thị + vị trí. Quan hệ 1–1 với `users`, tạo lúc đăng ký |
| | `cities` | P0 | 34 tỉnh/thành (+ Đà Lạt) kèm toạ độ, có sẵn qua migration |
| | `preferences`, `preference_interests` | P0 | Bộ lọc Khám phá: tuổi, chiều cao, giới tính muốn gặp, khoảng cách, sở thích (≤ 5) |
| | `user_photos` | P0 | Ảnh trên Cloudinary (≤ 6), `position = 0` là ảnh chính |
| | `interests`, `user_interests` | P0 | Danh sách sở thích cố định (nạp bằng migration); người dùng chỉ tìm và chọn ≤ 5, không tạo mới |
| Swipe & Match | `swipes` | P0 | Mỗi lần like / bỏ qua / super like. Cũng là lịch sử swipe |
| | `matches` | P0 | Cặp đã match. Unmatch thì set `unmatched_at` |
| | `blocks` | P0 | Ai block ai |
| Kết bạn | `friendships` | P1 | Lời mời (`PENDING`) và bạn bè (`ACCEPTED`) |
| Chat | `conversations` | P0 | Cuộc trò chuyện 1–1, `last_message_at` để sắp xếp |
| | `messages` | P0 | Tin nhắn text/ảnh (P2: ghi âm, file, sticker). `read_at` để hiện "đã xem" |
| Thông báo | `device_tokens` | P0 | FCM token của từng máy để gửi push |
| | `notifications` | P0 | Danh sách thông báo trong app (match mới, lời mời kết bạn, …) |
| Bài viết | `posts`, `post_images`, `comments`, `reactions` | P1 | Đăng bài, bình luận, thả cảm xúc |

## Quyết định thiết kế

**Khóa chính dùng UUID.** Id không đoán được nên không lộ số lượng user, và Android không phải đổi gì nếu sau này tách dữ liệu. Riêng `interests` dùng số tự tăng vì đây là danh mục cố định.

**Tách `users` và `profiles`.** Các API profile không bao giờ đọc nhầm `password_hash`. Profile tạo ngay lúc đăng ký (đã có họ tên), còn `birth_date` và `gender` để trống tới khi onboarding. Hồ sơ "hoàn tất" khi có đủ hai trường này; chưa hoàn tất thì không hiện trong Khám phá. Lúc vừa hoàn tất, server tự tạo bộ lọc mặc định: tuổi ±5, trong 15 km, giới tính khác mình.

**OTP theo email, không theo user.** Lúc đăng ký chưa có user nên `email_otps` lưu email + mục đích. Nhập đúng OTP thì set `verified_at` và trả một token tạm (JWT 15 phút); bước cuối (tạo tài khoản / đặt mật khẩu mới) phải gửi token này và set `used_at`, nên không bỏ qua được bước OTP và mỗi mã chỉ dùng một lần.

**Vị trí:** thành phố chọn ở onboarding + toạ độ GPS nếu người dùng cho phép. Tính khoảng cách dùng GPS nếu có, không thì dùng toạ độ thành phố.

**Cặp 2 người lưu theo thứ tự `user_a_id < user_b_id`.** Áp dụng cho `matches`, `friendships`, `conversations`. A–B và B–A được lưu thành cùng một dòng, nên ràng buộc unique chặn được trùng lặp ngay trong DB, kể cả khi 2 request tới cùng lúc. Code backend cần một hàm nhỏ `orderPair(a, b)` để sắp thứ tự trước khi đọc/ghi.

**Match được tạo thế nào.** Khi A like B: ghi `swipes`, rồi kiểm tra B đã like A chưa (index `swipes(target_id, action)`). Nếu B đã like A thì tạo `matches` + 2 dòng `notifications` (NEW_MATCH) trong cùng một transaction (có advisory lock theo cặp để hai người like cùng lúc không mất match), rồi gửi push `NEW_MATCH` cho cả hai. `conversations` chỉ được tạo khi một bên bấm "Nhắn tin" (`POST /conversations`). Code: `src/modules/swipe/swipe.service.ts`.

**Gợi ý đối tượng** lấy từ `profiles` và loại những người sau:
- chính mình;
- người đã có trong `swipes` của mình;
- người có liên quan tới mình trong `blocks` (theo cả hai chiều);
- người có hồ sơ chưa hoàn tất;
- người không khớp `preferences` của mình: giới tính, tuổi (tính từ `birth_date`), chiều cao (có lọc thì người chưa nhập chiều cao không hiện), khoảng cách Haversine, sở thích (nếu bộ lọc có sở thích thì phải trùng ít nhất 1).

Kết quả được sắp xếp theo điểm tương hợp 0–100, tính lúc truy vấn, không lưu: 50 × tỉ lệ sở thích chung + 35 × độ gần + 15 × độ gần tuổi. Code: `src/modules/discover/discover.service.ts`.

**Unmatch là soft delete** (`unmatched_at`). Lịch sử vẫn còn. Từ 11/12/2026, người dùng tự hủy thì xóa 2 dòng `swipes` của cặp (cùng transaction) để hai người gặp lại trong gợi ý; thích nhau lại thì dòng `matches` cũ được hồi sinh (`unmatched_at = null`), vì UNIQUE (user_a_id, user_b_id). Chặn cũng xóa 2 dòng `swipes` của cặp (cùng transaction), nên bỏ chặn xong hai người là người lạ, gặp lại được. Chỉ admin hủy giữ `swipes`, nên không gặp lại.

**Block** chặn mọi thứ giữa 2 người: gợi ý, tìm kiếm, chat, xem profile. Khi block, backend đồng thời unmatch nếu đang match.

**Chat không gắn cứng vào match.** `conversations` đứng độc lập. Quyền gửi tin được kiểm tra lúc gửi: không ai block ai **và** (đang match **hoặc** đã là bạn). Luật này đã chốt ngày 14/10/2026. Match dành cho người lạ tìm qua vuốt, còn bạn bè là người quen ngoài đời tìm bằng UID hoặc tên tài khoản.

**"Đã xem" lưu ở từng tin nhắn** (`messages.read_at`). Khi người nhận mở cuộc trò chuyện, backend đánh dấu mọi tin chưa đọc bằng một câu `UPDATE`. Số tin chưa đọc là số tin của người kia có `read_at IS NULL`. Trạng thái online và typing không lưu DB: Socket.IO giữ trong bộ nhớ, còn `users.last_active_at` dùng cho "hoạt động x phút trước".

**Thông báo:** mọi push gửi qua FCM tới các token trong `device_tokens`. Bảng `notifications` chỉ lưu những thông báo cần hiện trong danh sách thông báo của app. Tin nhắn mới chỉ push, không lưu vào đây, vì màn chat đã có số tin chưa đọc riêng.

**Token và OTP chỉ lưu hash.** Nếu DB bị lộ thì cũng không dùng được refresh token hay OTP. Đổi mật khẩu sẽ thu hồi toàn bộ refresh token của user.

**Tìm kiếm theo UID hoặc tên tài khoản (P1):** UID là `users.id`, tên tài khoản là `users.username` (unique); tìm cả theo `profiles.display_name`, không phân biệt hoa thường và dấu nhờ extension `unaccent` (migration `search_unaccent`). Kết quả loại người có liên quan tới mình trong `blocks` (theo cả hai chiều). Code: `src/modules/users/users.search.ts`.

## Ngoài phạm vi schema hiện tại

- Video call (P2) dùng SDK phía Android, backend không cần bảng riêng.
- Chưa có báo cáo vi phạm (report user) và xóa tài khoản. Thêm sau nếu cần.
- Quyền xem bài viết (chốt 13/11/2026): bảng tin = bài của mình + bạn bè + người đang match (cùng luật `chatPartnerIds` với chat); bài rời và bài trên hồ sơ xem được nếu không có chặn. Không cần bảng mới.
