# Chương 1. Bức tranh tổng thể

## Vì sao cần chương này

Khi thầy hỏi "em mô tả kiến trúc hệ thống", câu trả lời tốt không phải liệt kê công nghệ, mà là kể **một request đi từ ngón tay người dùng tới database và quay về** đi qua những gì, và **vì sao** mỗi tầng tồn tại. Chương này cho bạn bản đồ đó. Các chương sau phóng to từng ô.

## 1. Các khối và vị trí của chúng

```
   Điện thoại Android                       Azure VM "cupid-vps" (Ubuntu, 2 vCPU, 842 MB)
 ┌──────────────────────┐   HTTPS 443     ┌───────────────────────────────────────────────┐
 │ App Cupid (Java)     │ ──────────────► │  caddy:2  ──► api (Node 24, Express, :3000)   │
 │  Retrofit (REST)     │  wss:// (socket)│   (TLS,     │        │                        │
 │  socket.io-client    │ ◄────────────── │   proxy)    │        ▼                        │
 │  Firebase Messaging  │                 │             │   db (PostgreSQL 17) ── volume  │
 └──────────┬───────────┘                 └─────────────┼─────────────────────────────────┘
            │ push                                      │ HTTPS ra ngoài
            ▼                                           ▼
   Google FCM ◄─────────────────────────── firebase-admin (khóa service account)
                                            Cloudinary  ◄── ảnh hồ sơ / chat / bài viết
                                            Gmail SMTP  ◄── email OTP
```

| Khối | Chạy ở đâu | Việc duy nhất của nó |
|---|---|---|
| **App Android** | điện thoại | Giao diện. Gọi REST bằng Retrofit, nghe realtime bằng socket.io-client, nhận push bằng Firebase Messaging |
| **Caddy** | container trên VPS, mở cổng 80/443 | Nhận HTTPS từ internet, tự xin chứng chỉ Let's Encrypt, chuyển request sang `api:3000` dạng HTTP thường. WebSocket đi qua luôn |
| **API (Express)** | container `api` | Toàn bộ nghiệp vụ: kiểm tra token, kiểm tra dữ liệu, áp luật (ai chat được với ai), đọc ghi DB, phát socket, gọi dịch vụ ngoài |
| **PostgreSQL** | container `db`, không mở cổng ra ngoài | Lưu mọi thứ. Chỉ `api` trong cùng mạng Docker nối tới được |
| **Cloudinary** | dịch vụ ngoài (free) | Lưu ảnh. DB chỉ lưu URL và `publicId` |
| **Gmail SMTP** | dịch vụ ngoài | Gửi email OTP |
| **Firebase Cloud Messaging** | dịch vụ ngoài | Đẩy push tới điện thoại. Backend chỉ nói với Google, Google nói với máy |

Ba nguyên tắc giữ cho mọi thứ đơn giản:

1. **Một cửa vào**: internet chỉ chạm được Caddy. API và DB đứng sau.
2. **Trạng thái nằm trong DB** (và Cloudinary). Container `api` có thể xóa, build lại bất kỳ lúc nào; chỉ `db` có volume dữ liệu.
3. **Ngoại lệ duy nhất**: ai đang online và ai đang gõ chỉ nằm trong RAM của `api` (Socket.IO), vì nó thay đổi mỗi giây và mất đi cũng không sao.

## 2. Mã nguồn tương ứng

