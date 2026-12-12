# Android: đọc file này đầu tiên

Bàn giao tổng hợp từ backend cho 2 bạn Android (và session Claude bên repo Android). Viết ngày 14/11/2026, khi backend đã xong **toàn bộ P0 và P1** và đang chạy trên VPS.

File này là **bản đồ**: bối cảnh, những gì app đã có, việc còn lại theo thứ tự, cách gắn vào code hiện có. Payload chi tiết từng API nằm ở 3 file bàn giao và Swagger (mục 2), không chép lại ở đây.

## 1. Bối cảnh trong 1 phút

- **API gốc:** `https://cupid-nhom5.eastasia.cloudapp.azure.com/api/v1`. App đã dùng đúng URL này trong `ApiClient.BASE_URL`.
- **Swagger (hợp đồng chính thức):** `https://cupid-nhom5.eastasia.cloudapp.azure.com/docs`, JSON ở `/docs/openapi.json`. Bấm **Authorize**, dán `accessToken` để gọi thử.
- **Socket.IO:** cùng host `https://cupid-nhom5.eastasia.cloudapp.azure.com`, gửi `auth: { token: accessToken }`.
- **VM tự tắt mỗi đêm.** Gọi API không được (timeout) thì nhắn bạn backend bật máy, đừng sửa code.
- **`OTP_DEBUG` đang bật:** gửi OTP trả thêm `devCode` trong response. Sẽ tắt trước buổi demo, nên app **không được** phụ thuộc vào `devCode`.

### Luật nghiệp vụ phải nhớ

| Luật | Ảnh hưởng tới app |
|---|---|
| Chat được khi **đang match HOẶC là bạn bè**, và không ai chặn ai | Nút "Nhắn tin" chỉ hiện khi có match hoặc `friendStatus = FRIENDS`. Gửi tin có thể trả 403 bất kỳ lúc nào (vừa bị chặn / hủy match) |
| Gửi tin qua **REST**, nhận tin qua **socket** | Không `emit("send")`. Retrofit gửi, socket chỉ nghe |
| Chặn = ẩn hoàn toàn | Người bị chặn trả 404 ở hồ sơ, biến khỏi chat, tìm kiếm, feed |
| Đã vuốt thì không hiện lại | Khám phá không có nút hoàn tác |
| Hủy match không xóa lịch sử chat | Vẫn mở được hội thoại, nhưng ô nhập phải khóa khi `canChat = false` |
| Bảng tin = bài của mình + bạn bè + người đang match | Người lạ không có trong feed |
| Tin nhắn chỉ có push, không có trong màn Thông báo | Màn Thông báo gồm match, kết bạn, bình luận, cảm xúc |

## 2. Tài liệu cần đọc (theo thứ tự)

| # | File (repo backend `d:\cupid-backend`) | Nội dung |
|---|---|---|
| 1 | File này | Bản đồ, thứ tự việc, cách gắn vào code app |
| 2 | [android-swipe-match.md](android-swipe-match.md) | Vuốt, match, hủy match, chặn, hồ sơ người khác, kiểu `UserCard` |
| 3 | [android-chat-push.md](android-chat-push.md) | Chat REST, **socket event + payload**, token hết hạn khi socket mở, FCM token, nội dung push |
| 4 | [android-social.md](android-social.md) | Tìm bạn, kết bạn (`friendStatus`), bài viết, bình luận, cảm xúc |
| 5 | [giao-trinh/12-bang-tra-cuu.md](giao-trinh/12-bang-tra-cuu.md) | Toàn bộ endpoint, mã lỗi, socket event, push `data.type` trên một trang |
| 6 | [postman/CupidApp.postman_collection.json](postman/CupidApp.postman_collection.json) | 63 request mẫu, đăng nhập xong token tự lưu |

Màn chiều cao 4.5 đã gộp vào Swagger (`PATCH /me` với `heightCm`, `PUT /me/preferences`).

## 3. App đang ở đâu (đọc từ repo Android ngày 14/11)

**Đã nối API, giữ nguyên:** đăng ký 3 bước, đăng nhập, quên / đổi mật khẩu, onboarding (4.1–4.5), hồ sơ của tôi, ảnh, bộ lọc, danh mục, Khám phá. Nền tảng gọi API đã đúng và nên dùng lại cho mọi màn mới:

