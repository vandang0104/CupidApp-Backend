# Setup backend và vận hành VPS: từng lệnh và lý do

Tài liệu này ghi lại các bước đã làm ngày 14/10/2026: từ thư mục trống đến lúc backend chạy trên `https://cupid-nhom5.eastasia.cloudapp.azure.com`. Mỗi lệnh có kèm lý do.

Phần 1–5 làm trên máy Windows của bạn. Phần 6–8 làm trên VPS. Phần 9 là sổ tay vận hành dùng hằng ngày.

> Lệnh trong tài liệu gõ được ở PowerShell hoặc terminal của VS Code, trừ khi ghi là "trên VPS".

---

## Phần 1. Kiểm tra công cụ trên máy

```powershell
node -v              # v24.x
npm -v
docker --version
docker compose version
git --version
```

**Tại sao:** trước khi dựng project, cần biết máy đã có đủ công cụ và đúng phiên bản chưa. Node 24 là bản LTS (hỗ trợ dài hạn). Docker dùng để chạy PostgreSQL mà không phải cài thẳng lên Windows.

```powershell
npm view prisma dist-tags
```

**Tại sao:** xem phiên bản mới nhất của thư viện trước khi cài. Lần này tag `latest` của Prisma đang trỏ vào bản **thử nghiệm** `8.0.0-rc` (rc = release candidate, chưa ổn định). Vì vậy mình chọn bản ổn định `7.10.0`. Cài mù `npm install prisma` thì sẽ dính bản thử nghiệm.

---

## Phần 2. Khởi tạo project Node.js + TypeScript

### 2.1. `package.json`: "lý lịch" của project

File này khai báo tên project, thư viện project dùng, và các **lệnh tắt** (scripts). Các điểm quan trọng:

```json
"type": "module",
```
Dùng chuẩn module mới của JavaScript (`import ... from`) thay cho kiểu cũ (`require`). Prisma 7 sinh code theo chuẩn này.

| Script | Lệnh thật | Dùng khi |
|---|---|---|
| `npm run dev` | `tsx watch src/server.ts` | Code hằng ngày: chạy thẳng TypeScript, sửa file là tự khởi động lại |
| `npm run build` | `tsc` | Dịch TypeScript → JavaScript vào `dist/` (Docker dùng) |
| `npm start` | `node dist/server.js` | Chạy bản đã build |
| `npm run typecheck` | `tsc --noEmit` | Chỉ kiểm tra lỗi kiểu, không sinh file |
| `npm run db:up` | `docker compose up -d db` | Bật PostgreSQL local |
| `npm run db:migrate` | `prisma migrate dev` | Sau khi sửa `schema.prisma` |
| `npm run db:deploy` | `prisma migrate deploy` | Áp migration có sẵn (server dùng) |
| `npm run db:studio` | `prisma studio` | Mở giao diện web xem/sửa dữ liệu trong DB |
| `npm run db:seed` | `prisma db seed` | *Chưa dùng được*, sẽ cấu hình khi làm seed data |
| `postinstall` | `prisma generate` | Tự chạy sau mỗi `npm install` để sinh Prisma Client |

**Tại sao cần scripts:** cả nhóm gõ cùng một lệnh ngắn, không ai phải nhớ lệnh dài.

### 2.2. `tsconfig.json`: cấu hình TypeScript

| Tùy chọn | Ý nghĩa |
|---|---|
| `"module": "NodeNext"` | Dịch theo cách Node.js hiểu module. Hệ quả: import file trong project phải ghi đuôi `.js`, ví dụ `import { env } from "./config/env.js"`, dù file thật là `.ts` |
| `"rootDir": "src"`, `"outDir": "dist"` | Code nguồn ở `src/`, code đã dịch ra `dist/` |
| `"strict": true` | Bật mọi kiểm tra chặt, bắt lỗi kiểu `undefined` ngay lúc viết code |
| `"sourceMap": true` | Lỗi lúc chạy chỉ đúng dòng trong file `.ts`, không phải file `.js` đã dịch |

### 2.3. Cài thư viện

```powershell
npm install --ignore-scripts express@5 zod@4 helmet cors morgan dotenv @prisma/client@7.10.0 @prisma/adapter-pg@7.10.0 prisma@7.10.0
npm install --ignore-scripts -D typescript tsx @types/express @types/node@24 @types/cors @types/morgan
```

