# Giải thích code API CupidApp

Tài liệu đi qua code của **giai đoạn chấm giữa kỳ** (Auth, Hồ sơ, Danh mục, Khám phá; khoảng 1.900 dòng, tính tới commit `02ae9d5`): cách một request chạy, mỗi file làm gì, mỗi luồng nghiệp vụ hoạt động thế nào và **tại sao** viết như vậy.

> **Cập nhật 13/11/2026:** các module thêm sau (vuốt / match / chặn, chat realtime, push FCM, thông báo, kết bạn, tìm kiếm, bài viết, rate limit, test) được giảng ở [giao-trinh/README.md](giao-trinh/README.md) (12 chương). Bảng mã lỗi và endpoint đầy đủ: [giao-trinh/12-bang-tra-cuu.md](giao-trinh/12-bang-tra-cuu.md). Mục 1 và 10 dưới đây đã bổ sung, mục 12 ghi lại tình trạng cũ.

- Danh sách endpoint, field và ví dụ: xem Swagger tại `https://cupid-nhom5.eastasia.cloudapp.azure.com/docs`.
- Cấu trúc database: xem [ERD.md](ERD.md).
- Setup và vận hành server: xem [setup-va-van-hanh.md](setup-va-van-hanh.md).

**Gợi ý thứ tự đọc code:** `server.ts` → `app.ts` → `routes.ts` → `middlewares/` → `lib/` → `modules/auth` → `modules/profile` → `modules/catalog` → `modules/discover`.

---

## 1. Bức tranh tổng thể

```
src/
├─ server.ts                 Bật HTTP server, tắt êm khi nhận tín hiệu dừng
├─ app.ts                    Lắp middleware, route, Swagger, xử lý lỗi theo đúng thứ tự
├─ routes.ts                 Gắn router các module dưới /api/v1
├─ config/env.ts             Đọc + kiểm tra biến môi trường (.env)
├─ lib/                      Công cụ dùng chung, không chứa nghiệp vụ
│  ├─ prisma.ts              Kết nối database (1 instance cho cả app)
│  ├─ zod.ts                 Zod đã bật .openapi() + thông báo tiếng Việt
│  ├─ openapi.ts             Sổ đăng ký endpoint cho Swagger
│  ├─ http-error.ts          Lớp lỗi nghiệp vụ HttpError
│  ├─ security.ts            Mật khẩu, OTP, JWT, refresh token
│  ├─ mailer.ts              Gửi email OTP
│  ├─ cloudinary.ts          Upload / xóa ảnh
│  ├─ relationship.ts        (GĐ1) Luật cặp đôi: orderPair, isBlockedEither, canChat, chatPartnerIds
│  └─ push.ts                (GĐ2) Push FCM qua firebase-admin
├─ middlewares/
│  ├─ auth.ts                authenticate(token) + requireAuth: bắt buộc đăng nhập (REST và socket dùng chung)
│  ├─ rate-limit.ts          (GĐ4) Giới hạn đăng nhập / OTP theo IP
│  └─ error-handler.ts       Đổi mọi lỗi thành JSON cùng một dạng
├─ realtime/socket.ts        (GĐ2) Socket.IO: xác thực, room user:<id>, online / typing, emitToUser()
├─ modules/                  Mỗi tính năng một thư mục
│  ├─ health/                GET /health
│  ├─ auth/                  Đăng ký, đăng nhập, token, mật khẩu
│  ├─ profile/               Hồ sơ, ảnh, sở thích, vị trí, bộ lọc
│  ├─ catalog/               Danh mục tỉnh/thành, sở thích
│  ├─ discover/              Gợi ý người cho màn Khám phá
│  ├─ swipe/, match/         (GĐ1) Vuốt, match, chặn
│  ├─ users/                 (GĐ1, GĐ3) Thẻ người dùng chung, hồ sơ người khác, tìm kiếm
│  ├─ chat/                  (GĐ2) Hội thoại, tin nhắn, seen, ảnh chat
│  ├─ notifications/         (GĐ2) FCM token, danh sách thông báo, notify()
│  ├─ friends/               (GĐ3) Kết bạn
│  └─ posts/                 (GĐ3) Bài viết, bảng tin, bình luận, cảm xúc
├─ scripts/                  seed-demo.ts (24 người), seed-uit.ts (40 người quanh UIT), seed-uit-social.ts (match, chat, bạn bè, bài viết)
└─ generated/prisma/         Code Prisma tự sinh (không commit)
```

Mỗi module chia thành 3 lớp, mỗi lớp một việc:

| File | Vai trò | Ví dụ |
|---|---|---|
| `*.schemas.ts` | **Hình dạng dữ liệu:** Android được gửi gì, server trả gì. Vừa dùng để kiểm tra dữ liệu, vừa dùng sinh Swagger | `LoginBody` = `{ email, password }` |
| `*.routes.ts` | **Cửa vào HTTP:** nhận request, kiểm tra dữ liệu bằng schema, gọi service, trả response; khai báo endpoint cho Swagger | `POST /auth/login` |
| `*.service.ts` | **Nghiệp vụ:** đọc/ghi database, áp luật (sai mật khẩu thì báo lỗi, OTP hết hạn thì báo lỗi, …). Không biết gì về HTTP | `login(email, password)` |

**Tại sao tách lớp:** service không phụ thuộc Express, nên cùng một logic dùng được cho nhiều chỗ. Ví dụ `discover` gọi lại `getPreferences` của module profile. Route thì mỏng, đọc là biết endpoint nhận gì, trả gì.

Module nhỏ như `catalog`, `health` không có service riêng vì logic chỉ vài dòng.

---

## 2. Hành trình của một request

