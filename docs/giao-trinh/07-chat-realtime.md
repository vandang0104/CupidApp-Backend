# Chương 7. Chat realtime

## Vì sao cần chương này

Chat là P0 và là tính năng "sống" nhất khi demo: gõ bên này, bên kia hiện ngay. Để làm được thế cần một kênh khác HTTP. Chương này giảng WebSocket / Socket.IO, cách kết hợp với REST, và các chi tiết người dùng nhìn thấy: đã xem, đang gõ, online, cuộn lịch sử.

Code: [realtime/socket.ts](../../src/realtime/socket.ts), [modules/chat/](../../src/modules/chat/). Bàn giao Android (payload từng sự kiện): [android-chat-push.md](../android-chat-push.md).

## 1. HTTP và WebSocket khác nhau thế nào

| | HTTP (REST) | WebSocket |
|---|---|---|
| Ai mở lời | Luôn là **client** hỏi, server trả, rồi đóng | Client bắt tay một lần, sau đó **hai bên gửi bất kỳ lúc nào** |
| Server báo cho client việc mới | Không được; client phải hỏi lại định kỳ (polling) | Được: server `emit`, client nhận ngay |
| Chi phí | Mỗi lần hỏi là một kết nối + header | Một kết nối giữ lâu, mỗi tin vài chục byte |
| Trạng thái | Không (stateless) | Có: server biết ai đang nối |

Polling 3 giây một lần với 100 người là 2.000 request / phút toàn trả "không có gì mới". WebSocket: 100 kết nối ngủ, chỉ chạy khi có tin.

**Socket.IO** là thư viện trên WebSocket thêm: tự kết nối lại khi rớt, ping/pong phát hiện mất mạng, **sự kiện có tên** (`"message:new"` thay vì tự parse chuỗi), **room** (nhóm kết nối để phát một lần), và tự lùi về HTTP long-polling khi WebSocket bị chặn. Android dùng `socket.io-client-java`. Caddy chuyển WebSocket mặc định nên `wss://cupid-nhom5…` chạy không cần cấu hình thêm (smoke test 13/11 xác nhận).

## 2. Nguyên tắc thiết kế: gửi qua REST, nhận qua socket

```
Trâm gửi tin ──POST /conversations/:id/messages──► API lưu DB ──emit message:new──► room Phúc (mọi máy của Phúc)
                                                       │                        └──► room Trâm (máy khác của Trâm)
                                                       └── Phúc offline? ──► push FCM
```

Vì sao không `emit("send")` thẳng qua socket?

| Lý do | Giải thích |
|---|---|
| Mã lỗi rõ | Hết quyền chat → 403 `CHAT_NOT_ALLOWED` với message tiếng Việt; qua socket phải tự chế giao thức lỗi |
| Tin cậy | HTTP có response: 201 là chắc chắn đã lưu. Socket emit là "bắn rồi quên" |
| Test được | Postman, Swagger, bộ test e2e dùng HTTP; Android dùng lại Retrofit, interceptor refresh token |
| Một chỗ kiểm tra | `requireAuth`, Zod, `canChat` đã có ở REST |

Socket chỉ nhận từ client 2 sự kiện nhẹ không cần lưu: `typing:start`, `typing:stop`.

## 3. Socket.IO ở server: `realtime/socket.ts`

**Gắn vào cùng cổng** ([server.ts](../../src/server.ts)): `createServer(app)` rồi `initSocket(server)`. Một cổng 3000 phục vụ cả REST và socket, Caddy không cần biết gì thêm.

