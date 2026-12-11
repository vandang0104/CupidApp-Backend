# Vuốt, Match, Chặn: phía Android cần làm gì

Giai đoạn 1 (11–15/11/2026). Hợp đồng đầy đủ ở Swagger: `https://cupid-nhom5.eastasia.cloudapp.azure.com/docs`, nhóm **Vuốt & Match**, **Chặn**, **Người dùng**.

Mọi API dưới đây cần header `Authorization: Bearer <accessToken>`, gốc là `/api/v1`.

## API mới

| Màn / nút | Gọi | Kết quả |
|---|---|---|
| Nút trái tim ở thẻ Khám phá | `POST /swipes { "targetId": "<id thẻ>", "action": "LIKE" }` | 201, `matched` true hoặc false |
| Nút X ở thẻ Khám phá | `POST /swipes { "targetId": "<id thẻ>", "action": "PASS" }` | 201, `matched` luôn false |
| Danh sách match | `GET /matches?limit=20&offset=0` | `{ items, hasMore }` |
| Nút Hủy match | `DELETE /matches/{matchId}` | 204 |
| Nút Chặn | `POST /blocks { "userId": "<id>" }` | 204 |
| Bỏ chặn (Cài đặt) | `DELETE /blocks/{userId}` | 204 |
| Danh sách đã chặn | `GET /blocks` | `{ items }` |
| Bấm vào ảnh / tên một người | `GET /users/{userId}` | Hồ sơ người đó |
| Lịch sử vuốt (nếu có màn) | `GET /swipes/history?action=LIKE&limit=20&offset=0` | `{ items, hasMore }`, bỏ `action` để lấy cả hai |
| Màn "Ai đã thích bạn" (thêm 11/12) | `GET /likes/received?limit=20&offset=0` | `{ items, hasMore, total }`, xem mục bên dưới |

## Trả về khi vuốt

Chưa match:

```json
{ "matched": false, "match": null }
```

Thành match (người kia đã thích mình trước):

```json
{
  "matched": true,
  "match": {
    "id": "8c1f…",
    "createdAt": "2026-11-12T08:30:00.000Z",
    "user": { "id": "…", "displayName": "Thảo Linh", "age": 25, "photos": [ … ], "interests": [ … ], … }
  }
}
```

Khi `matched` là `true` thì hiện dialog "It's a match!" bằng `match.user` (ảnh, tên). Người kia sẽ thấy match khi mở danh sách match. Push báo match mới có ở giai đoạn 2.

## Thẻ người (`UserCard`)

`match.user`, mỗi dòng của `/matches`, `/blocks`, `/swipes/history` đều dùng cùng một kiểu, giống thẻ ở `/discover` nhưng **không có** `distanceKm` và `compatibility`:

`id, displayName, age, gender, bio, heightCm, city, photos[], interests[]` (mỗi sở thích có `isCommon`).

Riêng `age` và `gender` có thể là `null` ở `/users/{userId}` nếu người đó chưa xong hồ sơ. Ở các API khác thì luôn có.

Nên dùng chung một lớp Java cho kiểu này, `DiscoverCard` kế thừa thêm 2 trường.

## Danh sách match

```json
{
  "items": [
    { "id": "<matchId>", "createdAt": "…", "user": { …UserCard… }, "conversationId": null }
  ],
  "hasMore": false
}
```

`conversationId` là `null` cho tới khi có chat (giai đoạn 2). Trang sau: `offset += limit` khi `hasMore` là `true`.

## Ai đã thích bạn (thêm 11/12/2026)

`GET /likes/received?limit=20&offset=0` (`limit` 1–50, mặc định 20): những người **đã Thích mình mà mình chưa vuốt họ**, mới nhất trước.

```json
{
  "items": [
    { "likedAt": "2026-12-11T08:30:00.000Z", "user": { …UserCard… } }
  ],
  "hasMore": false,
  "total": 3
}
```

- `total`: tổng số người đang chờ mình trả lời (không phụ thuộc `limit` / `offset`), dùng cho badge.
- **Chấp nhận** = `POST /swipes { "targetId": user.id, "action": "LIKE" }`: luôn ra `matched: true`, hiện dialog "It's a match!".
- **Bỏ qua** = `POST /swipes { "targetId": user.id, "action": "PASS" }`.
- Vuốt xong (cả hai cách) người đó biến khỏi danh sách: xóa dòng đó trên app và giảm `total`, hoặc gọi lại từ `offset = 0`.
- Không gồm: người có chặn với mình (2 chiều), tài khoản bị khóa, người chưa xong hồ sơ.
- Chưa xong hồ sơ của mình: 409 `PROFILE_INCOMPLETE` (như `/discover`). `limit` ngoài 1–50: 400 `VALIDATION_ERROR`.
- Người ở đây cũng **không hiện** ở Khám phá nếu mình đã vuốt họ; còn nếu chưa vuốt thì họ có thể vừa ở đây vừa ở Khám phá. Vuốt ở chỗ nào cũng được, chỉ tính một lần.

