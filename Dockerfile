# Build 2 giai đoạn: giai đoạn "build" có đủ công cụ để biên dịch TypeScript,
# image cuối chỉ chứa code đã build + thư viện cần để chạy, nên nhẹ hơn.

FROM node:24-alpine AS build
WORKDIR /app
# prisma.config.ts đòi DATABASE_URL kể cả khi chỉ generate; giá trị giả này không dùng để kết nối.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY prisma.config.ts tsconfig.json ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate && npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# Không dùng --ignore-scripts: script cài đặt của Prisma tải engine dùng cho `migrate deploy`.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npm ci --omit=dev \
  && rm -rf src && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
# Áp các migration mới (nếu có) rồi mới chạy server.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
