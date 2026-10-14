import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { z } from "zod";
import { env } from "./config/env.js";
import { errorHandler, notFound } from "./middlewares/error-handler.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { apiRouter } from "./routes.js";

// Thông báo lỗi validate bằng tiếng Việt.
z.config(z.locales.vi());

export function createApp() {
  const app = express();

  // Đứng sau Caddy: tin header X-Forwarded-* để lấy đúng IP client và https.
  app.set("trust proxy", 1);

  // Log đặt đầu tiên để ghi cả những request bị lỗi ở các bước sau (vd JSON sai).
  if (env.NODE_ENV !== "test") app.use(morgan("dev"));
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  app.use(healthRouter);
  app.use("/api/v1", apiRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
