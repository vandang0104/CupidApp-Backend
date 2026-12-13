# Chương 8. Push notification (FCM)

## Vì sao cần chương này

Socket chỉ tới được người **đang mở app**. Người tắt app cần được đánh thức: "Bạn có match mới", "Ngọc Trâm: Sáng chủ nhật được nè". Việc đó không server nào tự làm được với điện thoại Android; phải nhờ Google qua **Firebase Cloud Messaging** (FCM). Chương này giảng đường đi, hai loại khóa, và cách code chịu lỗi.

Code: [lib/push.ts](../../src/lib/push.ts), [modules/notifications/](../../src/modules/notifications/). Bàn giao Android: [android-chat-push.md](../android-chat-push.md), mục Push.

## 1. Đường đi của một push

```
 (1) App mở lần đầu ──► Firebase SDK cấp "device token" (chuỗi ~160 ký tự, định danh máy + app)
 (2) App ──POST /me/devices { token }──► backend lưu vào device_tokens (user_id, token)
 ...
 (3) Có việc (tin mới, match) ──► backend: sendPush([userId], { title, body, data })
 (4) backend đọc device_tokens của user ──► gọi FCM API, chứng minh mình bằng khóa service account
 (5) Google ──► đẩy tới máy có token đó (kể cả khi app tắt) ──► Android hiện thông báo
 (6) Người dùng bấm ──► app đọc `data.type`, `data.conversationId` ──► mở đúng màn
```

Backend **không bao giờ** nói chuyện với điện thoại; chỉ nói với Google. Google giữ kết nối tới mọi máy Android.

## 2. Hai loại khóa, đừng lẫn

| | Device token (FCM registration token) | Service account (khóa của backend) |
|---|---|---|
| Ai cấp | Firebase SDK trên **từng máy** | Firebase Console → Project settings → Service accounts (file JSON) |
| Nằm ở đâu | bảng `device_tokens`, một người nhiều máy | biến môi trường `FIREBASE_SERVICE_ACCOUNT` (base64 của file JSON) trên VPS, **không** vào git |
| Dùng để | Google biết **gửi tới máy nào** | Google biết **ai đang yêu cầu gửi** (project `cupid-app-c313c`) |
| Đổi khi | app cài lại, xóa dữ liệu, Firebase xoay | khi bị lộ (tạo lại trong Console) |

