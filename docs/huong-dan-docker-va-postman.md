# Hướng dẫn Docker, log và Postman cho backend CupidApp

Tài liệu này dành cho việc **phát triển và test hằng ngày**: chạy backend ở máy mình, xem log, thao tác trên VPS, và gọi API bằng Postman (đăng ký, đăng nhập, gọi Khám phá).
Cách dựng server từ đầu nằm ở [setup-va-van-hanh.md](setup-va-van-hanh.md).

Đi kèm tài liệu là bộ Postman ở thư mục [postman/](postman/). Import vào là dùng được, token tự được lưu sau mỗi lần đăng nhập.

---

## 1. Bức tranh: máy dev và VPS khác nhau thế nào

```
MÁY DEV (máy bạn)                              VPS (Azure)
┌───────────────────────────────┐             ┌──────────────────────────────────────┐
│ Terminal: npm run dev         │             │ Docker Compose (docker-compose.prod) │
│   → API chạy ở localhost:3000 │             │   caddy  : cổng 80/443, HTTPS        │
│   → log in thẳng ra terminal  │             │   api    : backend (build từ code)   │
│                               │             │   db     : PostgreSQL                │
│ Docker: chỉ có container db   │             │ log: docker compose logs ...         │
│   → PostgreSQL ở localhost:5432│            └──────────────────────────────────────┘
└───────────────────────────────┘                 ▲
        ▲                                         │ https://cupid-nhom5.eastasia.cloudapp.azure.com
        │ http://localhost:3000                   │
     Postman ────────────────────────────────── Postman / app Android
```

- **Máy dev:** chỉ có database chạy trong Docker. API chạy bằng `npm run dev`, nên sửa code là server tự khởi động lại, không phải build image. Đây là cách nhanh nhất để phát triển.
- **VPS:** cả 3 thành phần đều chạy trong Docker. Muốn chạy code mới thì phải build lại image (`docker compose up -d --build`).

---

## 2. Docker trong 5 phút

| Khái niệm | Hiểu đơn giản | Ví dụ trong dự án |
|---|---|---|
| **Image** | Bản đóng gói sẵn của một chương trình, giống file cài đặt | `postgres:17-alpine`, `caddy:2`, image `api` build từ `Dockerfile` |
| **Container** | Một image đang **chạy**. Một image có thể chạy thành nhiều container | `cupid-api-1`, `cupid-db-1` |
| **Volume** | Ổ đĩa riêng của Docker, **không mất khi xóa container** | `db-data` chứa dữ liệu PostgreSQL |
| **Docker Compose** | File YAML mô tả **nhiều container chạy cùng nhau**, khởi động bằng 1 lệnh | `docker-compose.yml` (máy dev), `docker-compose.prod.yml` (VPS) |
| **Service** | Tên một container trong file compose. Các lệnh `docker compose` gọi theo tên này | `db`, `api`, `caddy` |

Quy tắc dễ nhớ: **lệnh `docker compose ...` phải chạy trong thư mục có file compose** (`d:\cupid-backend` ở máy dev, `~/cupid` trên VPS), và gọi container bằng **tên service**, ví dụ `docker compose logs api`, không phải `cupid-api-1`.

---

## 3. Máy dev: các lệnh hằng ngày

> Trước tiên phải **mở Docker Desktop** và đợi nó báo "Engine running". Docker Desktop chưa chạy thì mọi lệnh `docker` đều báo lỗi kiểu `failed to connect to the docker API`.

### 3.1. Bắt đầu làm việc

```powershell
cd d:\cupid-backend
npm run db:up          # = docker compose up -d db : bật PostgreSQL, -d = chạy nền
docker compose ps      # kiểm tra: cột STATUS phải là "Up ... (healthy)"
npm run dev            # bật API ở http://localhost:3000, sửa code là tự chạy lại
```

Kiểm tra nhanh API đã sống chưa, bằng trình duyệt hoặc Postman:

```
http://localhost:3000/health  →  {"status":"ok","db":"ok","uptime":12}
http://localhost:3000/docs    →  Swagger
```

### 3.2. Database

```powershell
npm run db:studio                        # mở Prisma Studio ở http://localhost:5555: xem/sửa bảng bằng giao diện web
docker compose exec db psql -U cupid -d cupid   # vào thẳng PostgreSQL bằng dòng lệnh
npm run db:migrate -- --name ten_thay_doi       # sau khi sửa prisma/schema.prisma: tạo migration + áp vào DB
npx tsx src/scripts/seed-demo.ts         # tạo 24 người mẫu demoXX@cupid.dev / Cupid123 (chạy lại không bị trùng)
```

> `npm run db:seed` hiện **không dùng được**, vì Prisma chưa được cấu hình lệnh seed. Hãy dùng lệnh `npx tsx` ở trên.

