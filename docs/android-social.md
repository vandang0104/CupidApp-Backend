# Tìm bạn, kết bạn, bài viết: phía Android cần làm gì

Giai đoạn 3 (23–27/11/2026). Hợp đồng đầy đủ ở Swagger: `https://cupid-nhom5.eastasia.cloudapp.azure.com/docs`, nhóm **Người dùng**, **Kết bạn**, **Bài viết**.

Mọi API cần header `Authorization: Bearer <accessToken>`, gốc `/api/v1`.

## Tìm bạn

| Màn / nút | Gọi | Kết quả |
|---|---|---|
| Ô tìm kiếm (gõ UID hoặc tên) | `GET /users/search?q=<từ khóa>&limit=20&offset=0` | `{ items, hasMore }` |

- `q` là UUID → tìm đúng người đó. Không thì tìm **tên tài khoản** (`username`) hoặc **tên hiển thị** CHỨA `q`, không phân biệt hoa thường và **dấu**: gõ `thao` tìm được "Thảo Linh".
- Gõ được dạng **`@tên_tài_khoản`** (thêm 11/12/2026): server bỏ mọi dấu `@` ở đầu `q` trước khi tìm, nên `@cupid_83920417` = `cupid_83920417`; người có username khớp đúng đứng đầu kết quả. App không cần tự bỏ `@`. `q` chỉ có `@` (hoặc `@` và khoảng trắng) → 400 `VALIDATION_ERROR` "Nhập từ khóa".
- Không trả chính mình và người có chặn (cả hai chiều).
- Mỗi kết quả là `UserCard` + `username` + `friendStatus` + `friendshipId`. Nút hiển thị theo `friendStatus`:

| `friendStatus` | Nghĩa | Nút |
|---|---|---|
| `NONE` | Chưa có gì | "Kết bạn" → `POST /friends/requests { userId }` |
| `OUTGOING` | Tôi đã gửi lời mời | "Đã gửi" (bấm để hủy → `DELETE /friends/requests/{friendshipId}`) |
| `INCOMING` | Họ đã gửi cho tôi | "Chấp nhận" → `POST /friends/requests/{friendshipId}/accept` |
| `FRIENDS` | Đã là bạn | "Nhắn tin" → `POST /conversations { userId }`; "Xóa bạn" → `DELETE /friends/{userId}` |

`GET /users/{userId}` (hồ sơ người khác) cũng có thêm `friendStatus` và `friendshipId`, dùng cùng bảng nút trên.

Nên debounce ô tìm kiếm ~300 ms, và chỉ gọi khi `q` có ít nhất 1 ký tự ngoài `@` (rỗng hoặc chỉ có `@` trả 400).

## Kết bạn

| Màn / nút | Gọi | Kết quả |
|---|---|---|
| Nút "Kết bạn" | `POST /friends/requests { "userId": "<id>" }` | 201 `status: PENDING`. Nếu họ đã mời tôi trước: 200 `status: ACCEPTED` (thành bạn luôn) |
| Tab "Lời mời" | `GET /friends/requests?direction=incoming` | `{ items: [{ id, requesterId, user, createdAt }], hasMore }` |
| Tab "Đã gửi" | `GET /friends/requests?direction=outgoing` | như trên |
| Nút "Chấp nhận" | `POST /friends/requests/{id}/accept` | 200, `status: ACCEPTED` |
| Nút "Từ chối" / "Hủy lời mời" | `DELETE /friends/requests/{id}` | 204 (dùng chung cho cả hai phía) |
| Danh sách bạn bè | `GET /friends?limit=20&offset=0` | `{ items: [{ friendshipId, user, since }], hasMore }` |
| Nút "Xóa bạn" | `DELETE /friends/{userId}` | 204 |

`id` của lời mời chính là `friendshipId` (một dòng `friendships` đi từ `PENDING` sang `ACCEPTED`).

**Thông báo và push:** người nhận lời mời có thông báo `FRIEND_REQUEST`; người gửi có `FRIEND_ACCEPTED` khi được chấp nhận. `data.friendshipId` để mở đúng màn.

**Luật chat:** là bạn bè thì nhắn tin được dù không match (`POST /conversations` trả 201 thay vì 403). Xóa bạn thì hết, trừ khi hai người đang match.

## Bài viết

| Màn / nút | Gọi | Kết quả |
|---|---|---|
| Bảng tin (feed) | `GET /feed?limit=10` rồi `GET /feed?limit=10&before=<nextCursor>` | `{ items, hasMore, nextCursor }`, mới nhất trước |
| Nút "Đăng bài" | `POST /posts` multipart: field `content` (chữ), field `images` lặp cho mỗi ảnh (≤ 4, ≤ 5 MB) | 201, trả `Post` |
| Bài của một người (tab trên hồ sơ) | `GET /users/{userId}/posts?limit=10&before=` | giống feed |
| Một bài (mở từ thông báo) | `GET /posts/{postId}` | `Post` |
| Xóa bài của mình | `DELETE /posts/{postId}` | 204 |
| Danh sách bình luận | `GET /posts/{postId}/comments?limit=20&offset=0` | `{ items, hasMore }`, **cũ nhất trước** |
| Gửi bình luận | `POST /posts/{postId}/comments { "content": "..." }` | 201, trả `Comment` |
| Xóa bình luận | `DELETE /comments/{commentId}` | 204 (tác giả bình luận hoặc chủ bài) |
| Thả / đổi cảm xúc | `PUT /posts/{postId}/reaction { "type": "LOVE" }` | 200 `{ reactions, reactionCount, myReaction }` |
| Bỏ cảm xúc | `DELETE /posts/{postId}/reaction` | 200, cùng dạng |