Ví dụ: Android gọi `POST https://cupid-nhom5.eastasia.cloudapp.azure.com/api/v1/auth/login`.

```mermaid
sequenceDiagram
    participant A as App Android
    participant C as Caddy (HTTPS)
    participant E as Express (app.ts)
    participant R as auth.routes.ts
    participant S as auth.service.ts
    participant D as PostgreSQL

    A->>C: POST /api/v1/auth/login (HTTPS)
    C->>E: chuyển tiếp tới api:3000 (HTTP nội bộ)
    E->>E: morgan (log) → helmet → cors → express.json (đọc body)
    E->>R: apiRouter → authRouter khớp "/login"
    R->>R: LoginBody.parse(req.body) (sai → ZodError)
    R->>S: auth.login(email, password)
    S->>D: tìm user theo email, so mật khẩu
    S-->>R: { user, accessToken, refreshToken, ... }
    R-->>A: 200 JSON
    Note over E: Có lỗi ở bất kỳ bước nào → errorHandler trả { error: { code, message } }
```

Thứ tự middleware trong [app.ts](../src/app.ts) rất quan trọng, vì Express chạy từ trên xuống:

| Thứ tự | Middleware | Lý do đứng ở vị trí này |
|---|---|---|
| 1 | `import "./lib/zod.js"` | Phải chạy trước mọi file khác để mọi schema Zod có `.openapi()` và thông báo tiếng Việt |
| 2 | `morgan` | Đứng đầu để ghi log **cả** request lỗi ở các bước sau (ví dụ JSON hỏng) |
| 3 | `helmet` | Thêm header bảo mật vào mọi response |
| 4 | `cors` | Cho phép trình duyệt gọi API (Swagger, trang admin sau này) |
| 5 | `express.json({ limit: "1mb" })` | Đọc body JSON. Giới hạn 1 MB chặn request khổng lồ làm nghẽn server |
| 6 | `healthRouter`, `/api/v1`, `/docs` | Các route thật |
| 7 | `notFound` | Không route nào khớp → 404 |
| 8 | `errorHandler` | **Luôn đứng cuối**: mọi lỗi ném ra ở trên đều chảy về đây |

`app.set("trust proxy", 1)`: request đi qua Caddy trước, nên phải tin header `X-Forwarded-For` của Caddy thì mới biết IP thật của người dùng.

---

## 3. Khởi động: `server.ts` và `config/env.ts`

### [server.ts](../src/server.ts)

- Dùng `createServer(app)` thay vì `app.listen()`, vì sau này Socket.IO (chat) cần gắn vào **cùng** HTTP server, cùng cổng 3000.
- **Tắt êm (graceful shutdown):** khi deploy, Docker gửi tín hiệu `SIGTERM`. Server ngừng nhận request mới (`server.close()`), đóng kết nối database (`prisma.$disconnect()`) rồi mới thoát.

### [config/env.ts](../src/config/env.ts)

Đọc `.env` (qua `dotenv`) rồi kiểm tra bằng Zod **ngay lúc khởi động**:
- Thiếu `DATABASE_URL` hoặc `JWT_SECRET` ngắn hơn 32 ký tự thì in lỗi rõ ràng rồi `process.exit(1)`. Không có bước này, server vẫn chạy và chỉ hỏng khi có request đầu tiên, rất khó tìm nguyên nhân.
- `z.coerce.number()`: biến môi trường luôn là chuỗi, `coerce` đổi `"3000"` thành `3000`.
- Biến tùy chọn (SMTP, Cloudinary) dùng hàm `optional`: để trống `SMTP_HOST=` cũng được tính là "chưa cấu hình".
- `OTP_DEBUG`: chuỗi `"true"`/`"false"` được đổi thành kiểu boolean.

Ở mọi chỗ khác trong code, chỉ đọc cấu hình qua `env.TEN_BIEN`, không đọc thẳng `process.env`. Như vậy luôn có kiểu dữ liệu đúng và đã được kiểm tra.

---

## 4. Thư viện dùng chung (`lib/`) và middleware

### [lib/prisma.ts](../src/lib/prisma.ts): kết nối database

```ts
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
export const prisma = new PrismaClient({ adapter });
```

- Prisma 7 kết nối Postgres qua **adapter** `@prisma/adapter-pg`, dùng thư viện `pg` bên dưới.
- Chỉ tạo **một** `PrismaClient` cho cả app. Mỗi client giữ một nhóm kết nối, tạo nhiều client sẽ làm cạn kết nối của Postgres (trên VPS giới hạn `max_connections=30`).
- `PrismaClient` được sinh từ `prisma/schema.prisma` bằng `prisma generate`. Nhờ vậy `prisma.user.findUnique(...)` có gợi ý code và báo lỗi nếu gõ sai tên cột.

### [lib/zod.ts](../src/lib/zod.ts): kiểm tra dữ liệu

**Zod** là thư viện mô tả "dữ liệu hợp lệ trông như thế nào". `schema.parse(data)` trả dữ liệu đã làm sạch nếu hợp lệ, sai thì ném `ZodError`.

File này làm 2 việc rồi xuất `z` cho cả app dùng:
1. `extendZodWithOpenApi(z)`: thêm hàm `.openapi(...)` vào mọi schema, để gắn ví dụ và mô tả cho Swagger.
2. `z.config(z.locales.vi())`: thông báo lỗi mặc định bằng tiếng Việt.

> Quy ước: luôn `import { z } from "../../lib/zod.js"`, không import thẳng từ `"zod"`.

### [lib/http-error.ts](../src/lib/http-error.ts): lỗi nghiệp vụ

```ts
throw new HttpError(409, "EMAIL_TAKEN", "Email này đã được đăng ký");
```

