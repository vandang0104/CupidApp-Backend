# Chương 6. Vuốt và Match

## Vì sao cần chương này

"Match" là khoảnh khắc quan trọng nhất của app, và cũng là nơi dễ sai nhất về **đồng thời**: hai người bấm Thích cùng một giây. Chương này giảng transaction, khóa advisory, và các luật đi kèm (hủy match, chặn).

Code: [modules/swipe/swipe.service.ts](../../src/modules/swipe/swipe.service.ts), [modules/match/match.service.ts](../../src/modules/match/match.service.ts), [lib/relationship.ts](../../src/lib/relationship.ts). Bàn giao Android: [android-swipe-match.md](../android-swipe-match.md).

## 1. Dữ liệu

```
swipes:  (swiper_id, target_id) UNIQUE, action LIKE | PASS | SUPER_LIKE(P2), created_at
matches: (user_a_id < user_b_id) UNIQUE, created_at, unmatched_at, unmatched_by_id
blocks:  (blocker_id, blocked_id) PK
```

Một lượt vuốt là một dòng `swipes`. Match **không phải** bảng riêng tách khỏi swipes mà là kết quả: khi A LIKE B và đã có dòng B LIKE A → tạo dòng `matches`. Lịch sử vuốt (`GET /swipes/history`) chỉ là `SELECT … FROM swipes WHERE swiper_id = tôi`.

## 2. `POST /swipes` từng bước

```ts
// src/modules/swipe/swipe.service.ts:15-55 (rút gọn)
await requireCompletedProfile(userId);                       // 409 PROFILE_INCOMPLETE
if (targetId === userId) throw 400 CANNOT_SWIPE_SELF;
target chưa hoàn tất hồ sơ hoặc có chặn → 404 USER_NOT_FOUND  // như không tồn tại
const pair = orderPair(userId, targetId);
const match = await prisma.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${a + ":" + b}))`;   // (1) khóa theo cặp
  try { await tx.swipe.create({ swiperId, targetId, action }); }                   // (2) ghi swipe
  catch (P2002) { throw 409 ALREADY_SWIPED; }
  if (action !== "LIKE") return null;
  const likedBack = await tx.swipe.findFirst({ where: { swiperId: targetId, targetId: userId, action: in [LIKE, SUPER_LIKE] } });  // (3)
  if (!likedBack) return null;
  const created = await tx.match.create({ data: pair });                           // (4)
  await tx.notification.createMany([NEW_MATCH cho cả hai]);                        // (5)
  return created;
});
// sau transaction: push "It's a match!" cho cả hai, không chờ
```

Trả `{ matched: false, match: null }` hoặc `{ matched: true, match: { id, createdAt, user: UserCard } }`. Chỉ **người bấm sau** nhận `matched: true` (người bấm trước đã nhận false từ trước rồi); người đó biết qua push / danh sách match.

## 3. Transaction: tất cả hoặc không gì

`prisma.$transaction(async (tx) => …)`: mọi lệnh qua `tx` nằm trong **một** giao dịch PostgreSQL. Nếu bước (4) hay (5) lỗi (mất kết nối, DB đầy), bước (2) cũng bị hủy (rollback). Không bao giờ có tình trạng "đã ghi swipe nhưng không có match" hay "có match mà thiếu thông báo".

Tính chất này gọi là **atomicity** (chữ A trong ACID). Dùng `tx` thay `prisma` bên trong callback là bắt buộc, dùng nhầm `prisma` là lệnh đó chạy ngoài giao dịch.

## 4. Hai người thích nhau cùng lúc: vấn đề và lời giải

Không có khóa, hai request chạy song song có thể như sau:

```
  A thích B                              B thích A
  ─────────────────────                  ─────────────────────
  INSERT swipe A→B                       INSERT swipe B→A
  SELECT swipe B→A ? → chưa có (B chưa commit)
                                         SELECT swipe A→B ? → chưa có (A chưa commit)
  → không match                          → không match