Trong `psql`:

```sql
\dt                                              -- liệt kê các bảng
SELECT email, username FROM users LIMIT 5;       -- xem 5 người dùng
SELECT email, purpose, expires_at FROM email_otps ORDER BY created_at DESC LIMIT 3;  -- OTP mới nhất
\q                                               -- thoát
```

### 3.3. Kết thúc, dọn dẹp

```powershell
# Ctrl + C trong terminal đang chạy npm run dev  → tắt API
docker compose stop        # tắt container db, dữ liệu vẫn còn
docker compose down        # tắt và xóa container db, dữ liệu VẪN CÒN (nằm trong volume)
docker compose down -v     # ⚠ xóa luôn volume = MẤT HẾT DỮ LIỆU local. Chỉ dùng khi muốn làm lại DB từ đầu
```

Sau `down -v`, muốn có lại DB thì: `npm run db:up` → `npx prisma migrate deploy` → `npx tsx src/scripts/seed-demo.ts`.

### 3.4. Lệnh Docker tổng quát (dùng được ở mọi nơi)

```powershell
docker ps                  # các container đang chạy
docker ps -a               # kể cả container đã dừng
docker images              # các image đang có
docker stats --no-stream   # mỗi container đang dùng bao nhiêu CPU, RAM (rất hữu ích trên VPS)
docker system df           # Docker đang chiếm bao nhiêu ổ đĩa
```

---

## 4. Log: xem ở đâu, đọc thế nào, in thêm ra sao

Thầy hỏi "in log" thì có 2 ý: **xem log** của server đang chạy, và **tự in thêm log** trong code để tìm lỗi.

### 4.1. Server tự in những gì

| Loại log | Ở đâu trong code | Ví dụ |
|---|---|---|
| Mỗi request một dòng | `morgan("dev")` ở [app.ts](../src/app.ts) | `POST /api/v1/auth/login 200 92.311 ms - 498` |
| Lúc khởi động | [server.ts](../src/server.ts) | `API chạy tại http://localhost:3000 (development)` |
| Mã OTP, **chỉ khi chưa cấu hình SMTP** | [mailer.ts](../src/lib/mailer.ts) | `[OTP] REGISTER linh@example.com: 512834` |
| Lỗi 500 (lỗi ngoài ý muốn) | `console.error(err)` trong [error-handler.ts](../src/middlewares/error-handler.ts) | toàn bộ lỗi + đường đi (stack trace) |
| Lúc tắt | [server.ts](../src/server.ts) | `Nhận SIGTERM, đang tắt...` |

Đọc một dòng của morgan:

```
POST /api/v1/auth/register/otp 200 1834.502 ms - 52
──┬─ ───────────┬───────────── ─┬─ ─────┬───── ─┬
method       đường dẫn       mã trạng thái  thời gian xử lý  kích thước response (byte)
```

- Mã **4xx** là lỗi do request gửi lên sai (thiếu field, sai mật khẩu…). Đọc body response trong Postman để biết `code`.
- Mã **500** là lỗi của server. Ngay phía trên dòng morgan sẽ có lỗi chi tiết do `console.error` in ra.
- Thời gian lớn bất thường (vài giây) thường là do gửi email hoặc upload ảnh.

### 4.2. Xem log ở máy dev

Log hiện ngay trong terminal đang chạy `npm run dev`. Gọi một API bằng Postman là thấy một dòng mới xuất hiện.

Log của database, ít khi cần:

```powershell
docker compose logs db --tail 50
```

### 4.3. Xem log trên VPS

```bash
ssh -i C:\Users\makid\Downloads\cupid-vps_key.pem azureuser@20.2.68.206
cd ~/cupid

docker compose logs -f api                 # theo dõi liên tục, Ctrl + C để thoát (không làm tắt server)
docker compose logs api --tail 100         # 100 dòng cuối
docker compose logs api --since 10m        # 10 phút gần nhất
docker compose logs api --tail 500 | grep " 500 "   # chỉ lấy các request bị lỗi 500
docker compose logs api --tail 500 | grep -i error  # tìm chữ "error"
docker compose logs caddy --tail 50        # lỗi HTTPS / chứng chỉ / 502
```

Mẹo khi demo: mở **2 cửa sổ** cạnh nhau, một bên chạy `docker compose logs -f api`, một bên là Postman. Gửi request nào là log hiện ngay request đó. Đây là cách dễ nhất để cho thầy thấy request thật sự đi tới server.

> Trên VPS đã cấu hình SMTP, nên mã OTP được **gửi vào email**, **không** in ra log. Muốn lấy mã mà không cần mở mail thì phải bật `OTP_DEBUG=true` (mã nằm trong response, field `devCode`), hoặc xem bảng `email_otps`. Bảng này chỉ lưu bản hash, không đọc được mã gốc.