- `status`: mã HTTP.
- `code`: mã cố định để **Android rẽ nhánh xử lý** (ví dụ gặp `EMAIL_TAKEN` thì hiện lỗi dưới ô email).
- `message`: câu tiếng Việt để hiển thị.
- `details` (tùy chọn): dữ liệu thêm, ví dụ `{ retryAfter: 42 }`.

Service chỉ việc `throw`, không cần biết response được trả thế nào.

### [middlewares/error-handler.ts](../src/middlewares/error-handler.ts): một chỗ xử lý mọi lỗi

Express 5 tự chuyển mọi lỗi ném ra trong hàm `async` về đây. Nhờ vậy code route **không cần try/catch**. Handler nhận diện từng loại lỗi:

| Loại lỗi | Ví dụ | Trả về |
|---|---|---|
| `HttpError` | Sai mật khẩu, OTP hết hạn | `status` + `code` của lỗi đó |
| `ZodError` | Thiếu field, email sai định dạng | 400 `VALIDATION_ERROR`, `details` = danh sách `{ field, message }` |
| `MulterError` | Ảnh > 5 MB | 400 `FILE_TOO_LARGE` / `UPLOAD_ERROR` |
| Body JSON hỏng | `{abc` | 400 `INVALID_JSON` |
| Prisma `P2002` | Trùng giá trị unique | 409 `CONFLICT` |
| Còn lại | Lỗi lập trình, mất kết nối DB | 500 `INTERNAL_ERROR`; chi tiết chỉ in ra log, **không** gửi cho client để tránh lộ thông tin nội bộ |

Mọi lỗi đều có cùng một dạng `{ "error": { "code", "message", "details"? } }`, nên Android chỉ cần viết một chỗ đọc lỗi.

### [middlewares/auth.ts](../src/middlewares/auth.ts): bắt buộc đăng nhập

```ts
export const requireAuth = async (req, res, next) => {
  // Header: "Authorization: Bearer <accessToken>"
  res.locals.userId = await verifyAccessToken(header.slice(7));
  next();
};
```

- Thiếu header thì trả 401 `UNAUTHORIZED`. Token hết hạn thì 401 `TOKEN_EXPIRED`. Token sai, hoặc token còn hạn nhưng tài khoản đã bị xóa, thì 401 `INVALID_TOKEN`.
- Token hợp lệ thì lưu id người dùng vào `res.locals.userId`. Route lấy ra bằng `currentUserId(res)`.
- **Người dùng không bao giờ gửi `userId` lên.** Server lấy id từ token đã ký, nên không ai sửa được hồ sơ của người khác bằng cách đổi id trong request.

### [lib/security.ts](../src/lib/security.ts): mật khẩu, OTP, token

**Mật khẩu:** `bcryptjs` với cost 10.
- bcrypt cố tình chạy chậm (khoảng 100 ms một lần), nên nếu DB bị lộ thì dò mật khẩu rất tốn thời gian.
- Mỗi hash có "muối" (salt) riêng, nên hai người cùng mật khẩu vẫn ra hai hash khác nhau.
- Dùng `bcryptjs` (viết bằng JavaScript thuần) thay cho `bcrypt` (module C++), để build Docker trên Alpine không phải biên dịch gì.

**OTP:**
- `randomInt(0, 1_000_000)` từ `node:crypto`, ngẫu nhiên an toàn, **không** dùng `Math.random()` vì có thể đoán được.
- Lưu `HMAC-SHA256(code, JWT_SECRET)` thay vì lưu mã gốc. OTP chỉ có 1 triệu khả năng: nếu dùng hash thường mà DB bị lộ, kẻ tấn công thử hết 1 triệu mã trong một giây. HMAC cần thêm khóa bí mật nằm trong `.env`, nên chỉ lộ DB thì không dò được.

**Refresh token:** 48 byte ngẫu nhiên (`randomBytes`). DB chỉ lưu `sha256` của token, nên lộ DB không dùng được token.

**JWT** (thư viện `jose`, thuật toán HS256, ký bằng `JWT_SECRET`). Có 3 loại, phân biệt bằng trường `typ`:

| Loại | `sub` (chủ thể) | Sống | Dùng cho |
|---|---|---|---|
| `access` | id người dùng | 15 phút | Header `Authorization` của mọi API cần đăng nhập |
| `register` | id của dòng OTP | 15 phút | Bước 3 đăng ký (`registrationToken`) |
| `reset` | id của dòng OTP | 15 phút | Bước 3 quên mật khẩu (`resetToken`) |

Hàm `verify(type, token)` kiểm tra chữ ký, hạn dùng **và** đúng `typ`. Nhờ vậy không ai dùng được `registrationToken` thay cho `accessToken`.

**JWT là gì:** một chuỗi gồm 3 phần `header.payload.chữ_ký`. Payload ai cũng đọc được (nó chỉ được mã hóa base64, không phải mã hóa bí mật), nhưng **không sửa được**, vì sửa thì chữ ký không khớp. Server kiểm tra chữ ký mà không cần truy vấn DB, nên rất nhanh. Đổi lại, JWT không thu hồi được trước khi hết hạn, vì thế access token chỉ sống 15 phút và có refresh token đi kèm.

### [lib/mailer.ts](../src/lib/mailer.ts): gửi email

- Có đủ `SMTP_HOST/USER/PASS` thì gửi qua Gmail bằng `nodemailer` (cổng 587, STARTTLS).
- Thiếu thì chỉ `console.log` mã OTP ra log, để dev và test vẫn chạy được.

Gửi email qua Gmail mất khoảng 3 giây, và request "gửi mã" chờ gửi xong mới trả về. Cách này đơn giản và báo lỗi được ngay nếu gửi thất bại.

### [lib/cloudinary.ts](../src/lib/cloudinary.ts): lưu ảnh

