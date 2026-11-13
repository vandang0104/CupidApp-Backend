import "dotenv/config";
import { z } from "zod";

// Biến tùy chọn: để trống (VAR=) cũng tính là chưa cấu hình.
const optional = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined);

// Biến bật/tắt: "true" / "false" (mặc định false).
const flag = (defaultValue: "true" | "false") =>
  z
    .enum(["true", "false"])
    .default(defaultValue)
    .transform((v) => v === "true");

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
  OTP_DEBUG: flag("false"),

  // Upload ảnh. Lấy ở Cloudinary Console: dạng cloudinary://<key>:<secret>@<cloud_name>
  CLOUDINARY_URL: optional,

  // Push FCM: file JSON service account của Firebase, mã hóa base64 thành 1 dòng.
  // Tạo bằng: node -e "console.log(require('fs').readFileSync('cupid-firebase-admin.json').toString('base64'))"
  // Không cấu hình thì push chỉ ghi log, API vẫn chạy bình thường.
  FIREBASE_SERVICE_ACCOUNT: optional,
  // true: gọi FCM ở chế độ thử (dryRun), Google kiểm tra token nhưng không gửi tới điện thoại. Dùng khi test.
  PUSH_DRY_RUN: flag("false"),

  // Giới hạn số lần đăng nhập / gửi OTP / nhập OTP theo IP (src/middlewares/rate-limit.ts). Test e2e tắt đi.
  RATE_LIMIT_ENABLED: flag("true"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Biến môi trường không hợp lệ (xem .env.example):");
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
