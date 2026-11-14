# Chương 11. JavaScript / TypeScript gặp trong code

## Vì sao cần chương này

Đọc code backend bị vấp không phải vì nghiệp vụ khó mà vì vài cú pháp xuất hiện khắp nơi: `?.`, `??`, `...`, `.flatMap`, `new Map(...)`, `await Promise.all`. Chương này giải thích từng cái bằng **chính dòng code của dự án**, để sau đó bạn đọc file nào cũng không phải đoán.

## 1. `async` / `await` và Promise

Mọi thứ chạm DB, mạng, file đều **không trả kết quả ngay** mà trả một `Promise` (lời hứa sẽ có kết quả). `await` dừng hàm hiện tại tới khi lời hứa xong, nhưng **không dừng cả server** (request khác vẫn được xử lý).

```ts
// src/middlewares/auth.ts:10-18
export async function authenticate(token) {
  const userId = await verifyAccessToken(token);                       // chờ kiểm tra chữ ký
  const exists = await prisma.user.findUnique({ where: { id: userId } }); // chờ DB
  if (!exists) throw new HttpError(401, "INVALID_TOKEN", "…");
  return userId;                                                       // hàm async luôn trả Promise<string>
}
```

Quên `await` là lỗi kinh điển: `const exists = prisma.user.findUnique(...)` không có `await` thì `exists` là một Promise, luôn "truthy", điều kiện `!exists` không bao giờ đúng. TypeScript thường bắt được vì kiểu không khớp.

`throw` trong hàm async = Promise bị reject. Express 5 bắt reject của handler và đưa về `errorHandler`, nên route không cần try/catch (chương 1).

