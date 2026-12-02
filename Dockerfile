# Build nhiều giai đoạn: thư viện chỉ cài 1 lần ở "deps", "build" biên dịch TypeScript,
# "runtime" lọc bỏ thư viện dev. Image cuối chỉ chứa code đã build + thư viện cần để chạy.
#
# Thứ tự các dòng để Docker dùng lại cache: chỉ khi package-lock.json đổi mới phải cài lại thư viện.
# Trên VPS bước cài rất nặng, nên đừng COPY thêm gì trước `npm ci`.

# Ghim đúng 1 bản ảnh gốc (theo digest). Tag node:24-alpine tự đổi theo thời gian,
# mỗi lần đổi là mọi bước phải build lại từ đầu. Muốn nâng Node thì đổi digest này.
FROM node:24-alpine@sha256:a34ab6d7f6f4813f4d0c5469d74685604b962fbdbf5793a7bc7b4998ecb867c8 AS base

FROM base AS deps
WORKDIR /app
# prisma.config.ts đòi DATABASE_URL kể cả khi chỉ generate; giá trị giả này không dùng để kết nối.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM deps AS build
COPY prisma.config.ts tsconfig.json ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate && npm run build

# Web admin (thư mục admin/, React + Vite): thư viện riêng, cache riêng. Chỉ khi admin/package-lock.json đổi
# mới cài lại; sửa giao diện chỉ chạy lại bước build (vài giây). Giới hạn heap Node cho máy ~842 MB RAM.
FROM base AS admin-deps
WORKDIR /admin
COPY admin/package.json admin/package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM admin-deps AS admin-build
ENV NODE_OPTIONS=--max-old-space-size=384
COPY admin/ ./
RUN npm run build

FROM deps AS runtime
# --ignore-scripts ở trên đã bỏ qua script tải engine của Prisma (dùng cho `migrate deploy`), nên chạy riêng ở đây.
RUN npm prune --omit=dev --ignore-scripts && npm rebuild @prisma/engines

FROM base
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
COPY --from=runtime /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=admin-build /admin/dist ./admin/dist
USER node
EXPOSE 3000
# Áp các migration mới (nếu có) rồi mới chạy server.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
