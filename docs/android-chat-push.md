# Chat realtime, push, thông báo: phía Android cần làm gì

Giai đoạn 2 (16–22/11/2026). Hợp đồng đầy đủ ở Swagger: `https://cupid-nhom5.eastasia.cloudapp.azure.com/docs`, nhóm **Chat**, **Thông báo**.

Mọi API cần header `Authorization: Bearer <accessToken>`, gốc `/api/v1`. Socket dùng cùng accessToken.

## Nguyên tắc: gửi qua REST, nhận qua socket

- **Gửi** tin nhắn, đánh dấu đã xem, mở hội thoại: gọi **REST** như mọi API khác (Retrofit).
- **Nhận** tin mới, đã xem, đang gõ, online/offline: nghe **Socket.IO**.
- Lý do: REST có mã lỗi rõ (403 khi không còn quyền chat), dễ retry, Postman test được. Socket chỉ để server đẩy xuống cho nhanh.

Khi mở màn chat: gọi `GET /conversations/{id}/messages` lấy 30 tin mới nhất, rồi nghe `message:new` để nối tiếp. Khi socket mất kết nối và nối lại, gọi lại REST để lấy tin bị lỡ.

## API

| Màn / nút | Gọi | Kết quả |
|---|---|---|
| Danh sách chat | `GET /conversations?limit=20&offset=0` | `{ items, hasMore }`, mới nhất lên đầu |
| Bấm "Nhắn tin" ở match / bạn bè / hồ sơ | `POST /conversations { "userId": "<id>" }` | 200 (đã có) hoặc 201 (vừa tạo), trả một `ConversationItem` |
| Mở màn chat, kéo lên xem tin cũ | `GET /conversations/{id}/messages?limit=30&before=<nextCursor>` | `{ items, hasMore, nextCursor }`, mới nhất trước |
| Gửi chữ / emoji | `POST /conversations/{id}/messages { "type": "TEXT", "content": "Chào 👋" }` | 201, trả `Message` |
| Gửi ảnh | 1. `POST /chat/images` (multipart, field `image`) → `{ url }` 2. `POST .../messages { "type": "IMAGE", "mediaUrl": url }` | 201 |
| Đã xem | `POST /conversations/{id}/read` | `{ markedCount, readAt }` |
| Lưu FCM token | `POST /me/devices { "token": "<fcm token>" }` | 204 |
| Xóa FCM token (trước đăng xuất) | `DELETE /me/devices/{token}` | 204 |
| Màn Thông báo | `GET /notifications?limit=20&offset=0` | `{ items, unreadCount, hasMore }` |
| Đánh dấu đã đọc | `POST /notifications/read {}` hoặc `{ "ids": [...] }` | `{ unreadCount }` |

`GET /matches` giờ điền `conversationId` khi hai người đã có hội thoại; `null` thì gọi `POST /conversations` lúc bấm Nhắn tin.

### `ConversationItem`

```json
{
  "id": "<conversationId>",
  "user": { "...UserCard người kia..." },
  "lastMessage": { "...Message..." } ,
  "unreadCount": 2,
  "isOnline": true,
  "lastActiveAt": "2026-11-16T09:12:00.000Z",
  "canChat": true,
  "isMatched": true,
  "lastMessageAt": "2026-11-16T09:12:00.000Z",
  "createdAt": "2026-11-15T20:00:00.000Z"
}
```

- `lastMessage` là `null` khi chưa có tin.
- `canChat = false`: đã hủy match và không là bạn bè. Vẫn xem được lịch sử, nhưng ô nhập nên bị khóa với dòng "Không thể nhắn tin"; gửi sẽ bị 403.
- `isMatched` (thêm 12/12): `true` khi đang match với người kia. Bạn bè chưa match (kể cả khi mình vừa gửi Ghép đôi mà họ chưa thích lại) là `false` dù `canChat = true`. Tab Ghép đôi chỉ liệt kê và đếm badge cho hội thoại `isMatched`; hội thoại của bạn bè nằm ở tab Bạn bè.
- `isOnline`: người kia đang mở app. `lastActiveAt` để hiện "Hoạt động 5 phút trước" khi offline.

### `Message`

```json
{
  "id": "…", "conversationId": "…", "senderId": "…",
  "type": "TEXT", "content": "Chào 👋", "mediaUrl": null,
  "createdAt": "2026-11-16T09:12:00.000Z", "readAt": null
}
```

`type` là `TEXT` (gồm emoji) hoặc `IMAGE` (`content` null, `mediaUrl` có). `readAt` khác `null` nghĩa là người nhận đã xem: tin **của tôi** có `readAt` thì hiện "Đã xem". So `senderId` với id của tôi để xếp trái / phải.