- Thư viện `cloudinary` tự đọc `CLOUDINARY_URL`. Chưa cấu hình thì upload trả 503 `UPLOAD_NOT_CONFIGURED`.
- `upload_stream` đẩy thẳng dữ liệu ảnh từ RAM lên Cloudinary, không ghi ra ổ đĩa server.
- `crop: "limit"` 1080×1350: ảnh to hơn sẽ được thu nhỏ, giữ tỉ lệ. Tiết kiệm dung lượng free tier và giúp app tải ảnh nhanh.
- `deleteImage` bỏ qua ảnh mẫu (`publicId` bắt đầu bằng `demo:`) vì ảnh đó không nằm trên Cloudinary. Nếu xóa trên Cloudinary bị lỗi thì chỉ ghi log, không làm hỏng request, vì ảnh đã được xóa khỏi DB rồi.

### [lib/openapi.ts](../src/lib/openapi.ts): Swagger

- `registry`: "sổ đăng ký" endpoint. Mỗi route gọi `registry.registerPath({...})` ngay bên dưới, mô tả method, path, schema body và các response.
- `json(schema)` và `errors({ 409: "EMAIL_TAKEN" })` là hàm viết tắt cho phần mô tả response.
- `generateOpenApiDocument()` gom mọi đăng ký thành tài liệu OpenAPI 3. Hàm chạy **một lần** khi khởi động; [app.ts](../src/app.ts) trả tài liệu đó ở `/docs/openapi.json` và hiển thị bằng `swagger-ui-express` ở `/docs`.

**Tại sao sinh Swagger từ Zod:** cùng một schema vừa kiểm tra dữ liệu thật, vừa sinh tài liệu. Đổi luật ở code là tài liệu đổi theo, không thể lệch nhau.

---

## 5. Module Auth (`modules/auth/`)

Ba file: [auth.schemas.ts](../src/modules/auth/auth.schemas.ts), [auth.routes.ts](../src/modules/auth/auth.routes.ts), [auth.service.ts](../src/modules/auth/auth.service.ts).

### 5.1. Kiểm tra dữ liệu

- **Email:** `trim()` + `toLowerCase()` **trước khi** kiểm tra định dạng. `" Linh@Example.com "` và `"linh@example.com"` là cùng một tài khoản.
- **Mật khẩu** (theo màn 10.2a): ≥ 8 ký tự, có chữ hoa (`/[A-Z]/`), có chữ số (`/[0-9]/`), tối đa 72 ký tự vì bcrypt chỉ dùng 72 byte đầu. Luật này dùng chung cho đăng ký, đặt lại và đổi mật khẩu.
- **OTP:** đúng 6 chữ số.
- Ô mật khẩu khi **đăng nhập** chỉ kiểm tra "không rỗng", không áp luật mạnh, để người dùng có mật khẩu cũ vẫn đăng nhập được.

### 5.2. OTP: bảng `email_otps` và vòng đời một mã

```mermaid
stateDiagram-v2
    state "Chờ nhập" as Pending
    state "Hết hiệu lực" as Dead
    state "Đã xác minh" as Verified
    state "Đã dùng" as Used
    [*] --> Pending: requestOtp (tạo dòng, gửi email)
    Pending --> Pending: nhập sai (attempts + 1)
    Pending --> Dead: quá 5 phút / sai 5 lần / có mã mới hơn
    Pending --> Verified: nhập đúng (set verified_at, trả token tạm)
    Verified --> Used: bước cuối thành công (set used_at)
    Used --> [*]
```

**`requestOtp(email, purpose)`:**
1. Kiểm tra email theo mục đích: đăng ký mà email đã có thì 409 `EMAIL_TAKEN`; quên mật khẩu mà email chưa có thì 404 `EMAIL_NOT_FOUND`.
2. Chống spam: lấy các mã đã gửi trong 1 giờ qua.
   - Mã gần nhất chưa quá 60 giây thì 429 `OTP_TOO_SOON` kèm `details.retryAfter` (số giây phải chờ), để Android hiện đếm ngược cho nút "Gửi lại mã".
   - Đủ 5 mã trong 1 giờ thì 429 `OTP_LIMIT`.
3. Sinh mã, lưu HMAC của mã, hạn 5 phút, gửi email.
4. Trả `{ expiresIn: 300, resendAfter: 60 }`. Nếu bật `OTP_DEBUG` thì có thêm `devCode`.

**`verifyOtp(email, purpose, code)`:**
- Chỉ xét **mã mới nhất** chưa dùng của email + mục đích đó. Bấm "Gửi lại mã" thì mã cũ tự hết giá trị.
- Hết hạn thì `OTP_EXPIRED`. Đã sai 5 lần thì `OTP_TOO_MANY_ATTEMPTS`.
- Sai mã thì tăng `attempts` và trả `OTP_INVALID` kèm `attemptsLeft` (số lần còn thử). Giới hạn 5 lần làm việc đoán mã gần như bất khả thi: 5 trên 1 triệu khả năng.
- Đúng mã thì set `verified_at` và trả JWT tạm (`register` hoặc `reset`), trong đó `sub` = id dòng OTP.

**`consumeStepToken`: tại sao không bỏ qua được bước OTP**

```ts
const { count } = await prisma.emailOtp.updateMany({
  where: { id: otpId, email, verifiedAt: { not: null }, usedAt: null },
  data: { usedAt: new Date() },
});
if (count !== 1) throw new HttpError(400, "INVALID_TOKEN", ...);
```