### 4.4. Tự in thêm log trong code để tìm lỗi

```ts
console.log("input nhận được:", input);                  // in giá trị bình thường
console.log("pref =", JSON.stringify(pref, null, 2));    // in object nhiều tầng cho dễ đọc
console.error("Lỗi khi gửi mail:", err);                 // in lỗi (ra luồng lỗi, thường có màu đỏ)
console.time("discover"); /* ... */ console.timeEnd("discover");  // đo một đoạn code chạy bao lâu
```

- Ở máy dev, lưu file là `tsx watch` tự chạy lại, nên log mới hiện ngay ở lần gọi tiếp theo.
- Trên VPS, phải commit, push và deploy thì mới có. Vì vậy **hãy debug ở máy dev trước**.
- **Không bao giờ in mật khẩu, token hay secret** ra log. Log có thể bị người khác đọc.
- Xong việc thì xóa các dòng `console.log` tạm, đừng commit chúng.

---

## 5. VPS: các lệnh vận hành

Mọi lệnh dưới đây chạy **sau khi SSH vào** và **ở trong `~/cupid`**. File `.env` ở đây đã đặt `COMPOSE_FILE=docker-compose.prod.yml`, nên chỉ cần gõ `docker compose`.

```bash
docker compose ps                     # 3 container: caddy, api, db đều phải "Up"
docker stats --no-stream              # RAM từng container (api ~110 MB, giới hạn 300 MB)
free -m                               # RAM + swap của cả máy
df -h /                               # ổ đĩa còn trống bao nhiêu
docker compose exec api wget -qO- http://localhost:3000/health   # gọi thẳng vào api, bỏ qua Caddy

docker compose restart api            # khởi động lại api (KHÔNG đọc lại .env)
docker compose up -d                  # sau khi sửa .env hoặc file compose: tạo lại container với cấu hình mới
docker compose exec db psql -U cupid -d cupid    # vào database trên server

# Deploy bản mới, sau khi đã git push từ máy dev:
git pull
nohup docker compose up -d --build > ~/deploy.log 2>&1 &   # chạy nền, mất SSH cũng không sao
tail -f ~/deploy.log                  # xem tiến độ build, Ctrl + C để thoát
docker image prune -f                 # dọn image cũ sau khi build xong
```

> ⚠ Trên VPS **không bao giờ** chạy `docker compose down -v`, vì nó xóa volume, tức là mất toàn bộ database thật và cả chứng chỉ HTTPS.

Lúc thay container `api`, server ngừng khoảng 30–40 giây. Khi đó Caddy trả `502`, chờ một chút rồi gọi lại.

---

## 6. Postman

### 6.1. Cài và import

1. Cài **Postman** (bản desktop) rồi đăng nhập. Không có tài khoản thì chọn chế độ dùng không đăng nhập (Lightweight API Client).
2. Bấm **Import** rồi kéo vào 3 file trong [docs/postman/](postman/):
   - `CupidApp.postman_collection.json`: toàn bộ API, chia theo thư mục.
   - `CupidApp-local.postman_environment.json`: gọi tới máy dev `http://localhost:3000`.
   - `CupidApp-VPS.postman_environment.json`: gọi tới server thật.
3. Góc trên bên phải có ô chọn **Environment**. Chọn **CupidApp local** hoặc **CupidApp VPS** tùy muốn gọi tới đâu.

### 6.2. Biến (variables): vì sao không phải chép token bằng tay

Collection có sẵn các biến, xem và sửa ở collection → tab **Variables**:

| Biến | Ý nghĩa | Ai đặt |
|---|---|---|
| `baseUrl` | Địa chỉ server | Environment đang chọn |
| `email`, `password` | Tài khoản dùng để test | **Bạn tự sửa** trước khi đăng ký |
| `otp` | Mã OTP | Tự điền nếu server bật `OTP_DEBUG`, không thì bạn tự gõ từ email |
| `registrationToken`, `resetToken` | Token tạm của các bước đăng ký / quên mật khẩu | Script tự lưu |
| `accessToken`, `refreshToken` | Token đăng nhập | Script tự lưu sau khi đăng ký, đăng nhập, refresh |
| `interestIds`, `photoId` | id sở thích, id ảnh vừa upload | Script tự lưu |

Trong URL và body, biến được viết dạng `{{tenBien}}`. Mỗi request có tab **Scripts → Post-response**: đoạn JavaScript chạy **sau khi** nhận response, ví dụ:

```js
const res = pm.response.json();
pm.collectionVariables.set("accessToken", res.accessToken);   // lưu lại cho các request sau
```

