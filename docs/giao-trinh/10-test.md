# Chương 10. Test

## Vì sao cần chương này

"Em có test không, test cái gì?" là câu hỏi hay gặp, và câu trả lời "em bấm Postman thử" không thuyết phục. Backend có **bộ test tự động chạy lại được**: 10 file, 51 ca, bật server thật, gọi HTTP thật, mở 2 socket thật, trên một database riêng, chạy khoảng 45 giây. Chương này giảng bộ test chạy thế nào, đọc kết quả, và tự thêm một ca mới.

Code: [tests/](../../tests/). Không thêm thư viện test nào: dùng `node:test` và `node:assert` có sẵn trong Node 24, `tsx` để chạy TypeScript, `socket.io-client` (đã có) làm client socket.

## 1. Test end-to-end là gì, khác unit test

| | Unit test | End-to-end (e2e, cách dự án dùng) |
|---|---|---|
| Kiểm tra | một hàm riêng lẻ, DB giả | cả hệ thống: HTTP → middleware → service → PostgreSQL thật → socket |
| Ưu | nhanh, chỉ đúng chỗ hỏng | giống hệt app Android gọi; bắt được lỗi ghép nối (route sai tên, Zod chặn nhầm, index thiếu) |
| Nhược | không bắt lỗi ghép nối | chậm hơn (giây thay vì mili-giây), cần DB |

Với đồ án nhỏ, e2e cho **độ tin cậy trên mỗi dòng code** cao nhất: mỗi test là một kịch bản người dùng viết thành code.

## 2. Bộ khung: `tests/helpers.ts`

```
helpers.ts
├─ Kiểm tra TEST_DATABASE_URL (phải có, tên DB phải chứa "test") → thiếu thì dừng ngay       :10-14
├─ Đặt biến môi trường TRƯỚC khi import app: DATABASE_URL = DB test, NODE_ENV=test,
│  OTP_DEBUG=true (lấy OTP từ response), SMTP_HOST="" (không gửi mail thật),
│  PUSH_DRY_RUN=true (không push thật), RATE_LIMIT_ENABLED=false                               :16-22
├─ await import("../src/app.js") … (import ĐỘNG, sau khi đặt env)                             :24-26
├─ startServer(): createServer(createApp()) + initSocket, listen cổng 0 (ngẫu nhiên)          :33-48
├─ Client: fetch wrapper, tự gắn Bearer, parse JSON, trả { status, body, headers }
├─ expectError(res, 400, "VALIDATION_ERROR"): kiểm tra mã + định dạng { error: { code, message } }
├─ registerUser(url, { gender, birthDate, location, interestIds… }): đi đúng 3 bước đăng ký + onboarding
├─ makeMatch(a, b): a thích b, b thích a, trả matchId
├─ cleanup(): xóa mọi user email e2e-<RUN_ID>-*@test.cupid.dev (cascade xóa hết dữ liệu con)
└─ waitFor(fn, ms): chờ một sự kiện socket tới
```

Vì sao **import động** (`await import`) thay vì `import … from`? Vì `import` tĩnh được chạy trước mọi dòng khác trong file, kể cả dòng đặt `process.env`; app sẽ đọc `.env` của máy dev và nối vào DB dev. Lỗi này đã gặp thật ngày 13/11 ở `push-disabled.test.ts` (chương 11, mục ESM).

Mỗi lần chạy có `RUN_ID` ngẫu nhiên 6 ký tự; mọi tài khoản tạo ra mang mã đó trong email, nên hai lần chạy không đụng nhau, và `cleanup()` chỉ xóa đúng dữ liệu của lần chạy này. Vị trí GPS trong test Khám phá cũng được rải ngẫu nhiên ra đại dương để không lẫn với dữ liệu khác trong cùng DB.

## 3. Database test

Bộ test **từ chối chạy** nếu `TEST_DATABASE_URL` thiếu hoặc tên DB không có chữ `test`: không bao giờ chạy nhầm lên DB dev có dữ liệu, càng không lên VPS.

Hai cách có DB test trên máy dev:

**A. Docker Desktop đang bật** (`npm run db:up`):

```powershell
docker compose exec db psql -U cupid -c "CREATE DATABASE cupid_test"
$env:DATABASE_URL = "postgresql://cupid:cupid@localhost:5432/cupid_test?schema=public"; npx prisma migrate deploy
$env:TEST_DATABASE_URL = "postgresql://cupid:cupid@localhost:5432/cupid_test?schema=public"
npm run test:e2e
```