- Bước cuối (tạo tài khoản / đặt mật khẩu mới) **bắt buộc** có token tạm. Token này chỉ có được sau khi nhập đúng OTP.
- Lệnh `updateMany` có điều kiện `usedAt: null` vừa **kiểm tra** vừa **đánh dấu đã dùng** trong một câu SQL duy nhất. Nếu hai request gửi cùng token cùng lúc, chỉ một request cập nhật được (`count = 1`), request kia nhận `count = 0` và bị từ chối. Nếu tách thành "đọc rồi mới ghi" thì cả hai request có thể cùng lọt qua.

### 5.3. Đăng ký (3 bước)

```mermaid
sequenceDiagram
    participant A as Android
    participant S as Server
    A->>S: POST /auth/register/otp { email }
    S-->>A: 200 { expiresIn, resendAfter }  (email nhận mã 6 số)
    A->>S: POST /auth/register/verify { email, code }
    S-->>A: 200 { token }
    A->>S: POST /auth/register { registrationToken: token, fullName, password }
    S-->>A: 201 { user, accessToken, refreshToken, onboardingCompleted: false }
    Note over A: Chuyển sang onboarding (ngày sinh, giới tính, thành phố, sở thích)
```

`register()` làm các việc sau:
1. Dùng token tạm (`consumeStepToken`) để lấy email đã xác minh.
2. Tạo `users` **và** `profiles` (với `displayName` = họ tên) trong cùng một lệnh `create` lồng nhau. Prisma bọc trong transaction nên không bao giờ có user mà thiếu profile.
3. Tự sinh username `cupid_` + 8 chữ số, thử lại nếu trùng (tối đa 10 lần).
4. Đăng nhập luôn: trả cặp token để app vào thẳng onboarding.

### 5.4. Đăng nhập, refresh, đăng xuất

**`login`:**
- Sai email hay sai mật khẩu đều trả **cùng một lỗi** 401 `INVALID_CREDENTIALS`, để không lộ email nào đã đăng ký.
- Cập nhật `last_active_at`.
- Trả về `onboardingCompleted`: nếu `false` (ví dụ người dùng tắt app giữa chừng onboarding), Android mở lại các màn onboarding.

**`authPayload` / `issueTokens`:** tạo access token (15 phút) và refresh token (30 ngày). Refresh token được lưu hash vào `refresh_tokens`.

**`refresh` (xoay vòng token):**
1. Tìm theo hash. Không thấy, đã thu hồi hoặc hết hạn thì 401 `INVALID_REFRESH_TOKEN`; Android chuyển về màn đăng nhập.
2. **Thu hồi token cũ, cấp cặp mới.** Mỗi refresh token chỉ dùng được một lần. Nếu token bị đánh cắp và kẻ gian dùng trước, lần sau người dùng thật sẽ bị 401, và chỉ cần đăng nhập lại.

**Cách Android nên dùng:** gọi API bình thường với access token. Gặp 401 `TOKEN_EXPIRED` thì gọi `/auth/refresh`, **lưu cả hai token mới**, rồi gọi lại request vừa lỗi. OkHttp có sẵn `Authenticator` để làm việc này.

**`logout`:** thu hồi refresh token của máy hiện tại. Access token vẫn sống thêm tối đa 15 phút, đây là đánh đổi chung của JWT; Android chỉ cần xóa token đã lưu.

### 5.5. Mật khẩu

- **Quên mật khẩu:** cùng cơ chế OTP với mục đích `RESET_PASSWORD`. Bước cuối `resetPassword` đổi hash mật khẩu và **thu hồi mọi refresh token**, tức đăng xuất khỏi mọi máy. Lý do: người quên mật khẩu có thể là người vừa bị chiếm tài khoản.
- **Đổi mật khẩu** (đang đăng nhập):
  - Sai mật khẩu hiện tại trả **400** `WRONG_PASSWORD` chứ không phải 401. Nếu trả 401, logic tự refresh token của Android sẽ tưởng là hết phiên đăng nhập.
  - Mật khẩu mới trùng mật khẩu cũ thì `SAME_PASSWORD`.
  - Thành công thì thu hồi mọi refresh token và **trả cặp token mới** cho máy hiện tại, để máy đang dùng không bị đăng xuất.

---

## 6. Module Hồ sơ (`modules/profile/`)

Router gắn tại `/api/v1/me`. Dòng `meRouter.use(requireAuth)` bắt đăng nhập cho **mọi** route trong module.

### 6.1. Xem và sửa hồ sơ

**`getMe`:** gom dữ liệu từ `users`, `profiles` (kèm thành phố), `user_photos` (theo `position`), `user_interests`. Tính thêm:
- `age` từ `birthDate`.
- `isMain` cho từng ảnh (= `position` 0).
- `onboardingCompleted` = đã có cả ngày sinh lẫn giới tính.

`birthDate` trả về dạng chuỗi `"YYYY-MM-DD"`, không phải giờ đầy đủ, để không lệch ngày vì múi giờ.

**`PATCH /me` → `updateProfile`:** một endpoint dùng cho cả onboarding lẫn màn Chỉnh sửa hồ sơ.
- Schema `UpdateProfileBody` có `.partial()`: mọi trường đều không bắt buộc, **chỉ gửi trường muốn đổi**. Ví dụ màn 4.1 gửi `{ "birthDate": "2004-06-12" }`, màn 4.2 gửi `{ "gender": "FEMALE" }`, màn 4.5 gửi `{ "heightCm": 170 }` (bấm "Bỏ qua" thì không gọi API).
- Kiểm tra từng trường:
  - Tuổi ≥ 18 (đã tính chính xác tới ngày sinh nhật).
  - Username đúng định dạng và chưa ai dùng (409 `USERNAME_TAKEN`).
  - `cityId` phải tồn tại (400 `CITY_NOT_FOUND`).
  - Chiều cao trong khoảng 140–200 cm, khớp wheel màn 4.5 và thanh lọc 5.1.
