# CupidApp Backend

Backend cho **CupidApp**, app hẹn hò Android, đồ án môn học của nhóm 3 người.
File này là bối cảnh cho mọi session Claude mở trong thư mục này. Cập nhật nó khi có quyết định mới.

## Người dùng và cách làm việc

- Người dùng là thành viên **làm toàn bộ backend + deploy**. Hai bạn còn lại làm Android và Figma.
- Người dùng **mới với Docker, VPS và deploy**. Khi làm gì trên server hoặc thêm công nghệ mới, giải thích ngắn gọn nó để làm gì.
- Trả lời bằng **tiếng Việt**.
- Việc đã chốt thì không đề xuất lại (xem mục Quyết định đã chốt).

## Bối cảnh đồ án

- **Hạn nộp:** trước 21h ngày 14/12/2026 (thầy báo 01/12). Ngày bảo vệ hiểu là 15/12, người dùng chưa xác nhận.
- **Cách chấm:** backend 40% (gồm deploy, phải có IP thật/VPS), frontend 10%, Android 40–50% (có dùng Figma).
- **Web admin** (bắt buộc, thầy chốt 01/12): React + Vite ở thư mục `admin/`, chạy tại `https://cupid-nhom5.eastasia.cloudapp.azure.com/admin` (xem mục Web admin).
- **Repo Android:** `C:\Users\makid\AndroidStudioProjects\CupidApp` (Java + XML Views + ViewBinding, minSdk 26 (nâng từ 24 ngày 11/12 cho SDK ZEGOCLOUD), package `com.example.cupid`).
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

`~/cupid/.env` trên server (không có trong git, quyền 600, bản sao lưu `.env.bak`) chứa: `COMPOSE_FILE=docker-compose.prod.yml`, `POSTGRES_PASSWORD` (sinh trên VPS), `JWT_SECRET` (sinh trên VPS, khác máy dev), `OTP_DEBUG`, `CLOUDINARY_URL`, `SMTP_HOST/PORT/USER/PASS`, `MAIL_FROM` (chép từ `.env` máy dev qua SSH ngày 30/10), `FIREBASE_SERVICE_ACCOUNT` (base64 file service account, thêm 13/11 qua stdin SSH), `ZEGO_APP_ID` + `ZEGO_SERVER_SECRET` (video call, thêm 11/12, sao lưu `.env.bak-truoc-zego`; **không** đặt `ZEGO_APP_SIGN` vì chỉ dùng token). Service `api` nhận các biến này qua `env_file: .env`. Secret mới thêm vào đây rồi `docker compose up -d`. Server đọc repo bằng deploy key read-only `~/.ssh/cupid_deploy`. Bản `whoami` cũ để ở `~/cupid-whoami-old` (xóa được).

**Deploy bản mới:** `ssh ...` → `cd ~/cupid && git pull && docker compose up -d --build` (chỉ khi `package-lock.json` đổi mới phải cài lại thư viện: đo 11/11 mất 753 giây, `npm ci` 5,5 phút, load VPS lên ~14 và SSH có lúc timeout; build lại không đổi gì ~20 giây; sửa code ~140 giây (đo 07/11, biên dịch 104 giây); thêm migration: 524 giây đo 13/11 (GĐ3); sửa code nhiều file: 288 giây (13/11, GĐ4). **Đổi `package.json` dù chỉ thêm script cũng làm `npm ci` chạy lại** (13/11: 784 giây), vì `COPY package.json` nằm trước `npm ci` trong Dockerfile. Lúc build nặng API cũ vẫn chạy nhưng rất chậm, `/health` có lúc 14 giây; lúc thay container API ngừng khoảng 30–40 giây (Caddy trả 502). Nên chạy bằng `nohup` trên server để mất SSH không ảnh hưởng) → `docker image prune -f` để dọn image cũ (không làm mất cache build; đừng chạy `docker builder prune` vì lệnh đó xóa cache).

