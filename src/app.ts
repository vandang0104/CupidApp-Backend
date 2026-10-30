// Nạp đầu tiên: bật .openapi() và thông báo lỗi tiếng Việt cho mọi schema Zod.
import "./lib/zod.js";

import cors from "cors";
import express from "express";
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
  app.use(helmet());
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

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
