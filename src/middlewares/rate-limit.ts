// Giới hạn số request theo IP cho các endpoint dễ bị lạm dụng: dò mật khẩu, spam email OTP, dò mã OTP.
//
// Đứng sau Caddy nên app.set("trust proxy", 1) ở app.ts để req.ip là IP thật của điện thoại,
// không phải IP nội bộ của Caddy (nếu không, mọi người dùng sẽ bị tính chung một "IP").
// Trả lỗi đúng định dạng chung { error: { code: "TOO_MANY_REQUESTS", ... } } kèm details.retryAfter (giây).
import type { RequestHandler } from "express";
import { rateLimit, type AugmentedRequest } from "express-rate-limit";
import { env } from "../config/env.js";

const WINDOW_MINUTES = 15;

function limiter(max: number, what: string): RequestHandler {
  // RATE_LIMIT_ENABLED=false (test e2e) thì middleware cho qua hết.
  if (!env.RATE_LIMIT_ENABLED) return (_req, _res, next) => next();
  return rateLimit({
    windowMs: WINDOW_MINUTES * 60 * 1000,
    limit: max,
    standardHeaders: "draft-7", // header RateLimit-* chuẩn
    legacyHeaders: false,
    handler: (req, res) => {
      // Thư viện gắn req.rateLimit lúc chạy; kiểu AugmentedRequest cho TypeScript biết điều đó.
      const resetTime = (req as AugmentedRequest).rateLimit?.resetTime;
      const retryAfter = resetTime ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000)) : WINDOW_MINUTES * 60;
      res.setHeader("Retry-After", String(retryAfter));
      res.status(429).json({
        error: {
          code: "TOO_MANY_REQUESTS",
          message: `Bạn đã ${what} quá nhiều lần, thử lại sau ${Math.ceil(retryAfter / 60)} phút`,
          details: { retryAfter },
        },
      });
    },
  });
}

/** Đăng nhập: 10 lần / 15 phút / IP (đủ cho người gõ sai, chặn dò mật khẩu). */
export const loginLimiter = limiter(10, "đăng nhập");
/** Gửi OTP: 5 lần / 15 phút / IP (mỗi lần là 1 email thật được gửi đi). */
export const otpRequestLimiter = limiter(5, "yêu cầu mã OTP");
/** Nhập OTP: 15 lần / 15 phút / IP (mỗi mã đã có giới hạn 5 lần sai riêng). */
export const otpVerifyLimiter = limiter(15, "nhập mã OTP");
