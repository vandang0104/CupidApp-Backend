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
| Thư mục deploy | `~/cupid` (chứa `docker-compose.yml` và `Caddyfile`) |

Đã cài trên server: swap 2 GB (`/swapfile`, có trong `/etc/fstab`), Docker 29.9.0 + Docker Compose v5.6.0, user `azureuser` thuộc nhóm `docker`.

**Trạng thái hiện tại của `~/cupid`:** chạy 2 container.
- `caddy` (`caddy:2`): nhận cổng 80/443, HTTPS cho tên miền trên, chuyển request tới `api:80`.
- `api` (`traefik/whoami`): **server giả để test hạ tầng**, cần thay bằng backend thật. Khi thay, nhớ sửa cổng trong `Caddyfile` cho khớp cổng backend lắng nghe.

Cả hai container có `restart: unless-stopped` nên tự chạy lại sau khi server khởi động.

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

## Việc T1 còn lại (tính đến 14/10/2026)

- [x] VPS + Docker + tên miền + HTTPS, đã test từ ngoài internet và sau khi khởi động lại
- [x] Thiết kế ERD (14/10): `prisma/schema.prisma` (đã `prisma validate` với Prisma 7.10) + `docs/ERD.md` (sơ đồ Mermaid, giải thích)
- [ ] API contract trên Swagger: chi tiết cho Auth và Profile, các module còn lại liệt kê endpoint
- [x] Dựng project Express + TypeScript + Prisma: chia thư mục theo module, cấu hình `.env`, xử lý lỗi chung, validate đầu vào (14/10)
- [ ] `docker-compose.yml` chạy local: API + PostgreSQL (đã có service `db`; còn thiếu `Dockerfile` + service `api`)
- [ ] Migration đầu tiên + seed vài user mẫu, endpoint `/health`, Swagger UI (đã có migration `init` và `/health`; còn seed + Swagger UI)
- [ ] README hướng dẫn 2 bạn Android chạy backend trên máy họ
- [ ] Thay container `whoami` trên VPS bằng backend thật

## Quy ước code

- ESM (`"type": "module"`), TypeScript `module: NodeNext`: import file nội bộ phải có đuôi `.js` (vd `import { env } from "./config/env.js"`).
- Prisma 7: generator `prisma-client` sinh code vào `src/generated/prisma` (không commit, tự sinh khi `npm install`). URL database nằm trong `prisma.config.ts`, kết nối qua adapter `@prisma/adapter-pg`. Import client từ `src/lib/prisma.ts`.
- Express 5: handler `async` ném lỗi thì tự chuyển tới error handler, không cần try/catch hay asyncHandler.
- Validate: trong controller gọi `schema.parse(req.body)` (Zod); lỗi `ZodError` được error handler đổi thành 400 `VALIDATION_ERROR`. Lỗi nghiệp vụ thì `throw new HttpError(status, code, message)`.
- Mọi lỗi trả về dạng `{ "error": { "code", "message", "details"? } }`.
- API nằm dưới `/api/v1`, mỗi module là một thư mục trong `src/modules/<tên>/` và gắn vào `src/routes.ts`. `/health` nằm ở gốc.
- Chạy local: `npm run db:up` (Postgres trong Docker) → `npm run dev` (cổng 3000). Đổi schema: `npm run db:migrate -- --name <tên>`.
