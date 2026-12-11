# Chương 12. Bảng tra cứu

Mọi thứ trên một trang để lướt trước buổi bảo vệ. Chi tiết body / response: Swagger `/docs`. Số liệu tính tới 13/11/2026.

## 1. Endpoint (48 đường dẫn, 57 thao tác)

Gốc `/api/v1`. 🔒 = cần `Authorization: Bearer <accessToken>`. Ngoài ra `GET /health` (không gốc) và `GET /docs`, `/docs/openapi.json`.

### Auth (10)

| Thao tác | Việc | Mã lỗi riêng |
|---|---|---|
| `POST /auth/register/otp` | gửi OTP đăng ký | `EMAIL_TAKEN`, `OTP_TOO_SOON`, `OTP_LIMIT`, `TOO_MANY_REQUESTS` |
| `POST /auth/register/verify` | xác minh OTP → token tạm | `OTP_INVALID`, `OTP_EXPIRED`, `OTP_TOO_MANY_ATTEMPTS` |
| `POST /auth/register` | họ tên + mật khẩu → tài khoản + token | `INVALID_TOKEN`, `EMAIL_TAKEN` |
| `POST /auth/login` | đăng nhập | `INVALID_CREDENTIALS`, `TOO_MANY_REQUESTS` |
| `POST /auth/refresh` | cặp token mới (xoay vòng) | `INVALID_REFRESH_TOKEN` |
| `POST /auth/logout` | thu hồi refresh token máy này | |
| `POST /auth/password/otp` | quên mật khẩu bước 1 | `EMAIL_NOT_FOUND` |
| `POST /auth/password/verify` | bước 2 | như verify |
| `POST /auth/password/reset` | bước 3, đá mọi máy | `INVALID_TOKEN` |
| 🔒 `POST /auth/password/change` | đổi mật khẩu, đá máy khác | `WRONG_PASSWORD`, `SAME_PASSWORD` |

### Hồ sơ, danh mục, Khám phá (12)

| Thao tác | Việc |
|---|---|
| 🔒 `GET /me` · `PATCH /me` | hồ sơ của tôi; sửa từng trường (onboarding 4.1–4.5, 10.1). `CITY_NOT_FOUND`, `USERNAME_TAKEN` |
| 🔒 `PUT /me/interests` | ≤ 5 sở thích từ danh mục. `INTEREST_NOT_FOUND` |
| 🔒 `PUT /me/location` | GPS |
| 🔒 `POST /me/photos` · `DELETE /me/photos/{id}` · `PUT /me/photos/{id}/main` | ≤ 6 ảnh, ≤ 5 MB. `PHOTO_LIMIT`, `PHOTO_NOT_FOUND` |
| 🔒 `GET /me/preferences` · `PUT /me/preferences` | bộ lọc 5.1. `PROFILE_INCOMPLETE` |
| 🔒 `GET /cities` · `GET /interests` | danh mục (`?q=`, `limit`) |
| 🔒 `GET /discover` | gợi ý, sắp theo điểm; `limit`/`offset`. `PROFILE_INCOMPLETE` |

### Vuốt, match, chặn, người dùng (11)

| Thao tác | Việc |
|---|---|
| 🔒 `POST /swipes` | LIKE / PASS → `{ matched, match? }`. `ALREADY_SWIPED`, `CANNOT_SWIPE_SELF`, `USER_NOT_FOUND`, `PROFILE_INCOMPLETE` |
| 🔒 `GET /swipes/history` | `?action=&limit&offset` |
| 🔒 `GET /matches` · `DELETE /matches/{matchId}` | danh sách (kèm `conversationId`), hủy. `MATCH_NOT_FOUND` |
| 🔒 `POST /blocks` · `GET /blocks` · `DELETE /blocks/{userId}` | chặn (tự unmatch + xóa bạn + xóa lượt vuốt), danh sách, bỏ chặn (thành người lạ, gặp lại ở Khám phá). `CANNOT_BLOCK_SELF`, `BLOCK_NOT_FOUND` |
| 🔒 `GET /users/search?q=` | UID hoặc tên, không dấu; kèm `friendStatus` |
| 🔒 `GET /users/{userId}` | hồ sơ người khác + `matchId`, `mySwipe`, `friendStatus`, `friendshipId`; chặn → 404 |
| 🔒 `GET /users/{userId}/posts` | bài của một người (`before`, `limit`) |