Header `Authorization: Bearer {{accessToken}}` được đặt **một lần cho cả collection** (tab **Authorization** của collection). Các request không cần đăng nhập thì đặt **No Auth**.

### 6.3. Làm thử: đăng ký một tài khoản

1. Collection → tab **Variables** → đổi `email` thành **email thật của bạn** (vì mã OTP sẽ được gửi vào đó), rồi bấm **Save**.
2. **Auth → Đăng ký 1: gửi OTP** → bấm **Send**.
   - `200` nghĩa là email đã được gửi. Nếu server bật `OTP_DEBUG`, response có thêm `devCode` và biến `otp` được tự điền.
   - `409 EMAIL_TAKEN` nghĩa là email này đã có tài khoản. Hãy đổi email khác, hoặc dùng **Đăng nhập**.
3. Mở email, chép mã 6 số vào biến `otp`. Bỏ qua bước này nếu đã có `devCode`.
4. **Đăng ký 2: xác minh OTP** → Send. Nhận được `token`, script tự lưu vào `registrationToken`.
5. **Đăng ký 3: tạo tài khoản** → Send. Kết quả `201`, có `accessToken` và `refreshToken`, cả hai được tự lưu. Lúc này `onboardingCompleted: false`.
6. **Hồ sơ → Onboarding: ngày sinh + giới tính** → Send. Lúc này `onboardingCompleted` thành `true`.
7. **Home → Khám phá** → Send. Kết quả là danh sách thẻ gợi ý, có `compatibility`.

Đăng nhập lại về sau thì chỉ cần **Auth → Đăng nhập**.

Muốn test nhanh mà không cần email, đặt `email = demo01@cupid.dev`, `password = Cupid123`, rồi bấm **Đăng nhập** là xong.

### 6.4. Xem request thật sự đã gửi gì

Menu **View → Show Postman Console** (hoặc `Ctrl + Alt + C`). Ở đó hiện đầy đủ URL, header, body đã gửi và response nhận về, sau khi đã thay biến. Gặp lỗi thì mở chỗ này trước tiên.

### 6.5. Lỗi hay gặp

| Kết quả | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| `Could not send request` / `ECONNREFUSED` | Server chưa chạy, hoặc chọn nhầm environment | Máy dev: kiểm tra `npm run dev`. VPS: kiểm tra VM có đang bật |
| `400 VALIDATION_ERROR` | Body sai: thiếu field, sai định dạng | Đọc `details`, có ghi rõ field nào sai |
| `400 OTP_INVALID` / `OTP_EXPIRED` | Gõ sai mã, hoặc mã quá 5 phút | Gửi lại OTP, mã mới thay mã cũ |
| `429 OTP_TOO_SOON` | Xin mã liên tục, chưa đủ 60 giây | Chờ `details.retryAfter` giây |
| `401 UNAUTHORIZED` | Chưa có `accessToken` | Đăng nhập trước |
| `401 TOKEN_EXPIRED` | Access token đã quá 15 phút | Gọi **Auth → Refresh token**, hoặc đăng nhập lại |
| `409 PROFILE_INCOMPLETE` | Gọi Khám phá khi chưa có ngày sinh + giới tính | Chạy request **Onboarding** trước |
| `502` (trên VPS) | Container `api` đang khởi động lại hoặc đang deploy | Chờ khoảng 30–40 giây rồi gọi lại |

### 6.6. Gửi ảnh

**Hồ sơ → Upload ảnh** dùng body **form-data**, field `photo`, kiểu **File**. Bấm **Select Files** để chọn một ảnh JPEG/PNG dưới 5 MB rồi Send. Upload xong, id ảnh vừa thêm được lưu vào `photoId` để dùng cho các request **Đặt làm ảnh chính** và **Xóa ảnh**.

---

## 7. Bảng tra nhanh

| Muốn | Máy dev | VPS (`~/cupid`) |
|---|---|---|
| Bật | `npm run db:up` rồi `npm run dev` | (luôn chạy) `docker compose up -d` |
| Xem trạng thái | `docker compose ps` | `docker compose ps`, `docker stats --no-stream` |
| Xem log API | Terminal đang chạy `npm run dev` | `docker compose logs -f api` |
| Vào database | `npm run db:studio` hoặc `docker compose exec db psql -U cupid -d cupid` | `docker compose exec db psql -U cupid -d cupid` |
| Chạy code mới | Lưu file (tự chạy lại) | `git pull` rồi `docker compose up -d --build` |
| Đổi biến môi trường | Sửa `.env` rồi tắt bật lại `npm run dev` | Sửa `.env` rồi `docker compose up -d` |
| Tắt | `Ctrl + C`, `docker compose stop` | Không nên tắt |
| Xóa sạch dữ liệu | `docker compose down -v` (⚠) | **Không bao giờ** |