### Phân trang tin nhắn (con trỏ)

```
GET .../messages?limit=30               → items (mới nhất trước), hasMore, nextCursor
GET .../messages?limit=30&before=<nextCursor>  → 30 tin cũ hơn
...tới khi hasMore = false
```

Không dùng `offset` vì tin mới liên tục được thêm vào, offset sẽ trùng / sót. `before` là id của tin **cũ nhất** đang có trên màn.

## Socket.IO

Thư viện: `io.socket:socket.io-client:2.1.2` (Socket.IO 4.x phía server; bản 2.x của Java client tương thích).

```java
IO.Options opts = IO.Options.builder()
        .setAuth(Collections.singletonMap("token", accessToken))
        .setTransports(new String[]{ "websocket" })
        .setReconnection(true)
        .build();
Socket socket = IO.socket(URI.create("https://cupid-nhom5.eastasia.cloudapp.azure.com"), opts);

socket.on(Socket.EVENT_CONNECT, args -> { /* đã kết nối */ });
socket.on(Socket.EVENT_CONNECT_ERROR, args -> {
    // args[0] là EngineIOException / JSONObject; message là mã lỗi: TOKEN_EXPIRED, INVALID_TOKEN, UNAUTHORIZED
});
socket.on("message:new", args -> { JSONObject msg = (JSONObject) args[0]; ... });
socket.connect();
```

Chỉ cần **một** socket cho cả app (mở khi vào màn chính sau đăng nhập, đóng khi đăng xuất), vì server gửi mọi sự kiện của người dùng vào một room `user:<id>`. Mở app trên 2 máy thì cả 2 đều nhận.

**Token hết hạn khi socket đang mở:** accessToken sống 15 phút nhưng socket đã kết nối thì **không bị ngắt** khi token hết hạn. Token chỉ được kiểm tra lúc bắt tay (connect / reconnect). Vì vậy:

1. Trước mỗi lần `connect()` hoặc khi nhận `connect_error` với `TOKEN_EXPIRED`, gọi `/auth/refresh` lấy token mới, đặt lại `opts.auth` (hoặc `socket.io().opts.auth`) rồi `connect()` lại.
2. Nhận `connect_error` với `INVALID_TOKEN` hoặc `UNAUTHORIZED` sau khi đã refresh: phiên đăng nhập hỏng, về màn Đăng nhập.

### Sự kiện server đẩy xuống

| Sự kiện | Khi nào | Payload |
|---|---|---|
| `message:new` | Có tin mới trong hội thoại của tôi (kể cả tin **tôi** gửi từ máy khác) | `Message` (xem trên) |
| `message:read` | Người kia vừa xem tin của tôi | `{ "conversationId", "readerId", "readAt", "count" }` |
| `typing` | Người kia đang gõ / ngừng gõ | `{ "conversationId", "userId", "isTyping": true\|false }` |
| `presence` | Người đang match / bạn bè với tôi vừa online hoặc offline | `{ "userId", "online": true\|false, "lastActiveAt" }` |

Xử lý gợi ý:

- `message:new`: nếu đang mở đúng hội thoại thì thêm vào cuối danh sách rồi gọi `POST /conversations/{id}/read`; không thì tăng `unreadCount` của hội thoại đó ở danh sách chat và đẩy nó lên đầu.
- `message:read`: đổi mọi tin của tôi trong hội thoại đó có `readAt == null` thành `readAt` nhận được; hiện "Đã xem" dưới tin cuối.
- `typing`: hiện "Đang nhập..." khi `isTyping = true`; tự ẩn sau ~3 giây nếu không nhận `isTyping = false`.
- `presence`: đổi chấm xanh của người đó ở danh sách chat / màn chat.

### Sự kiện client gửi lên

| Sự kiện | Khi nào | Payload |
|---|---|---|
| `typing:start` | Người dùng bắt đầu gõ (gửi 1 lần, không gửi mỗi ký tự) | `{ "conversationId": "<id>" }` |
| `typing:stop` | Ngừng gõ ~2 giây hoặc vừa gửi tin | `{ "conversationId": "<id>" }` |

```java
socket.emit("typing:start", new JSONObject().put("conversationId", conversationId));
```

Server chỉ chuyển cho người kia nếu tôi là thành viên hội thoại và hai người còn quyền chat; sai thì lặng lẽ bỏ qua.

## Push (FCM)

Firebase project `cupid-app-c313c`, `google-services.json` đã có trong app. Backend giữ khóa service account.

**Gửi token lên server:**

```java
FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token ->
        api.registerDevice(new DeviceRequest(token)).enqueue(...));   // POST /me/devices
```