**Push `NEW_LIKE`**: khi ai đó Thích mình mà **chưa** thành match (và mình chưa vuốt họ), mình nhận push dạng thường (có `notification`, kênh `cupid_default`, như push match):

| Trường | Giá trị |
|---|---|
| `notification.title` | "Có người vừa thích bạn 💘" |
| `notification.body` | "<tên người thích> đã thích bạn. Thích lại để match nhé!" |
| `data.type` | `NEW_LIKE` |
| `data.userId` | id người vừa thích mình |

Bấm push → mở màn "Ai đã thích bạn". Push này **không** lưu vào `GET /notifications`. Thích lại ra match thì cả hai nhận `NEW_MATCH` như cũ, không có `NEW_LIKE`.

## Hồ sơ người khác (`GET /users/{userId}`)

Giống `UserCard` và thêm:

| Trường | Dùng để |
|---|---|
| `username` | Hiện tên tài khoản |
| `matchId` | Khác `null` thì đang match: hiện nút "Hủy match" gọi `DELETE /matches/{matchId}` |
| `mySwipe` | `LIKE`, `PASS` hoặc `null` (chưa vuốt) |

## Mã lỗi cần xử lý

| HTTP | `code` | Khi nào | App nên |
|---|---|---|---|
| 409 | `ALREADY_SWIPED` | Vuốt lại người đã vuốt (vd bấm 2 lần) | Bỏ qua, chuyển sang thẻ sau |
| 404 | `USER_NOT_FOUND` | Người đó đã xóa tài khoản, hoặc hai bên có chặn | Bỏ thẻ, chuyển thẻ sau |
| 409 | `PROFILE_INCOMPLETE` | Mình chưa có ngày sinh / giới tính | Đưa về onboarding |
| 400 | `CANNOT_SWIPE_SELF`, `CANNOT_BLOCK_SELF` | Lỗi code phía app | |
| 404 | `MATCH_NOT_FOUND` | Hủy match đã hủy rồi | Làm mới danh sách |
| 404 | `BLOCK_NOT_FOUND` | Bỏ chặn người chưa chặn | Làm mới danh sách |

## Hành vi cần biết

- **Đã vuốt thì không hiện lại** ở Khám phá, kể cả bấm X. Không có nút hoàn tác.
- **Hủy match (sửa 11/12/2026):** hai người biến khỏi danh sách match của nhau, và **được gặp lại**: server xóa lượt vuốt giữa hai người (cả 2 chiều), nên họ lại hiện ở Khám phá của nhau (nếu qua bộ lọc) như chưa từng vuốt. Hai lượt vuốt đó cũng mất khỏi `/swipes/history`; `mySwipe` ở hồ sơ người kia về `null`. Thích nhau lại thì `matched: true` như thường, **cùng `match.id` cũ** và cùng hội thoại cũ (`conversationId` không đổi, tin nhắn cũ còn). Hội thoại vẫn đọc được sau khi hủy, nhưng gửi tin 403 tới khi match lại hoặc là bạn bè.
- **Chặn (sửa 11/12/2026):** tự hủy match, xóa bạn bè (kể cả lời mời đang chờ) và **xóa lượt vuốt giữa hai người** (cả 2 chiều). Trong lúc chặn, hai bên không thấy nhau ở Khám phá, xem hồ sơ trả 404, không vuốt được nhau. **Bỏ chặn xong hai người là người lạ hoàn toàn:** lại hiện ở Khám phá của nhau (nếu qua bộ lọc), hồ sơ có `mySwipe: null`, `matchId: null`, `friendStatus: "NONE"`, nên nút Thích / "Ghép đôi" bấm lại được. Match và bạn bè **không** tự quay lại; thích nhau lại thì match lại như sau khi hủy match (cùng `match.id` cũ, cùng hội thoại cũ).
- **Admin hủy match** (web admin) thì khác: lượt vuốt vẫn còn, hai người không gặp lại ở Khám phá (vuốt lại → 409 `ALREADY_SWIPED`).
- **Thích cùng lúc:** hai người bấm Thích cùng lúc vẫn ra đúng 1 match. Chỉ người bấm sau nhận `matched: true`, người kia thấy ở danh sách match.

## Việc cần làm sớm cho giai đoạn 2

**Tạo Firebase project** để có push ở giai đoạn 2:
1. Vào Firebase Console, tạo project, thêm app Android package `com.example.cupid`, tải `google-services.json` vào `app/`.
2. Project settings → Service accounts → **Generate new private key**. Gửi file JSON này **riêng cho bạn làm backend** (Zalo/Drive riêng). **Không** đưa vào git của cả 2 repo.