- **Không có `-D`** là thư viện cần khi chạy thật (dependencies).
- **Có `-D`** là thư viện chỉ cần lúc phát triển (devDependencies), ví dụ TypeScript chỉ dùng để dịch.
- **`--ignore-scripts`** tạm tắt script tự chạy sau khi cài. Lý do: `postinstall` gọi `prisma generate`, mà lúc cài lần đầu chưa có cấu hình Prisma nên lệnh đó sẽ lỗi.
- **`@types/...`** là "mô tả kiểu" cho thư viện viết bằng JavaScript, để TypeScript hiểu và gợi ý code.
- **`prisma` nằm ở dependencies, không phải dev:** server cần lệnh `prisma migrate deploy` lúc khởi động (xem phần 5).

| Thư viện | Để làm gì |
|---|---|
| `express` 5 | Nhận và trả request HTTP. Bản 5 tự bắt lỗi trong hàm `async` |
| `zod` | Kiểm tra dữ liệu đầu vào (email đúng dạng, tuổi là số, …) |
| `helmet` | Tự thêm các header bảo mật vào response |
| `cors` | Cho phép trình duyệt gọi API (cần nếu làm trang admin web) |
| `morgan` | In log mỗi request: `GET /health 200 3ms` |
| `dotenv` | Đọc file `.env` vào biến môi trường |
| `@prisma/client`, `@prisma/adapter-pg`, `prisma` | ORM: thao tác DB bằng code TypeScript; adapter để nối với PostgreSQL; CLI để migrate |
| `typescript`, `tsx` | Dịch TS; chạy TS trực tiếp khi dev |

Sau khi cài, npm tạo:
- **`package-lock.json`**: ghi **chính xác** phiên bản từng thư viện. Phải commit file này để máy nào cài cũng ra giống hệt.
- **`node_modules/`**: thư mục chứa thư viện, rất nặng. Không commit, ai cần thì tự `npm install`.

---

## Phần 3. Cấu hình: biến môi trường, Prisma, PostgreSQL

### 3.1. `.env` và `.env.example`

```powershell
copy .env.example .env
```

**Tại sao:** thông tin như mật khẩu DB hay khóa bí mật **khác nhau trên mỗi máy** và **không được lên git**.
- `.env` chứa giá trị thật của máy bạn. Nó nằm trong `.gitignore` nên git bỏ qua.
- `.env.example` là bản mẫu, không có bí mật, được commit để người khác biết cần những biến gì.

Code đọc `.env` ở [src/config/env.ts](../src/config/env.ts) và **kiểm tra ngay khi khởi động**. Thiếu biến nào thì server báo rõ tên biến đó rồi dừng, thay vì chạy được rồi lỗi khó hiểu về sau.

### 3.2. `.gitignore`

Thêm dòng `src/generated/`, vì đây là code Prisma tự sinh, ai cũng tự sinh lại được bằng `npm install`. Các dòng có sẵn: `node_modules/`, `dist/`, `.env`, `*.pem` (khóa SSH), `*.log`.

### 3.3. `prisma.config.ts`

```ts
datasource: { url: env("DATABASE_URL") }
```

**Tại sao:** Prisma 7 bắt buộc khai báo địa chỉ DB ở file này thay vì trong `schema.prisma`. File cũng chỉ chỗ đặt schema và thư mục migration.

### 3.4. `docker-compose.yml`: PostgreSQL chạy trong Docker

**Docker là gì:** chạy phần mềm trong một "hộp" (container) cô lập, đã đóng gói sẵn mọi thứ phần mềm đó cần. Bạn không phải cài PostgreSQL lên Windows. Ai trong nhóm chạy cũng ra đúng một phiên bản.

**Docker Compose là gì:** khai báo nhiều container trong một file YAML rồi bật/tắt chúng bằng một lệnh.

Những điểm chính trong file:

| Dòng | Lý do |
|---|---|
| `image: postgres:17-alpine` | PostgreSQL 17, bản `alpine` nhẹ. Không dùng 18 vì bản 18 đổi đường dẫn lưu dữ liệu, dễ gây lỗi khó hiểu |
| `environment: POSTGRES_USER/PASSWORD/DB` | Lần chạy đầu, Postgres tự tạo user + database theo các giá trị này |
| `ports: "5432:5432"` | Mở cổng ra máy bạn để `npm run dev` (chạy ngoài Docker) kết nối được |
| `volumes: db-data:/var/lib/...` | **Volume** là ổ lưu bền vững. Xóa container thì dữ liệu vẫn còn trong volume |
| `healthcheck: pg_isready` | Docker hỏi định kỳ "Postgres sẵn sàng chưa?" để các bước sau biết lúc nào được kết nối |