```

Cả hai cùng "không thấy" lượt thích của nhau → **mất match** dù hai dòng swipe đều đã lưu. Lỗi này hiếm nhưng có thật, và rất khó tái hiện bằng tay.

Lời giải ở bước (1): **advisory lock** của PostgreSQL.

```sql
SELECT pg_advisory_xact_lock(hashtext('idA:idB'))
```

- `hashtext()` băm chuỗi "idA:idB" (đã sắp bằng `orderPair`, nên A–B và B–A ra **cùng một** số) thành một số nguyên.
- `pg_advisory_xact_lock(n)` xin khóa mang số `n`. Ai xin trước thì được; ai xin sau phải **chờ** tới khi giao dịch của người trước kết thúc (`xact` = transaction: khóa tự nhả khi commit / rollback, không bao giờ quên nhả).
- Khóa này không gắn với bảng hay dòng nào (advisory = "tư vấn"), chỉ là một "chỗ xếp hàng" có tên do ta đặt. Hai cặp khác nhau có số khác nhau nên không chờ nhau.

Với khóa, dòng thời gian trở thành:

```
  A thích B                              B thích A
  lock(hash A:B) → được                  lock(hash A:B) → CHỜ
  INSERT A→B; SELECT B→A? chưa
  commit (nhả khóa) ──────────────────►  → được khóa
                                         INSERT B→A; SELECT A→B? CÓ (A đã commit)
                                         → tạo match ✔
