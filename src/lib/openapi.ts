import { OpenAPIRegistry, OpenApiGeneratorV3 } from "@asteasolutions/zod-to-openapi";
import type { ZodType } from "zod";
import { z } from "./zod.js";

// Các module đăng ký endpoint vào đây; /docs đọc lại để hiển thị Swagger UI.
export const registry = new OpenAPIRegistry();

export const bearerAuth = registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
  description: "accessToken lấy từ /auth/login hoặc /auth/register",
});

export const ErrorSchema = z
  .object({
    error: z.object({
      code: z.string().openapi({ example: "VALIDATION_ERROR" }),
      message: z.string().openapi({ example: "Dữ liệu gửi lên không hợp lệ" }),
      details: z.unknown().optional(),
    }),
  })
  .openapi("Error");

export function json(schema: ZodType, description = "OK") {
  return { description, content: { "application/json": { schema } } };
}

/** Mô tả các lỗi có thể trả về, vd errors({ 409: "EMAIL_TAKEN" }). */
export function errors(map: Record<number, string>) {
  return Object.fromEntries(Object.entries(map).map(([status, codes]) => [status, json(ErrorSchema, codes)]));
}

export function generateOpenApiDocument() {
  return new OpenApiGeneratorV3(registry.definitions).generateDocument({
    openapi: "3.0.3",
    info: {
      title: "CupidApp API",
      version: "1.0.0",
      description: [
        "Hợp đồng API giữa backend và app Android.",
        "",
        "- Mọi endpoint (trừ /health) nằm dưới `/api/v1`.",
        "- Endpoint có ổ khóa cần header `Authorization: Bearer <accessToken>`. Bấm **Authorize** để dán token.",
        "- accessToken sống 15 phút; hết hạn (401 `TOKEN_EXPIRED`) thì gọi `/auth/refresh` để lấy cặp token mới.",
        "- Lỗi luôn có dạng `{ \"error\": { \"code\", \"message\", \"details\"? } }`. Android rẽ nhánh theo `code`.",
      ].join("\n"),
    },
    servers: [{ url: "/api/v1" }],
  });
}