```powershell
docker compose up -d --wait db
```
- `up`: tạo và bật container.
- `-d` (detached): chạy nền, trả lại terminal cho bạn.
- `--wait`: chờ tới khi healthcheck báo **healthy** rồi mới xong lệnh. Nếu chạy migrate ngay khi Postgres chưa sẵn sàng thì sẽ lỗi.
- `db`: chỉ bật service tên `db`.

> Docker Desktop phải **đang mở** thì các lệnh `docker` mới chạy được.

---

## Phần 4. Database: schema, migration, khung code

### 4.1. Kiểm tra schema và sinh client

```powershell
npx prisma validate
npx prisma generate
```

- `npx` chạy công cụ đã cài trong `node_modules`.
- `validate` kiểm tra `schema.prisma` đúng cú pháp và đúng quan hệ.
- `generate` đọc schema và sinh **Prisma Client** vào `src/generated/prisma`. Đây là code TypeScript biết rõ từng bảng, từng cột, nên khi gõ `prisma.user.` VS Code gợi ý đủ cột và báo lỗi nếu gõ sai tên.

### 4.2. Migration đầu tiên

```powershell
npx prisma migrate dev --name init
```

**Migration là gì:** file SQL ghi lại một lần thay đổi cấu trúc DB, nằm trong `prisma/migrations/<thời gian>_<tên>/migration.sql`. Lệnh này làm 3 việc:
1. So sánh `schema.prisma` với DB hiện tại.
2. Sinh file SQL cho phần khác biệt (lần này là tạo 20 bảng).
3. Chạy file đó vào DB local.

**Tại sao không tự tạo bảng bằng tay:** migration là **lịch sử thay đổi của DB và được commit lên git**. Lên VPS chỉ cần `prisma migrate deploy` là DB ở đó giống hệt máy bạn, không ai phải nhớ đã sửa bảng gì.

> Quy tắc: **`migrate dev` chỉ chạy trên máy dev**, vì nó có thể đề nghị xóa dữ liệu. **Server chỉ chạy `migrate deploy`**: lệnh này chỉ áp các migration có sẵn, không tạo mới và không xóa dữ liệu.

Kiểm tra bảng đã có trong DB:
```powershell
docker compose exec db psql -U cupid -d cupid -c "\dt"
```
`docker compose exec <service> <lệnh>` chạy một lệnh **bên trong** container. `psql` là công cụ dòng lệnh của PostgreSQL, còn `\dt` liệt kê các bảng.

### 4.3. Khung code trong `src/`

| File | Vai trò | Tại sao |
|---|---|---|
| [server.ts](../src/server.ts) | Khởi động server, tắt êm khi nhận tín hiệu dừng | Dùng `createServer` để sau này Socket.IO dùng chung cổng. Khi `docker stop`, đóng kết nối DB gọn gàng rồi mới thoát |
| [app.ts](../src/app.ts) | Lắp middleware + route | Tách khỏi `server.ts` để sau này viết test được mà không cần mở cổng |
| [routes.ts](../src/routes.ts) | Gom route các module dưới `/api/v1` | Có số phiên bản: sau này đổi API thì thêm `/api/v2`, không làm hỏng app cũ |
| [config/env.ts](../src/config/env.ts) | Đọc và kiểm tra `.env` | Phát hiện thiếu cấu hình ngay khi khởi động |
| [lib/prisma.ts](../src/lib/prisma.ts) | Một kết nối DB dùng chung | Mỗi PrismaClient mở một nhóm kết nối riêng, tạo nhiều cái sẽ cạn kết nối |
| [lib/http-error.ts](../src/lib/http-error.ts) | Lớp lỗi nghiệp vụ `HttpError(status, code, message)` | Code chỉ cần `throw`, phần còn lại do error handler lo |
| [middlewares/error-handler.ts](../src/middlewares/error-handler.ts) | Đổi mọi lỗi thành `{ "error": { "code", "message" } }` | Android chỉ cần một chỗ đọc lỗi |
| `modules/<tên>/` | Mỗi tính năng là một thư mục | Làm Auth thì mọi thứ của Auth nằm cùng một chỗ |

Một dòng đáng chú ý trong `app.ts`:
```ts
app.set("trust proxy", 1);
```
Trên VPS, mọi request đi qua Caddy trước. Không có dòng này, backend tưởng mọi request đến từ Caddy và không thấy IP thật của người dùng, mà IP thật cần cho rate limit sau này.

### 4.4. Build và chạy thử

```powershell
npx tsc --noEmit        # kiểm tra lỗi kiểu
npm run build           # dịch ra dist/
npm start               # chạy bản build
```