### Chat (6) và thông báo (4)

| Thao tác | Việc |
|---|---|
| 🔒 `GET /conversations` | danh sách, tin mới nhất trước, `unreadCount`, `isOnline`, `canChat` |
| 🔒 `POST /conversations` | `{ userId }` → 200 có sẵn / 201 tạo. `CHAT_NOT_ALLOWED`, `CANNOT_CHAT_SELF` |
| 🔒 `GET /conversations/{id}/messages` | `?before=<messageId>&limit=30`, mới nhất trước, `nextCursor`. `INVALID_CURSOR`, `CONVERSATION_NOT_FOUND` |
| 🔒 `POST /conversations/{id}/messages` | `{ type: TEXT\|IMAGE, content?, mediaUrl? }` → 201. `CHAT_NOT_ALLOWED` mỗi lần gửi |
| 🔒 `POST /conversations/{id}/read` | seen → `{ markedCount, readAt }` |
| 🔒 `POST /chat/images` | multipart `image` → `{ url, width, height }`. `UPLOAD_NOT_CONFIGURED` |
| 🔒 `POST /me/devices` · `DELETE /me/devices/{token}` | FCM token (chuyển chủ), xóa trước đăng xuất |
| 🔒 `GET /notifications` · `POST /notifications/read` | danh sách + `unreadCount`; đánh dấu tất cả hoặc `{ ids }` |

### Kết bạn (7) và bài viết (9)

| Thao tác | Việc |
|---|---|
| 🔒 `POST /friends/requests` | `{ userId }` → 201 PENDING hoặc 200 ACCEPTED (họ mời trước). `CANNOT_FRIEND_SELF`, `REQUEST_ALREADY_SENT`, `ALREADY_FRIENDS` |
| 🔒 `GET /friends/requests?direction=incoming\|outgoing` | lời mời |
| 🔒 `POST /friends/requests/{id}/accept` · `DELETE /friends/requests/{id}` | chấp nhận; từ chối / hủy. `REQUEST_NOT_FOUND` |
| 🔒 `GET /friends` · `DELETE /friends/{userId}` | bạn bè; xóa bạn. `FRIEND_NOT_FOUND` |
| 🔒 `POST /posts` | multipart `content` + `images` (≤ 4). `EMPTY_POST`, `TOO_MANY_FILES` |
| 🔒 `GET /feed` | tôi + bạn bè + match, `before`/`nextCursor` |
| 🔒 `GET /posts/{id}` · `DELETE /posts/{id}` | một bài; xóa (tác giả). `POST_NOT_FOUND`, `FORBIDDEN` |
| 🔒 `GET /posts/{id}/comments` · `POST /posts/{id}/comments` | cũ nhất trước (`offset`); bình luận → 201 |
| 🔒 `DELETE /comments/{id}` | tác giả bình luận hoặc chủ bài. `COMMENT_NOT_FOUND`, `FORBIDDEN` |
| 🔒 `PUT /posts/{id}/reaction` · `DELETE /posts/{id}/reaction` | `{ type }` thả / đổi; bỏ → `{ reactions, reactionCount, myReaction }` |

## 2. Mã lỗi

Định dạng luôn là `{ "error": { "code", "message", "details"? } }`.