```

Bộ test chạy ca này 3 vòng bằng `Promise.all` hai request thật ([tests/swipe-match.test.ts](../../tests/swipe-match.test.ts), "hai người thích nhau CÙNG LÚC"): luôn đúng 1 dòng `matches` và đúng 1 người nhận `matched: true`. Cùng kỹ thuật dùng cho lời mời kết bạn hai chiều (chương 9).

Vì sao không dùng unique của `matches` để phát hiện trùng? Unique chặn được **2 dòng match**, nhưng không chữa được ca **0 dòng** ở trên. Khóa mới làm được.

## 5. Vuốt trùng: để DB nói

Không `SELECT` kiểm tra rồi `INSERT` (vẫn có khe hở giữa hai lệnh). Cứ `INSERT`; unique `(swiper_id, target_id)` ném lỗi Prisma `P2002` → đổi thành 409 `ALREADY_SWIPED`. Android nhận 409 khi người dùng bấm hai lần → bỏ qua, sang thẻ sau.

## 6. Hủy match và chặn

| | Hủy match (`DELETE /matches/:id`) | Chặn (`POST /blocks`) |
|---|---|---|
| Ghi gì | `unmatched_at`, `unmatched_by_id` (soft delete) **và xóa 2 dòng `swipes` của cặp** (1 transaction, từ 11/12/2026) | thêm dòng `blocks`; **đồng thời** unmatch, xóa `friendships` **và 2 dòng `swipes`** của cặp (1 transaction có `lockPair`, từ 11/12/2026) |
| Khám phá | **gặp lại** như chưa vuốt (nếu qua bộ lọc) | không thấy nhau khi đang chặn (NOT EXISTS blocks, 2 chiều); bỏ chặn rồi thì **gặp lại** như người lạ |
| Hồ sơ `GET /users/:id` | vẫn xem được, `matchId: null` | 404 cả hai chiều, "như không tồn tại" |
| Chat | 403 `CHAT_NOT_ALLOWED`, trừ khi là bạn bè | 403; hội thoại ẩn khỏi danh sách |
| Vuốt lại | được; thích nhau lại thì **hồi sinh dòng match cũ** (cùng `matchId`, cùng hội thoại) | 404 khi đang chặn; bỏ chặn rồi thì được, thích nhau lại thì hồi sinh dòng match cũ |
| Hoàn lại | thích nhau lại | bỏ chặn (`DELETE /blocks/:userId`): thành người lạ, match / bạn bè **không** tự quay lại |

`unmatch()` chạy trong 1 transaction: tìm match còn hiệu lực mà tôi là a hoặc b (không có → 404 `MATCH_NOT_FOUND`), lấy khóa advisory theo cặp (`lockPair`, cùng khóa với vuốt), rồi `updateMany` với điều kiện `id = :matchId AND unmatched_at IS NULL` (`count === 0` → 404: người kia vừa hủy cùng lúc), rồi xóa 2 dòng `swipes` của cặp. Lỗi giữa chừng thì không có gì thay đổi.

Vì sao hồi sinh dòng cũ thay vì tạo mới? `matches` có UNIQUE (user_a_id, user_b_id): tạo dòng thứ hai cho cùng cặp sẽ lỗi trùng khóa. Hồi sinh (`unmatched_at = null`, `unmatched_by_id = null`, `created_at = now()`) giữ `matchId` cũ nên thông báo NEW_MATCH cũ vẫn trỏ đúng; hội thoại gắn theo cặp nên tự là hội thoại cũ. Không cần migration.

`block()` dùng `createMany({ skipDuplicates: true })` nên chặn lại người đã chặn vẫn 204, idempotent (gọi nhiều lần như một lần).

## 7. Luật dùng chung: `relationship.ts`

Mọi module hỏi "hai người này quan hệ gì" đều qua một file, để luật không bị viết lệch ở nhiều chỗ:

| Hàm | Trả lời |
|---|---|
| `orderPair(a, b)` | cặp đã sắp `userAId < userBId` |
| `isBlockedEither(a, b)` | có ai chặn ai không (2 chiều) |
| `findActiveMatch(a, b)` | dòng match còn hiệu lực hoặc null |
| `canChat(a, b)` | **không chặn** VÀ (**match còn** HOẶC **bạn bè ACCEPTED**) |
| `chatPartnerIds(me)` | danh sách mọi người tôi `canChat` được (dùng cho presence và phạm vi bảng tin) |

Luật chat chốt 14/10/2026: match dành cho người lạ tìm qua vuốt, bạn bè là người quen ngoài đời tìm bằng UID / tên tài khoản. Hủy match vẫn chat nếu là bạn; xóa bạn vẫn chat nếu còn match.

## Câu hỏi thầy có thể hỏi

**Match được tạo khi nào?**
Khi A LIKE B mà đã có dòng B LIKE A. Tạo trong cùng transaction với lượt vuốt, kèm 2 thông báo `NEW_MATCH`; sau đó push cho cả hai.

**Hai người thích nhau cùng lúc thì sao?**
Dùng `pg_advisory_xact_lock(hashtext(cặp))` để hai request của cùng một cặp chạy lần lượt; người sau thấy lượt thích của người trước và tạo match. Có test tự động 3 vòng bằng 2 request song song.

**Vì sao cần transaction ở đây?**
Để không bao giờ có swipe mà thiếu match, hay match mà thiếu thông báo khi một bước lỗi.

**Hủy match xóa dữ liệu không?**
Dòng match không xóa, chỉ đánh dấu `unmatched_at` và ai hủy. Nhưng 2 lượt vuốt của cặp bị xóa (từ 11/12/2026), để hai người gặp lại ở Khám phá và có thể match lại. Hội thoại và tin nhắn giữ nguyên.

**Chặn khác hủy match thế nào?**
Chặn ẩn hoàn toàn (Khám phá, hồ sơ 404, tìm kiếm, chat, bài viết) và tự hủy match + bạn bè + xóa lượt vuốt. Bỏ chặn không khôi phục match hay bạn bè: hai người thành người lạ, gặp lại ở Khám phá và vuốt lại được. Chỉ **admin hủy match** là giữ lượt vuốt (không gặp lại).

`block()` cũng lấy `lockPair`, và `swipe()` kiểm tra chặn lại **sau** khi có khóa: nếu người kia vừa chặn trong lúc mình đang bấm Thích, lượt vuốt không được ghi sót lại sau khi chặn.

**Người bấm Thích trước làm sao biết đã match?**
Nhận push "It's a match!" (nếu đã lưu FCM token), và match hiện ở `GET /matches`. Chỉ người bấm sau nhận `matched: true` ngay trong response.