Vì sao base64 một dòng? File JSON có xuống dòng và dấu ngoặc, đưa vào `.env` sẽ hỏng. Base64 biến nó thành một chuỗi chữ số liền, [push.ts:19-22](../../src/lib/push.ts#L19-L22) giải mã rồi `cert(JSON.parse(...))`.

## 3. Lưu và xóa device token

`POST /me/devices { token }` ([notifications.service.ts](../../src/modules/notifications/notifications.service.ts), `registerDevice`): `upsert` theo `token` (unique). Nếu token đã thuộc **tài khoản khác** (hai người lần lượt đăng nhập trên cùng máy), chuyển chủ sang người đang đăng nhập, để push của tài khoản cũ không rơi vào máy người mới.

`DELETE /me/devices/:token`: gọi **trước** `/auth/logout`. Chỉ xóa nếu token thuộc tôi; không có cũng 204.

Android gọi `POST` sau khi đăng nhập **và** trong `onNewToken()` (Firebase có thể cấp token mới bất kỳ lúc nào).

## 4. `sendPush()`: ba quy tắc

```ts
// src/lib/push.ts:44-73 (rút gọn)
export async function sendPush(userIds, payload) {
  try {
    if (!pushEnabled) { console.log("[push] bỏ qua …"); return NOTHING; }          // (a)
    const tokens = await prisma.deviceToken.findMany({ where: { userId: { in: userIds } } });
    const result = await getMessaging(app).sendEachForMulticast(
      { tokens, notification: { title, body }, data, android: { priority: "high", notification: { channelId: "cupid_default" } } },
      env.PUSH_DRY_RUN,                                                              // (c)
    );
    const dead = result.responses.flatMap((r, i) => DEAD_TOKEN_CODES.has(r.error?.code) ? [tokens[i]] : []);
    if (dead.length) await prisma.deviceToken.deleteMany({ where: { token: { in: dead } } });   // (b)
    return { sent, failed, removedTokens };
  } catch (err) { console.error("[push] lỗi:", err); return NOTHING; }
}
```

**(a) Không có khóa thì không lỗi.** `pushEnabled = Boolean(env.FIREBASE_SERVICE_ACCOUNT)`. Máy dev hay bạn Android chạy local không có khóa vẫn dùng được mọi API; log ghi `[push] bỏ qua`. Cùng cách với `uploadsEnabled` của Cloudinary. Test `push-disabled.test.ts` kiểm tra: không khóa, match và gửi tin vẫn 201.

**(b) Token hỏng thì dọn.** FCM trả lỗi theo từng token. Mã `registration-token-not-registered` (app gỡ / token đổi), `invalid-registration-token`, `invalid-argument` (chuỗi rác) → xóa khỏi `device_tokens`, lần sau không gửi vào khoảng không nữa. Test `notifications-push.test.ts` lưu token giả, gửi push, kiểm tra token biến mất.

**(c) Push không bao giờ làm chậm hay hỏng request chính.** Mọi lỗi bị bắt bên trong (`try/catch` bao hết, trả về số liệu). Nơi gọi dùng `void sendPush(...)` ([chat.service.ts:167](../../src/modules/chat/chat.service.ts#L167), [swipe.service.ts](../../src/modules/swipe/swipe.service.ts)): không `await`, response trả ngay dù FCM mất 2 giây hay Google sập. `PUSH_DRY_RUN=true` thì FCM kiểm tra mọi thứ (khóa, token) nhưng **không gửi tới máy**: bộ test luôn bật, nên không bao giờ có push thật bay tới điện thoại ai trong lúc test.

Nội dung push (`buildPushMessage`: push thường có `notification`, push cuộc gọi data-only có `ttl`) được kiểm tra bằng unit test trong `notifications-push.test.ts`, gọi thẳng hàm thật, không cần khóa Firebase.

## 5. Nội dung push và mở đúng màn

| `data.type` | Khi | Khóa kèm | Android mở |
|---|---|---|---|
| `NEW_MATCH` | tạo match (gửi cả hai) | `matchId`, `userId` | dialog "It's a match!" / danh sách match |
| `NEW_MESSAGE` | tin mới mà người nhận **offline** | `conversationId`, `senderId` | màn chat |
| `FRIEND_REQUEST`, `FRIEND_ACCEPTED` | kết bạn | `friendshipId`, `actorId` | lời mời / hồ sơ |
| `POST_COMMENT`, `POST_REACTION` | bài viết | `postId`, `commentId` / `reaction` | bài viết |

`notification: { title, body }` để Android tự hiện khi app ở nền; `data` (chuỗi) để app xử lý khi bấm hoặc khi đang mở (`onMessageReceived`). `channelId: "cupid_default"`: Android 8+ bắt buộc thông báo thuộc một channel; app phải tạo channel này lúc khởi động.

Hàm `notify()` ([notifications.service.ts](../../src/modules/notifications/notifications.service.ts)) gom hai việc cho các loại ngoài tin nhắn: tạo dòng `notifications` (hiện ở màn Thông báo) **và** push; bỏ qua nếu người gây ra chính là người nhận (tự bình luận bài mình).

## 6. Thông báo trong app khác push

| | Push (FCM) | Màn Thông báo (`GET /notifications`) |
|---|---|---|
| Lưu đâu | không lưu, bay qua Google | bảng `notifications` |
| Có gì | match, tin nhắn, kết bạn, bình luận, cảm xúc | match, kết bạn, bình luận, cảm xúc (**không** có tin nhắn: màn chat đã có số chưa đọc riêng) |
| Đọc rồi | hệ thống Android xóa | `POST /notifications/read` set `read_at`, trả `unreadCount` cho chấm đỏ |

## Câu hỏi thầy có thể hỏi

**Push gửi bằng gì, backend có nối thẳng tới điện thoại không?**
Firebase Cloud Messaging qua thư viện `firebase-admin`. Backend chỉ gọi Google với khóa service account; Google đẩy tới máy theo device token.

**Device token là gì, lưu ở đâu?**
Chuỗi Firebase cấp cho từng cài đặt app. App gửi lên `POST /me/devices`, lưu bảng `device_tokens` (một người nhiều máy), xóa khi đăng xuất; token đổi chủ khi tài khoản khác đăng nhập cùng máy.

**Token hỏng xử lý sao?**
FCM trả lỗi `not-registered` / `invalid` theo từng token → xóa khỏi DB. Có test tự động.

**Nếu Google chậm hoặc sập, request của người dùng có bị ảnh hưởng?**
Không. `sendPush` chạy nền (`void`, không await) và bắt hết lỗi; response trả về trước khi push đi.

**Chạy máy dev không có khóa Firebase thì sao?**
Mọi API vẫn chạy, push chỉ ghi log "bỏ qua". Có khóa nhưng muốn test không bắn thật thì `PUSH_DRY_RUN=true`.

**Khóa Firebase để đâu, có an toàn không?**
Biến môi trường `FIREBASE_SERVICE_ACCOUNT` (base64) trong `.env` quyền 600 trên VPS, không vào git, không in log; đưa lên VPS qua stdin của SSH.