| HTTP | `code` | Khi nào |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Dữ liệu sai, `details[]` có `field` + `message` |
| 400 | `INVALID_JSON` | Body không phải JSON |
| 400 | `INVALID_TOKEN` | Token tạm (đăng ký / đặt lại) đã dùng hoặc không khớp |
| 400 | `OTP_INVALID` (`details.attemptsLeft`), `OTP_EXPIRED` | OTP |
| 400 | `WRONG_PASSWORD`, `SAME_PASSWORD` | Đổi mật khẩu |
| 400 | `CITY_NOT_FOUND`, `INTEREST_NOT_FOUND` | Id danh mục lạ |
| 400 | `FILE_REQUIRED`, `FILE_TOO_LARGE`, `INVALID_FILE_TYPE`, `TOO_MANY_FILES`, `UPLOAD_ERROR`, `PHOTO_LIMIT` | Upload |
| 400 | `CANNOT_SWIPE_SELF`, `CANNOT_BLOCK_SELF`, `CANNOT_CHAT_SELF`, `CANNOT_FRIEND_SELF` | Tự làm với chính mình |
| 400 | `INVALID_CURSOR` | `before` không hợp lệ |
| 400 | `EMPTY_POST` | Bài không chữ không ảnh |
| 401 | `UNAUTHORIZED` | Thiếu header |
| 401 | `TOKEN_EXPIRED` | Access token hết hạn → refresh |
| 401 | `INVALID_TOKEN` | Token sai, sai loại, hoặc tài khoản đã xóa |
| 401 | `INVALID_CREDENTIALS`, `INVALID_REFRESH_TOKEN` | Đăng nhập sai; refresh hết hạn / đã dùng |
| 403 | `CHAT_NOT_ALLOWED` | Không match, không bạn bè, hoặc có chặn |
| 403 | `FORBIDDEN` | Xóa bài / bình luận không phải của mình |
| 404 | `USER_NOT_FOUND` | Không tồn tại, chưa xong hồ sơ (khi vuốt), hoặc có chặn |
| 404 | `EMAIL_NOT_FOUND`, `PROFILE_NOT_FOUND`, `PHOTO_NOT_FOUND`, `MATCH_NOT_FOUND`, `BLOCK_NOT_FOUND`, `CONVERSATION_NOT_FOUND`, `REQUEST_NOT_FOUND`, `FRIEND_NOT_FOUND`, `POST_NOT_FOUND`, `COMMENT_NOT_FOUND`, `NOT_FOUND` | Không tìm thấy |
| 409 | `EMAIL_TAKEN`, `USERNAME_TAKEN`, `CONFLICT` | Trùng |
| 409 | `PROFILE_INCOMPLETE` | Chưa có ngày sinh + giới tính |
| 409 | `ALREADY_SWIPED`, `REQUEST_ALREADY_SENT`, `ALREADY_FRIENDS` | Làm lại việc đã làm |
| 429 | `OTP_TOO_SOON` (`details.retryAfter`), `OTP_LIMIT`, `OTP_TOO_MANY_ATTEMPTS` | Giới hạn OTP theo email |
| 429 | `TOO_MANY_REQUESTS` (`details.retryAfter`, header `Retry-After`) | Rate limit theo IP |
| 500 | `INTERNAL_ERROR` | Lỗi server, xem `docker compose logs api` |
| 503 | `UPLOAD_NOT_CONFIGURED` | Chưa cấu hình Cloudinary |

## 3. Socket.IO

Kết nối: cùng host với API, `auth: { token: <accessToken> }`, nên dùng `transports: ["websocket"]`. Từ chối: `connect_error` với `message` và `data.code` ∈ `UNAUTHORIZED`, `TOKEN_EXPIRED`, `INVALID_TOKEN`.

| Chiều | Sự kiện | Payload |
|---|---|---|
| server → client | `message:new` | `Message` `{ id, conversationId, senderId, type, content, mediaUrl, createdAt, readAt }` |
| server → client | `message:read` | `{ conversationId, readerId, readAt, count }` |
| server → client | `typing` | `{ conversationId, userId, isTyping }` |
| server → client | `presence` | `{ userId, online, lastActiveAt }` (chỉ tới người match / bạn bè) |
| client → server | `typing:start` / `typing:stop` | `{ conversationId }` |