**B. Không có Docker**: gói npm `embedded-postgres` tải một PostgreSQL thật về thư mục tạm, không cần cài gì. Cài **ngoài repo** (không thêm vào `package.json`, vì đổi `package.json` làm VPS cài lại thư viện 13 phút):

```powershell
mkdir C:\tmp\epg; cd C:\tmp\epg; npm init -y; npm install embedded-postgres
# start.mjs: new EmbeddedPostgres({ databaseDir: "./data", user: "cupid", password: "cupid", port: 54329, persistent: false })
#            await pg.initialise(); await pg.start(); await pg.createDatabase("cupid_test")
node start.mjs            # để chạy, mở terminal khác
cd d:\cupid-backend
$env:DATABASE_URL = "postgresql://cupid:cupid@localhost:54329/cupid_test?schema=public"; npx prisma migrate deploy
$env:TEST_DATABASE_URL = $env:DATABASE_URL; npm run test:e2e
```

Toàn bộ test ngày 13/11 chạy theo cách B (Postgres 18 nhúng); `unaccent` có sẵn trong bản nhúng nên migration tìm kiếm cũng chạy.

## 4. Chạy và đọc kết quả

```
npm run test:e2e        = node --import tsx --test --test-concurrency=1 tests/*.test.ts
```

`--test-concurrency=1`: chạy từng file một (mỗi file là một tiến trình riêng, bật server riêng); chạy song song thì các file tranh nhau DB và rate limit. Kết quả dạng TAP, cuối có tóm tắt:

```
▶ Vuốt và match
  ✔ A thích B: chưa match; B thích A: match, đúng 1 dòng, 2 thông báo NEW_MATCH (412ms)
  ✔ hai người thích nhau CÙNG LÚC → đúng 1 match, đúng 1 người nhận matched: true (1234ms)
✖ failing tests:
✖ phân trang con trỏ … (529ms)
  AssertionError [ERR_ASSERTION]: mong 400 INVALID_CURSOR, nhận 200 {"items":[]}
      at tests/chat.test.ts:144:5
ℹ tests 51  ℹ pass 50  ℹ fail 1
```

Đọc một ca fail: dòng `AssertionError` nói **mong gì, nhận gì** (helper `expectError` in cả body), dòng `at` chỉ file và dòng test. Chạy riêng một file để lặp nhanh: `node --import tsx --test tests/chat.test.ts`. Lọc một ca: thêm `--test-name-pattern "con trỏ"`.

Log morgan bị tắt khi `NODE_ENV=test` để output sạch; log `[push] bỏ qua …` vẫn in để thấy đường push chạy.

## 5. Bản đồ 51 ca

| File | Ca | Điểm đáng chú ý |
|---|---|---|
| `auth.test.ts` | 9 | 3 bước đăng ký, OTP sai / gửi quá sớm, refresh xoay vòng, 401 ba kiểu (thiếu, rác, **tài khoản đã xóa**), đổi / quên mật khẩu đá máy khác |
| `profile-discover.test.ts` | 8 | onboarding từng bước, bộ lọc mặc định (tuổi ≤ 60), lọc giới / tuổi / khoảng cách / chiều cao / sở thích, sắp theo điểm, **ứng viên không vị trí** |
| `swipe-match.test.ts` | 6 | match + 2 thông báo, 409 vuốt trùng, **2 request Thích cùng lúc × 3 vòng**, lịch sử, unmatch, chặn / bỏ chặn |
| `chat.test.ts` | 11 | 403 người lạ, danh sách sắp theo tin mới, con trỏ 25 tin / trang 10, seen, **chặn và hủy match giữa chừng**, ảnh thật lên Cloudinary, **socket**: token sai bị từ chối, `message:new` đúng người (kể cả máy 2) và người ngoài không nhận, typing, `message:read`, presence online / offline, 2 kết nối |
| `notifications-push.test.ts` | 4 | token chuyển chủ, danh sách / đánh dấu đọc, **xác thực khóa Firebase với Google**, token FCM rác bị xóa (dryRun) |
| `push-disabled.test.ts` | 1 | không có khóa Firebase: match và gửi tin vẫn 201 |
| `friends-search.test.ts` | 4 | tìm UUID / username / tên không dấu, ẩn người chặn, lời mời hai chiều **cùng lúc**, chấp nhận → chat được, xóa bạn → 403 |
| `posts.test.ts` | 6 | EMPTY_POST, TOO_MANY_FILES, feed đúng phạm vi + con trỏ, 403 xóa bài người khác, bình luận / cảm xúc / thông báo không tự báo |
| `rate-limit.test.ts` | 2 | 10 lần đăng nhập sai rồi 429 có `Retry-After`, 5 lần OTP rồi 429 |

