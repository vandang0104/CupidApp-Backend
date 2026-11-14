# Giáo trình backend CupidApp

Tài liệu này giảng lại **toàn bộ backend** cho chính người làm backend, để bạn hiểu đủ sâu mà tự trả lời thầy khi bảo vệ. Đi từ bức tranh tổng thể tới từng chi tiết; mỗi chương mở đầu bằng *vì sao cần*, có ví dụ dữ liệu thật, trích code kèm `file:dòng`, và kết thúc bằng **câu hỏi thầy có thể hỏi** kèm đáp án.

Code trích dẫn theo commit ngày 13/11/2026. Số dòng có thể lệch vài dòng khi code đổi; tên hàm thì ổn định hơn, tìm bằng Ctrl+Shift+F.

| # | Chương | Bạn sẽ hiểu |
|---|---|---|
| 1 | [Bức tranh tổng thể](01-tong-the.md) | App → HTTPS → Caddy → Express → PostgreSQL; Cloudinary, Gmail, Firebase ở đâu; một request đi qua những bước nào |
| 2 | [Docker, VPS, Caddy, deploy](02-docker-vps-deploy.md) | Container, 3 container của nhóm, volume, `.env`, vì sao deploy có lúc 2 phút có lúc 13 phút, log, backup và khôi phục |
| 3 | [Database](03-database.md) | ERD, từng bảng, khóa ngoại, unique, index, vì sao `userAId < userBId`, cascade, đọc `include`/`select` lồng nhau, `psql` |
| 4 | [Xác thực](04-xac-thuc.md) | Đăng ký 3 bước + OTP, bcrypt, JWT 15 phút, refresh token xoay vòng, đổi / quên mật khẩu, tài khoản đã xóa trả 401, rate limit |
| 5 | [Hồ sơ và Khám phá](05-ho-so-kham-pha.md) | Bộ lọc mặc định, câu SQL Khám phá từng bước (Haversine, `NULL`, `cardinality`, `date_part(age())`), điểm 50/35/15 với số thật |
| 6 | [Vuốt và Match](06-vuot-match.md) | Transaction, advisory lock và vì sao hai người thích cùng lúc không mất match, unmatch, chặn |
| 7 | [Chat realtime](07-chat-realtime.md) | WebSocket khác HTTP thế nào, Socket.IO room, gửi qua REST nhận qua socket, seen / typing / online, con trỏ vs offset, `canChat` |
| 8 | [Push FCM](08-push-fcm.md) | Backend → Google → điện thoại, service account, device token, token hỏng |
| 9 | [Bạn bè, tìm kiếm, bài viết](09-ban-be-tim-kiem-bai-viet.md) | Lời mời hai chiều, `unaccent`, phạm vi bảng tin, bình luận, cảm xúc, thông báo |
| 10 | [Test](10-test.md) | Bộ test e2e chạy thế nào, đọc kết quả, tự thêm một test, smoke test VPS |
| 11 | [JavaScript / TypeScript trong code](11-javascript-typescript.md) | `async/await`, `Promise.all`, `Map`/`Set`, `map`/`filter`/`flatMap`/`sort`, spread, `?.`, `??`, destructuring, template literal, ESM `.js` |
| 12 | [Bảng tra cứu](12-bang-tra-cuu.md) | Toàn bộ endpoint, mã lỗi, socket event, biến môi trường |

Tài liệu đã có từ trước, giáo trình chỉ dẫn link và tóm tắt, không chép lại:

- [ERD.md](../ERD.md): sơ đồ Mermaid đầy đủ và các quyết định thiết kế database.
- [giai-thich-code-api.md](../giai-thich-code-api.md): đi qua code Auth, Hồ sơ, Danh mục, Khám phá (giai đoạn chấm giữa kỳ).
- [giai-thich-discover.md](../giai-thich-discover.md): thuật toán Khám phá từng dòng, chạy tay từ đầu đến cuối.
- [setup-va-van-hanh.md](../setup-va-van-hanh.md): dựng project và VPS từ đầu, từng lệnh và lý do.
- [huong-dan-docker-va-postman.md](../huong-dan-docker-va-postman.md): Docker và Postman cho người mới.
- Bàn giao cho Android: [android-swipe-match.md](../android-swipe-match.md), [android-chat-push.md](../android-chat-push.md), [android-social.md](../android-social.md).

## Cách học gợi ý

1. Đọc chương 1 và 3 trước để có bản đồ.
2. Mở Swagger (`/docs`) song song với chương 4 → 9: thấy endpoint nào thì mở file route tương ứng.
3. Chạy `npm run test:e2e` (chương 10) và đọc một file test: test chính là "kịch bản sử dụng" được viết thành code.
4. Trước buổi bảo vệ, lướt lại mục **Câu hỏi thầy có thể hỏi** của mọi chương và chương 12.

## Những con số nên nhớ

| | |
|---|---|
| Endpoint | 48 đường dẫn REST (57 thao tác), 4 sự kiện socket đẩy xuống, 2 sự kiện client gửi lên |
| Bảng | 23 bảng (kể cả `_prisma_migrations`), 5 migration |
| Test | 10 file e2e, 51 test, chạy ~45 giây; 13 bước smoke test trên VPS |
| Code | ~6.800 dòng TypeScript (src + tests) |
| Token | access 15 phút (JWT), refresh 30 ngày (chuỗi ngẫu nhiên, DB lưu SHA-256) |
| Rate limit | đăng nhập 10, gửi OTP 5, nhập OTP 15 lần / 15 phút / IP |
| VPS | 2 vCPU, 842 MB RAM + 2 GB swap; API ~60–90 MB RAM; deploy 2–5 phút (13 phút nếu đổi thư viện) |