## 4. Push FCM (`data.type`)

`NEW_MATCH` (`matchId`, `userId`) · `NEW_LIKE` (`userId`, chỉ push) · `NEW_MESSAGE` (`conversationId`, `senderId`) · `FRIEND_REQUEST`, `FRIEND_ACCEPTED` (`friendshipId`, `actorId`) · `POST_COMMENT` (`postId`, `commentId`, `actorId`) · `POST_REACTION` (`postId`, `reaction`, `actorId`). Channel Android: `cupid_default`.

## 5. Biến môi trường ([src/config/env.ts](../../src/config/env.ts))

| Biến | Bắt buộc | Ý nghĩa |
|---|---|---|
| `NODE_ENV` | | `development` / `production` / `test` (test tắt log morgan) |
| `PORT` | | mặc định 3000 |
| `DATABASE_URL` | ✔ | chuỗi kết nối PostgreSQL (trên VPS compose ghép từ `POSTGRES_PASSWORD`) |
| `JWT_SECRET` | ✔ | khóa ký JWT, ≥ 32 ký tự; cũng dùng làm khóa HMAC cho OTP |
| `ACCESS_TOKEN_TTL_MINUTES`, `REFRESH_TOKEN_TTL_DAYS` | | 15 phút, 30 ngày |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | | gửi OTP; thiếu thì OTP in ra log |
| `OTP_DEBUG` | | `true`: trả `devCode` trong response (test). **Tắt khi demo** |
| `CLOUDINARY_URL` | | upload ảnh; thiếu → 503 `UPLOAD_NOT_CONFIGURED` |
| `FIREBASE_SERVICE_ACCOUNT` | | base64 file JSON service account; thiếu → push chỉ ghi log |
| `PUSH_DRY_RUN` | | `true`: FCM kiểm tra nhưng không gửi tới máy (test) |
| `RATE_LIMIT_ENABLED` | | mặc định `true`; test e2e đặt `false` |
| `TEST_DATABASE_URL` | (test) | DB riêng cho `npm run test:e2e`, tên phải chứa `test` |
| `COMPOSE_FILE`, `POSTGRES_PASSWORD` | (VPS) | chỉ trong `.env` trên VPS, cho Docker Compose |

## 6. Lệnh hay dùng

| Việc | Lệnh |
|---|---|
| Chạy dev | `npm run db:up` → `npm run dev` |
| Kiểm tra kiểu | `npm run typecheck` |
| Test e2e | `TEST_DATABASE_URL=… npm run test:e2e` |
| Smoke VPS | `BASE_URL=https://cupid-nhom5.eastasia.cloudapp.azure.com npx tsx tests/smoke-remote.ts` |
| Migration mới | `npm run db:migrate -- --name ten` |
| Seed demo | `npx tsx src/scripts/seed-uit.ts` → `npx tsx src/scripts/seed-uit-social.ts` → `… --photos` |
| Deploy | `ssh … ; cd ~/cupid && git pull && nohup docker compose --progress=plain up -d --build > /tmp/deploy.log 2>&1 &` |
| Log VPS | `docker compose logs --since 10m api` |
| Backup VPS | `~/cupid/scripts/backup-db.sh` (cron 12:30), file ở `~/backups` |

## 7. Tài khoản demo

`demo.uit01@cupid.dev` (Ngọc Trâm, nữ 21) và `demo.uit19@cupid.dev` (Hoàng Phúc, nam 22), mật khẩu `Cupid123`, sau khi chạy `seed-uit-social.ts`: đã match nhau, có hội thoại với tin chưa đọc, lời mời kết bạn đến / đi, bài viết có bình luận và cảm xúc, đủ loại thông báo. Ở Khám phá của Ngọc Trâm có 3 người đã thích cô trước (Quang Huy, Nhật Minh, Bảo Long): vuốt Thích là "It's a match!" ngay. 24 tài khoản cũ `demoXX@cupid.dev` cũng mật khẩu `Cupid123`.