Gọi sau khi đăng nhập thành công **và** trong `onNewToken()` của `FirebaseMessagingService`. Token thuộc tài khoản khác (đăng nhập tài khoản khác trên cùng máy) thì server tự chuyển chủ.

**Trước khi đăng xuất:** `DELETE /me/devices/{token}` để máy không nhận push của tài khoản cũ, rồi mới gọi `/auth/logout`.

**Nội dung push:** mỗi push có `notification` (title, body: hệ thống tự hiện khi app ở nền) và `data` (chuỗi) để mở đúng màn khi bấm:

| `data.type` | Các khóa khác | Mở màn |
|---|---|---|
| `NEW_MATCH` | `matchId`, `userId` (người kia) | Danh sách match hoặc dialog "It's a match!" |
| `NEW_LIKE` | `userId` (người vừa thích mình) | Màn "Ai đã thích bạn" (`GET /likes/received`, xem android-swipe-match.md) |
| `NEW_MESSAGE` | `conversationId`, `senderId` | Màn chat của hội thoại đó |
| `FRIEND_REQUEST` | `actorId`, `friendshipId` | Màn lời mời kết bạn (giai đoạn 3) |
| `FRIEND_ACCEPTED` | `actorId`, `friendshipId` | Hồ sơ người đó (giai đoạn 3) |
| `POST_COMMENT`, `POST_REACTION` | `actorId`, `postId` | Bài viết đó (giai đoạn 3) |

Server đặt `android.notification.channelId = "cupid_default"`: app phải tạo `NotificationChannel` id `cupid_default` lúc khởi động, nếu không Android 8+ sẽ không hiện push.

Khi app đang **mở**, `onMessageReceived()` được gọi thay vì tự hiện: với `NEW_MESSAGE` đang ở đúng màn chat thì bỏ qua (socket đã cập nhật), còn lại tự tạo notification.

**Ngoại lệ, push cuộc gọi** (`INCOMING_CALL`, `MISSED_CALL`, `CALL_CANCELLED`): dạng **data-only**, không có `notification`, `title` / `body` nằm trong `data`. `onMessageReceived()` luôn được gọi kể cả khi app đã tắt, app tự hiện. Chi tiết: [android-video-call.md](android-video-call.md), mục Push FCM.

Tin nhắn mới **chỉ push**, không có trong `GET /notifications` (màn chat đã có số chưa đọc riêng). Danh sách thông báo gồm match mới, kết bạn, bình luận, cảm xúc.

## Mã lỗi cần xử lý

| HTTP | `code` | Khi nào | App nên |
|---|---|---|---|
| 403 | `CHAT_NOT_ALLOWED` | Không còn match và không là bạn bè, hoặc có chặn | Khóa ô nhập, báo "Không thể nhắn tin" |
| 404 | `CONVERSATION_NOT_FOUND` | Hội thoại không tồn tại hoặc không phải của tôi | Về danh sách chat |
| 404 | `USER_NOT_FOUND` | `POST /conversations` với người đã xóa tài khoản | |
| 400 | `CANNOT_CHAT_SELF` | Lỗi code phía app | |
| 400 | `INVALID_CURSOR` | `before` không phải tin trong hội thoại này | Tải lại từ đầu (không `before`) |
| 400 | `VALIDATION_ERROR` | TEXT thiếu `content`, IMAGE thiếu `mediaUrl`, quá 2000 ký tự | |
| 400 | `FILE_REQUIRED`, `FILE_TOO_LARGE`, `INVALID_FILE_TYPE` | Ảnh chat thiếu / > 5 MB / không phải ảnh | |
| 503 | `UPLOAD_NOT_CONFIGURED` | Server chưa cấu hình Cloudinary (chỉ máy dev) | |

## Hành vi cần biết

- **Chặn** hoặc **hủy match** giữa lúc đang chat: tin gửi tiếp bị 403 ngay, lịch sử vẫn đọc được. Hội thoại với người có chặn **biến khỏi** `GET /conversations`. Bỏ chặn không làm match quay lại, nên vẫn 403 tới khi hai người là bạn bè hoặc match lại.
- **Bạn bè** (giai đoạn 3) cũng chat được dù không match: luật là match **hoặc** bạn bè.
- Tin **tôi** gửi cũng về qua `message:new`: nếu đã thêm vào danh sách lúc bấm Gửi (optimistic) thì so `id` để không hiện 2 lần.
- `POST /conversations/{id}/read` lúc không có tin mới trả `markedCount: 0`, không lỗi.
- Hai người cùng bấm "Nhắn tin" một lúc vẫn ra đúng một hội thoại.