| Lớp có sẵn | Dùng cho |
|---|---|
| `ApiClient.getApiService(context)` | Retrofit + `AuthInterceptor` (gắn Bearer) + `TokenAuthenticator` (gặp 401 thì tự `/auth/refresh`, lưu cặp mới, gửi lại; refresh hỏng thì `Session.expire`) |
| `ApiCallback<T>` | Callback trong Fragment: `onSuccess(body)` / `onError(ApiError)`, tự bỏ qua khi màn đã đóng |
| `ApiError` | Đọc `{ error: { code, message, details } }`; rẽ nhánh theo `getCode()` |
| `TokenManager` | `getAuthToken()`, `getRefreshToken()`, `saveTokens()`; socket lấy token ở đây |
| `Session.start / clear / expire` | Chỗ để mở / đóng socket và gửi / xóa FCM token (mục 5, 6) |
| `DiscoverResponse.UserProfile` | Gần giống `UserCard` của backend; nên tách thành một lớp `UserCard` dùng chung |

**Có giao diện nhưng còn dữ liệu giả (chưa gọi API):** `MatchFragment`, `ui/chat/MatchesFragment`, `ChatFragment`, `NotificationsFragment`, `FeedFragment`, `CreatePostFragment`, `CommentsFragment`, `FriendsFragment`, `FindFriendsFragment`, `BlockListFragment`. Nút Thích / Bỏ qua ở `DiscoverFragment` (`dismissCard`) chưa gọi `POST /swipes`.

**Chưa có:** thư viện `socket.io-client`, lớp `FirebaseMessagingService`, quyền `POST_NOTIFICATIONS`, `NotificationChannel`. Firebase đã thêm vào Gradle và có `google-services.json` (chưa commit trong repo Android).

**Backend không có API cho:** `ReportFragment` (báo cáo người dùng) và `VideoCallFragment` (P2, nếu làm thì dùng SDK ZEGOCLOUD / Agora phía app). Hai màn này để "Sắp có" hoặc ẩn.

## 4. Việc còn lại theo thứ tự (màn → API)

Làm theo thứ tự này: mỗi bước dùng được kết quả bước trước và demo được ngay.

### Bước 1. Vuốt và match (P0)

| Màn | API | Ghi chú |
|---|---|---|
| `DiscoverFragment`: nút Thích / Bỏ qua | `POST /swipes { targetId, action: LIKE\|PASS }` | `matched: true` thì mở dialog "It's a match!" bằng `match.user`. 409 `ALREADY_SWIPED` hoặc 404 `USER_NOT_FOUND` thì bỏ thẻ, sang thẻ sau |
| Danh sách match (`MatchesFragment`) | `GET /matches?limit=20&offset=0` | Mỗi dòng có `conversationId` (null nếu chưa chat) |
| Hồ sơ người khác (`MatchFragment`) | `GET /users/{userId}` | `matchId` khác null thì hiện "Hủy match"; `friendStatus` quyết định nút kết bạn |
| Hủy match, Chặn, Bỏ chặn | `DELETE /matches/{id}`, `POST /blocks { userId }`, `DELETE /blocks/{userId}` | |
| `BlockListFragment` | `GET /blocks` | |

### Bước 2. Chat realtime (P0)

| Màn | API |
|---|---|
| Danh sách chat | `GET /conversations` (sắp theo tin mới nhất, có `unreadCount`, `isOnline`, `canChat`, `lastMessage`) |
| Bấm "Nhắn tin" ở match / bạn bè / hồ sơ | `POST /conversations { userId }` → lấy `id` |
| `ChatFragment` mở | `GET /conversations/{id}/messages?limit=30`, rồi `POST /conversations/{id}/read` |
| Kéo lên xem tin cũ | `GET …/messages?limit=30&before=<nextCursor>` (con trỏ, **không** dùng offset) |
| Gửi chữ / emoji | `POST …/messages { type: "TEXT", content }` |
| Gửi ảnh | `POST /chat/images` (multipart field `image`) → `url` → `POST …/messages { type: "IMAGE", mediaUrl: url }` |
| Nghe realtime | socket `message:new`, `message:read`, `typing`, `presence`; gửi `typing:start` / `typing:stop` |

Cách dựng socket: mục 5.

### Bước 3. Push và màn Thông báo (P0)

| Việc | API |
|---|---|
| Sau đăng nhập và trong `onNewToken()` | `POST /me/devices { token }` |
| Trước đăng xuất | `DELETE /me/devices/{token}`, rồi `/auth/logout` |
| `NotificationsFragment` | `GET /notifications?limit=20&offset=0` (có `unreadCount` cho chấm đỏ) |
| Đánh dấu đã đọc | `POST /notifications/read {}` (tất cả) hoặc `{ "ids": [...] }` |

