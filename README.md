# CupidApp Backend

Backend cho app hẹn hò **CupidApp** (Android). Node.js + TypeScript + Express + Prisma + PostgreSQL + Socket.IO, đóng gói Docker, chạy trên Azure VPS sau Caddy (HTTPS).

| | |
|---|---|
| API gốc | `https://cupid-nhom5.eastasia.cloudapp.azure.com/api/v1` |
| Swagger (hợp đồng API) | `https://cupid-nhom5.eastasia.cloudapp.azure.com/docs` |
| Kiểm tra server sống | `https://cupid-nhom5.eastasia.cloudapp.azure.com/health` |
| Socket.IO | cùng host, `auth: { token: <accessToken> }` |
| Tài khoản demo | `demo.uit01@cupid.dev` / `Cupid123` (Ngọc Trâm), `demo.uit19@cupid.dev` / `Cupid123` (Hoàng Phúc) |

> VM Azure **tự tắt mỗi đêm** để tiết kiệm credit và không tự bật lại. Gọi API không được thì nhắn bạn backend bật máy.

## Cho 2 bạn Android: đọc gì

| Việc | Đọc |
|---|---|
| **Bắt đầu từ đây**: bối cảnh, app đang ở đâu, việc còn lại theo thứ tự, cách dựng socket và FCM | [docs/android-doc-dau-tien.md](docs/android-doc-dau-tien.md) |
| Danh sách endpoint, body, response, mã lỗi | Swagger ở link trên (bấm **Authorize**, dán `accessToken`) |
| Vuốt, match, chặn, xem hồ sơ người khác | [docs/android-swipe-match.md](docs/android-swipe-match.md) |
| Chat realtime (socket), push FCM, thông báo | [docs/android-chat-push.md](docs/android-chat-push.md) |
| Tìm bạn, kết bạn, bài viết | [docs/android-social.md](docs/android-social.md) |
| Chiều cao màn 4.5 | (đã gộp vào Swagger `PATCH /me`, `PUT /me/preferences`) |
| Gọi thử bằng Postman | Import `docs/postman/CupidApp.postman_collection.json` + environment `CupidApp-VPS`. Đăng nhập xong token tự lưu vào biến. |

Quy ước chung của mọi API:

- Header `Authorization: Bearer <accessToken>`; accessToken sống 15 phút, hết hạn trả 401 `TOKEN_EXPIRED` → gọi `POST /auth/refresh` lấy cặp mới (refreshToken cũ hết hiệu lực).
- Lỗi luôn là `{ "error": { "code": "...", "message": "...", "details": ... } }`. Rẽ nhánh theo `code`, hiện `message`.
- Danh sách phân trang kiểu `{ items, hasMore }` với `limit`/`offset`, riêng tin nhắn và bảng tin dùng con trỏ `before` + `nextCursor`.
- Mọi người được trả về dưới dạng `UserCard`: `id, displayName, age, gender, bio, heightCm, city, photos[], interests[]`.
- `OTP_DEBUG=true` trên server test: `POST /auth/register/otp` trả thêm `devCode` để không phải mở email. Sẽ tắt khi demo thật.

## Tính năng đã có

| Nhóm | Endpoint |
|---|---|
| Auth | đăng ký 3 bước (email → OTP → họ tên + mật khẩu), đăng nhập, refresh, đăng xuất, quên / đổi mật khẩu |
| Hồ sơ | `GET/PATCH /me`, ảnh (≤ 6), sở thích (≤ 5, danh sách cố định), vị trí GPS, bộ lọc |
| Khám phá | `GET /discover`: lọc giới tính / tuổi / chiều cao / khoảng cách (Haversine) / sở thích, điểm tương hợp |
| Vuốt & match | `POST /swipes`, `GET /swipes/history`, `GET/DELETE /matches`, `POST/DELETE/GET /blocks`, `GET /users/:id` |
| Chat | `GET/POST /conversations`, `GET/POST .../messages`, `POST .../read`, `POST /chat/images`; socket `message:new`, `message:read`, `typing`, `presence` |
| Thông báo | `POST/DELETE /me/devices` (FCM token), `GET /notifications`, `POST /notifications/read`; push khi match, tin nhắn, kết bạn, bình luận, cảm xúc |
| Bạn bè | `GET /users/search`, `POST/GET /friends/requests`, `POST .../accept`, `DELETE .../:id`, `GET /friends`, `DELETE /friends/:userId` |
| Bài viết | `POST /posts`, `GET /feed`, `GET /users/:id/posts`, `GET/DELETE /posts/:id`, bình luận, cảm xúc |