Ba file cuối cùng mỗi file tự đặt biến môi trường khác helper (tắt Firebase, bật rate limit) **trước** khi import động helper.

Không có trong bộ e2e (và vì sao): gửi push **thật** tới điện thoại (cần máy thật và sự đồng ý; dùng dryRun), gửi email thật (tắt SMTP), hành vi Caddy / HTTPS (kiểm tra bằng smoke test trên VPS).

## 6. Smoke test trên VPS: `tests/smoke-remote.ts`

Sau mỗi lần deploy: `BASE_URL=https://cupid-nhom5… npx tsx tests/smoke-remote.ts`. Script tạo 3 tài khoản tạm `smoke-<mã>-N@test.cupid.dev` qua API thật (cần `OTP_DEBUG=true`), chạy 13 bước xuyên mọi giai đoạn (Swagger đủ đường dẫn, match, hội thoại, **socket qua wss**, typing / seen / presence, thiết bị, kết bạn, tìm kiếm, bài viết, hủy match → 403, chặn → 404, lỗi chuẩn), in PASS / FAIL, rồi in sẵn lệnh xóa 3 tài khoản tạm (chạy trên VPS, so số user trước / sau). Ngày 13/11 chạy 2 lần, 13/13 PASS, số user về đúng 66.

Khác bộ e2e: không tự xóa được (API không có xóa tài khoản), chỉ đi đường "đúng", và chạy trên dữ liệu thật nên không được làm gì phá hoại.

## 7. Tự thêm một ca test

Ví dụ: kiểm tra "không gửi được tin rỗng toàn khoảng trắng". Mở `tests/chat.test.ts`, trong `describe("Tin nhắn")` thêm:

```ts
it("tin chỉ có khoảng trắng → 400", async () => {
  const a = await registerUser(server.url);          // 1. dựng dữ liệu riêng cho ca này
  const b = await registerUser(server.url);
  await makeMatch(a, b);
  const conv = await a.client.post("/conversations", { userId: b.id });
  const res = await a.client.post(`/conversations/${conv.body.id}/messages`, { content: "   " });   // 2. gọi API
  expectError(res, 400, "VALIDATION_ERROR");          // 3. khẳng định
});
```

Ba quy tắc: **tự tạo dữ liệu** (không dựa vào ca khác, vì thứ tự có thể đổi), **gọi qua HTTP** như app (không gọi service trực tiếp, trừ khi cần đọc DB để kiểm chứng, lúc đó dùng `prisma` từ helper), **khẳng định cả mã lẫn code lỗi**. Chạy `node --import tsx --test tests/chat.test.ts`, thấy ✔ là xong; `npm run typecheck` để chắc file test không lỗi kiểu (`tests/tsconfig.json`).

Cần sự kiện socket: mở bằng `connectSocket(token)` trong file chat (gom sự kiện vào mảng `events`), rồi `await waitFor(() => events.find(e => e.event === "message:new"))`.

## Câu hỏi thầy có thể hỏi

**Em test bằng gì, bao nhiêu ca?**
`node:test` có sẵn của Node, 51 ca e2e trong 10 file: bật server thật, gọi HTTP và Socket.IO thật trên PostgreSQL riêng; thêm 13 bước smoke test chạy thẳng vào VPS sau mỗi lần deploy.

**Test chạy trên database nào, có ảnh hưởng dữ liệu thật không?**
DB test riêng, bắt buộc tên có chữ "test"; mỗi lần chạy tạo tài khoản mang mã riêng và xóa hết ở cuối. Không bao giờ chạy lên VPS.

**Làm sao test "hai người thích nhau cùng lúc"?**
`Promise.all` hai request thật từ hai tài khoản, lặp 3 vòng; khẳng định đúng 1 dòng `matches` và đúng 1 response `matched: true`.

**Test realtime thế nào?**
Mở 2–3 client `socket.io-client` thật tới server test, gửi tin qua REST, chờ sự kiện bằng `waitFor` với timeout; kiểm tra cả người ngoài **không** nhận được.

**Test có gửi email hay push thật không?**
Không: SMTP tắt (OTP lấy từ `devCode`), FCM ở chế độ dryRun (Google kiểm tra khóa và token nhưng không gửi tới máy).

**Sửa code xong em biết có hỏng gì không bằng cách nào?**
`npm run typecheck` rồi `npm run test:e2e` ~45 giây; mỗi commit đều qua hai bước này trước khi push.
