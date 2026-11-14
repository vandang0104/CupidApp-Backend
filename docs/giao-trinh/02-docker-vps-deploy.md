# Chương 2. Docker, VPS, Caddy, deploy

## Vì sao cần chương này

Backend được chấm 40% và **bắt buộc chạy trên IP thật**. Thầy sẽ hỏi "em deploy thế nào", "nếu server sập thì sao", "dữ liệu có bị mất không". Chương này giải thích từng lớp của việc chạy backend trên máy ảo Azure, và vì sao cùng một lệnh deploy có lúc mất 2 phút, có lúc 13 phút.

Các lệnh dựng từ đầu (cài Docker, tạo swap, deploy key) đã ghi từng bước ở [setup-va-van-hanh.md](../setup-va-van-hanh.md); Docker cho người mới ở [huong-dan-docker-va-postman.md](../huong-dan-docker-va-postman.md). Ở đây chỉ giảng **khái niệm và lý do**.

## 1. Container là gì, nói cho người chưa dùng Docker

Hãy tưởng tượng một **hộp cơm đóng gói sẵn**: bên trong có đúng phiên bản Node, đúng thư viện, đúng code đã biên dịch. Hộp đó chạy giống hệt nhau trên máy bạn, trên VPS, hay trên máy bạn Android. Đó là **container**. Công thức để đóng hộp là **image**, viết trong [Dockerfile](../../Dockerfile).

| Khái niệm | Hiểu đơn giản | Trong dự án |
|---|---|---|
| Image | Bản đóng gói, bất biến | `cupid-api` (build từ Dockerfile), `postgres:17-alpine`, `caddy:2` |
| Container | Image đang chạy | `cupid-api-1`, `cupid-db-1`, `cupid-caddy-1` |
| Volume | Ổ đĩa riêng, **sống lâu hơn container** | `cupid_db_data` (dữ liệu Postgres), `cupid_caddy_data` (chứng chỉ HTTPS) |
| Compose | Một file YAML mô tả nhiều container chạy chung, 1 lệnh bật hết | [docker-compose.prod.yml](../../docker-compose.prod.yml) |
| Network | Mạng riêng của các container trong cùng compose; gọi nhau bằng tên service | `api` gọi DB qua `postgresql://cupid:…@db:5432/cupid` |

Vì sao không cài Node và Postgres thẳng lên Ubuntu? Vì **mỗi lần deploy chỉ là build lại một image rồi thay container**: không có chuyện "trên máy em chạy được mà trên server không chạy", và xóa đi làm lại sạch sẽ trong một lệnh.

## 2. Ba container của nhóm

```
internet ──443──► caddy ──3000──► api ──5432──► db
                   │                │             │
          volume caddy_data   .env (secret)  volume db_data
```

| Service | Image | Giới hạn RAM | Vai trò | Khởi động lại |
|---|---|---|---|---|
| `caddy` | `caddy:2` | (không) | HTTPS, reverse proxy | `unless-stopped` |
| `api` | build từ Dockerfile | 300 MB | Express + Socket.IO. Lúc khởi động chạy `prisma migrate deploy` rồi mới `node dist/server.js` | `unless-stopped` |
| `db` | `postgres:17-alpine` | 256 MB | PostgreSQL, `shared_buffers=64MB`, `max_connections=30` cho máy 842 MB | `unless-stopped`, có healthcheck; `api` chờ `db` healthy mới chạy |

`restart: unless-stopped`: VM khởi động lại (vd sau auto-shutdown rồi bấm Start) thì Docker tự bật lại cả ba, không cần SSH vào.

**Caddyfile** chỉ có 3 dòng ([Caddyfile](../../Caddyfile)): tên miền và `reverse_proxy api:3000`. Caddy tự: xin chứng chỉ Let's Encrypt lần đầu, gia hạn trước khi hết hạn, chuyển HTTP → HTTPS, và chuyển tiếp WebSocket (nên Socket.IO qua `wss://` không cần cấu hình gì thêm; smoke test ngày 13/11 đã xác nhận).

## 3. `.env` và secret

File `~/cupid/.env` trên VPS (quyền 600, không có trong git) chứa mọi bí mật: mật khẩu DB, `JWT_SECRET`, Cloudinary, SMTP, khóa Firebase (base64). Service `api` nhận qua `env_file: .env`. [config/env.ts](../../src/config/env.ts) đọc và **kiểm tra bằng Zod** lúc khởi động: thiếu `JWT_SECRET` hay sai kiểu thì server dừng ngay với thông báo rõ, thay vì chạy rồi lỗi lúc có người đăng nhập.

