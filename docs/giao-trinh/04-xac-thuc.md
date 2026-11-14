# Chương 4. Xác thực

## Vì sao cần chương này

Mọi API trừ đăng ký / đăng nhập đều bắt đầu bằng câu hỏi "**ai** đang gọi?". Trả lời sai là lộ dữ liệu người khác. Chương này giải thích chuỗi: mật khẩu → bcrypt, đăng nhập → 2 loại token, token hết hạn → refresh, và những ca biên: tài khoản đã xóa, đổi mật khẩu, bị dò mật khẩu.

Code: [modules/auth/](../../src/modules/auth/), [lib/security.ts](../../src/lib/security.ts), [middlewares/auth.ts](../../src/middlewares/auth.ts), [middlewares/rate-limit.ts](../../src/middlewares/rate-limit.ts). Đi từng hàm đã có ở [giai-thich-code-api.md mục 5](../giai-thich-code-api.md#5-module-auth-modulesauth).

## 1. Đăng ký 3 bước và OTP

Theo Figma: nhập email → nhập mã 6 số nhận qua email → nhập họ tên + mật khẩu.

```
POST /auth/register/otp     { email }                   → tạo dòng email_otps, gửi mail      → { expiresIn: 300, resendAfter: 60 }
POST /auth/register/verify  { email, code }             → so hash, set verified_at           → { token }   (JWT tạm, 15 phút)
POST /auth/register         { registrationToken, fullName, password } → set used_at, tạo users + profiles → tokens đăng nhập
```

Vì sao có **token tạm** ở bước 2? Để bước 3 không thể bị gọi thẳng mà bỏ qua OTP. Token tạm là JWT loại `register` chứa `otp_id` và email; bước 3 chỉ nhận nếu dòng OTP đó đã `verified_at` và chưa `used_at` ([auth.service.ts](../../src/modules/auth/auth.service.ts), hàm `consumeStepToken`). Mỗi OTP dùng được đúng một lần (test: gọi bước 3 lần hai → 400 `INVALID_TOKEN`).

OTP được bảo vệ 4 lớp:

| Lớp | Giá trị | Mã lỗi |
|---|---|---|
| Hết hạn | 5 phút | `OTP_EXPIRED` |
| Nhập sai | tối đa 5 lần / mã | `OTP_INVALID` (`details.attemptsLeft`), rồi `OTP_TOO_MANY_ATTEMPTS` |
| Gửi lại | chờ 60 giây | `OTP_TOO_SOON` (`details.retryAfter`) |
| Số mã / giờ / email | 5 | `OTP_LIMIT` |

Mã không lưu thẳng mà lưu **HMAC-SHA256** với `JWT_SECRET` ([security.ts](../../src/lib/security.ts), `hashOtp`): lộ DB cũng không đọc được mã (6 số thì hash thường dò ngược được trong 1 giây, HMAC có khóa thì không).

`OTP_DEBUG=true` thì response bước 1 có thêm `devCode`: dùng cho Android test và cho bộ test tự động. **Tắt khi demo thật.**

## 2. Mật khẩu: bcrypt

```ts
// src/lib/security.ts:11
export const hashPassword = (password) => bcrypt.hash(password, 10);
export const verifyPassword = (password, hash) => bcrypt.compare(password, hash);
```

- Không bao giờ lưu mật khẩu thật. `bcrypt.hash` tạo chuỗi 60 ký tự chứa **salt ngẫu nhiên** + kết quả băm; hai người cùng mật khẩu `Cupid123` vẫn có hash khác nhau.
- Tham số `10` là "cost": băm mất ~60 ms. Cố ý **chậm** để kẻ lộ DB không thử được hàng tỉ mật khẩu / giây.
- Luật mật khẩu (Figma 10.2a): ≥ 8 ký tự, có chữ hoa và chữ số, tối đa 72 (bcrypt chỉ dùng 72 byte đầu). Kiểm tra bằng Zod `passwordField` ở [auth.schemas.ts](../../src/modules/auth/auth.schemas.ts).

## 3. Hai loại token sau đăng nhập

```json
{ "accessToken": "eyJhbGciOiJIUzI1NiJ9…", "accessTokenExpiresIn": 900, "refreshToken": "Qm9…(64 ký tự)" }
```

| | Access token | Refresh token |
|---|---|---|
| Là gì | JWT ký HS256 bằng `JWT_SECRET`, payload `{ sub: userId, typ: "access", exp }` | Chuỗi ngẫu nhiên 48 byte (base64url) |
| Sống | 15 phút | 30 ngày |
| Gửi kèm | mọi request: `Authorization: Bearer …` | chỉ `POST /auth/refresh` và `/auth/logout` |
| Server lưu gì | **không lưu**: chỉ cần kiểm tra chữ ký và hạn | bảng `refresh_tokens`: `token_hash` (SHA-256), `expires_at`, `revoked_at` |
| Thu hồi được không | không (nên mới để ngắn 15 phút) | có: set `revoked_at` |

Vì sao hai loại? Access token kiểm tra **không cần đụng DB** (chỉ xác minh chữ ký), rất nhanh, nhưng vì không lưu nên không thu hồi được → phải ngắn. Refresh token dài hạn nhưng **có lưu** nên thu hồi được khi đăng xuất / đổi mật khẩu / lộ.

**Xoay vòng** ([auth.service.ts:183-190](../../src/modules/auth/auth.service.ts#L183-L190)): mỗi lần `/auth/refresh`, token cũ bị `revoked_at`, phát cặp mới. Kẻ trộm được refresh token cũ dùng lại → 401 `INVALID_REFRESH_TOKEN`. Android phải **lưu cặp mới** sau mỗi lần refresh.

Luồng phía Android khi gặp 401 `TOKEN_EXPIRED`: gọi `/auth/refresh` → thay token → gọi lại request cũ. Thư viện OkHttp có `Authenticator` làm việc này tự động (app đã có `TokenAuthenticator.java`).

## 4. `authenticate()` và `requireAuth`: tài khoản đã xóa phải trả 401

```ts
// src/middlewares/auth.ts:10-18
export async function authenticate(token) {
  if (!token) throw new HttpError(401, "UNAUTHORIZED", "Chưa đăng nhập");
  const userId = await verifyAccessToken(token);               // sai chữ ký → INVALID_TOKEN, hết hạn → TOKEN_EXPIRED
  const exists = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!exists) throw new HttpError(401, "INVALID_TOKEN", "Tài khoản không còn tồn tại");
  return userId;
}
```

Vì sao có dòng `findUnique`? JWT tự nó **không biết** tài khoản đã bị xóa (chữ ký vẫn đúng, chưa hết hạn). Không có dòng này, request đi tới service, Prisma ném lỗi P2025 "record not found" → 500. Với dòng này: 401 → app gọi refresh (thất bại vì cascade đã xóa `refresh_tokens`) → về màn đăng nhập. Một câu `SELECT id` mỗi request là giá chấp nhận được.

Hàm được tách riêng (13/11) để **Socket.IO dùng chung**: handshake socket không có header `Authorization` mà có `auth.token`; cùng một hàm nên cùng luật, kể cả ca tài khoản đã xóa (chương 7).

`requireAuth` chỉ là lớp vỏ Express: lấy token từ header, gọi `authenticate`, cất `userId` vào `res.locals`; service đọc bằng `currentUserId(res)`.

## 5. Đăng xuất, đổi mật khẩu, quên mật khẩu

| Việc | Làm gì với `refresh_tokens` | Lý do |
|---|---|---|
| `POST /auth/logout { refreshToken }` | revoke **đúng token đó** | Chỉ đăng xuất máy này; máy khác vẫn đăng nhập |
| `POST /auth/password/change` (đã đăng nhập) | revoke **tất cả** của user, phát cặp mới cho máy hiện tại | Đổi mật khẩu thường vì nghi lộ: đá mọi máy khác ra |
| `POST /auth/password/reset` (quên) | revoke tất cả | Về màn đăng nhập trên mọi máy |

Đổi mật khẩu sai mật khẩu cũ trả **400** `WRONG_PASSWORD`, không phải 401: 401 sẽ làm Android tưởng hết phiên và tự đăng xuất.

Quên mật khẩu đi đúng 3 bước như đăng ký nhưng `purpose = RESET_PASSWORD`, token tạm loại `reset`. Token loại này **không** dùng được cho bước 3 của đăng ký và ngược lại (`verify()` kiểm tra `payload.typ`; test có ca này).

## 6. Rate limit: chặn dò mật khẩu và spam email

[middlewares/rate-limit.ts](../../src/middlewares/rate-limit.ts) (thư viện `express-rate-limit`), gắn vào từng route ở [auth.routes.ts](../../src/modules/auth/auth.routes.ts):

| Endpoint | Giới hạn / 15 phút / IP | Chặn gì |
|---|---|---|
| `POST /auth/login` | 10 | Dò mật khẩu |
| `POST /auth/*/otp` | 5 | Gửi email hàng loạt (mỗi lần là 1 email thật) |
| `POST /auth/*/verify` | 15 | Dò mã OTP (mỗi mã đã có giới hạn 5 lần sai riêng) |

Vượt → 429 đúng định dạng chung, kèm `details.retryAfter` (giây) và header `Retry-After`, `RateLimit` chuẩn:

```json
{ "error": { "code": "TOO_MANY_REQUESTS", "message": "Bạn đã đăng nhập quá nhiều lần, thử lại sau 15 phút", "details": { "retryAfter": 884 } } }
```

Hai điểm kỹ thuật:
- Đếm theo **IP thật**. Request đi qua Caddy nên Node chỉ thấy IP nội bộ của Caddy; `app.set("trust proxy", 1)` ở [app.ts](../../src/app.ts) bảo Express tin header `X-Forwarded-For` mà Caddy gắn. Thiếu dòng này, **mọi người dùng** bị tính chung một IP và cùng bị chặn.
- `RATE_LIMIT_ENABLED=false` để bộ test e2e (gọi đăng nhập hàng chục lần từ 127.0.0.1) không bị chặn; file `rate-limit.test.ts` bật lại để kiểm tra đúng ngưỡng.

Giới hạn theo IP có điểm yếu: cả phòng lab cùng Wi-Fi là một IP. Vì vậy ngưỡng để rộng (10 lần đăng nhập) và OTP còn có giới hạn theo email riêng.

## 7. Toàn cảnh một phiên

```
đăng nhập ──► access (15') + refresh (30d, DB)
   │ mỗi request: Bearer access ──► authenticate(): chữ ký? hạn? user còn? ──► userId
   │ access hết hạn ──► 401 TOKEN_EXPIRED ──► /auth/refresh ──► revoke cũ, cặp mới
   │ đăng xuất ──► revoke refresh của máy này
   │ đổi / quên mật khẩu ──► revoke mọi refresh
   └ tài khoản bị xóa ──► 401 INVALID_TOKEN dù access còn hạn
```

## Câu hỏi thầy có thể hỏi

**Em lưu mật khẩu thế nào?**
bcrypt cost 10, có salt ngẫu nhiên trong hash. Không lưu mật khẩu gốc; đăng nhập so bằng `bcrypt.compare`.

**JWT là gì, có an toàn không khi server không lưu?**
Chuỗi 3 phần header.payload.signature, ký HS256 bằng `JWT_SECRET`. Server không cần lưu vì ai sửa payload thì chữ ký sai. Điểm yếu là không thu hồi được, nên chỉ sống 15 phút; việc thu hồi giao cho refresh token có lưu DB.

**Refresh token để làm gì, vì sao lưu hash?**
Để lấy access token mới mà không bắt đăng nhập lại 15 phút một lần. Lưu SHA-256 để lộ DB cũng không dùng được; mỗi lần dùng là xoay vòng, token cũ vô hiệu.

**Người dùng bị xóa nhưng token còn hạn thì sao?**
`authenticate()` kiểm tra user còn tồn tại mỗi request → 401, app về màn đăng nhập. Có test tự động cho ca này.

**Chống brute force thế nào?**
bcrypt chậm (60 ms/lần) + rate limit 10 lần đăng nhập / 15 phút / IP (429 kèm `Retry-After`) + OTP tối đa 5 lần sai / mã.

**OTP gửi qua đâu, nếu Gmail lỗi thì sao?**
Nodemailer qua Gmail SMTP với App Password. Không cấu hình SMTP thì mã in ra log server; `OTP_DEBUG=true` thì trả trong response để test.