Ở terminal khác, gọi thử:
```powershell
curl.exe http://localhost:3000/health
# {"status":"ok","db":"ok","uptime":1}
curl.exe http://localhost:3000/api/v1/khong-ton-tai
# {"error":{"code":"NOT_FOUND",...}}
```

`/health` chạy một câu `SELECT 1` vào DB. Trả `ok` nghĩa là **cả server lẫn DB** đều chạy. Đây là link đầu tiên nên mở khi nghi ngờ có sự cố.

Tắt server bằng **Ctrl + C** trong terminal đang chạy nó.

> Ghi chú: lần đó mình đã tắt server bằng lệnh dừng **mọi** tiến trình `node.exe` trên máy. Cách đó dễ tắt nhầm chương trình khác của bạn, đừng làm theo.

---

## Phần 5. Đóng gói backend thành Docker image

### 5.1. `Dockerfile`

**Image là gì:** bản đóng gói chứa hệ điều hành tối giản, Node.js, thư viện và code đã build. **Container** là một lần chạy image đó. Server chỉ cần Docker, không cần cài Node.

Dockerfile chia **nhiều giai đoạn (multi-stage)**. Thư viện chỉ cài một lần ở `deps`, các giai đoạn sau dùng lại:

```dockerfile
FROM node:24-alpine@sha256:a34ab6d7... AS base   # Ghim đúng 1 bản ảnh gốc

FROM base AS deps                     # Cài thư viện, cả thư viện dev (cần TypeScript)
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM deps AS build                    # Biên dịch TypeScript
COPY prisma.config.ts tsconfig.json ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate && npm run build

FROM deps AS runtime                  # Lọc bỏ thư viện dev, tải engine của Prisma
RUN npm prune --omit=dev --ignore-scripts && npm rebuild @prisma/engines
```
- **Ghim digest (`@sha256:...`):** tag `node:24-alpine` tự đổi khi Docker Hub cập nhật, và mỗi lần đổi là mọi bước phải build lại từ đầu. Ngày 06/11 việc này (nhiều khả năng) làm deploy mất khoảng 27 phút. Muốn nâng Node thì đổi digest. Sau khi sửa, deploy lên VPS mất 172 giây; build lại không đổi gì 22 giây.
- **Dọn dẹp:** `docker image prune -f` không làm mất cache build (đã thử trên VPS). Đừng chạy `docker builder prune`: lệnh đó xóa cache, lần sau lại phải cài thư viện từ đầu.
- `DATABASE_URL` giả chỉ để `prisma.config.ts` không báo thiếu biến khi generate. Giai đoạn này không kết nối DB.
- **`npm ci`** khác `npm install`: cài **đúng y** theo `package-lock.json`, không tự nâng phiên bản. Đây là lệnh nên dùng khi build và deploy.
- Copy `package.json` **trước**, `src` **sau**: Docker lưu cache từng bước. Nếu chỉ sửa code mà không đổi thư viện, Docker dùng lại bước `npm ci` đã cache nên build nhanh hơn nhiều.

```dockerfile
FROM base                             # Image cuối, chỉ thứ cần để chạy
ENV NODE_ENV=production
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
COPY --from=runtime /app/node_modules ./node_modules   # thư viện đã lọc
COPY --from=build /app/dist ./dist    # code đã build
USER node                             # không chạy bằng root
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
```
- `--omit=dev`: bỏ thư viện dev, image nhẹ hơn.
- `USER node`: nếu backend có lỗ hổng, kẻ tấn công cũng không có quyền root trong container.
- `CMD`: mỗi lần container khởi động, **tự áp migration mới** rồi mới chạy server. Deploy bản có migration mới không cần làm thêm bước nào.

**Bài học từ lỗi gặp phải:** bản đầu dùng `npm ci --omit=dev --ignore-scripts` ở giai đoạn 2 và container chết ngay với lỗi `Can't write to /app/node_modules/@prisma/engines`. Nguyên nhân: Prisma cần chạy script cài đặt để tải "engine" (chương trình chạy migrate). `--ignore-scripts` đã chặn script đó. Đến lúc chạy, container dùng user `node` không có quyền ghi nên không tải bù được. Cách sửa hiện tại: giai đoạn `runtime` chạy riêng `npm rebuild @prisma/engines` để tải engine ngay lúc build.

### 5.2. `.dockerignore`

Liệt kê những thứ **không** gửi vào Docker khi build: `node_modules`, `dist`, `.env`, `*.pem`, `.git`, …

**Tại sao:** build nhanh hơn vì gửi ít file hơn, và **không để lọt `.env` hay khóa SSH vào image**.