- Trường không bắt buộc (bio, chiều cao, thành phố) gửi `null` để xóa.
- **Khi hồ sơ vừa có đủ ngày sinh và giới tính** thì gọi `ensureDefaultPreferences`, xem mục 6.4.

### 6.2. Sở thích và vị trí

- **`PUT /me/interests`:** thay **toàn bộ** danh sách. Tối đa 5, không trùng, id phải tồn tại. Chạy trong transaction gồm xóa hết cũ rồi thêm mới, nên không bao giờ dừng ở trạng thái "đã xóa mà chưa thêm".
- **`PUT /me/location`:** lưu toạ độ GPS và thời điểm cập nhật. Android gọi khi người dùng cho phép quyền vị trí.

### 6.3. Ảnh

**Upload `POST /me/photos`** (dạng `multipart/form-data`, field tên `photo`):
1. `multer` đọc file vào RAM (`memoryStorage`). Ảnh > 5 MB hoặc không phải JPEG/PNG/WEBP/HEIC thì bị chặn **trước khi** vào service.
2. Đã đủ 6 ảnh thì 400 `PHOTO_LIMIT`.
3. Đẩy lên Cloudinary vào thư mục `cupid/users/<userId>`.
4. Lưu `url` và `publicId` (cần `publicId` để xóa ảnh sau này). `position` = số ảnh hiện có, nên ảnh đầu tiên tự thành ảnh chính.

**`position`** là thứ tự hiển thị, ảnh có `position = 0` là ảnh chính. Hàm `reorderPhotos` luôn đánh lại số liên tục 0, 1, 2…:
- **Xóa ảnh:** xóa trong DB, xóa trên Cloudinary, đánh số lại các ảnh còn lại. Nếu xóa ảnh chính thì ảnh kế tiếp tự lên làm ảnh chính.
- **Đặt làm ảnh chính:** đưa ảnh được chọn lên đầu, các ảnh khác giữ nguyên thứ tự.

Mọi route sửa hồ sơ (sửa thông tin, sở thích, ảnh) đều **trả về toàn bộ hồ sơ mới** (giống `GET /me`). Android chỉ việc vẽ lại màn hình, không phải gọi thêm `GET /me`.

### 6.4. Bộ lọc (`preferences`)

**Bộ lọc mặc định**, tạo bởi `ensureDefaultPreferences` khi hồ sơ lần đầu có đủ ngày sinh và giới tính:

| Trường | Giá trị mặc định |
|---|---|
| Tuổi | tuổi của mình ± 5, không dưới 18 |
| Khoảng cách | 15 km |
| Giới tính muốn gặp | Nam → Nữ, Nữ → Nam, Khác → tất cả (Figma chưa có chỗ chọn) |
| Chiều cao, sở thích | không lọc |

Hàm dùng `upsert` với `update: {}`: chưa có bộ lọc thì tạo, đã có thì **giữ nguyên**. Người dùng sửa ngày sinh sau này cũng không làm mất bộ lọc đã tự chỉnh.

**`requireCompletedProfile`:** hồ sơ chưa đủ ngày sinh và giới tính thì trả 409 `PROFILE_INCOMPLETE`. Dùng cho bộ lọc và Khám phá. Hàm cũng tự tạo bộ lọc mặc định nếu thiếu, phòng trường hợp dữ liệu cũ.

**`PUT /me/preferences`** (nút "Lưu bộ lọc"):
- Gửi đủ mọi trường.
- Schema kiểm tra cả **quan hệ giữa các trường**: `minAge ≤ maxAge`, `minHeightCm ≤ maxHeightCm`. Lỗi được gắn vào đúng field qua `path`, để Android hiện lỗi đúng chỗ.
- Sở thích trong bộ lọc lưu ở bảng riêng `preference_interests`, thay toàn bộ trong một transaction.

---

## 7. Module Danh mục (`modules/catalog/`)

[catalog.routes.ts](../src/modules/catalog/catalog.routes.ts). Logic ngắn nên viết thẳng trong route, không có service riêng.

- **`GET /cities?q=`:** trả 35 tỉnh/thành. Thứ tự: mục phổ biến trước (`isPopular`, theo đúng thứ tự trong Figma), rồi theo tên. Có `q` thì tìm theo tên, không phân biệt hoa thường (`mode: "insensitive"`).
- **`GET /interests?q=&limit=`:** sở thích là **danh sách cố định** (75 mục), người dùng chỉ tìm và chọn, không tạo mới được. Không có `q` thì trả theo thứ tự mặc định, 15 mục đầu là 15 mục của màn 4.4 (`limit=15`). Có `q` thì tìm theo từ khóa, không phân biệt hoa thường (gõ `#bóng` ra "Bóng đá", "Bóng rổ", …); dấu `#` ở đầu tự bỏ. Tìm phải gõ đúng dấu: `bong` không ra `Bóng đá`.

Các route này gắn `requireAuth` **từng route** chứ không gắn chung cho router. Router danh mục được gắn ở gốc `/api/v1`; nếu gắn `requireAuth` chung, mọi đường dẫn lạ như `/api/v1/abc` sẽ trả 401 thay vì 404.

Dữ liệu tỉnh/thành và sở thích có sẵn nằm trong migration [`20261030074028_reference_data`](../prisma/migrations/20261030074028_reference_data/migration.sql). Mọi môi trường (máy dev, VPS) đều tự có dữ liệu này khi chạy migration, không phụ thuộc vào việc ai đó nhớ chạy seed.

---

## 8. Module Khám phá (`modules/discover/`): trang Home

[discover.service.ts](../src/modules/discover/discover.service.ts) là phần phức tạp nhất. `GET /discover?limit=10&offset=0` trả danh sách người phù hợp, xếp theo điểm tương hợp.

