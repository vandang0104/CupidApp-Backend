# CupidApp Backend

Backend cho **CupidApp**, app hẹn hò Android, đồ án môn học của nhóm 3 người.
File này là bối cảnh cho mọi session Claude mở trong thư mục này. Cập nhật nó khi có quyết định mới.

## Người dùng và cách làm việc

- Người dùng là thành viên **làm toàn bộ backend + deploy**. Hai bạn còn lại làm Android và Figma.
- Người dùng **mới với Docker, VPS và deploy**. Khi làm gì trên server hoặc thêm công nghệ mới, giải thích ngắn gọn nó để làm gì.
- Trả lời bằng **tiếng Việt**.
- Việc đã chốt thì không đề xuất lại (xem mục Quyết định đã chốt).

## Bối cảnh đồ án

- **Hạn nộp:** đầu tháng 12/2026 (chưa có ngày chính xác; kế hoạch đang giả định 05/12/2026).
- **Cách chấm:** backend 40% (gồm deploy, phải có IP thật/VPS), frontend 10%, Android 40–50% (có dùng Figma).
- **"Frontend 10%"** chưa rõ là Figma hay web. Nếu thầy muốn web thì làm trang admin nhỏ bằng React + Vite.
- **Repo Android:** `C:\Users\makid\AndroidStudioProjects\CupidApp` (Java + XML Views + ViewBinding, minSdk 24, package `com.example.cupid`).
- **File kế hoạch:** `C:\Users\makid\Desktop\CupidApp_KeHoach_DoAn.xlsx` (5 sheet: Tổng quan, Stack, Ưu tiên, Timeline, Task).

## Stack backend

| Hạng mục | Công nghệ | Ghi chú |
|---|---|---|
| Framework | Node.js + TypeScript + Express | |
| ORM | Prisma | |
| Database | PostgreSQL | Tính khoảng cách bằng công thức Haversine trong SQL |
| Realtime | Socket.IO | Chat, typing, seen, trạng thái online |
| Auth | JWT access + refresh, bcrypt | OTP quên mật khẩu gửi qua email (Nodemailer), không dùng SMS |
| Ảnh / file | Cloudinary (free tier) | |
| Push | Firebase Cloud Messaging | |
| Tài liệu API | Swagger | Là hợp đồng API để 2 bạn Android làm song song |
| Đóng gói | Docker + Docker Compose | |
| Reverse proxy + HTTPS | Caddy | Tự xin và gia hạn chứng chỉ Let's Encrypt |

Phía Android gọi API bằng Retrofit + OkHttp và `socket.io-client-java`. Emulator gọi backend chạy trên máy dev qua `http://10.0.2.2:<port>`.

## Server (đã dựng xong ngày 13/10/2026)

| Mục | Giá trị |
|---|---|
| Nhà cung cấp | Azure for Students, VM `cupid-vps`, region East Asia |
| Cấu hình | `Standard_B2ats_v2`: 2 vCPU, ~842 MB RAM, ổ 29 GB, Ubuntu 24.04 LTS x64 |
| IP công khai | `20.2.68.206` (đã đặt Static) |
| Tên miền | `cupid-nhom5.eastasia.cloudapp.azure.com` |
| URL gốc của API | `https://cupid-nhom5.eastasia.cloudapp.azure.com` |
| SSH | `ssh -i C:\Users\makid\Downloads\cupid-vps_key.pem azureuser@20.2.68.206` |
| Cổng mở | 22, 80, 443 |
| Thư mục deploy | `~/cupid` = bản clone của repo GitHub (`git@github.com:vandang0104/CupidApp-Backend.git`) |

Đã cài trên server: swap 2 GB (`/swapfile`, có trong `/etc/fstab`), Docker 29.9.0 + Docker Compose v5.6.0, user `azureuser` thuộc nhóm `docker`.

**Backend thật đã chạy trên VPS từ 14/10/2026** (thay `whoami`). `~/cupid` dùng `docker-compose.prod.yml` + `Caddyfile` trong repo, chạy 3 container, đều `restart: unless-stopped`:
- `caddy` (`caddy:2`): cổng 80/443, HTTPS, chuyển request tới `api:3000`. Chứng chỉ nằm trong volume `cupid_caddy_data`; giữ tên thư mục `~/cupid` để không mất volume này.
- `api` (build từ `Dockerfile`, giới hạn 300 MB): khi khởi động tự chạy `prisma migrate deploy` rồi mới chạy server. Dùng ~110 MB RAM.
- `db` (`postgres:17-alpine`, giới hạn 256 MB, không mở cổng ra ngoài): dữ liệu trong volume `cupid_db_data`.