**Lưu ý vận hành:**
- VM bật **auto-shutdown mỗi đêm** để tiết kiệm credit và **không tự bật lại**. Nếu không SSH hay gọi API được, khả năng cao là máy đang tắt: nhờ người dùng vào Azure Portal bấm Start. Phải tắt auto-shutdown trong tuần báo cáo.
- RAM chỉ ~842 MB. Build image nặng trên server có thể chậm; cân nhắc giới hạn bộ nhớ cho PostgreSQL và tránh chạy nhiều thứ cùng lúc.
- Không đưa file `.pem`, `.env` hay bất kỳ secret nào vào git.
- **Backup DB** (13/11): `~/cupid/scripts/backup-db.sh` chạy cron 12:30 hằng ngày (giờ VM thường bật), giữ 7 bản ở `~/backups`; đã thử khôi phục vào DB tạm thành công. Log container giới hạn 3 × 10 MB.
- **Sau mỗi lần deploy:** `BASE_URL=https://cupid-nhom5.eastasia.cloudapp.azure.com npx tsx tests/smoke-remote.ts` từ máy dev (16 bước nếu đặt thêm `ADMIN_EMAIL`/`ADMIN_PASSWORD`; tạo 3 tài khoản tạm `smoke-*@test.cupid.dev` rồi xóa bằng psql, so số user trước/sau).
- **Deploy 11/12 (video call, code không đổi thư viện, không migration):** 819 giây. Các đợt sau cùng ngày (chỉ sửa code, VPS tải ~9–12): push cuộc gọi data-only 624 giây, "Ai đã thích bạn" 1.033 giây, tìm kiếm `@` 1.068 giây.
- **Deploy 02/12 đo được:** đợt backend admin (code + migration) 1.239 giây vì VPS tải ~12; đợt web admin lần đầu (cài thư viện `admin/` + build) 712 giây. Lúc build, API cũ trả lời rất chậm (login có lúc > 30 giây vì bcrypt, request có thể timeout): báo nhóm trước khi deploy.

## Quyết định đã chốt