Quy tắc: secret **không bao giờ** vào git, không in ra log, không dán vào chat. Thêm secret mới = `cp .env .env.bak` → sửa `.env` → `docker compose up -d` (chỉ `api` khởi động lại vì env đổi). Khóa Firebase được truyền qua **stdin của SSH** ngày 13/11 để không hiện trên màn hình.

## 4. Deploy: lệnh và điều gì xảy ra bên trong

```bash
ssh -i cupid-vps_key.pem azureuser@20.2.68.206
cd ~/cupid && git pull
nohup docker compose --progress=plain up -d --build > /tmp/deploy.log 2>&1 &
# ... chờ, xem tail -f /tmp/deploy.log
docker image prune -f
```

`nohup … &` để lệnh chạy tiếp dù SSH rớt (lúc build nặng SSH hay timeout). `--build` dựng lại image `api` theo Dockerfile; container cũ vẫn chạy cho tới khi image mới xong, rồi bị thay trong ~30–40 giây (Caddy trả 502 trong lúc đó).

### Vì sao có lúc 2 phút, có lúc 13 phút: cache theo tầng

Dockerfile là một chuỗi bước; Docker **cache** kết quả từng bước. Một bước chỉ chạy lại khi **đầu vào của nó đổi**, và khi một bước chạy lại thì **mọi bước sau nó** cũng chạy lại.

```
FROM node:24-alpine@sha256:…          ảnh gốc ghim digest → không bao giờ tự đổi
├─ deps:   COPY package.json package-lock.json → RUN npm ci        (nặng nhất: 5–8 phút trên VPS)
├─ build:  COPY prisma, src → npx prisma generate && tsc           (1,5–6 phút tùy load)
├─ runtime: npm prune --omit=dev (bỏ thư viện dev)
└─ final:  COPY dist + node_modules từ 2 tầng trên
```

| Bạn đổi gì | Tầng chạy lại | Thời gian đo được |
|---|---|---|
| Không đổi gì | Không | ~20 giây |
| Chỉ `src/` | build, runtime (nếu deps đổi), final | 140 giây (07/11), 288 giây (13/11, GĐ4) |
| Thêm migration | như trên + `migrate deploy` lúc khởi động | 524 giây (13/11, GĐ3, kèm `tsc` chạy song song với `npm prune`) |
| `package.json` **hoặc** `package-lock.json` | **tất cả**, kể cả `npm ci` | 753 giây (11/11), 784 giây (13/11, GĐ2) |

Bài học 13/11: chỉ **thêm script** vào `package.json` (không thêm thư viện) cũng làm `npm ci` chạy lại 13 phút, vì `COPY package.json` nằm trước `npm ci`. Vì vậy mọi thay đổi `package.json` nên gom vào một lần.

Lúc `npm ci` chạy, load VPS lên 8–10 (2 vCPU), API cũ vẫn trả lời nhưng chậm. Đừng deploy ngay trước giờ demo.

### Migration chạy lúc nào

`CMD` của image là `npx prisma migrate deploy && node dist/server.js`: mỗi lần container `api` khởi động, Prisma so bảng `_prisma_migrations` trong DB với thư mục `prisma/migrations/`, áp những file chưa áp, rồi mới chạy server. Ngày 13/11 log cho thấy đúng vậy: `Applying migration 20261113160000_search_unaccent`. Không cần SSH vào chạy tay.

## 5. Xem log và theo dõi

```bash
docker compose ps                         # 3 container Up? db (healthy)?
docker compose logs --since 10m api       # log API 10 phút gần nhất (morgan ghi từng request)
docker compose logs -f api                # theo dõi trực tiếp
docker stats --no-stream                  # RAM từng container (api ~60–90 MB, giới hạn 300)
free -m ; uptime                          # RAM máy, load average
curl https://cupid-nhom5.eastasia.cloudapp.azure.com/health   # {"status":"ok","db":"ok","uptime":…}
```

Log được **giới hạn** từ 13/11: mỗi container tối đa 3 file × 10 MB (`logging` trong compose). Không giới hạn thì log morgan tăng vô hạn và lấp ổ 29 GB.

Gợi ý không cần code: tạo monitor miễn phí ở UptimeRobot trỏ vào `/health`, 5 phút kiểm tra một lần, email khi sập (hoặc khi VM bị auto-shutdown).

## 6. Backup và khôi phục