### 5.3. Build và chạy thử image trên máy

```powershell
docker build -t cupid-api:test .
```
`-t` đặt tên cho image, còn dấu `.` nghĩa là build từ thư mục hiện tại.

```powershell
docker run -d --name cupid-api-test --network cupid-backend_default `
  -e DATABASE_URL="postgresql://cupid:cupid@db:5432/cupid?schema=public" `
  -p 3001:3000 cupid-api:test
curl.exe http://localhost:3001/health
docker logs cupid-api-test
docker stats --no-stream cupid-api-test
docker rm -f cupid-api-test
```
- `--network cupid-backend_default`: nối vào mạng mà Compose đã tạo cho Postgres. Trong mạng đó, container gọi nhau **bằng tên service** (`db`) thay vì IP.
- `-e`: truyền biến môi trường vào container.
- `-p 3001:3000`: cổng 3001 trên máy bạn trỏ vào cổng 3000 trong container.
- `docker logs` xem log, `docker stats` xem RAM đang dùng (khoảng 70 MB), `docker rm -f` xóa container thử.

**Tại sao thử trên máy trước:** build trên VPS mất vài phút và máy rất yếu. Sửa lỗi ở máy mình nhanh hơn nhiều.

### 5.4. `docker-compose.prod.yml` và `Caddyfile`: cấu hình cho VPS

Ba service:

| Service | Vai trò | Điểm đáng chú ý |
|---|---|---|
| `caddy` | Cổng vào duy nhất từ internet (80, 443) | Tự xin chứng chỉ HTTPS, chuyển request cho `api:3000` |
| `api` | Backend, `build: .` từ Dockerfile | `env_file: .env` nạp mọi biến trong `.env` của server. `mem_limit: 300m` |
| `db` | PostgreSQL | **Không mở cổng ra ngoài**, chỉ `api` trong cùng mạng Docker kết nối được. `mem_limit: 256m` + `shared_buffers=64MB` cho vừa máy 842 MB RAM |

- **`restart: unless-stopped`:** container bị lỗi hoặc VPS khởi động lại thì Docker tự bật lại, trừ khi bạn chủ động tắt.
- **`depends_on: db: condition: service_healthy`:** chỉ bật `api` khi Postgres đã sẵn sàng.
- **`${POSTGRES_PASSWORD}`:** Compose lấy giá trị này từ file `.env` nằm cạnh file compose.
- **`mem_limit`:** chặn một container ăn hết RAM làm treo cả máy.

Caddyfile:
```
cupid-nhom5.eastasia.cloudapp.azure.com {
    reverse_proxy api:3000
}
```
Chỉ ba dòng nhưng Caddy tự lo: xin chứng chỉ Let's Encrypt, gia hạn trước khi hết hạn, chuyển `http` sang `https`, và cho WebSocket (Socket.IO) đi qua.

---

## Phần 6. Git và GitHub

```powershell
git config user.name "vandang0104"
git config user.email "179570371+vandang0104@users.noreply.github.com"
```
**Tại sao:** đây là tên + email ghi vào mỗi commit. Lệnh **không có `--global`** chỉ áp dụng cho repo này. Email `...@users.noreply.github.com` là email ẩn danh GitHub cấp: commit vẫn hiện đúng avatar tài khoản mà không lộ email thật. Số `179570371` là mã tài khoản của bạn trên GitHub.

```powershell
git add -A                     # đưa mọi thay đổi vào "khu chuẩn bị"
git commit -m "..."            # chụp một bản lưu
git branch -M main             # đặt tên nhánh là main
git remote add origin https://github.com/vandang0104/CupidApp-Backend.git
git push -u origin main        # đẩy lên GitHub; -u để lần sau chỉ cần gõ git push
```

Trước khi commit, kiểm tra **không có** `.env`, `*.pem`, `node_modules`, `src/generated` trong danh sách:
```powershell
git status
```

Commit đầu có dòng ghi Claude là đồng tác giả, nên mình sửa lại commit đó:
```powershell
git commit --amend --reset-author -F msg.txt
git push --force-with-lease origin main
```
- `--amend`: sửa commit gần nhất thay vì tạo commit mới.
- `--reset-author`: ghi lại tác giả theo cấu hình hiện tại.
- **`--force-with-lease`**: ghi đè lịch sử trên GitHub, **nhưng chỉ khi** trên GitHub chưa có ai đẩy thêm gì. Nếu có, lệnh dừng lại thay vì xóa mất commit của người khác. An toàn hơn `--force`.