- Deploy lên VPS ngay từ T1, dùng Azure for Students.
- Giữ Docker cho backend.
- **Chưa làm CI/CD.** Deploy tay: SSH vào, `git pull`, `docker compose up -d --build`. CI/CD có thể thêm sau.
- Dùng Caddy thay cho Nginx + certbot.
- Backend nằm ở repo riêng (thư mục này), tách khỏi repo Android.
- Luật chat: match **hoặc** bạn bè (xem mục Phạm vi chức năng).
- **Chốt 13/11/2026 (4 câu hỏi mở):** (1) ảnh hồ sơ demo phương án B: ảnh chân dung 256 px từ xsgames.co (nguồn Unsplash) tải lên Cloudinary `cupid/demo/uit-NN-P`, public_id cố định; (2) ứng viên không có vị trí **bị ẩn** khi người xem có vị trí; (3) tuổi tối đa mặc định `min(60, tuổi + 5)`; (4) bảng tin = bài của mình + bạn bè + người đang match (`chatPartnerIds`).
- Gửi tin qua REST, nhận qua socket; tin nhắn chỉ push, không lưu `notifications`.
- Tìm kiếm không dấu bằng extension `unaccent` (migration `search_unaccent`).
- **Chốt 01/12/2026:** bỏ **super like** và **CI/CD**.
- **Web admin (chốt 02/12/2026):** 5 màn (Đăng nhập, Tổng quan, Người dùng, Bài viết, Match), không sửa hồ sơ, không phân quyền nhiều cấp, không báo cáo vi phạm. API dưới `/api/v1/admin`, `requireAdmin` đọc `role` từ DB mỗi request.
- **Khóa tài khoản: 403 `ACCOUNT_LOCKED`** (message "Tài khoản đã bị khóa", `details.reason` nếu có). Hợp đồng đã giao Android, **không đổi**. Trả ở `authenticate()` (REST + socket `connect_error`), `/auth/login` (sau khi mật khẩu đúng), `/auth/refresh` (trước khi xét token). Khóa thì thu hồi refresh token, xóa FCM token, ngắt socket. Người bị khóa "như bị chặn với tất cả": xét ở `isBlockedEither`, `chatPartnerIds`, `loadCards` (luôn lọc, admin dùng hàm riêng) và 2 câu SQL tay (Khám phá, tìm kiếm). Không khóa được admin (400 `CANNOT_LOCK_ADMIN`).
- **Thầy trả lời (01/12/2026):** chức năng app hiện có **đã đủ**, không thêm ghi âm, gửi file. **Bắt buộc có web admin** (có chức năng thật, chạy được khi thầy làm theo video). App Android dọn các nút bấm không chạy. Chấm dựa trên buổi thuyết trình và video; video backend phải chạy mọi API ở cả case thành công lẫn lỗi.
- **Video call (chốt 11/12/2026, thay ý "không thêm video call" ngày 01/12):** người dùng quyết định làm thêm cho đúng đặc tả. Hình/tiếng bằng **ZEGOCLOUD UIKit Prebuilt Call** (Android 3.9.11, vào phòng bằng token qua `newInstanceWithToken`); báo cuộc gọi bằng REST + Socket.IO của backend, **không** dùng ZIM / Call Invitation. Backend sinh **Token04** (`src/lib/zego-token.ts`, AES-GCM, chỉ `node:crypto`) từ `ZEGO_SERVER_SECRET`; **chỉ dùng token, không trả AppSign**. Phòng ZEGO `call_<callId>`, userID ZEGO = id người dùng. Luật được gọi = luật chat. Trạng thái cuộc gọi giữ trong bộ nhớ (1 tiến trình, không migration, không lịch sử). **Mất kết nối xét theo thiết bị (chốt 14/12/2026, giống Messenger):** vào phòng thì app gửi socket `call:join { callId }`, server nhớ socket đó (`roomSockets`); socket đó ngắt quá 15 giây thì kết thúc `DISCONNECTED` dù người đó còn máy khác mở app; chỉ `call:join` từ socket mới mới dừng đếm giờ. Chưa có `call:join` (đang đổ chuông, APK cũ) thì xét theo tài khoản như trước. Còn hạn chế: nghe trên 1 máy thì máy kia của người nhận vẫn đổ chuông đến hết 30 giây.
- **Push cuộc gọi là data-only (chốt 11/12/2026):** `INCOMING_CALL`, `MISSED_CALL`, `CALL_CANCELLED` gửi bằng tùy chọn `dataOnly` của `sendPush()` (title/body nằm trong `data`, kèm `expiresAt`), để app bị tắt vẫn được đánh thức, tự hiện màn cuộc gọi (full-screen intent) và tự ngừng chuông sau 30 giây / khi bên gọi hủy. Push khác vẫn là notification thường.
- **"Ai đã thích bạn" (chốt 11/12/2026):** `GET /likes/received` trả `{ items: [{ likedAt, user }], hasMore, total }` = người đã LIKE mình mà mình chưa vuốt lại. Thích lại / Bỏ qua dùng lại `POST /swipes`. Push `NEW_LIKE` khi có người thích mình (không gửi nếu mình đã PASS người đó).
- **Tìm kiếm `@` (chốt 11/12/2026):** `GET /users/search` bỏ dấu `@` ở đầu từ khóa (`@cupid_83920417` = `cupid_83920417`); chỉ có `@` thì 400 "Nhập từ khóa". App hiện `@tên tài khoản` và UID kèm nút sao chép ở hồ sơ của tôi, ô tìm ghi "Tên hoặc @tên tài khoản".
- **Hủy match xong được gặp lại (chốt 11/12/2026, người dùng bỏ luật "hủy thì không gặp lại"):** `DELETE /matches/:id` trong 1 transaction có `lockPair` đặt `unmatchedAt`/`unmatchedById` **và xóa 2 lượt vuốt** của cặp, nên hai người lại hiện ở Khám phá của nhau, mất khỏi lịch sử vuốt. Thích nhau lại thì **hồi sinh dòng match cũ** (giữ `matchId`, `createdAt` = lúc match lại; hội thoại gắn theo cặp nên vẫn là hội thoại cũ, tin cũ còn). **Admin hủy match** vẫn giữ lượt vuốt: không gặp lại.
- **Bỏ chặn xong là người lạ hoàn toàn (chốt 11/12/2026):** `POST /blocks` trong 1 transaction có `lockPair`: ghi chặn, hủy match, xóa bạn bè (kể cả lời mời), **xóa 2 lượt vuốt**; `swipe()` kiểm tra chặn lại sau khi có khóa. Bỏ chặn chỉ xóa dòng chặn, **không** khôi phục bạn bè / match; hai người gặp lại ở Khám phá, `mySwipe` null, nút Ghép đôi trên hồ sơ dùng được; thích nhau lại thì hồi sinh match cũ. App **ẩn hội thoại `canChat=false`** khỏi mục Trò chuyện và badge (hủy match, xóa bạn, bỏ chặn), hiện lại khi chat được. Dữ liệu cũ trên VPS đã dọn sau deploy `6436cf1`.
- **Nút "Ghép đôi" trên hồ sơ người khác (chốt 11/12/2026):** nằm trên nút Chặn, gọi `POST /swipes` LIKE; ẩn khi đang match (`matchId`) hoặc đã PASS, "Đã gửi ghép đôi" khi `mySwipe` = LIKE. Ghép đôi và kết bạn là 2 quan hệ riêng. Badge tab Bạn bè = lời mời + tin chưa đọc của bạn bè; tab Ghép đôi có badge riêng.