### 8.1. Vì sao viết SQL tay

Lọc theo khoảng cách cần công thức lượng giác, tính tuổi cần hàm `age()` của Postgres, và điểm tương hợp phải tính **trước khi** sắp xếp và phân trang. Prisma không diễn đạt được những phép này. Vì vậy dùng `prisma.$queryRaw` với template string:

```ts
prisma.$queryRaw`... WHERE p.user_id <> ${userId}::uuid ...`
```

Mỗi `${...}` được gửi riêng thành **tham số** của câu truy vấn, không ghép thẳng vào chuỗi SQL. Nhờ vậy **không bị SQL injection**, dù giá trị có chứa dấu nháy hay câu lệnh SQL.

### 8.2. Câu SQL từng khối

**Khối `me`:** lấy thông tin của chính mình: toạ độ (GPS nếu có, không thì toạ độ thành phố, dùng `COALESCE`), tuổi, số sở thích.

**Khối `cand` (ứng viên):** duyệt `profiles`, tính cho từng người:
- `age`: `date_part('year', age(birth_date))`.
- `distance_km`: công thức Haversine (xem 8.3). `NULL` nếu một trong hai người không có toạ độ.
- `common`: số sở thích trùng với mình.

và loại bỏ:

| Điều kiện | Ý nghĩa |
|---|---|
| `p.user_id <> me` | Không gợi ý chính mình |
| `birth_date IS NOT NULL` + giới tính khớp | Hồ sơ đã hoàn tất và đúng giới tính muốn gặp (`= ANY(interestedIn)`) |
| điều kiện chiều cao | Bộ lọc không có chiều cao, **hoặc** người đó nằm trong khoảng. Có lọc thì người chưa nhập chiều cao không hiện |
| điều kiện sở thích | Bộ lọc không có sở thích, **hoặc** người đó có ít nhất 1 sở thích trong bộ lọc |
| `NOT EXISTS swipes` | Người mình đã swipe (sẽ dùng khi làm nút Thích/Bỏ qua) |
| `NOT EXISTS blocks` | Có block giữa hai người, **theo cả hai chiều** |

**Câu SELECT cuối:** lọc theo tuổi và khoảng cách. Người không tính được khoảng cách vẫn được giữ lại. Sau đó tính điểm, sắp xếp `ORDER BY compatibility DESC, id`, phân trang `LIMIT/OFFSET`.

Có `id` trong `ORDER BY` để những người cùng điểm luôn ra cùng một thứ tự giữa các lần gọi. Nếu không, phân trang có thể lặp hoặc bỏ sót người.

### 8.3. Công thức Haversine

Tính khoảng cách giữa 2 điểm trên mặt cầu từ vĩ độ và kinh độ:

```
a = sin²(Δvĩ/2) + cos(vĩ1) · cos(vĩ2) · sin²(Δkinh/2)
khoảng cách = 2 · R · asin(√a)        với R = 6371 km (bán kính Trái Đất)
```

Sai số so với thực tế chỉ khoảng 0,5%, quá đủ cho "Cách bạn 3 km".

### 8.4. Điểm tương hợp (0–100)

| Thành phần | Tối đa | Cách tính |
|---|---|---|
| Sở thích chung | 50 | 50 × (số sở thích chung ÷ số sở thích của mình) |
| Độ gần | 35 | 35 × (1 − khoảng cách ÷ khoảng cách tối đa trong bộ lọc); không có khoảng cách = 0 |
| Độ gần tuổi | 15 | 15 × (1 − chênh lệch tuổi ÷ mốc); mốc = khoảng lệch lớn nhất bộ lọc tuổi cho phép, tức `max(1, maxAge − tuổi mình, tuổi mình − minAge)` |

Ví dụ: mình có 3 sở thích, Thảo Linh trùng 2 trong số đó (50 × 2/3 = 33,3 điểm), cách 8,3 km trong giới hạn 15 km (35 × (1 − 8,3/15) = 15,6 điểm), kém mình 1 tuổi với bộ lọc ±5 tuổi nên mốc là 5 (15 × 0,8 = 12 điểm), tổng ≈ **61 điểm**.

Trọng số là lựa chọn của nhóm. Muốn đổi chỉ cần sửa 3 hằng số trong câu SQL.

### 8.5. Ghép dữ liệu và phân trang

1. SQL lấy `limit + 1` dòng. Nếu thật sự nhận được nhiều hơn `limit` thì `hasMore = true`. Cách này biết "còn trang sau không" mà không phải đếm tổng.
2. Truy vấn thứ hai lấy ảnh, sở thích và thành phố của những người trong trang (bằng Prisma), rồi ghép lại theo đúng thứ tự điểm.
3. Mỗi sở thích có cờ `isCommon`, và sở thích chung được xếp **lên đầu**. Thẻ trên màn Home chỉ hiện khoảng 3 chip, nên ưu tiên hiện điểm chung.
4. Trả thêm `preferences` (tuổi, khoảng cách) để Android hiện 2 chip "23–30 tuổi", "Trong 15 km" mà không phải gọi thêm API.

---

## 9. Dữ liệu mẫu: [scripts/seed-demo.ts](../src/scripts/seed-demo.ts)

- Tạo 24 người: 14 người ở TP.HCM (để Khám phá có nhiều kết quả), còn lại ở Hà Nội, Đà Nẵng, Cần Thơ, Đà Lạt.
- Mỗi người có hồ sơ đầy đủ, bộ lọc, 2 ảnh từ randomuser.me và 3–4 sở thích.
- Toạ độ được lệch ngẫu nhiên khoảng 8 km quanh trung tâm thành phố, giống vị trí GPS thật, để khoảng cách trên thẻ khác nhau.
- **Chạy lại không bị trùng:** email đã có thì bỏ qua.
- Script nằm trong `src/` để được build cùng app. Trên VPS chạy bằng `docker compose exec api node dist/scripts/seed-demo.js`, không cần cài thêm gì.

