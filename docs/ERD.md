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
    users ||--o{ refresh_tokens : ""
    users ||--o{ password_reset_otps : ""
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
        date birth_date
        enum gender
        string bio
        float latitude
        float longitude
    }
    preferences {
        uuid user_id PK,FK
        int min_age
        int max_age
        enum_array interested_in
        int max_distance_km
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
    password_reset_otps {
        uuid id PK
        uuid user_id FK
        string code_hash
        int attempts
        datetime expires_at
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
| | `password_reset_otps` | P0 | OTP quên mật khẩu gửi qua email, có hạn dùng và giới hạn số lần nhập sai |
| Profile | `profiles` | P0 | Thông tin hiển thị + vị trí. Quan hệ 1–1 với `users` |
| | `preferences` | P0 | Bộ lọc: khoảng tuổi, giới tính muốn xem, khoảng cách tối đa |
| | `user_photos` | P0 | Ảnh trên Cloudinary, `position = 0` là ảnh đại diện |
| | `interests`, `user_interests` | P0 | Sở thích, dùng để tính điểm tương hợp |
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

**Tách `users` và `profiles`.** Đăng ký chỉ cần email + mật khẩu, profile tạo ở bước sau, nên user "chưa có profile" là trạng thái hợp lệ (không hiện trong gợi ý). Tách bảng cũng giúp các API profile không bao giờ đọc nhầm `password_hash`.

**Cặp 2 người lưu theo thứ tự `user_a_id < user_b_id`.** Áp dụng cho `matches`, `friendships`, `conversations`. A–B và B–A được lưu thành cùng một dòng, nên ràng buộc unique chặn được trùng lặp ngay trong DB, kể cả khi 2 request tới cùng lúc. Code backend cần một hàm nhỏ `orderPair(a, b)` để sắp thứ tự trước khi đọc/ghi.

**Match được tạo thế nào.** Khi A like B: ghi `swipes`, rồi kiểm tra B đã like A chưa (index `swipes(target_id, action)`). Nếu B đã like A thì tạo `matches` và `conversations` trong cùng một transaction, rồi gửi push `NEW_MATCH` cho cả hai.

**Gợi ý đối tượng** lấy từ `profiles` và loại những người sau:
- chính mình;
- người đã có trong `swipes` của mình;
- người có liên quan tới mình trong `blocks` (theo cả hai chiều);
- người không khớp `preferences` của mình (tuổi tính từ `birth_date`, giới tính, khoảng cách Haversine từ `latitude/longitude`).

Kết quả được sắp xếp theo điểm tương hợp. Điểm này tính lúc truy vấn, không lưu: số sở thích chung, độ gần, độ chênh tuổi.

**Unmatch là soft delete** (`unmatched_at`). Lịch sử vẫn còn. Hai người không gặp lại nhau trong gợi ý vì `swipes` vẫn còn.

**Block** chặn mọi thứ giữa 2 người: gợi ý, tìm kiếm, chat, xem profile. Khi block, backend đồng thời unmatch nếu đang match.

**Chat không gắn cứng vào match.** `conversations` đứng độc lập. Quyền gửi tin được kiểm tra lúc gửi: không ai block ai **và** (đang match **hoặc** đã là bạn). Luật này đã chốt ngày 14/10/2026. Match dành cho người lạ tìm qua vuốt, còn bạn bè là người quen ngoài đời tìm bằng UID hoặc tên tài khoản.

**"Đã xem" lưu ở từng tin nhắn** (`messages.read_at`). Khi người nhận mở cuộc trò chuyện, backend đánh dấu mọi tin chưa đọc bằng một câu `UPDATE`. Số tin chưa đọc là số tin của người kia có `read_at IS NULL`. Trạng thái online và typing không lưu DB: Socket.IO giữ trong bộ nhớ, còn `users.last_active_at` dùng cho "hoạt động x phút trước".

**Thông báo:** mọi push gửi qua FCM tới các token trong `device_tokens`. Bảng `notifications` chỉ lưu những thông báo cần hiện trong danh sách thông báo của app. Tin nhắn mới chỉ push, không lưu vào đây, vì màn chat đã có số tin chưa đọc riêng.

**Token và OTP chỉ lưu hash.** Nếu DB bị lộ thì cũng không dùng được refresh token hay OTP. Đổi mật khẩu sẽ thu hồi toàn bộ refresh token của user.

**Tìm kiếm theo UID hoặc tên tài khoản (P1):** UID là `users.id`, tên tài khoản là `users.username` (unique). Kết quả loại người có liên quan tới mình trong `blocks` (theo cả hai chiều).

## Ngoài phạm vi schema hiện tại

- Video call (P2) dùng SDK phía Android, backend không cần bảng riêng.
- Chưa có báo cáo vi phạm (report user) và xóa tài khoản. Thêm sau nếu cần.
- Quyền xem bài viết (ai thấy bài của ai) chưa chốt. Tạm hiểu là bạn bè + người đã match. Không cần bảng mới.