`~/cupid/.env` trên server (không có trong git, quyền 600, bản sao lưu `.env.bak`) chứa: `COMPOSE_FILE=docker-compose.prod.yml`, `POSTGRES_PASSWORD` (sinh trên VPS), `JWT_SECRET` (sinh trên VPS, khác máy dev), `OTP_DEBUG`, `CLOUDINARY_URL`, `SMTP_HOST/PORT/USER/PASS`, `MAIL_FROM` (chép từ `.env` máy dev qua SSH ngày 30/10). Service `api` nhận các biến này qua `env_file: .env`. Secret mới thêm vào đây rồi `docker compose up -d`. Server đọc repo bằng deploy key read-only `~/.ssh/cupid_deploy`. Bản `whoami` cũ để ở `~/cupid-whoami-old` (xóa được).

**Deploy bản mới:** `ssh ...` → `cd ~/cupid && git pull && docker compose up -d --build` (chỉ khi `package-lock.json` đổi mới phải cài lại thư viện: đo 11/11 mất 753 giây, `npm ci` 5,5 phút, load VPS lên ~14 và SSH có lúc timeout; build lại không đổi gì ~20 giây; sửa code ~140 giây (đo 07/11, biên dịch 104 giây); thêm migration chưa đo trên VPS. Lúc build nặng API cũ vẫn chạy nhưng rất chậm, `/health` có lúc 14 giây; lúc thay container API ngừng khoảng 30–40 giây (Caddy trả 502). Nên chạy bằng `nohup` trên server để mất SSH không ảnh hưởng) → `docker image prune -f` để dọn image cũ (không làm mất cache build; đừng chạy `docker builder prune` vì lệnh đó xóa cache).

**Lưu ý vận hành:**
- VM bật **auto-shutdown mỗi đêm** để tiết kiệm credit và **không tự bật lại**. Nếu không SSH hay gọi API được, khả năng cao là máy đang tắt: nhờ người dùng vào Azure Portal bấm Start. Phải tắt auto-shutdown trong tuần báo cáo.
- RAM chỉ ~842 MB. Build image nặng trên server có thể chậm; cân nhắc giới hạn bộ nhớ cho PostgreSQL và tránh chạy nhiều thứ cùng lúc.
- Không đưa file `.pem`, `.env` hay bất kỳ secret nào vào git.

## Quyết định đã chốt

- Deploy lên VPS ngay từ T1, dùng Azure for Students.
- Giữ Docker cho backend.
- **Chưa làm CI/CD.** Deploy tay: SSH vào, `git pull`, `docker compose up -d --build`. CI/CD có thể thêm sau.
- Dùng Caddy thay cho Nginx + certbot.
- Backend nằm ở repo riêng (thư mục này), tách khỏi repo Android.
- Luật chat: match **hoặc** bạn bè (xem mục Phạm vi chức năng).

## Phạm vi chức năng

| Mức | Module | Nội dung |
|---|---|---|
| P0 | Authentication | Đăng ký, đăng nhập, quên mật khẩu (OTP email), đổi mật khẩu |
| P0 | Profile | Sửa thông tin, thêm/xóa ảnh, bộ lọc tuổi / giới tính / khoảng cách tối đa, cập nhật vị trí |
| P0 | Swipe & Matching | Gợi ý đối tượng (lọc + khoảng cách + loại người đã swipe), like / bỏ qua, match khi 2 người cùng like, lịch sử swipe, điểm tương hợp, ranking |
| P0 | Chat | Realtime, text / ảnh / emoji, seen, typing, sắp xếp theo tin mới nhất |
| P0 | Danh sách match | Xem danh sách, unmatch, block |
| P0 | Notifications | Push khi có match mới, tin nhắn mới |
| P1 | Tìm kiếm | Theo UID hoặc tên tài khoản |
| P1 | Kết bạn | Gửi / nhận lời mời, xóa bạn |
| P1 | Bài viết | Đăng bài, bình luận, thả cảm xúc |
| P2 | Khác | Video call (SDK phía Android: ZEGOCLOUD hoặc Agora), ghi âm, gửi file, sticker, super like |

**Luật chat (chốt 14/10/2026):** chat được khi **đã match HOẶC là bạn bè**, và không ai block ai. Match dành cho người lạ tìm qua vuốt; bạn bè là người quen ngoài đời, tìm bằng UID/tên tài khoản. Bảng đặc tả cần sửa mục 5 (ChatAPI) từ "Chỉ chat được khi đã match" thành "Chat được khi đã match hoặc là bạn bè"; mục 2 giữ nguyên.

## Đợt chấm đầu tiên (thầy giao, ghi nhận 30/10/2026)

