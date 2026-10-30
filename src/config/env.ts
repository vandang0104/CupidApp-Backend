import "dotenv/config";
import { z } from "zod";

// Biến tùy chọn: để trống (VAR=) cũng tính là chưa cấu hình.
const optional = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),

  // Khóa ký JWT. Tạo bằng: openssl rand -hex 32
  JWT_SECRET: z.string().min(32, "JWT_SECRET cần ít nhất 32 ký tự"),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),

  // Gửi email OTP. Không cấu hình SMTP thì OTP chỉ được in ra log của server.
  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: optional,
  SMTP_PASS: optional,
  MAIL_FROM: optional,
  // true: trả luôn mã OTP trong response (chỉ để test khi chưa có SMTP). Tắt khi demo thật.
  OTP_DEBUG: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  // Upload ảnh. Lấy ở Cloudinary Console: dạng cloudinary://<key>:<secret>@<cloud_name>
  CLOUDINARY_URL: optional,
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Biến môi trường không hợp lệ (xem .env.example):");
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
