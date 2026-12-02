// Nạp đầu tiên: bật .openapi() và thông báo lỗi tiếng Việt cho mọi schema Zod.
import "./lib/zod.js";

import cors from "cors";
import express, { type Express } from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import helmet from "helmet";
import morgan from "morgan";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.js";
import { generateOpenApiDocument } from "./lib/openapi.js";
import { errorHandler, notFound } from "./middlewares/error-handler.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { apiRouter } from "./routes.js";

export function createApp() {
  const app = express();

  // Đứng sau Caddy: tin header X-Forwarded-* để lấy đúng IP client và https.
  app.set("trust proxy", 1);

  // Log đặt đầu tiên để ghi cả những request bị lỗi ở các bước sau (vd JSON sai).
  if (env.NODE_ENV !== "test") app.use(morgan("dev"));
  app.use(
    helmet({
      // Giữ CSP mặc định của helmet, chỉ cho web admin hiện ảnh từ Cloudinary và ảnh mẫu của dữ liệu demo.
      contentSecurityPolicy: {
        directives: { "img-src": ["'self'", "data:", "https://res.cloudinary.com", "https://randomuser.me", "https://xsgames.co"] },
      },
    }),
  );
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  app.use(healthRouter);
  app.use("/api/v1", apiRouter);

  // Swagger UI: hợp đồng API cho Android, sinh từ chính các schema Zod dùng để validate.
  const openApiDocument = generateOpenApiDocument();
  app.get("/docs/openapi.json", (_req, res) => {
    res.json(openApiDocument);
  });
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument, { customSiteTitle: "CupidApp API" }));

  mountAdminWeb(app);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

// Web admin (thư mục admin/, React + Vite) đã build ra admin/dist; Dockerfile build sẵn trong image.
const ADMIN_DIST = path.resolve(process.cwd(), "admin/dist");

/**
 * Phục vụ web admin tại /admin, cùng tên miền với API nên gọi /api/v1 không cần CORS.
 * File trong assets/ có hash trong tên nên cache lâu; index.html thì không cache để luôn lấy bản mới.
 * Mọi đường dẫn con (/admin/users/...) trả index.html để React tự định tuyến (SPA fallback).
 */
function mountAdminWeb(app: Express) {
  const index = path.join(ADMIN_DIST, "index.html");
  if (!existsSync(index)) {
    if (env.NODE_ENV !== "test") console.log("Chưa có admin/dist: chạy `npm run build` trong admin/ để có web admin");
    return;
  }
  app.use("/admin/assets", express.static(path.join(ADMIN_DIST, "assets"), { immutable: true, maxAge: "1y" }));
  app.use("/admin", express.static(ADMIN_DIST, { index: false }));
  app.get(["/admin", "/admin/*splat"], (req, res, next) => {
    if (req.path.startsWith("/admin/assets/")) return next(); // file build không tồn tại: 404 JSON như bình thường
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(index);
  });
}