**Xác thực lúc bắt tay** ([socket.ts:41-52](../../src/realtime/socket.ts#L41-L52)):

```ts
io.use(async (socket, next) => {
  try { socket.data.userId = await authenticate(socket.handshake.auth?.token); next(); }
  catch (err) { const e = new Error(code); e.data = { code, message }; next(e); }   // client nhận connect_error
});
```

Cùng hàm `authenticate()` với REST (chương 4): token sai / hết hạn / tài khoản đã xóa đều bị từ chối với `connect_error` mang `data.code`. Token chỉ kiểm tra **lúc kết nối**: socket đã mở không bị ngắt khi access token hết hạn sau 15 phút; Android phải refresh trước khi `connect()` lại.

**Room `user:<id>`** ([socket.ts:60](../../src/realtime/socket.ts#L60)): mỗi kết nối vào room của chủ nó. Một người mở app trên điện thoại và tablet → 2 kết nối cùng room. `emitToUser(userId, event, payload)` = `io.to("user:" + id).emit(...)`: phát tới **mọi máy** của người đó, không cần biết họ có mấy kết nối. Module chat chỉ gọi hàm này.

**Online / offline** ([socket.ts:62-78](../../src/realtime/socket.ts#L62-L78)): `Map<userId, số kết nối>` trong RAM.

```
connect:    count++ ; count === 1  → broadcastPresence(online)
disconnect: count-- ; count === 0  → broadcastPresence(offline), ghi users.last_active_at
```

Đóng 1 trong 2 máy chưa offline (test "A còn 2 kết nối"). `presence` chỉ phát tới `chatPartnerIds(userId)`: người đang match hoặc bạn bè, không chặn, vì người lạ không có quyền biết bạn online. Trạng thái này **không lưu DB**: server khởi động lại thì Map rỗng, client tự kết nối lại và điền lại.

**Typing** ([socket.ts:93-109](../../src/realtime/socket.ts#L93-L109)): nhận `typing:start { conversationId }` → kiểm tra tôi là thành viên hội thoại và `canChat` → `emitToUser(người kia, "typing", { conversationId, userId, isTyping: true })`. Sai thì lặng lẽ bỏ qua (không có gì để trả).

## 4. Chat REST: `modules/chat`

### Hội thoại

`POST /conversations { userId }` ([chat.service.ts](../../src/modules/chat/chat.service.ts), `getOrCreateConversation`): kiểm tra `canChat` → 403; `findUnique` theo `orderPair` → có thì 200; không thì `upsert` → 201. `upsert` thay vì `create` để hai người cùng bấm "Nhắn tin" một lúc không ai bị lỗi unique.

`GET /conversations`: sắp `last_message_at DESC NULLS LAST` (hội thoại chưa có tin xuống cuối), ẩn người có chặn. Mỗi dòng cần 5 thứ, lấy bằng **5 truy vấn cho cả trang** chứ không phải 5 × N ([chat.service.ts:39-57](../../src/modules/chat/chat.service.ts#L39-L57)):

| Thứ | Cách lấy |
|---|---|
| thẻ người kia | `loadCards()` |
| tin cuối | `findMany` sắp mới nhất + `distinct: ["conversationId"]` |
| số chưa đọc | `groupBy conversationId` với `senderId <> tôi AND readAt IS NULL` |
| `isOnline` | Map trong RAM |
| `canChat` | `chatPartnerIds(tôi)` một lần, rồi `Set.has` |

### Gửi tin ([chat.service.ts:146-169](../../src/modules/chat/chat.service.ts#L146-L169))

1. Hội thoại có tôi? không → 404 `CONVERSATION_NOT_FOUND`.
2. `canChat(tôi, người kia)`? không → 403 **mỗi lần gửi**, nên bị chặn / hủy match giữa lúc đang chat là tin tiếp theo bị từ chối ngay.
3. Transaction: `INSERT messages` + `UPDATE conversations.last_message_at` (để danh sách chat sắp đúng).
4. `emitToUser` cho **cả hai** room (người gửi cũng nhận để máy khác của họ đồng bộ; Android so `id` để không hiện 2 lần).
5. Người nhận không online → `void pushNewMessage(...)`: chạy nền, response không chờ FCM.

Emoji là chữ Unicode bình thường → `type: TEXT`. Ảnh: tải lên trước qua `POST /chat/images` (Cloudinary thư mục `cupid/chat`) rồi gửi `type: IMAGE, mediaUrl`. Zod `refine` bắt TEXT phải có `content`, IMAGE phải có `mediaUrl` ([chat.schemas.ts](../../src/modules/chat/chat.schemas.ts)).

### Đã xem (seen) ([chat.service.ts:178-193](../../src/modules/chat/chat.service.ts#L178-L193))

`POST /conversations/:id/read`: một câu `updateMany` đặt `read_at = now()` cho mọi tin **của người kia** chưa đọc. `count > 0` thì phát `message:read { conversationId, readerId, readAt, count }` cho cả hai. Android: khi mở màn chat và mỗi lần nhận `message:new` trong lúc đang mở thì gọi; người kia đổi tin của mình thành "Đã xem". Lưu theo **từng tin** (`messages.read_at`) chứ không theo hội thoại, nên biết chính xác tin nào đã xem.

## 5. Phân trang con trỏ, khác offset thế nào

Lịch sử tin dùng `before=<messageId>` thay `offset`:

```
tin:   t50 t49 t48 … t21 | t20 … t1          (mới nhất trước)
GET ?limit=30            → t50…t21, nextCursor = t21
GET ?limit=30&before=t21 → t20…t1,  hasMore false
```

Với `offset`, nếu giữa hai lần gọi có **3 tin mới**, trang 2 (`offset=30`) sẽ lặp lại 3 tin cuối trang 1 và sót 0 tin; xóa tin thì ngược lại, sót. Con trỏ nói "cho tôi những tin **cũ hơn tin t21**", không phụ thuộc có bao nhiêu tin mới chèn vào đầu.

Cài đặt ([chat.service.ts:122-137](../../src/modules/chat/chat.service.ts#L122-L137)): tìm `createdAt` của tin `before` (phải thuộc hội thoại này, không thì 400 `INVALID_CURSOR`), rồi

```ts
where: { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] },
orderBy: [{ createdAt: "desc" }, { id: "desc" }]
```

Điều kiện thứ hai xử lý hai tin **cùng mili-giây**: so thêm `id` để không trùng, không sót. Index `(conversation_id, created_at)` làm câu này nhanh dù hội thoại có hàng vạn tin. Test gửi 25 tin, lấy trang 10 → đúng 3 trang, đủ 25, không trùng.

Khám phá và danh sách match vẫn dùng `offset` vì chúng không bị chèn tin liên tục.

## 6. Luật `canChat` trong từng ca

| Tình huống | `POST /conversations` | Gửi tin | Danh sách chat | Lịch sử |
|---|---|---|---|---|
| Đang match | 201/200 | 201 | hiện, `canChat: true` | đọc được |
| Bạn bè, không match | 201/200 | 201 | hiện | đọc được |
| Hủy match, không là bạn | 403 | 403 | hiện, `canChat: false` | đọc được |
| Có chặn | 403 | 403 | **ẩn** | đọc được (nếu biết id) |
| Người lạ | 403 | 404 (không có hội thoại) | | |

Bộ test có từng dòng trên ([tests/chat.test.ts](../../tests/chat.test.ts)).

## Câu hỏi thầy có thể hỏi

**Realtime dùng công nghệ gì, vì sao chọn?**
Socket.IO trên WebSocket: tự kết nối lại, có room, có tên sự kiện, có thư viện Java chính thức; gắn cùng cổng với REST nên không cần thêm server.

**Server biết gửi tin cho ai bằng cách nào?**
Mỗi kết nối sau khi xác thực vào room `user:<id>`. Phát tới room là tới mọi máy của người đó.

**Vì sao gửi tin qua REST mà không qua socket?**
Để có mã lỗi (403 khi hết quyền), có response xác nhận đã lưu, test được bằng Postman, và dùng lại toàn bộ lớp xác thực / validate của REST. Socket chỉ để server đẩy xuống.

**Trạng thái online lưu ở đâu?**
Trong RAM (Map số kết nối). Về 0 thì ghi `last_active_at` vào DB để hiện "hoạt động x phút trước". Chỉ phát `presence` cho người có quyền chat với nhau.

**"Đã xem" làm thế nào?**
`read_at` trên từng tin. Người nhận gọi `/read` → `UPDATE … WHERE sender <> tôi AND read_at IS NULL` → phát `message:read` cho người gửi.

**Phân trang tin nhắn vì sao không dùng offset?**
Tin mới chèn vào đầu liên tục làm offset lặp / sót. Con trỏ `before=<id>` lấy tin cũ hơn một mốc, ổn định; so thêm `id` khi cùng thời điểm.

**Nếu đang chat mà bị chặn?**
Tin tiếp theo bị 403 ngay vì `canChat` kiểm tra mỗi lần gửi; hội thoại biến khỏi danh sách; bỏ chặn không tự chat lại được (match không quay lại).