Cách dựng FCM: mục 6.

### Bước 4. Bạn bè và tìm kiếm (P1)

| Màn | API |
|---|---|
| `FindFriendsFragment` | `GET /users/search?q=` (UID hoặc tên, không phân biệt dấu); nút theo `friendStatus` |
| `FriendsFragment`: tab lời mời / đã gửi / bạn bè | `GET /friends/requests?direction=incoming\|outgoing`, `GET /friends` |
| Kết bạn, chấp nhận, từ chối / hủy, xóa bạn | `POST /friends/requests { userId }`, `POST /friends/requests/{id}/accept`, `DELETE /friends/requests/{id}`, `DELETE /friends/{userId}` |

### Bước 5. Bài viết (P1)

| Màn | API |
|---|---|
| `FeedFragment` | `GET /feed?limit=10`, trang sau `&before=<nextCursor>` |
| `CreatePostFragment` | `POST /posts` multipart: `content` + `images` (lặp, tối đa 4) |
| `CommentsFragment` | `GET /posts/{id}/comments`, `POST /posts/{id}/comments { content }`, `DELETE /comments/{id}` |
| Thả / bỏ cảm xúc | `PUT /posts/{id}/reaction { type }`, `DELETE /posts/{id}/reaction` |
| Tab bài viết trên hồ sơ | `GET /users/{userId}/posts` |
| Xóa bài | `DELETE /posts/{id}` (chỉ tác giả) |

## 5. Socket: một lớp dùng chung cho cả app

Thư viện (thêm vào `app/build.gradle.kts`):

```kotlin
implementation("io.socket:socket.io-client:2.1.2") {
    exclude(group = "org.json", module = "json")   // Android đã có org.json sẵn
}
```

Bản 2.x của Java client nói chuyện được với server Socket.IO 4.x. Nó kéo OkHttp 3.12; Gradle tự chọn bản 4.11 app đang dùng và vẫn chạy được.

Nên có **một** socket cho cả app, không mở theo từng màn:

```java
public final class RealtimeClient {
    private static Socket socket;
    private static final MutableLiveData<JSONObject> newMessages = new MutableLiveData<>();
    // tương tự cho message:read, typing, presence

    public static synchronized void connect(Context ctx) {
        if (socket != null && socket.connected()) return;
        String token = TokenManager.getInstance(ctx).getAuthToken();
        if (token == null) return;
        IO.Options opts = IO.Options.builder()
                .setAuth(Collections.singletonMap("token", token))
                .setTransports(new String[]{ WebSocket.NAME })
                .setReconnection(true)
                .build();
        socket = IO.socket(URI.create(ApiClient.BASE_URL), opts);
        socket.on("message:new", a -> newMessages.postValue((JSONObject) a[0]));   // chạy ở luồng nền: dùng postValue
        socket.on(Socket.EVENT_CONNECT_ERROR, a -> onConnectError(ctx, a));
        socket.connect();
    }

    public static synchronized void disconnect() { if (socket != null) { socket.off(); socket.disconnect(); socket = null; } }
    public static void typing(String conversationId, boolean start) { /* socket.emit(start ? "typing:start" : "typing:stop", new JSONObject().put("conversationId", conversationId)) */ }
}
```

Gắn vòng đời:

- `Session.start(...)` (vừa đăng nhập / mở app đã đăng nhập) → `RealtimeClient.connect(ctx)`.
- `Session.clear(...)` và `Session.expire(...)` → `RealtimeClient.disconnect()`.

**Token hết hạn khi socket đang mở:** server chỉ kiểm tra token lúc kết nối, nên socket đang mở không bị ngắt sau 15 phút. Nhưng khi mạng rớt và socket tự nối lại, nó gửi token cũ và nhận `connect_error` với message `TOKEN_EXPIRED`. Xử lý trong `onConnectError`: gọi một API nhẹ bất kỳ (vd `GET /me`) để `TokenAuthenticator` refresh, rồi `disconnect()` + `connect()` để dùng token mới. Nếu là `INVALID_TOKEN` hoặc `UNAUTHORIZED` thì không thử lại.

**Sau khi nối lại** thì gọi lại REST để lấy tin bị lỡ: `GET /conversations` cho danh sách, và `GET …/messages` nếu đang mở màn chat. Socket không gửi bù tin trong lúc mất kết nối.