---

## 10. Bảng mã lỗi

| HTTP | `code` | Khi nào |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Dữ liệu sai; `details` liệt kê từng field |
| 400 | `INVALID_JSON` | Body không phải JSON |
| 400 | `OTP_INVALID` | Sai mã OTP (`details.attemptsLeft`) |
| 400 | `OTP_EXPIRED` | Mã hết hạn hoặc chưa gửi mã |
| 400 | `INVALID_TOKEN` | Token tạm đã dùng / không khớp |
| 400 | `WRONG_PASSWORD`, `SAME_PASSWORD` | Đổi mật khẩu |
| 400 | `CITY_NOT_FOUND`, `INTEREST_NOT_FOUND` | Id danh mục không tồn tại |
| 400 | `FILE_REQUIRED`, `FILE_TOO_LARGE`, `INVALID_FILE_TYPE`, `PHOTO_LIMIT`, `UPLOAD_ERROR` | Upload ảnh |
| 401 | `UNAUTHORIZED` | Thiếu header `Authorization` |
| 401 | `TOKEN_EXPIRED` | Access token hết hạn → gọi `/auth/refresh` |
| 401 | `INVALID_TOKEN` | Token sai, hoặc tài khoản của token đã bị xóa |
| 401 | `INVALID_CREDENTIALS` | Sai email hoặc mật khẩu |
| 401 | `INVALID_REFRESH_TOKEN` | Refresh token hết hạn/đã dùng → đăng nhập lại |
| 404 | `EMAIL_NOT_FOUND` | Quên mật khẩu với email chưa đăng ký |
| 404 | `PHOTO_NOT_FOUND`, `PROFILE_NOT_FOUND`, `NOT_FOUND` | Không tìm thấy |
| 409 | `EMAIL_TAKEN`, `USERNAME_TAKEN`, `CONFLICT` | Trùng dữ liệu |
| 409 | `PROFILE_INCOMPLETE` | Chưa có ngày sinh + giới tính mà vào bộ lọc / Khám phá |
| 429 | `OTP_TOO_SOON` | Gửi lại mã quá sớm (`details.retryAfter`) |
| 429 | `OTP_LIMIT`, `OTP_TOO_MANY_ATTEMPTS` | Quá giới hạn OTP |
| 500 | `INTERNAL_ERROR` | Lỗi server (xem `docker compose logs api`) |
| 503 | `UPLOAD_NOT_CONFIGURED` | Server chưa cấu hình Cloudinary |

Mã lỗi của các module thêm sau (`CHAT_NOT_ALLOWED`, `ALREADY_SWIPED`, `TOO_MANY_REQUESTS`, …): xem [giao-trinh/12-bang-tra-cuu.md](giao-trinh/12-bang-tra-cuu.md).

---

## 11. Thêm một endpoint mới (công thức)

Ví dụ: `GET /api/v1/users/{id}`, xem hồ sơ người khác.

1. **Schema** (`*.schemas.ts`): mô tả params và response bằng `z` từ `lib/zod.ts`, đặt tên bằng `.openapi("TenSchema")`.
2. **Service** (`*.service.ts`): hàm nhận dữ liệu đã sạch, gọi Prisma, `throw new HttpError(...)` khi vi phạm luật (ví dụ hai người có block nhau thì 404).
3. **Route** (`*.routes.ts`):
   ```ts
   router.get("/:id", requireAuth, async (req, res) => {
     const { id } = UserIdParams.parse(req.params);
     res.json(await users.getPublicProfile(currentUserId(res), id));
   });
   registry.registerPath({ method: "get", path: "/users/{id}", ... });
   ```
4. **Gắn router** vào [routes.ts](../src/routes.ts) nếu là module mới.
5. Cần đổi database thì sửa `prisma/schema.prisma` rồi chạy `npm run db:migrate -- --name ten_thay_doi`.
6. `npx tsc --noEmit`, chạy thử, mở `/docs` kiểm tra Swagger, commit, deploy.

---

## 12. Giới hạn hiện tại và việc còn lại (tình trạng 30/10/2026, đã làm xong 13/11)

> Rate limit, swipe / match / chat đã có từ 13/11/2026. Việc còn lại thực sự: tắt `OTP_DEBUG` trước demo, seed demo cuối lên VPS. Xem mục Tiến độ trong `CLAUDE.md`.

| Vấn đề | Ảnh hưởng | Dự kiến |
|---|---|---|
| Chưa giới hạn số lần **đăng nhập** sai theo IP (rate limit) | Có thể bị thử mật khẩu liên tục | T6 (`express-rate-limit`) |
| `OTP_DEBUG=true` trên VPS | Ai gọi API cũng thấy mã OTP | **Tắt trước khi demo** |
| Phân trang Khám phá dùng `offset` | Nếu dữ liệu thay đổi giữa 2 lần gọi, có thể lặp hoặc sót 1 người | Chấp nhận được; khi có nút Thích/Bỏ qua, người đã swipe tự biến mất khỏi danh sách |
| Gửi email OTP chờ khoảng 3 giây | Android cần hiện loading ở nút "Gửi mã" | Chấp nhận được |
| Toạ độ tỉnh/thành là gần đúng | Chỉ ảnh hưởng người không bật GPS | Chấp nhận được |
| Chưa có nút Thích/Bỏ qua, match, chat | Bảng đã có sẵn trong DB (`swipes`, `matches`, …) | T4–T5 |
