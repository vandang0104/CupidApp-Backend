# Chương 9. Bạn bè, tìm kiếm, bài viết

## Vì sao cần chương này

Đây là phần P1 của đặc tả: tìm người quen bằng UID / tên tài khoản, kết bạn (để chat không cần match), và một bảng tin nhỏ. Về kỹ thuật, chương này tái dùng gần hết những gì đã học: `orderPair`, advisory lock, con trỏ, `groupBy`, `notify()`. Phần mới là tìm kiếm **không dấu** và quyền xem bài.

Code: [modules/friends/](../../src/modules/friends/), [modules/users/users.search.ts](../../src/modules/users/users.search.ts), [modules/posts/](../../src/modules/posts/). Bàn giao Android: [android-social.md](../android-social.md).

## 1. Tìm kiếm: `GET /users/search?q=`

Hai cách khớp ([users.search.ts:15-33](../../src/modules/users/users.search.ts#L15-L33)):

- `q` là UUID → tìm đúng `users.id` (UID in trên hồ sơ).
- Không thì `username` **hoặc** `display_name` **chứa** `q`.

Vấn đề tiếng Việt: người dùng gõ `thao` phải tìm được "Thảo Linh". `LIKE` thường phân biệt dấu. Lời giải: extension PostgreSQL **`unaccent`** (migration `search_unaccent` tạo bằng `CREATE EXTENSION IF NOT EXISTS unaccent`; có sẵn trong ảnh `postgres:17-alpine`, là extension "trusted" nên chủ DB tạo được, không cần superuser):

```sql
unaccent(lower(p.display_name)) LIKE '%' || unaccent(lower($q)) || '%'
-- unaccent(lower('Thảo Linh')) = 'thao linh'
```

Bỏ dấu **cả hai bên** rồi so; `lower` bỏ phân biệt hoa thường. Username vốn không dấu nên chỉ `lower`. Sắp: username khớp đúng trước (`ORDER BY (u.username = lower($q)) DESC`), rồi theo tên.

Giải pháp thay thế từng cân nhắc: so trong JS (phải kéo cả bảng, không phân trang được), cột `display_name_normalized` (thêm cột + phải cập nhật mỗi lần sửa tên). `unaccent` gọn nhất và chạy trên cả Postgres nhúng của bộ test.

Ẩn chính mình và người có chặn (2 chiều). Mỗi kết quả kèm `friendStatus` + `friendshipId` để Android hiện đúng nút (Kết bạn / Đã gửi / Chấp nhận / Nhắn tin). Trạng thái tính cho cả trang bằng **một** `findMany` theo danh sách cặp ([friends.service.ts](../../src/modules/friends/friends.service.ts), `friendStatusMap`).

## 2. Kết bạn: một bảng, hai trạng thái

`friendships(user_a_id < user_b_id, requester_id, status PENDING | ACCEPTED, created_at, accepted_at)`. Lời mời và quan hệ bạn bè là **cùng một dòng**, chỉ đổi `status`. `friendshipId` trả cho Android chính là id dòng đó.

| Hành động | Điều kiện | Kết quả |
|---|---|---|
| `POST /friends/requests { userId }` | chưa có dòng | tạo PENDING, `requester = tôi`, 201, `notify(FRIEND_REQUEST)` cho họ |
| | đã có PENDING do **họ** gửi | tự chấp nhận → ACCEPTED, 200, `notify(FRIEND_ACCEPTED)` cho họ |
| | PENDING do tôi gửi | 409 `REQUEST_ALREADY_SENT` |
| | ACCEPTED | 409 `ALREADY_FRIENDS` |
| `POST /friends/requests/:id/accept` | PENDING, tôi là thành viên và **không** là requester | ACCEPTED, `accepted_at`, notify người gửi |
| `DELETE /friends/requests/:id` | PENDING, tôi là thành viên (bất kỳ phía) | xóa dòng: người nhận "từ chối", người gửi "hủy" |
| `DELETE /friends/:userId` | ACCEPTED | xóa dòng |

`friendStatus` nhìn từ tôi ([friends.service.ts](../../src/modules/friends/friends.service.ts), `friendStatusOf`): không có dòng → `NONE`; ACCEPTED → `FRIENDS`; PENDING và `requester = tôi` → `OUTGOING`, ngược lại `INCOMING`.

**Hai người mời nhau cùng lúc** ([friends.service.ts:69-80](../../src/modules/friends/friends.service.ts#L69-L80)): cùng kỹ thuật với match: `pg_advisory_xact_lock(hashtext("friend:" + a + ":" + b))` trong transaction. Request sau chờ request trước commit, thấy PENDING của người kia → chấp nhận. Kết quả luôn là **một** dòng ACCEPTED (test chạy 3 vòng song song). Tiền tố `"friend:"` để khóa này không trùng số với khóa match của cùng cặp.

**Chặn** xóa cả dòng `friendships` của cặp (trong `block()`), nên sau khi chặn không còn lời mời lẫn bạn bè; mời lại bị 404 `USER_NOT_FOUND`.

Kết bạn xong, `canChat` đúng ngay (friendship ACCEPTED là một trong hai điều kiện), nên `POST /conversations` trả 201 dù chưa từng match.

## 3. Bài viết

### Dữ liệu và quyền

```
posts(author_id, content, created_at) ── post_images(url, public_id, position ≤ 3)
                                      ── comments(author_id, content)
                                      ── reactions(PK post_id + user_id, type)
```

Một bài phải có chữ **hoặc** ít nhất 1 ảnh (400 `EMPTY_POST`). Ảnh tải lên Cloudinary `cupid/posts/<userId>` **song song** bằng `Promise.allSettled`; một ảnh lỗi thì xóa những ảnh đã lên rồi báo lỗi, không để ảnh rác ([posts.service.ts:76-85](../../src/modules/posts/posts.service.ts#L76-L85)).

| Ai | Được làm |
|---|---|
| Tác giả | xóa bài (`DELETE /posts/:id`; cascade xóa ảnh, bình luận, cảm xúc; ảnh Cloudinary xóa sau, không chờ), xóa **mọi** bình luận trong bài mình |
| Người khác | xem, bình luận, thả cảm xúc, xóa bình luận **của mình** |
| Người có chặn với tác giả | bài như không tồn tại: 404 `POST_NOT_FOUND` ở mọi endpoint |

Không phải tác giả mà xóa → 403 `FORBIDDEN` (khác 404: bài có tồn tại, chỉ là không có quyền).

### Phạm vi bảng tin (quyết định 13/11)

Đặc tả không ghi ai thấy bài của ai. Mặc định đã chốt: **bài của tôi + bạn bè + người đang match**, chính là `[tôi, ...chatPartnerIds(tôi)]` ([posts.service.ts:110-113](../../src/modules/posts/posts.service.ts#L110-L113)), nên luật "ai thấy bài" trùng luật "ai chat được" và tự loại người có chặn. Người lạ không có trong feed nhưng vẫn mở được bài rời hoặc tab bài viết trên hồ sơ (`GET /users/:id/posts`) nếu không chặn. Muốn đổi phạm vi chỉ sửa một dòng.

Feed phân trang **con trỏ** như tin nhắn (`before=<postId>`, so `createdAt` rồi `id`), vì bài mới liên tục được chèn vào đầu. Bình luận dùng `offset`, sắp **cũ nhất trước** (đọc như luồng hội thoại).

### Số liệu trên mỗi bài, không N+1

`Post` trả `reactions` theo 6 loại, `reactionCount`, `myReaction`, `commentCount`. Cho một trang 10 bài, [posts.service.ts:26-35](../../src/modules/posts/posts.service.ts#L26-L35) chạy đúng 4 truy vấn: thẻ tác giả, `reaction.groupBy(["postId", "type"])`, cảm xúc của tôi (`findMany` theo `postId in`), `comment.groupBy(["postId"])`. Rồi ghép bằng `Map`. Nếu lặp từng bài mà hỏi DB thì 10 bài là 40 truy vấn ("N+1").

### Cảm xúc: mỗi người một, đổi được

Khóa chính `(post_id, user_id)` nên `PUT /posts/:id/reaction { type }` là `upsert`: chưa có thì tạo, có rồi thì đổi `type`. Chỉ `notify(POST_REACTION)` ở **lần thả đầu** (kiểm tra `before` trước khi upsert), đổi loại không báo lại. `DELETE` là `deleteMany` → idempotent. Cả hai trả `{ reactions, reactionCount, myReaction }` để Android cập nhật tại chỗ, không tải lại feed.

### Thông báo

`notify()` tạo dòng `notifications` + push cho **tác giả bài**, bỏ qua khi tác giả tự bình luận / tự thả. Người bình luận thứ 3 không nhận gì (chưa có "theo dõi bình luận", ngoài phạm vi).

## 4. Bức tranh quan hệ sau chương này

```
người lạ ──vuốt thích 2 chiều──► MATCH ──┐
                                         ├──► canChat ──► chat, presence, thấy bài trên feed
người quen ──mời + chấp nhận──► BẠN BÈ ──┘
chặn ──► xóa match, xóa bạn bè, ẩn mọi thứ (hồ sơ, tìm kiếm, chat, bài viết)
```

## Câu hỏi thầy có thể hỏi

**Tìm theo tên tài khoản không dấu làm thế nào?**
Extension `unaccent` của PostgreSQL: `unaccent(lower(display_name)) LIKE '%' || unaccent(lower(q)) || '%'`. Tạo bằng migration, chạy được cả trên máy dev và VPS. UID thì so bằng `id` chính xác.

**Lời mời kết bạn lưu thế nào?**
Cùng bảng `friendships` với bạn bè: `status PENDING`, `requester_id` ghi ai mời; chấp nhận thì đổi `ACCEPTED`. Cặp lưu `user_a < user_b` nên hai người mời nhau không tạo 2 dòng; mời nhau cùng lúc được xử lý bằng advisory lock, người sau tự thành bạn.

**Bạn bè có chat được không, khác match thế nào?**
Có. Luật chat là match **hoặc** bạn bè, không chặn. Match dành cho người lạ qua vuốt, bạn bè cho người quen qua tìm UID / tên.

**Ai thấy bài của ai?**
Feed: bài của mình, bạn bè, người đang match (mặc định tự chọn vì đặc tả không ghi, dùng chung `chatPartnerIds`). Bài rời và tab bài viết trên hồ sơ: ai không bị chặn cũng xem được.

**Mỗi người thả nhiều cảm xúc được không?**
Không, khóa chính `(post_id, user_id)`: `PUT` lần nữa là đổi loại. Tác giả chỉ được báo lần đầu.

**Xóa bình luận của người khác trong bài mình được không?**
Được: chủ bài hoặc tác giả bình luận. Người thứ ba → 403.