**Callback socket chạy ở luồng nền.** Cập nhật UI bằng `LiveData.postValue` hoặc `runOnUiThread`, không đụng view trực tiếp.

Xử lý từng sự kiện (chi tiết ở [android-chat-push.md](android-chat-push.md)):

| Sự kiện | Đang mở đúng hội thoại | Ở danh sách chat |
|---|---|---|
| `message:new` | Thêm tin vào cuối (so `id`, vì tin mình gửi cũng về đây), gọi `POST …/read` | Tăng `unreadCount`, đưa hội thoại lên đầu, đổi `lastMessage` |
| `message:read` | Tin của mình có `readAt == null` thì đặt `readAt`, hiện "Đã xem" | |
| `typing` | Hiện "Đang nhập…", tự ẩn sau ~3 giây | |
| `presence` | Đổi chấm online | Đổi chấm online |

## 6. Push FCM

1. **Manifest:** thêm quyền và service.

```xml
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<service android:name=".push.CupidMessagingService" android:exported="false">
    <intent-filter><action android:name="com.google.firebase.MESSAGING_EVENT" /></intent-filter>
</service>
```

2. **Android 13+** phải xin quyền `POST_NOTIFICATIONS` lúc chạy (vd sau khi đăng nhập), không xin thì không có push.
3. **Tạo channel id `cupid_default`** lúc mở app (trong `MainActivity` hoặc lớp `Application`). Server gửi push vào channel này; thiếu channel thì Android 8+ không hiện.
4. **`CupidMessagingService extends FirebaseMessagingService`:**
   - `onNewToken(token)`: nếu đang đăng nhập thì `POST /me/devices { token }`.
   - `onMessageReceived(msg)`: app đang mở thì hệ thống **không** tự hiện. Đọc `msg.getData().get("type")`: `NEW_MESSAGE` đúng hội thoại đang mở thì bỏ qua (socket đã cập nhật); còn lại tự tạo notification với `PendingIntent` mở đúng màn.
5. **Sau đăng nhập:** `FirebaseMessaging.getInstance().getToken()` rồi `POST /me/devices`. **Trước đăng xuất:** `DELETE /me/devices/{token}`.
6. **Bấm vào push** khi app ở nền: `data` nằm trong `intent.getExtras()` của Activity mở ra. Đọc `type` và id để điều hướng:

| `data.type` | Khóa đi kèm | Mở |
|---|---|---|
| `NEW_MATCH` | `matchId`, `userId` | Danh sách match / hồ sơ người đó |
| `NEW_MESSAGE` | `conversationId`, `senderId` | `ChatFragment` |
| `FRIEND_REQUEST` | `friendshipId`, `actorId` | Tab lời mời |
| `FRIEND_ACCEPTED` | `friendshipId`, `actorId` | Hồ sơ người đó |
| `POST_COMMENT`, `POST_REACTION` | `postId`, `actorId` | Bài viết (`GET /posts/{postId}`) |

Khóa service account Firebase chỉ nằm ở backend. App chỉ cần `google-services.json`.

## 7. Model Java nên có

Tên trường JSON khớp đúng tên dưới đây (Gson map thẳng). Kiểu đầy đủ xem Swagger mục **Schemas**.

| Lớp | Trường chính | Dùng ở |
|---|---|---|
| `UserCard` | `id, displayName, age, gender, bio, heightCm, city{id,name}, photos[{id,url,position,isMain}], interests[{id,name,icon,isCommon}]` | Mọi chỗ hiện một người. `DiscoverCard` = `UserCard` + `distanceKm`, `compatibility` |
| `UserProfile` (người khác) | `UserCard` + `username, matchId, mySwipe, friendStatus, friendshipId` | `GET /users/{id}` |
| `SwipeResponse` | `matched`, `match{id, createdAt, user}` | |
| `MatchItem` | `id, createdAt, user, conversationId` | |
| `ConversationItem` | `id, user, lastMessage, unreadCount, isOnline, lastActiveAt, canChat, isMatched, lastMessageAt, createdAt` | |
| `Message` | `id, conversationId, senderId, type, content, mediaUrl, createdAt, readAt` | REST và socket `message:new` |
| `NotificationItem` | `id, type, data (Map), actor (UserCard, có thể null), readAt, createdAt` | |
| `Post` | `id, author, content, images[{id,url,position}], reactions{LIKE,LOVE,HAHA,WOW,SAD,ANGRY}, reactionCount, myReaction, commentCount, createdAt` | |
| `Comment` | `id, postId, author, content, createdAt` | |
| `SearchResultItem` | `UserCard` + `username, friendStatus, friendshipId` | |
| Trang | `{ items, hasMore }` (offset) hoặc `{ items, hasMore, nextCursor }` (tin nhắn, feed) | |