REST API chấm qua app di động, gồm: **Auth đầy đủ**, **Hồ sơ người dùng**, **nửa trên trang Home** (thẻ người được gợi ý + bộ lọc mặc định tạo lúc làm hồ sơ + bộ lọc nâng cao). **Chưa** cần API cho nút Bỏ qua / Thích.

## Theo Figma (chốt 30/10/2026)

Figma: `https://www.figma.com/design/BrpoUnpgqs9M3rz2KIgawR` (đọc bằng Figma MCP; tên lớp phần lớn là chữ giữ chỗ, phải xem screenshot).

- **Đăng ký 3 bước:** email → OTP 6 số qua email (có "Gửi lại mã") → họ tên + mật khẩu → onboarding: ngày sinh (18+), giới tính (Nữ/Nam/Khác), thành phố (chọn từ danh sách), sở thích (tối đa 5), chiều cao (màn 4.5, thêm 07/11; nút "Hoàn tất" giờ nằm ở màn này, 4.4 là "Tiếp tục").
- **Ngày sinh + giới tính bắt buộc** (bỏ nút "Bỏ qua" ở 4.1, 4.2); thành phố + sở thích + chiều cao được bỏ qua. `onboardingCompleted` vẫn chỉ xét ngày sinh + giới tính.
- **Sở thích là danh sách cố định (chốt 06/11/2026):** người dùng chỉ tìm và chọn từ danh sách có sẵn (75 mục, nạp bằng migration), không tạo tag mới. Đã deploy VPS 06/11. App Android đang gắn cứng 75 tên trong `arrays.xml` và tìm ngay trong app (bỏ dấu, bỏ `#`); khi nối API phải lấy id từ `GET /interests?limit=100`, không gắn cứng id vì id khác nhau giữa các database. File Figma gốc `Brpo…` còn ghi "Tag chưa có sẽ được tạo mới", cần sửa.
- **Username tự sinh** lúc đăng ký (vd `cupid_83920417`), sửa được sau.
- **Đăng nhập Facebook để sau (P2).** Giờ chỉ email + mật khẩu.
- **Luật mật khẩu** (theo màn 10.2a): ≥ 8 ký tự, có chữ hoa và chữ số; ký tự đặc biệt không bắt buộc. Áp dụng cho đăng ký, đặt lại, đổi mật khẩu.
- **Bộ lọc (5.1):** độ tuổi 18–60, chiều cao 140–200 cm, khoảng cách 1–50 km, sở thích (tối đa 5). Home hiện chip "23–30 tuổi", "Trong 15 km".
- **Chiều cao (chốt 07/11/2026):** `heightCm` và bộ lọc chiều cao chỉ nhận 140–200 cm, khớp wheel màn 4.5 (mặc định 170) và thanh lọc 5.1. Không bắt buộc. Có lọc chiều cao thì người chưa nhập **không hiện**; không lọc thì vẫn hiện. Android gửi `null` khi để cả khoảng 140–200. Việc phía Android ở `docs/android-man-4.5-chieu-cao.md`. Figma 10.1 chưa có ô chiều cao dù màn 4.5 ghi "thay đổi sau trong Chỉnh sửa hồ sơ".
- **Figma còn thiếu, backend xử lý tạm:** chưa có chỗ chọn giới tính muốn gặp (mặc định Nam↔Nữ, Khác thấy tất cả; API vẫn cho sửa).

## Timeline backend

| Tuần | Ngày | Việc |
|---|---|---|
| T1 | 13–18/10 | ERD, API contract trên Swagger, dựng project, Docker Compose, VPS + domain + HTTPS |
| T2 | 19–25/10 | Đăng ký, đăng nhập, JWT + refresh, OTP quên mật khẩu, đổi mật khẩu, upload ảnh |
| T3 | 26/10–1/11 | Profile API, bộ lọc, vị trí, API gợi ý đối tượng |
| T4 | 2–8/11 | Swipe API, logic match, lịch sử swipe, điểm tương hợp/ranking, unmatch/block, dựng Socket.IO |
| T5 | 9–15/11 | Chat (lưu tin, phân trang, seen/typing/online, gửi ảnh), FCM push |
| T6 | 16–22/11 | Friend API, search, bài viết/bình luận/cảm xúc, validation, rate limit, backup DB |
| T7 | 23–29/11 | Seed data demo, log/monitoring, sửa bug |
| Dự phòng | 30/11 → nộp | Báo cáo, slide, tập demo, quay video demo dự phòng |

**Mốc:** 8/11 demo nội bộ luồng đăng ký → tạo profile → swipe → match · 15/11 xong toàn bộ P0 · 23/11 đóng băng tính năng.

## Tiến độ (cập nhật 30/10/2026)