**Sao lưu**: [scripts/backup-db.sh](../../scripts/backup-db.sh) chạy `pg_dump` **bên trong container db** (có sẵn đúng phiên bản), nén gzip vào `~/backups/cupid-YYYYMMDD-HHMM.sql.gz`, giữ 7 bản mới nhất. Cron lúc 12:30 mỗi ngày (giờ VM thường đang bật; đặt ban đêm sẽ không chạy vì auto-shutdown). Bản 13/11 nặng 24 KB cho 66 user.

```bash
crontab -l          # 30 12 * * * /home/azureuser/cupid/scripts/backup-db.sh >> /home/azureuser/backups/backup.log 2>&1
ls -la ~/backups
```

**Khôi phục** (đã thử ngày 13/11 vào DB tạm `cupid_restore_test`: 66 user, 23 bảng khớp bản gốc, rồi xóa DB tạm):

```bash
cd ~/cupid
f=~/backups/cupid-20261113-1546.sql.gz
# Thử trước vào DB tạm, không đụng DB thật:
docker compose exec -T db psql -U cupid -d postgres -c "CREATE DATABASE cupid_restore_test"
gunzip -c "$f" | docker compose exec -T db psql -U cupid -d cupid_restore_test -q -v ON_ERROR_STOP=1
docker compose exec -T db psql -U cupid -d cupid_restore_test -tAc "select count(*) from users"
docker compose exec -T db psql -U cupid -d postgres -c "DROP DATABASE cupid_restore_test"

# Khôi phục THẬT (ghi đè DB hiện tại; file dump có --clean nên tự xóa bảng cũ):
docker compose stop api
gunzip -c "$f" | docker compose exec -T db psql -U cupid -d cupid -q -v ON_ERROR_STOP=1
docker compose start api
```

Dừng `api` trước khi khôi phục thật để không có request ghi vào giữa chừng.

## 7. Những việc vận hành phải nhớ

- **VM tự tắt mỗi đêm** (Azure auto-shutdown) và không tự bật. Không gọi API được → vào Azure Portal bấm Start. **Tắt auto-shutdown từ 30/11 tới hết ngày bảo vệ.**
- `OTP_DEBUG=true` trên VPS trả mã OTP trong response để Android test. **Đổi `false` trước khi demo thật** rồi `docker compose up -d`.
- Không chạy `docker builder prune` (xóa cache build → lần deploy sau 13 phút). `docker image prune -f` thì an toàn.
- Giữ tên thư mục `~/cupid`: tên volume `cupid_db_data`, `cupid_caddy_data` lấy từ tên thư mục; đổi tên là "mất" dữ liệu (thực ra vẫn còn nhưng compose không thấy).

## Câu hỏi thầy có thể hỏi

**Server của em ở đâu, bao nhiêu RAM, chạy cái gì?**
Azure for Students, VM `Standard_B2ats_v2` ở East Asia: 2 vCPU, 842 MB RAM, thêm 2 GB swap, Ubuntu 24.04. Chạy Docker với 3 container: Caddy (HTTPS), API Node, PostgreSQL. API dùng ~60–90 MB.

**HTTPS lấy chứng chỉ ở đâu?**
Caddy tự xin từ Let's Encrypt cho tên miền `cupid-nhom5.eastasia.cloudapp.azure.com` (tên miền Azure cấp theo IP tĩnh) và tự gia hạn. Chứng chỉ lưu trong volume `cupid_caddy_data`.

**Deploy bản mới làm thế nào, mất bao lâu, có downtime không?**
SSH, `git pull`, `docker compose up -d --build`. 2–5 phút nếu chỉ đổi code, ~13 phút nếu đổi thư viện. Downtime 30–40 giây lúc thay container. Migration tự chạy khi container khởi động.

**Nếu DB hỏng thì sao?**
Có backup hằng ngày 12:30 bằng `pg_dump`, giữ 7 bản, đã thử khôi phục thành công vào DB tạm. Quy trình khôi phục ghi ở mục 6.

**Vì sao giới hạn RAM container?**
Máy chỉ 842 MB. `mem_limit` 300 MB cho API và 256 MB cho DB để một container bị rò rỉ không kéo sập cả máy; Postgres được chỉnh `shared_buffers=64MB`, `max_connections=30` cho vừa.

**Secret để đâu?**
File `.env` quyền 600 trên VPS, không có trong git. App đọc qua `env_file`, kiểm tra bằng Zod lúc khởi động. Khóa Firebase lưu dạng base64 một dòng.
