import nodemailer from "nodemailer";
import { env } from "../config/env.js";

const transporter =
  env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      })
    : null;

const subjects = {
  REGISTER: "Mã xác minh đăng ký Cupid",
  RESET_PASSWORD: "Mã đặt lại mật khẩu Cupid",
} as const;

export async function sendOtpEmail(to: string, code: string, purpose: keyof typeof subjects) {
  if (!transporter) {
    // Chưa cấu hình SMTP: in ra log để test (xem bằng `docker compose logs api`).
    console.log(`[OTP] ${purpose} ${to}: ${code}`);
    return;
  }
  await transporter.sendMail({
    from: env.MAIL_FROM ?? env.SMTP_USER,
    to,
    subject: subjects[purpose],
    text: `Mã xác minh của bạn là ${code}. Mã có hiệu lực trong 5 phút. Không chia sẻ mã này cho bất kỳ ai.`,
    html: `<p>Mã xác minh của bạn là</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>Mã có hiệu lực trong 5 phút. Không chia sẻ mã này cho bất kỳ ai.</p>`,
  });
}