> Chỉ ghi đè lịch sử khi chưa ai khác clone repo. Khi cả nhóm đã dùng chung thì sai đâu sửa bằng commit mới.

---

## Phần 7. Chuẩn bị VPS

### 7.1. SSH vào VPS

```powershell
ssh -i C:\Users\makid\Downloads\cupid-vps_key.pem azureuser@20.2.68.206
```
**SSH** mở một terminal điều khiển máy chủ từ xa qua mạng, được mã hóa. `-i` chỉ file khóa riêng để đăng nhập thay cho mật khẩu. **Không bao giờ** đưa file `.pem` lên git hay gửi cho người khác.

Xem hiện trạng trước khi sửa:
```bash
cd ~/cupid && ls -la
cat docker-compose.yml Caddyfile
docker compose ps        # container nào đang chạy
docker volume ls         # thấy cupid_caddy_data: chứa chứng chỉ HTTPS
free -m                  # RAM còn bao nhiêu
df -h /                  # ổ đĩa còn bao nhiêu
```
**Tại sao xem trước:** để biết volume chứng chỉ tên gì mà giữ lại. Let's Encrypt giới hạn số lần cấp lại chứng chỉ mỗi tuần, nên làm mất chứng chỉ không phải chuyện nhỏ.

### 7.2. Deploy key: cho VPS quyền đọc repo private

Trên VPS:
```bash
ssh-keygen -t ed25519 -N "" -C "cupid-vps deploy key" -f ~/.ssh/cupid_deploy
```
Tạo một cặp khóa: `~/.ssh/cupid_deploy` (khóa riêng, nằm yên trên VPS) và `~/.ssh/cupid_deploy.pub` (khóa công khai, dán vào GitHub). `-N ""` là không đặt mật khẩu cho khóa, để `git pull` không bị hỏi.

```bash
printf "Host github.com\n  IdentityFile ~/.ssh/cupid_deploy\n  IdentitiesOnly yes\n" >> ~/.ssh/config
chmod 600 ~/.ssh/config
```
Báo cho SSH biết khi kết nối tới `github.com` thì dùng khóa nào. `chmod 600` để chỉ chủ file đọc/ghi được. SSH từ chối dùng file cấu hình mà người khác cũng sửa được.

```bash
ssh-keyscan -t ed25519 github.com >> ~/.ssh/known_hosts
```
Lưu "dấu vân tay" của GitHub. Mỗi lần kết nối, SSH so dấu vân tay này để chắc đang nói chuyện với GitHub thật chứ không phải kẻ giả mạo. Không có bước này thì lần clone đầu sẽ dừng lại hỏi "Are you sure you want to continue connecting?". Nếu muốn chắc chắn tuyệt đối, so dấu vân tay với danh sách GitHub công bố ở docs.github.com (mục "GitHub's SSH key fingerprints").

```bash
cat ~/.ssh/cupid_deploy.pub
```
In khóa công khai ra rồi dán vào **GitHub → repo → Settings → Deploy keys → Add deploy key**, **không** tick "Allow write access".

**Tại sao dùng deploy key mà không dùng tài khoản cá nhân:** deploy key chỉ **đọc** được **đúng một repo**. Nếu VPS bị chiếm, kẻ tấn công không sửa được code và không đụng được các repo khác của bạn.

Kiểm tra:
```bash
git ls-remote git@github.com:vandang0104/CupidApp-Backend.git
```
In ra mã commit nghĩa là VPS đã đọc được repo.

---

## Phần 8. Deploy: thay `whoami` bằng backend thật

Trên VPS:

```bash
cd ~/cupid && docker compose down
```
Tắt và xóa các container `whoami` + Caddy cũ. **Volume vẫn giữ nguyên**, chứng chỉ không mất.

```bash
mv ~/cupid ~/cupid-whoami-old
```
Giữ bản cũ để dự phòng thay vì xóa. Có sự cố thì quay lại được.

```bash
git clone git@github.com:vandang0104/CupidApp-Backend.git ~/cupid
```
**Tại sao vẫn là `~/cupid`:** Compose đặt **tên project theo tên thư mục**, và volume chứng chỉ tên là `cupid_caddy_data` (`<project>_<volume>`). Giữ đúng tên thư mục thì Caddy dùng lại chứng chỉ cũ.