```
src/
├─ server.ts            tạo HTTP server, gắn Socket.IO vào cùng cổng, tắt êm khi nhận SIGTERM
├─ app.ts               lắp middleware → route → Swagger → 404 → error handler
├─ routes.ts            gắn router từng module vào /api/v1
├─ config/env.ts        đọc .env, kiểm tra bằng Zod, thiếu biến bắt buộc thì dừng ngay
├─ lib/                 công cụ dùng chung, không biết gì về HTTP
│  ├─ prisma.ts         1 PrismaClient cho cả app
│  ├─ relationship.ts   luật cặp đôi: orderPair, isBlockedEither, canChat, chatPartnerIds
│  ├─ security.ts       bcrypt, JWT, OTP, refresh token
│  ├─ push.ts           Firebase Cloud Messaging
│  ├─ cloudinary.ts, mailer.ts, zod.ts, openapi.ts, http-error.ts
├─ middlewares/
│  ├─ auth.ts           authenticate(token) + requireAuth
│  ├─ rate-limit.ts     giới hạn đăng nhập / OTP theo IP
│  └─ error-handler.ts  mọi lỗi → { error: { code, message } }
├─ realtime/socket.ts   Socket.IO: xác thực, room user:<id>, presence, typing, emitToUser()
└─ modules/<tên>/       mỗi tính năng một thư mục: *.routes.ts (HTTP), *.service.ts (nghiệp vụ), *.schemas.ts (hình dạng dữ liệu)
```

Một module điển hình, lấy `chat` làm ví dụ:

| File | Trả lời câu hỏi | Ví dụ |
|---|---|---|
| [chat.schemas.ts](../../src/modules/chat/chat.schemas.ts) | Android gửi gì, server trả gì? | `SendMessageBody = { type, content?, mediaUrl? }` |
| [chat.routes.ts](../../src/modules/chat/chat.routes.ts) | Đường dẫn nào, kiểm tra dữ liệu, gọi service nào, mã HTTP nào? Khai báo Swagger | `POST /conversations/:id/messages` |
| [chat.service.ts](../../src/modules/chat/chat.service.ts) | Luật nghiệp vụ và truy vấn DB | `sendMessage()` kiểm tra `canChat` rồi lưu tin, phát socket, push |

Route **mỏng**, service **không biết Express**. Nhờ vậy `sendMessage()` có thể gọi từ route, từ script seed, hay từ test mà không cần giả lập request.

## 3. Hành trình của một request

Ví dụ thật: Ngọc Trâm gửi tin "Sáng chủ nhật được nè ☕" cho Hoàng Phúc.

```mermaid
sequenceDiagram
    participant A as App (Trâm)
    participant C as Caddy
    participant E as app.ts (middleware)
    participant R as chat.routes.ts
    participant S as chat.service.ts
    participant D as PostgreSQL
    participant IO as Socket.IO
    participant B as App (Phúc)

    A->>C: POST /api/v1/conversations/8c1f…/messages (HTTPS, Bearer token)
    C->>E: chuyển sang api:3000 (HTTP)
    E->>E: morgan ghi log → helmet → cors → express.json đọc body
    E->>R: apiRouter "/conversations" → conversationsRouter
    R->>R: requireAuth: authenticate(token) → userId của Trâm
    R->>R: SendMessageBody.parse(body) (sai → ZodError → 400)
    R->>S: sendMessage(userId, conversationId, input)
    S->>D: hội thoại có Trâm không? (404 nếu không)
    S->>D: canChat(Trâm, Phúc)? match còn / bạn bè, không chặn (403 nếu không)
    S->>D: transaction: INSERT messages + UPDATE conversations.last_message_at
    S->>IO: emitToUser(Phúc, "message:new"), emitToUser(Trâm, "message:new")
    IO-->>B: message:new (nếu Phúc đang mở app)
    S->>S: Phúc offline? → void sendPush(...) chạy nền
    S-->>R: Message
    R-->>A: 201 JSON
```

Bảy bước cố định cho **mọi** request có đăng nhập:

| Bước | Ở đâu | Nếu hỏng thì |
|---|---|---|
| 1. Caddy giải mã HTTPS | container caddy | Chứng chỉ hỏng → trình duyệt báo không an toàn |
| 2. Middleware chung | [app.ts](../../src/app.ts) | Body quá 1 MB → 413; JSON hỏng → 400 `INVALID_JSON` |
| 3. Khớp route | [routes.ts](../../src/routes.ts) + `*.routes.ts` | Không khớp → `notFound` → 404 |
| 4. `requireAuth` | [middlewares/auth.ts](../../src/middlewares/auth.ts) | 401 `UNAUTHORIZED` / `TOKEN_EXPIRED` / `INVALID_TOKEN` |
| 5. Zod `parse` | trong route | 400 `VALIDATION_ERROR` với `details[].field` |
| 6. Service + Prisma | `*.service.ts` | `throw new HttpError(403, "CHAT_NOT_ALLOWED", …)` |
| 7. Error handler | [middlewares/error-handler.ts](../../src/middlewares/error-handler.ts) | Mọi lỗi thành `{ error: { code, message, details? } }`; lỗi lạ → 500 `INTERNAL_ERROR` + log |

Hai chỗ hay bị hỏi:

- **Vì sao không try/catch trong route?** Express 5 tự bắt promise bị reject của handler `async` và chuyển cho `errorHandler`. Code route sạch, và chắc chắn không có lỗi nào "lọt" ra ngoài định dạng chung.
- **Vì sao Swagger không bao giờ lệch với code?** Vì cùng một schema Zod vừa dùng để `parse()` body, vừa đưa vào `registry.registerPath()` để sinh `/docs/openapi.json` ([lib/openapi.ts](../../src/lib/openapi.ts)). Sửa schema là sửa cả hai.

## 4. Hai kênh về phía điện thoại

| Kênh | Khi nào dùng | Ví dụ |
|---|---|---|
| **Response của REST** | Trả lời chính request đó | Gửi tin → 201 kèm tin vừa lưu |
| **Socket.IO** (`realtime/socket.ts`) | Báo cho **người khác** đang mở app, hoặc máy khác của chính mình | Phúc nhận `message:new`; máy tablet của Trâm cũng nhận để đồng bộ |
| **Push FCM** (`lib/push.ts`) | Người đó **không** mở app | Phúc tắt app → điện thoại hiện "Ngọc Trâm: Sáng chủ nhật được nè ☕" |

Quy tắc chọn kênh trong code chat ([chat.service.ts:165-167](../../src/modules/chat/chat.service.ts#L165-L167)): luôn phát socket cho cả hai; chỉ push khi người nhận không có kết nối socket.

## Câu hỏi thầy có thể hỏi

**Vì sao cần Caddy, sao không để Node mở cổng 443 luôn?**
Caddy làm việc TLS tốt hơn: tự xin và gia hạn chứng chỉ Let's Encrypt, cấu hình 2 dòng ([Caddyfile](../../Caddyfile)). Node chỉ cần lo nghiệp vụ. Sau này muốn thêm trang web admin cũng chỉ thêm một dòng vào Caddyfile.

**Database có mở ra internet không?**
Không. Service `db` trong [docker-compose.prod.yml](../../docker-compose.prod.yml) không có `ports`, chỉ `api` trong cùng mạng Docker gọi được bằng tên `db`. Bên ngoài chỉ thấy 22, 80, 443.

**Realtime làm bằng gì, vì sao vẫn còn REST?**
Socket.IO trên cùng server. Gửi vẫn qua REST vì cần mã lỗi rõ (403 khi hết quyền chat), test được bằng Postman, và Android dùng lại Retrofit. Socket chỉ để server **đẩy** xuống.

**Nếu server khởi động lại thì mất gì?**
Chỉ mất trạng thái online / đang gõ trong RAM. Tin nhắn, match, mọi thứ khác nằm trong PostgreSQL (volume `cupid_db_data`), ảnh nằm trên Cloudinary.

**Em kiểm tra dữ liệu đầu vào ở đâu?**
Ở route bằng Zod (`schema.parse(req.body)`); lỗi được đổi thành 400 kèm từng field sai. Luật nghiệp vụ (vd đã vuốt rồi) kiểm tra ở service và ném `HttpError` với mã riêng (409 `ALREADY_SWIPED`).