Thời gian luôn là chuỗi ISO UTC (`2026-11-16T09:12:00.000Z`). Đổi sang giờ máy khi hiển thị.

## 8. Lỗi hay gặp và cách xử lý

Định dạng lỗi luôn là `{ "error": { "code", "message", "details"? } }`. `ApiError` đã đọc sẵn. Hiện `message` cho người dùng, rẽ nhánh theo `code`.

| `code` | Khi nào | App nên |
|---|---|---|
| `TOKEN_EXPIRED` (401) | Access token hết hạn | `TokenAuthenticator` đã tự xử lý, màn hình không thấy lỗi này |
| `INVALID_TOKEN` (401) | Tài khoản đã bị xóa, token rác | Về màn đăng nhập (đã có qua `Session.expire`) |
| `PROFILE_INCOMPLETE` (409) | Chưa có ngày sinh / giới tính | Đưa về onboarding |
| `CHAT_NOT_ALLOWED` (403) | Không còn match, không là bạn, hoặc bị chặn | Khóa ô nhập, báo "Không thể nhắn tin" |
| `USER_NOT_FOUND` (404) | Người đó xóa tài khoản hoặc có chặn | Bỏ khỏi danh sách |
| `ALREADY_SWIPED` (409) | Bấm 2 lần | Bỏ qua, sang thẻ sau |
| `TOO_MANY_REQUESTS` (429) | Đăng nhập sai quá 10 lần / 15 phút, gửi OTP quá 5 lần | Hiện message; `details.retryAfter` là số giây chờ |
| `INVALID_CURSOR` (400) | `before` không còn hợp lệ | Tải lại từ đầu, không có `before` |
| `NETWORK` (của app) | Không có mạng hoặc VM đang tắt | Hiện "Không kết nối được máy chủ" |

## 9. Tài khoản test và cách thử

| Tài khoản | Mật khẩu | Ghi chú |
|---|---|---|
| `demo.uit01@cupid.dev` (Ngọc Trâm, nữ 21) | `Cupid123` | 40 hồ sơ `demo.uit01`…`demo.uit40` quanh UIT đã có trên VPS |
| `demo.uit19@cupid.dev` (Hoàng Phúc, nam 22) | `Cupid123` | |
| `demo01@cupid.dev` … `demo24@cupid.dev` | `Cupid123` | Bộ cũ, rải nhiều thành phố |

**Lưu ý:** dữ liệu quan hệ demo (match, hội thoại có sẵn tin, lời mời, bài viết) **chưa** được nạp lên VPS, bạn backend sẽ nạp sau. Trước đó, tự tạo dữ liệu bằng 2 điện thoại: đăng nhập 2 tài khoản khác giới gần nhau (vd `demo.uit01` và `demo.uit19`), đặt vị trí quanh UIT, thích nhau ở Khám phá là ra match, rồi chat.

Mẹo thử nhanh:

- **Postman** collection trong `docs/postman/` có đủ 63 request, chạy "Đăng nhập" trước để lưu token. Dùng để xem response thật trước khi viết model.
- **Socket** không thử được bằng Postman. Thử bằng 2 máy (hoặc 1 máy ảo + 1 máy thật), một bên gửi, bên kia phải thấy tin không cần kéo làm mới.
- **Push:** Firebase Console → Messaging cho phép gửi thử tới một FCM token để kiểm tra channel và service trước khi thử luồng thật.
- Emulator gọi backend chạy trên máy dev qua `http://10.0.2.2:3000` (khi bạn backend chạy local), còn bình thường dùng VPS.

## 10. Cần backend làm gì thêm thì báo

- Thiếu trường, cần đổi tên trường, hoặc cần API mới (vd báo cáo người dùng): nhắn bạn backend, **đừng tự đoán** hay tự chế dữ liệu giả lâu dài.
- Gặp lỗi 500 (`INTERNAL_ERROR`): gửi kèm thời điểm, endpoint, body. Backend xem log theo giờ.
- Hợp đồng nào đổi, backend sẽ ghi vào file bàn giao tương ứng và Swagger.