```bash
cd ~/cupid
umask 077
printf "COMPOSE_FILE=docker-compose.prod.yml\nPOSTGRES_PASSWORD=%s\n" "$(openssl rand -hex 24)" > .env
```
- `umask 077`: mọi file tạo ra sau lệnh này chỉ chủ nhân đọc/ghi được (quyền 600). File `.env` chứa mật khẩu nên phải như vậy.
- `openssl rand -hex 24`: sinh mật khẩu ngẫu nhiên 48 ký tự. Dùng dạng hex (chỉ 0–9, a–f) vì mật khẩu được nhét vào URL `postgresql://cupid:<mật khẩu>@db...`, mà ký tự đặc biệt như `@` hay `/` sẽ làm hỏng URL.
- `COMPOSE_FILE=docker-compose.prod.yml`: Compose tự đọc biến này. Nhờ vậy trên server chỉ cần gõ `docker compose ...`, không phải thêm `-f docker-compose.prod.yml` mỗi lần.

Mật khẩu này **chỉ tồn tại trên VPS**. Muốn xem thì `cat ~/cupid/.env`.

> **Cập nhật 30/10:** khi deploy bản Auth, `.env` trên VPS được thêm các biến `JWT_SECRET` (sinh mới trên server), `OTP_DEBUG`, `CLOUDINARY_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Bảng đầy đủ và cách các biến này đi vào code: xem mục 9.5.

```bash
docker compose up -d --build
```
`--build` để build image `api` từ Dockerfile, sau đó bật cả 3 container theo thứ tự `db` (chờ healthy) → `api` → `caddy`. Lần đầu mất khoảng 3,5 phút.

Kiểm tra (gọi từ máy bạn):
```powershell
curl.exe https://cupid-nhom5.eastasia.cloudapp.azure.com/health
```
Kiểm tra trên VPS:
```bash
docker compose ps                  # 3 container Up, db (healthy)
docker stats --no-stream           # RAM: api ~110MB, db ~32MB, caddy ~18MB
docker compose logs api --tail 20  # thấy "All migrations have been successfully applied"
docker image prune -f              # xóa image cũ không dùng, giải phóng ổ đĩa
```

---

## Phần 9. Sổ tay vận hành VPS

### 9.1. VPS không vào được

VM **tự tắt mỗi đêm và không tự bật lại**. Triệu chứng: SSH báo timeout, link `/health` không mở được.

→ Vào **Azure Portal → Virtual machines → cupid-vps → Start**. IP là Static nên không đổi. Container có `restart: unless-stopped` nên tự chạy lại khi máy bật, khoảng 1 phút sau khi máy lên.

### 9.2. Deploy bản mới (sau khi đã `git push` từ máy bạn)

```bash
ssh -i C:\Users\makid\Downloads\cupid-vps_key.pem azureuser@20.2.68.206
cd ~/cupid
git pull
docker compose up -d --build
docker image prune -f
```
Compose chỉ tạo lại container nào có thay đổi. Thường chỉ `api` khởi động lại, mất mạng vài giây. Migration mới (nếu có) tự chạy khi `api` khởi động.

### 9.3. Xem log

```bash
docker compose logs -f api            # theo dõi liên tục, Ctrl+C để thoát
docker compose logs api --tail 100    # 100 dòng cuối
docker compose logs caddy --tail 50   # lỗi HTTPS / chứng chỉ
```

### 9.4. Khởi động lại

```bash
docker compose restart api     # khởi động lại api, không đọc lại cấu hình
docker compose up -d           # dùng khi SỬA .env hoặc file compose: tạo lại container với cấu hình mới
```
> Sửa `.env` xong mà chỉ `restart` thì container **vẫn dùng giá trị cũ**. Phải `up -d`.

### 9.5. File `.env` trên VPS và cách thêm secret

`~/cupid/.env` hiện có (tính đến 30/10/2026):

| Biến | Dùng cho | Nguồn |
|---|---|---|
| `COMPOSE_FILE` | Compose tự dùng `docker-compose.prod.yml` | Tạo 14/10 |
| `POSTGRES_PASSWORD` | Mật khẩu database | Sinh ngẫu nhiên trên VPS, 14/10 |
| `JWT_SECRET` | Ký token đăng nhập | Sinh ngẫu nhiên trên VPS, 30/10 (khác máy dev) |
| `OTP_DEBUG` | `true` = trả mã OTP trong response để test. **Đổi thành `false` trước khi demo** | 30/10 |
| `CLOUDINARY_URL` | Upload ảnh | Chép từ `.env` máy dev qua SSH, 30/10 |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Gửi email OTP qua Gmail `24521974@gm.uit.edu.vn` | Chép từ `.env` máy dev qua SSH, 30/10 |

**Từ file `.env` tới code:** dòng `env_file: .env` của service `api` trong `docker-compose.prod.yml` truyền mọi biến trong file vào container thành biến môi trường. Code đọc chúng qua `src/config/env.ts`. Code không chứa giá trị bí mật nào: máy nào có `.env` nào thì dùng giá trị đó.

Xem danh sách biến (ẩn giá trị):
```bash
sed 's/=.*/=***/' ~/cupid/.env
```

Thêm hoặc sửa một secret:
```bash
nano ~/cupid/.env      # thêm/sửa dòng TEN_BIEN=gia_tri, Ctrl+O lưu, Ctrl+X thoát
docker compose up -d   # tạo lại container để đọc giá trị mới
```
Nhớ thêm tên biến (không có giá trị thật) vào `.env.example` trong repo để người khác biết.

### 9.6. Xem dữ liệu trong DB

```bash
docker compose exec db psql -U cupid -d cupid
```
Trong `psql`: `\dt` liệt kê bảng, `SELECT * FROM users LIMIT 5;` xem dữ liệu, `\q` để thoát.

### 9.7. Sao lưu và khôi phục DB

> Từ 13/11/2026 có script `scripts/backup-db.sh` chạy cron 12:30 hằng ngày (giữ 7 bản ở `~/backups`), đã thử khôi phục vào DB tạm thành công. Quy trình đầy đủ: [giao-trinh/02-docker-vps-deploy.md mục 6](giao-trinh/02-docker-vps-deploy.md#6-backup-và-khôi-phục). Lệnh tay bên dưới vẫn đúng.

```bash
# Sao lưu ra file
docker compose exec -T db pg_dump -U cupid cupid > ~/backup_$(date +%F).sql