- [x] VPS + Docker + tên miền + HTTPS; backend thật thay `whoami` (14/10)
- [x] ERD + dựng project Express/TS/Prisma (14/10)
- [x] **Đợt chấm đầu (30/10, đã deploy VPS, đã seed 24 người mẫu):** Auth đầy đủ, Hồ sơ (gồm ảnh, sở thích, vị trí), danh mục thành phố/sở thích, bộ lọc + Khám phá. 20 endpoint, đã test trọn luồng bằng script.
- [x] Swagger UI tại `/docs` (JSON: `/docs/openapi.json`), sinh từ schema Zod qua `@asteasolutions/zod-to-openapi`. Endpoint mới phải `registry.registerPath(...)` ngay cạnh route.
- [x] Seed: thành phố + sở thích có sẵn nằm trong migration `reference_data` (tự có ở mọi môi trường); 24 người mẫu bằng `src/scripts/seed-demo.ts` (email `demoXX@cupid.dev`, mật khẩu `Cupid123`).
- [x] Cloudinary (cloud `hle4nucd`) và Gmail SMTP (`24521974@gm.uit.edu.vn`, App Password) đã cấu hình ở `.env` local và VPS, đã test thật. **`OTP_DEBUG=true` trên VPS để Android test: phải đổi thành false trước khi demo cho thầy.**
- [x] Dockerfile dùng được cache (06/11): ghim digest ảnh gốc, thư viện chỉ cài 1 lần ở giai đoạn `deps`. Chỉ khi `package-lock.json` đổi mới cài lại. Đã deploy VPS 06/11 (commit `616a0e0`): 172 giây vì `npm ci` lấy được cache cũ, trước đó ~27 phút; image 762 MB. Lần sửa code 07/11 (commit `9d9dc2e`) mất 140 giây.
- [ ] Service `api` trong `docker-compose.yml` local; README cho 2 bạn Android.
- [x] **Giai đoạn 1 (11/11):** `POST /swipes`, `GET /swipes/history`, `GET/DELETE /matches`, `POST/DELETE/GET /blocks`, `GET /users/:id`. Luật quan hệ dùng chung ở `src/lib/relationship.ts` (`orderPair`, `isBlockedEither`, `canChat`); thẻ người dùng chung `loadCards` ở `src/modules/users/user-card.ts`. Bàn giao Android: `docs/android-swipe-match.md`. Đã cài sẵn `socket.io`, `firebase-admin`, `express-rate-limit` cho giai đoạn 2 và 4.
- [ ] Kế hoạch phần còn lại (lập 11/11, file `C:\Users\makid\Desktop\CupidApp_KeHoach_ConLai.xlsx`): GĐ2 16–22/11 chat + Socket.IO + FCM; GĐ3 23–27/11 tìm kiếm, kết bạn, bài viết; GĐ4 28–29/11 hardening + seed demo; 30/11–05/12 báo cáo, slide, demo.

## Quy ước code

- ESM (`"type": "module"`), TypeScript `module: NodeNext`: import file nội bộ phải có đuôi `.js` (vd `import { env } from "./config/env.js"`).
- Prisma 7: generator `prisma-client` sinh code vào `src/generated/prisma` (không commit, tự sinh khi `npm install`). URL database nằm trong `prisma.config.ts`, kết nối qua adapter `@prisma/adapter-pg`. Import client từ `src/lib/prisma.ts`.
- Express 5: handler `async` ném lỗi thì tự chuyển tới error handler, không cần try/catch hay asyncHandler.
- Validate: trong controller gọi `schema.parse(req.body)` (Zod); lỗi `ZodError` được error handler đổi thành 400 `VALIDATION_ERROR`. Lỗi nghiệp vụ thì `throw new HttpError(status, code, message)`.
- Mọi lỗi trả về dạng `{ "error": { "code", "message", "details"? } }`.
- API nằm dưới `/api/v1`, mỗi module là một thư mục trong `src/modules/<tên>/` và gắn vào `src/routes.ts`. `/health` nằm ở gốc.
- Chạy local: `npm run db:up` (Postgres trong Docker) → `npm run dev` (cổng 3000). Đổi schema: `npm run db:migrate -- --name <tên>`.
- Schema Zod import `z` từ `src/lib/zod.ts` (đã bật `.openapi()` và thông báo tiếng Việt), không import thẳng từ `"zod"`.
- Route cần đăng nhập dùng middleware `requireAuth`; lấy id người dùng bằng `currentUserId(res)`.
- Token: access = JWT 15 phút (`jose`); refresh = chuỗi ngẫu nhiên, DB lưu sha256, xoay vòng mỗi lần `/auth/refresh`. Mật khẩu hash bằng `bcryptjs`.