## Phạm vi chức năng

| Mức | Module | Nội dung |
|---|---|---|
| P0 | Authentication | Đăng ký, đăng nhập, quên mật khẩu (OTP email), đổi mật khẩu |
| P0 | Profile | Sửa thông tin, thêm/xóa ảnh, bộ lọc tuổi / giới tính / khoảng cách tối đa, cập nhật vị trí |
| P0 | Swipe & Matching | Gợi ý đối tượng (lọc + khoảng cách + loại người đã swipe), like / bỏ qua, match khi 2 người cùng like, điểm tương hợp, ranking (lịch sử swipe = bảng `swipes`, Khám phá loại người đã vuốt; API xem lịch sử đã bỏ 12/12 vì app không dùng) |
| P0 | Chat | Realtime, text / ảnh / emoji, seen, typing, sắp xếp theo tin mới nhất |
| P0 | Danh sách match | Xem danh sách, unmatch (xong được gặp lại ở Khám phá), block, "Ai đã thích bạn" |
| P0 | Notifications | Push khi có match mới, tin nhắn mới |
| P1 | Tìm kiếm | Theo UID hoặc tên tài khoản (gõ được `@tên_tài_khoản`) |
| P1 | Kết bạn | Gửi / nhận lời mời, xóa bạn |
| P1 | Bài viết | Đăng bài, bình luận, thả cảm xúc |
| P1 | Video call | Gọi video / thoại (ZEGOCLOUD), đổ chuông, nghe, từ chối, hủy, cúp, nhỡ (thêm 11/12/2026) |
| P2 | Khác | Ghi âm, gửi file, sticker, super like |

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
- **Chiều cao (chốt 07/11/2026):** `heightCm` và bộ lọc chiều cao chỉ nhận 140–200 cm, khớp wheel màn 4.5 (mặc định 170) và thanh lọc 5.1. Không bắt buộc. Có lọc chiều cao thì người chưa nhập **không hiện**; không lọc thì vẫn hiện. Android gửi `null` khi để cả khoảng 140–200 (phía Android đã làm xong, file bàn giao cũ đã xóa 11/12). Figma 10.1 chưa có ô chiều cao dù màn 4.5 ghi "thay đổi sau trong Chỉnh sửa hồ sơ".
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

## Tiến độ (cập nhật 11/12/2026)