**Phạm vi feed** (mặc định đã chốt): bài của **tôi**, **bạn bè** và **người đang match** với tôi. Người lạ không có trong feed nhưng vẫn mở được bài rời (`GET /posts/{id}`) và bài trên hồ sơ nếu không có chặn.

### `Post`

```json
{
  "id": "…",
  "author": { "...UserCard..." },
  "content": "Cuối tuần đi Đà Lạt ☕",
  "images": [{ "id": "…", "url": "https://res.cloudinary.com/…", "position": 0 }],
  "reactions": { "LIKE": 3, "LOVE": 1, "HAHA": 0, "WOW": 0, "SAD": 0, "ANGRY": 0 },
  "reactionCount": 4,
  "myReaction": "LIKE",
  "commentCount": 2,
  "createdAt": "2026-11-20T10:00:00.000Z"
}
```

- `content` có thể `null` (bài chỉ có ảnh), `images` có thể rỗng (bài chỉ có chữ). Không bao giờ cả hai cùng trống.
- `myReaction` là `null` khi tôi chưa thả. Mỗi người đúng **một** cảm xúc trên mỗi bài: `PUT` lần nữa với `type` khác là đổi, không cộng thêm.
- Loại cảm xúc: `LIKE`, `LOVE`, `HAHA`, `WOW`, `SAD`, `ANGRY`.

### Đăng bài bằng Retrofit

```java
@Multipart
@POST("api/v1/posts")
Call<PostModel> createPost(@Part("content") RequestBody content, @Part List<MultipartBody.Part> images);
// mỗi ảnh: MultipartBody.Part.createFormData("images", file.getName(), RequestBody.create(file, MediaType.parse("image/jpeg")))
```

Có thể bỏ `content` nếu chỉ đăng ảnh, hoặc gửi danh sách ảnh rỗng nếu chỉ có chữ.

### Phân trang con trỏ (feed)

Giống tin nhắn: lần đầu không `before`; kéo xuống cuối thì gọi với `before = nextCursor` của lần trước; `hasMore = false` là hết. Kéo làm mới (pull to refresh) thì gọi lại không `before` và thay toàn bộ danh sách.

**Thông báo:** tác giả bài nhận `POST_COMMENT` (`data.postId`, `data.commentId`) và `POST_REACTION` (`data.postId`, `data.reaction`) ở lần thả đầu. Không tự báo cho chính mình.

## Mã lỗi cần xử lý

| HTTP | `code` | Khi nào | App nên |
|---|---|---|---|
| 400 | `CANNOT_FRIEND_SELF` | Kết bạn với chính mình | Ẩn nút trên hồ sơ của mình |
| 404 | `USER_NOT_FOUND` | Người đó không tồn tại hoặc có chặn | Bỏ khỏi danh sách |
| 409 | `REQUEST_ALREADY_SENT` | Bấm "Kết bạn" lần 2 | Đổi nút thành "Đã gửi" |
| 409 | `ALREADY_FRIENDS` | Đã là bạn rồi | Đổi nút thành "Nhắn tin" |
| 404 | `REQUEST_NOT_FOUND` | Lời mời đã bị hủy / đã xử lý / không phải của tôi | Làm mới danh sách |
| 404 | `FRIEND_NOT_FOUND` | Xóa bạn người chưa là bạn | Làm mới |
| 400 | `EMPTY_POST` | Đăng bài không chữ không ảnh | Khóa nút Đăng khi trống |
| 400 | `TOO_MANY_FILES` | Quá 4 ảnh | Giới hạn ở màn chọn ảnh |
| 400 | `FILE_TOO_LARGE`, `INVALID_FILE_TYPE` | Ảnh > 5 MB / không phải ảnh | Nén ảnh trước khi gửi |
| 403 | `FORBIDDEN` | Xóa bài / bình luận không phải của mình | Ẩn nút xóa khi không phải tác giả |
| 404 | `POST_NOT_FOUND`, `COMMENT_NOT_FOUND` | Đã xóa, hoặc có chặn với tác giả | Làm mới feed |
| 400 | `INVALID_CURSOR` | `before` không hợp lệ | Tải lại từ đầu |
| 400 | `VALIDATION_ERROR` | `q` rỗng, `content` rỗng, `type` cảm xúc lạ | |

## Hành vi cần biết

- **Chặn** xóa luôn lời mời và quan hệ bạn bè giữa hai người; sau đó không tìm thấy nhau, không thấy bài của nhau.
- Hai người **mời nhau cùng lúc** vẫn ra đúng một quan hệ (bên gửi sau được tự chấp nhận).
- Số liệu `reactionCount`, `commentCount` trong `Post` tính lúc gọi; sau khi bình luận / thả cảm xúc nên cập nhật tại chỗ từ response thay vì tải lại cả feed.
- Bài viết của người **đã hủy match và không là bạn** biến khỏi feed, nhưng vẫn xem được qua hồ sơ.