# Khôi phục (ghi vào DB hiện tại, cẩn thận)
cat ~/backup_2026-10-14.sql | docker compose exec -T db psql -U cupid -d cupid
```
Tải file backup về máy bạn (chạy trên máy bạn):
```powershell
scp -i C:\Users\makid\Downloads\cupid-vps_key.pem azureuser@20.2.68.206:~/backup_2026-10-14.sql .
```
Nên sao lưu trước mỗi lần deploy có migration mới. Kế hoạch có mục "backup DB" ở tuần T6.

### 9.8. Quay lại bản trước khi bản mới bị lỗi

```bash
cd ~/cupid
git log --oneline -5             # tìm mã commit bản ổn định
git checkout <mã-commit>
docker compose up -d --build
# Sửa xong lỗi và push bản mới thì quay về nhánh chính:
git checkout main && git pull && docker compose up -d --build
```
> Quay lại code **không** tự hoàn tác migration đã chạy. Nếu bản lỗi có đổi cấu trúc DB thì cần khôi phục từ backup.

### 9.9. Dọn ổ đĩa

```bash
df -h /                  # ổ đĩa còn trống bao nhiêu
docker system df         # Docker đang chiếm bao nhiêu
docker image prune -f    # xóa image không còn dùng
docker builder prune -f  # xóa cache build (an toàn, chỉ làm lần build sau chậm hơn)
```

### 9.10. Lệnh NGUY HIỂM

| Lệnh | Hậu quả |
|---|---|
| `docker compose down -v` | `-v` **xóa volume**: mất **toàn bộ database** và chứng chỉ HTTPS |
| `docker volume rm ...` / `docker volume prune` | Như trên |
| `docker system prune -a --volumes` | Xóa sạch mọi thứ không chạy, kể cả volume |
| `npx prisma migrate dev` / `migrate reset` trên server | Có thể đề nghị hoặc thực hiện xóa dữ liệu. Server chỉ dùng `migrate deploy` |
| `git push --force` lên nhánh chung | Có thể xóa commit của người khác |

`docker compose down` (**không** có `-v`) thì an toàn: chỉ xóa container, dữ liệu còn nguyên.

---

## Phần 10. Chạy backend trên máy dev (hằng ngày)

```powershell
npm install            # lần đầu hoặc khi package.json đổi
copy .env.example .env # lần đầu
npm run db:up          # bật Postgres (Docker Desktop phải đang mở)
npx prisma migrate dev # áp migration (lần đầu / khi kéo code mới về)
npm run dev            # API ở http://localhost:3000, sửa code tự reload
```

Khi sửa `prisma/schema.prisma`:
```powershell
npm run db:migrate -- --name ten_thay_doi   # vd: --name add_user_bio
```
Lệnh tạo file migration mới. Nhớ commit cả thư mục `prisma/migrations/`.

Emulator Android gọi backend trên máy bạn qua `http://10.0.2.2:3000`. Đây là địa chỉ đặc biệt trỏ về máy tính đang chạy emulator.