- [x] VPS + Docker + tên miền + HTTPS; backend thật thay `whoami` (14/10)
- [x] ERD + dựng project Express/TS/Prisma (14/10)
- [x] **Đợt chấm đầu (30/10, đã deploy VPS, đã seed 24 người mẫu):** Auth đầy đủ, Hồ sơ (gồm ảnh, sở thích, vị trí), danh mục thành phố/sở thích, bộ lọc + Khám phá. 20 endpoint, đã test trọn luồng bằng script.
- [x] Swagger UI tại `/docs` (JSON: `/docs/openapi.json`), sinh từ schema Zod qua `@asteasolutions/zod-to-openapi`. Endpoint mới phải `registry.registerPath(...)` ngay cạnh route.
- [x] Seed: thành phố + sở thích có sẵn nằm trong migration `reference_data` (tự có ở mọi môi trường); 24 người mẫu bằng `src/scripts/seed-demo.ts` (email `demoXX@cupid.dev`, mật khẩu `Cupid123`).
- [x] Cloudinary (cloud `hle4nucd`) và Gmail SMTP (`24521974@gm.uit.edu.vn`, App Password) đã cấu hình ở `.env` local và VPS, đã test thật. **`OTP_DEBUG=false` trên VPS từ 09/12/2026** (người dùng duyệt, để quay video bằng OTP email thật; bản sao `.env.bak-truoc-tat-otp-debug`).
- [x] Dockerfile dùng được cache (06/11): ghim digest ảnh gốc, thư viện chỉ cài 1 lần ở giai đoạn `deps`. Chỉ khi `package-lock.json` đổi mới cài lại. Đã deploy VPS 06/11 (commit `616a0e0`): 172 giây vì `npm ci` lấy được cache cũ, trước đó ~27 phút; image 762 MB. Lần sửa code 07/11 (commit `9d9dc2e`) mất 140 giây.
- [x] README.md cho nhóm (13/11). Service `api` trong `docker-compose.yml` local vẫn chưa có (chạy `npm run dev` ngoài Docker).
- [x] **Giai đoạn 1 (11/11):** `POST /swipes`, `GET /swipes/history`, `GET/DELETE /matches`, `POST/DELETE/GET /blocks`, `GET /users/:id`. Luật quan hệ dùng chung ở `src/lib/relationship.ts` (`orderPair`, `isBlockedEither`, `canChat`); thẻ người dùng chung `loadCards` ở `src/modules/users/user-card.ts`. Bàn giao Android: `docs/android-swipe-match.md`. Đã cài sẵn `socket.io`, `firebase-admin`, `express-rate-limit` cho giai đoạn 2 và 4.
- [x] **Giai đoạn 2 (13/11, deploy VPS, smoke 13/13):** Socket.IO (`src/realtime/socket.ts`: auth qua `authenticate()`, room `user:<id>`, presence, typing), chat REST (`src/modules/chat/`: hội thoại, tin TEXT/IMAGE, seen, ảnh chat, con trỏ `before`), push FCM (`src/lib/push.ts`, dryRun, xóa token hỏng), `POST/DELETE /me/devices`, `GET /notifications`, `POST /notifications/read`. Bàn giao: `docs/android-chat-push.md`.
- [x] **Giai đoạn 3 (13/11, deploy VPS):** `GET /users/search` (UID / tên không dấu), kết bạn (`src/modules/friends/`, lời mời 2 chiều có advisory lock), bài viết (`src/modules/posts/`: feed, bình luận, cảm xúc, thông báo). `GET /users/:id` thêm `friendStatus`. Bàn giao: `docs/android-social.md`.
- [x] **Giai đoạn 4 (13/11, deploy VPS):** rate limit (`src/middlewares/rate-limit.ts`, `RATE_LIMIT_ENABLED`), giới hạn log Docker, backup cron + thử khôi phục, seed quan hệ demo `src/scripts/seed-uit-social.ts` (test ở máy dev, **chưa chạy VPS**), Postman 63 request, README, giáo trình `docs/giao-trinh/` 12 chương.
- [x] **Bộ test e2e** `npm run test:e2e` (node:test + tsx, 10 file, 51 test, ~45 giây): cần `TEST_DATABASE_URL` (DB riêng, tên có chữ test). Docker Desktop tắt thì dùng `embedded-postgres` cài trong scratchpad (xem `docs/giao-trinh/10-test.md`). Test luôn tắt SMTP, bật `PUSH_DRY_RUN`, tắt rate limit (file rate-limit.test.ts tự bật).
- [ ] **Còn lại (cập nhật 11/12):** tắt auto-shutdown Azure trong tuần báo cáo (người dùng tự làm trên Azure Portal). Đã xong: seed demo UIT trên VPS, `OTP_DEBUG=false`, xóa `docs/android-man-4.5-chieu-cao.md`. Bỏ: UptimeRobot.
- Kế hoạch gốc: `C:\Users\makid\Desktop\CupidApp_KeHoach_ConLai.xlsx` (sheet Task đã cập nhật trạng thái 13/11).
- [x] **Web admin (02/12):** API `src/modules/admin/` (`/admin/me`, `/admin/stats`, `/admin/users` + `lock`/`unlock`, `/admin/posts` + bình luận + xóa, `/admin/comments/:id`, `/admin/matches` + hủy), migration `user_lock`, script `src/scripts/create-admin.ts`, web `admin/` (React + Vite + wouter, biểu đồ SVG tự vẽ), Express phục vụ `admin/dist` tại `/admin` (SPA fallback), Dockerfile có stage `admin-deps`/`admin-build` cache riêng theo `admin/package-lock.json`. Test: `tests/admin.test.ts` (9 test), tổng 60 test e2e đạt; smoke VPS 16/16; Playwright 11 bước (đăng nhập, 5 màn, khóa / mở khóa) đạt cả máy dev lẫn VPS, chạy trong scratchpad (không có trong repo). Android đã thử thật trên máy ảo: khóa → về Login có dialog lý do, mở khóa → đăng nhập lại, khóa không lý do khi app tắt, 0 lần refresh lặp.
- [x] **Tài khoản admin trên VPS:** `admin@cupid.dev`, mật khẩu ngẫu nhiên lưu ở `C:\Users\makid\Desktop\CupidApp_Others\admin\tai-khoan-admin.txt` (không lên git). Tạo / đặt lại: `docker compose exec -T api node dist/scripts/create-admin.js <email> --password-stdin < file`.
- [x] **Video call (11/12, deploy VPS, `main` = `8921ae7`):** module `src/modules/calls/` (6 API `/calls`: tạo, `accept`, `reject`, `cancel`, `end`, `current`), socket `call:incoming/accepted/rejected/cancelled/ended/missed`, push `INCOMING_CALL` (kênh `cupid_call`, TTL 30 giây) và `MISSED_CALL`; đổ chuông 30 giây thành nhỡ (`CALL_RING_TIMEOUT_MS`), mất socket 15 giây thì kết thúc (`CALL_RECONNECT_GRACE_MS`, móc `onPresenceChange` trong `socket.ts`); chặn / admin khóa thì kết thúc ngay. Thiếu cấu hình → 503 `CALL_NOT_CONFIGURED`. Test: `tests/calls.test.ts`, `calls-not-configured.test.ts`, `zego-token.test.ts`, tổng e2e 78/78; smoke remote có bước cuộc gọi (503 thì SKIP), Postman thư mục "Cuộc gọi" (17 request). Bàn giao: `docs/android-video-call.md`. Sau deploy đã kiểm `/health`, Swagger 6 route, 401 khi không token; **chưa chạy smoke trên VPS** (`OTP_DEBUG=false`). Android đã gọi thật J6 ↔ máy ảo qua VPS: mọi luồng đạt (máy ảo chỉ có hình 1 chiều do giới hạn camera giả lập).
- [x] **Push cuộc gọi data-only (11/12, deploy VPS `a88bdd2`):** thêm `CALL_CANCELLED`; Android full-screen intent, chuông `FLAG_INSISTENT` + `setTimeoutAfter`, wake lock. Thử trên J6 lúc app tắt: hiện màn khóa, 30 giây tự tắt, bên gọi hủy thì tắt, app đang mở vẫn đúng.
- [x] **"Ai đã thích bạn" (11/12, deploy VPS `b447959`):** `receivedLikes` trong module swipe (`swipe.service.ts`, `likesRouter` ở `swipe.routes.ts`), push `NEW_LIKE`; Android có mục Đã thích bạn ở tab Ghép đôi (merge `a7d2c7a`).
- [x] **Tìm kiếm `@` + UID ở hồ sơ (11/12, backend `79af958`, Android merge `5887fc6`):** thử J6 tìm được bằng `@demo_uit_19` và UID đầy đủ.
- [x] **Hủy match gặp lại (11/12, backend `933d81c`):** `lockPair` trong `relationship.ts`, `unmatch()` + `swipe()` (hồi sinh match); test e2e tổng 87/87. Cập nhật `docs/android-swipe-match.md`, ERD, giáo trình 03 + 06, Postman. Hợp đồng API không đổi.
- [x] **Chặn xóa lượt vuốt (11/12, backend `6436cf1`):** bỏ chặn là người lạ hoàn toàn; e2e 87/87. Android (`50b1b99`, `204b24d`): badge tách tab, ẩn hội thoại `canChat=false`, sửa màn chờ đứng khi mở app lúc khóa màn hình, avatar trong phòng gọi ZEGO (`avatarViewProvider`), nút Ghép đôi trên hồ sơ, đã thử J6. Đã xóa 3 tài khoản test `android-e1if1r-*@test.cupid.dev` (14/11) trên VPS.
- [x] **Sửa lỗi còn sót (12/12, backend `bef9dbc` đã deploy VPS 788 giây, Android `be0a678`):** app tải thêm bằng offset bị lệch khi danh sách đổi giữa 2 lần tải (Khám phá sót đúng số người vừa vuốt, thử server thật 35 người chỉ hiện 23; Thông báo lặp; Bình luận sót) → `OffsetPaging` (Khám phá: offset = số thẻ chưa vuốt; cả 3 màn lấy chồng 3 mục + bỏ trùng id). Backend: `mediaUrl` tin ảnh chỉ nhận `https://res.cloudinary.com/`; tắt server chờ request dở xong (tối đa 8 giây); `loadCards` bỏ `includeLocked`. e2e 87/87, unit test Android 103/103. APK + thư mục nộp đã cập nhật.
- [x] **Tab Ghép đôi không lẫn bạn bè + dọn code (12/12 tối, deploy VPS `86ad4ef` 708 giây, `2e7b595` 737 giây, `a3576f8` 765 giây; Android `e7234dc`):** `GET /conversations` thêm `isMatched` (đang match và chat được); app chỉ liệt kê và đếm badge tab Ghép đôi cho hội thoại `isMatched`, bạn bè (kể cả vừa gửi Ghép đôi) chỉ ở tab Bạn bè. Dọn: bỏ `loadCardList`, `GET /users/:id/posts` và `GET /swipes/history` (không client nào gọi; đặc tả chỉ yêu cầu *lưu* lịch sử swipe để Khám phá không hiện lại người đã vuốt, việc này bảng `swipes` vẫn làm, nên bảng đặc tả không phải sửa). e2e 87/87, unit test Android 105/105, APK đã cài J6. Kiểm VPS bằng demo.uit01: bạn bè `isMatched=false`, match `true`; `/swipes/history` 404; Swagger 65 path.
- [x] **Dọn code chỉ test dùng (13/12, deploy VPS `036877b` 762 giây):** bỏ `onPush` và `verifyPushCredential` khỏi `push.ts`, dời `decodeToken04` sang `tests/zego-decode.ts`; test nội dung push gọi thẳng `buildPushMessage` (bỏ test bắt push trong calls/likes). `src/` không còn export nào chỉ test dùng. e2e 86/86.
- [x] **Cuộc gọi theo thiết bị (14/12, backend `cc8b54a` deploy VPS 1.042 giây, Android `6f8b557`):** `socket.ts` thêm `onSocketConnection` + `isSocketConnected`; `calls.service.ts` thêm `roomSockets`, `startGrace`/`cancelGrace`, nghe `call:join`; Android `RealtimeClient.joinCall` (gửi lại mỗi lần nối lại) gọi trong `CallActivity.enterRoom`. e2e 90/90 (4 test mới), unit test Android 105/105, APK release đã chép vào `CupidApp_Others\apk` và thư mục nộp. Lần build đầu lỗi BuildKit `forwarding Ping: no such job` (chưa build gì), chạy lại bằng `setsid nohup` thì được. Kiểm VPS: `/health` 200, Swagger 65 path (6 route `/calls`), `/calls/current` không token 401. **Chưa thử trên máy thật.**
- [x] **Khám phá kéo thẻ như Tinder (14/12, chỉ Android, merge `69bc674`):** kéo phải = thích, trái = bỏ qua, thẻ nghiêng theo tay, nhãn THÍCH / BỎ QUA hiện dần, kéo quá 30% chiều rộng hoặc hất nhanh (≥ 1000 dp/giây) thì bay đi bằng `dismissCard` có sẵn, chưa đủ thì bật về; chạm không kéo vẫn mở hồ sơ; giữ 2 nút. Logic ở `ui/home/CardSwipe.java` (+ `CardSwipeTest`, unit test 112/112). Backend không đổi. Đã thử kéo ngắn trên J6, APK release + thư mục nộp đã cập nhật.
- Thư mục nộp bài: `D:\Nhom05-ThaiHuyTan\` (`2_Source_code\Back-end` / `Front-end` dựng bằng `git archive main`, `4_Others` = bản sao `C:\Users\makid\Desktop\CupidApp_Others` trừ `github-links.txt` và `admin/tai-khoan-admin.txt` người dùng tự sửa). Cập nhật lại sau mỗi lần đổi code.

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
- Luật cặp đôi dùng chung ở `src/lib/relationship.ts` (`orderPair`, `lockPair`, `isBlockedEither`, `canChat`, `chatPartnerIds`); thẻ người `loadCards` ở `src/modules/users/user-card.ts`. Phát socket qua `emitToUser()` của `src/realtime/socket.ts`; push qua `sendPush()` / `notify()` (không await, không ném lỗi).
- Danh sách: `{ items, hasMore }` với `limit`/`offset` (lấy `limit + 1`); tin nhắn và feed dùng con trỏ `before` + `nextCursor` (so `createdAt` rồi `id`).
- Commit: message tiếng Việt, mỗi commit một việc và tự `tsc` được; `git add` từng file; không ghi công Claude. Kiểm tra `tsc` của từng commit bằng worktree tạm nếu tách commit sau khi code.