Luật chat: nhắn tin được khi **đang match hoặc là bạn bè**, và không ai chặn ai. Kiểm tra lại mỗi lần gửi.

## Chạy backend trên máy (cho bạn backend)

```powershell
npm install                 # cài thư viện, tự sinh Prisma client
copy .env.example .env      # điền JWT_SECRET (và Cloudinary, SMTP, Firebase nếu cần)
npm run db:up               # PostgreSQL trong Docker (cần Docker Desktop)
npm run db:deploy           # áp migration
npm run dev                 # http://localhost:3000, Swagger ở /docs
```

Emulator Android gọi `http://10.0.2.2:3000`. Dữ liệu mẫu: `npx tsx src/scripts/seed-uit.ts` (40 hồ sơ quanh UIT) rồi `npx tsx src/scripts/seed-uit-social.ts` (match, chat, bạn bè, bài viết).

### Test

```powershell
npm run typecheck                                  # tsc cho src/ và tests/
$env:TEST_DATABASE_URL = "postgresql://cupid:cupid@localhost:5432/cupid_test?schema=public"
npm run test:e2e                                   # ~70 test: HTTP + socket thật trên DB test riêng
$env:BASE_URL = "https://cupid-nhom5.eastasia.cloudapp.azure.com"; npx tsx tests/smoke-remote.ts   # kiểm tra server đang chạy
```

Database test phải là một DB riêng (tên có chữ `test`); bộ test tự tạo và tự xóa tài khoản `e2e-*@test.cupid.dev`. Không có Docker thì dùng `embedded-postgres`, xem [docs/giao-trinh/10-test.md](docs/giao-trinh/10-test.md).

### Deploy VPS

```bash
ssh -i cupid-vps_key.pem azureuser@20.2.68.206
cd ~/cupid && git pull && nohup docker compose --progress=plain up -d --build > /tmp/deploy.log 2>&1 &
# ~2–5 phút nếu không đổi thư viện; ~13 phút nếu package.json / package-lock.json đổi
docker image prune -f
```

Chi tiết vận hành (log, backup, khôi phục, secret): [docs/setup-va-van-hanh.md](docs/setup-va-van-hanh.md), [docs/giao-trinh/02-docker-vps-deploy.md](docs/giao-trinh/02-docker-vps-deploy.md).

## Tài liệu

| File | Nội dung |
|---|---|
| [docs/giao-trinh/README.md](docs/giao-trinh/README.md) | **Giáo trình giải thích toàn bộ backend** (12 chương, có câu hỏi ôn tập) |
| [docs/ERD.md](docs/ERD.md) | Sơ đồ và giải thích database |
| [docs/giai-thich-code-api.md](docs/giai-thich-code-api.md) | Đi qua code từng module (Auth, Hồ sơ, Khám phá) |
| [docs/giai-thich-discover.md](docs/giai-thich-discover.md) | Thuật toán Khám phá từng dòng |
| [docs/setup-va-van-hanh.md](docs/setup-va-van-hanh.md) | Dựng project và VPS từ đầu, sổ tay vận hành |
| [docs/huong-dan-docker-va-postman.md](docs/huong-dan-docker-va-postman.md) | Docker và Postman cho người mới |
| `CLAUDE.md` | Bối cảnh đồ án, quyết định đã chốt, tiến độ |

## Cấu trúc

```
src/
├─ server.ts            HTTP server + Socket.IO
├─ app.ts               middleware, route, Swagger, error handler
├─ routes.ts            gắn module vào /api/v1
├─ config/env.ts        biến môi trường (Zod)
├─ lib/                 prisma, zod, openapi, security, mailer, cloudinary, push (FCM), relationship (luật cặp)
├─ middlewares/         requireAuth / authenticate, rate-limit, error-handler
├─ realtime/socket.ts   Socket.IO: xác thực, room, presence, typing
├─ modules/             auth, profile, catalog, discover, swipe, match, users, chat, notifications, friends, posts
└─ scripts/             seed-demo, seed-uit, seed-uit-social
tests/                  e2e (node:test), smoke-remote
prisma/                 schema + migrations (có sẵn danh mục thành phố, sở thích)
scripts/backup-db.sh    sao lưu DB trên VPS
```