**Cố ý không chờ**: `void sendPush(...)` ([chat.service.ts:167](../../src/modules/chat/chat.service.ts#L167)). `void` nói với TypeScript "tôi biết đây là Promise và tôi bỏ qua kết quả". Request trả về ngay, push chạy nền; vì thế `sendPush` phải tự bắt mọi lỗi (chương 8).

## 2. `Promise.all` và `Promise.allSettled`: chạy song song

```ts
// src/modules/users/user-card.ts:31-45
const [profiles, myInterests] = await Promise.all([
  prisma.profile.findMany({ … }),
  prisma.userInterest.findMany({ … }),
]);
```

Hai truy vấn **độc lập** được gửi cùng lúc; tổng thời gian = cái chậm nhất thay vì tổng hai cái. Kết quả là mảng theo đúng thứ tự, **destructuring** (`const [a, b] =`) tách ra. Chat dùng 5 truy vấn song song cho danh sách hội thoại; bài viết 4.

Không dùng `Promise.all` khi cái sau cần kết quả cái trước (phải `await` tuần tự), hoặc khi nằm trong transaction (`tx` chạy trên một kết nối, song song cũng xếp hàng).

`Promise.all` **thất bại cả** nếu một phần tử reject. Khi muốn biết từng cái thành công hay không, dùng `Promise.allSettled` ([posts.service.ts:76](../../src/modules/posts/posts.service.ts#L76)): tải 4 ảnh lên Cloudinary, một ảnh lỗi thì vẫn biết 3 ảnh kia đã lên để xóa đi.

## 3. `Map` và `Set`: tra cứu nhanh thay vì tìm trong mảng

**Set** = tập hợp không trùng, hỏi "có trong tập không" rất nhanh (O(1)):

```ts
// src/modules/users/user-card.ts:46-50
const mine = new Set(myInterests.map((i) => i.interestId));          // {3, 7, 12}
... isCommon: mine.has(ui.interest.id)                                // sở thích này có trùng với tôi?
```

Với mảng phải `myInterests.some((i) => i.interestId === id)`: duyệt cả mảng mỗi lần hỏi. 10 ứng viên × 5 sở thích × 5 sở thích của tôi = 250 so sánh; với `Set` là 50 phép `has`.

**Map** = từ điển khóa → giá trị. Mẫu dùng khắp code: **truy vấn một lần cho cả trang, rồi tra theo id**:

```ts
// src/modules/chat/chat.service.ts:58-61
const lastByConv = new Map(lastMessages.map((m) => [m.conversationId, toMessage(m)]));   // id hội thoại → tin cuối
const unreadByConv = new Map(unread.map((u) => [u.conversationId, u._count._all]));     // id → số chưa đọc
...
lastMessage: lastByConv.get(c.id) ?? null,
unreadCount: unreadByConv.get(c.id) ?? 0,
```

`new Map([[k1, v1], [k2, v2]])` nhận mảng các cặp; `.get(k)` trả giá trị hoặc `undefined`. `loadCards()` trả `Map<id, UserCard>` vì `findMany` không giữ thứ tự id truyền vào, nơi gọi tự sắp lại.

Khác object `{}`: khóa Map có thể là bất kỳ kiểu nào, giữ thứ tự chèn, có `.size`, và không dính thuộc tính kế thừa.

## 4. `map` / `filter` / `flatMap` / `sort` / `reduce`

Các hàm này **không sửa mảng gốc** (trừ `sort`), trả mảng mới; thường nối chuỗi.

| Hàm | Làm gì | Trong code |
|---|---|---|
| `map(fn)` | biến mỗi phần tử thành thứ khác, giữ số lượng | `photos.map((photo) => ({ ...photo, isMain: photo.position === 0 }))` |
| `filter(fn)` | giữ phần tử `fn` trả đúng | `[...ids].filter((id) => !blocked.has(id))` ([relationship.ts](../../src/lib/relationship.ts), `chatPartnerIds`) |
| `flatMap(fn)` | map rồi "dẹt" một tầng: trả `[]` để **bỏ**, `[x]` để giữ, `[x, y]` để nhân đôi | `ids.flatMap((id) => { const card = cards.get(id); return card ? [card] : []; })` ([user-card.ts:72-75](../../src/modules/users/user-card.ts#L72-L75)): map + filter trong một lượt, bỏ id không còn hồ sơ |
| `sort((a, b) => …)` | sắp **tại chỗ** theo hàm so sánh: âm → a trước, dương → b trước, 0 → giữ | `.sort((a, b) => Number(b.isCommon) - Number(a.isCommon))` ([user-card.ts:52](../../src/modules/users/user-card.ts#L52)): `true − false = 1` nên sở thích chung lên trước |
| `reduce(fn, init)` | gộp mảng thành một giá trị | `Object.values(counts).reduce((a, b) => a + b, 0)` ([posts.service.ts](../../src/modules/posts/posts.service.ts)): tổng cảm xúc |
| `some(fn)` / `find(fn)` | có phần tử nào thỏa? / phần tử đầu thỏa | `events.find((e) => e.event === "message:new")` trong test |

Về `sort`: hàm so sánh trả số. Sắp giảm dần theo điểm là `(a, b) => b.score - a.score`. Sắp chuỗi dùng `a.localeCompare(b)`. Ở `push.ts`, `flatMap` với chỉ số: `result.responses.flatMap((r, i) => lỗi ? [tokens[i]] : [])` lấy token tương ứng vị trí `i`.

## 5. Spread `...`, destructuring, điều kiện trong object

**Spread** sao chép / gộp:

```ts
{ ...card, username: user.username, matchId: match?.id ?? null }   // users.routes.ts: lấy hết trường của card rồi thêm 3 trường
[...matches, ...friendships]                                       // relationship.ts: nối hai mảng
new Set([...matches, ...friendships].map(...))
```

**Điều kiện trong object literal** (mẫu rất hay gặp):

```ts
// src/modules/swipe/swipe.service.ts:62-64
where: { swiperId: userId, ...(action && { action }), target: { … } }
```

`action && { action }`: nếu `action` là `undefined` thì biểu thức là `undefined`, spread `...undefined` **không thêm gì**; nếu có thì thêm `{ action: "LIKE" }`. Tương tự `...(cursor && { OR: [...] })` ở phân trang con trỏ, `...(ids && { id: { in: ids } })` ở đánh dấu thông báo. Thay cho `if … where.action = action`.

**Destructuring**: lấy trường ra biến trong một dòng.

```ts
const { targetId, action } = SwipeBody.parse(req.body);          // object
const [profiles, myInterests] = await Promise.all([...]);         // mảng
const { username, birthDate, ...profileData } = input;            // rest: phần còn lại gom vào profileData (profile.service.ts)
const otherOf = (pair, me) => (pair.userAId === me ? pair.userBId : pair.userAId);   // tham số
```

## 6. `?.` và `??`: làm việc với null

```ts
match?.id ?? null                       // match có thể null: match?.id là undefined nếu null (không ném lỗi), ?? đổi undefined thành null
m.readAt?.toISOString() ?? null         // chat.service.ts: readAt là Date hoặc null
p?.displayName ?? "Ai đó"               // notifications.service.ts
unreadByConv.get(c.id) ?? 0
```

- `a?.b`: nếu `a` là `null`/`undefined` thì cả biểu thức là `undefined`, không ném "Cannot read properties of null".
- `a ?? b`: `b` **chỉ khi** `a` là `null` hoặc `undefined`. Khác `a || b`: `0`, `""`, `false` với `||` cũng bị thay (sai khi `unreadCount` là 0!), với `??` thì giữ.
- `??=`: gán nếu chưa có: `process.env.JWT_SECRET ??= "e2e-test-secret…"` trong `tests/helpers.ts`.

`!` sau biểu thức (`cards.get(targetId)!`) là "non-null assertion": bảo TypeScript "tôi chắc không null", không kiểm tra lúc chạy. Dùng khi logic phía trên đã đảm bảo (vừa `loadCards` cho đúng id đó).

## 7. Template literal và tagged template

```ts
`user:${userId}`                                   // socket.ts: nối chuỗi, có thể xuống dòng
`${EMAIL_PREFIX}${String(n).padStart(2, "0")}${EMAIL_DOMAIN}`   // seed: "demo.uit01@cupid.dev"
```

Prisma dùng **tagged template**: `` prisma.$queryRaw`SELECT … WHERE id = ${q}::uuid` `` ([users.search.ts](../../src/modules/users/users.search.ts)). Không phải nối chuỗi! Hàm `$queryRaw` nhận các mảnh chuỗi và các giá trị `${}` **riêng rẽ**, gửi giá trị dưới dạng tham số (`$1, $2`) nên người dùng gõ `'; DROP TABLE users; --` cũng chỉ là một chuỗi tìm kiếm. `$queryRawUnsafe` mới là nối chuỗi và chỉ dùng cho SQL do mình viết cứng.

## 8. ESM, `import` đuôi `.js`, và thứ tự import

`package.json` có `"type": "module"`, tsconfig `module: NodeNext`: dự án dùng **ES Modules** (`import`/`export`) thay CommonJS (`require`). Hệ quả:

- Import file nội bộ phải ghi **đuôi `.js`** dù file là `.ts`: `import { env } from "./config/env.js"`. Vì TypeScript không đổi đường dẫn khi biên dịch; lúc chạy Node tìm `env.js` trong `dist/`. `tsx` lúc dev hiểu `.js` → `.ts`.
- `import` tĩnh được **hoist**: chạy trước mọi câu lệnh khác trong file, theo thứ tự viết. Nên `process.env.X = ""` đặt trên dòng `import` vẫn chạy **sau** import. Hai chỗ trong dự án vì thế phải dùng **import động** `await import("./helpers.js")` sau khi đặt env (`tests/push-disabled.test.ts`, `tests/rate-limit.test.ts`), và `seed-uit-social.ts` phải `import "../config/env.js"` **trước** `import "cloudinary"` vì thư viện cloudinary đọc `CLOUDINARY_URL` ngay lúc được nạp.
- Top-level `await` dùng được (helpers.ts, test files).
- `import type { … }`: chỉ lấy kiểu, bị xóa khi biên dịch, không tạo phụ thuộc lúc chạy.

## 9. Vài kiểu TypeScript hay gặp

```ts
type Conv = { id: string; userAId: string; userBId: string; lastMessageAt: Date | null; createdAt: Date };   // alias
export type UserCard = z.infer<typeof UserCard>;      // kiểu suy ra từ schema Zod: sửa schema là kiểu đổi theo
Pick<typeof prisma, "block" | "match" | "friendship">  // chỉ lấy vài thuộc tính của một kiểu (relationship.ts: nhận cả prisma lẫn tx)
Record<string, string>                                 // object khóa chuỗi → giá trị chuỗi (data của push)
Awaited<ReturnType<typeof startServer>>                // kiểu của giá trị mà Promise của hàm trả về
(req as AugmentedRequest).rateLimit                    // ép kiểu khi thư viện gắn thêm thuộc tính lúc chạy
```

`z.infer` là lý do dự án không viết kiểu bằng tay cho body / response: một nguồn sự thật (schema Zod) cho validate, Swagger và kiểu TypeScript.

## Câu hỏi thầy có thể hỏi

**`async/await` để làm gì, server có bị "đứng" khi chờ DB không?**
Chờ kết quả bất đồng bộ (DB, mạng) với cú pháp tuần tự. Không đứng: trong lúc một request chờ DB, Node xử lý request khác (event loop).

**`Promise.all` khác chạy tuần tự chỗ nào?**
Gửi nhiều việc độc lập cùng lúc, tổng thời gian bằng việc chậm nhất. Dùng cho các truy vấn không phụ thuộc nhau.

**Vì sao code hay dùng `Map` / `Set`?**
Để truy vấn một lần cho cả trang rồi tra theo id trong O(1), tránh N+1 truy vấn và tránh tìm trong mảng lồng nhau.

**`??` khác `||`?**
`??` chỉ thay `null`/`undefined`; `||` thay cả `0`, `""`, `false`. Với số đếm (0 tin chưa đọc) phải dùng `??`.

**Vì sao import ghi `.js` trong file `.ts`?**
Dự án dùng ES Modules; TypeScript giữ nguyên đường dẫn khi biên dịch và lúc chạy Node cần `.js` trong `dist/`.

**`$queryRaw` có bị SQL injection không?**
Không, vì là tagged template: giá trị `${}` được gửi làm tham số riêng, không nối vào chuỗi SQL.
