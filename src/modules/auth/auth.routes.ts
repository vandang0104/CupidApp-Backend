import { Router } from "express";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import { loginLimiter, otpRequestLimiter, otpVerifyLimiter } from "../../middlewares/rate-limit.js";
import {
  AuthResponse,
  ChangePasswordBody,
  EmailBody,
  LoginBody,
  OtpSentResponse,
  RefreshBody,
  RegisterBody,
  ResetPasswordBody,
  StepTokenResponse,
  VerifyOtpBody,
} from "./auth.schemas.js";
import * as auth from "./auth.service.js";

export const authRouter = Router();

const TokenPair = z
  .object({ accessToken: z.string(), accessTokenExpiresIn: z.number(), refreshToken: z.string() })
  .openapi("TokenPair");

const body = (schema: z.ZodType) => ({ body: { content: { "application/json": { schema } } } });
const tags = ["Auth"];

// ── Đăng ký: email -> OTP -> họ tên + mật khẩu ──

authRouter.post("/register/otp", otpRequestLimiter, async (req, res) => {
  const { email } = EmailBody.parse(req.body);
  res.json(await auth.requestOtp(email, "REGISTER"));
});
registry.registerPath({
  method: "post",
  path: "/auth/register/otp",
  tags,
  summary: "Đăng ký bước 1 (màn 2): gửi OTP tới email",
  description: "Gọi lại endpoint này cho nút \"Gửi lại mã\". Mã mới thay mã cũ.",
  request: body(EmailBody),
  responses: {
    200: json(OtpSentResponse),
    ...errors({ 400: "VALIDATION_ERROR", 409: "EMAIL_TAKEN", 429: "OTP_TOO_SOON (details.retryAfter), OTP_LIMIT, TOO_MANY_REQUESTS" }),
  },
});

authRouter.post("/register/verify", otpVerifyLimiter, async (req, res) => {
  const { email, code } = VerifyOtpBody.parse(req.body);
  res.json(await auth.verifyOtp(email, "REGISTER", code));
});
registry.registerPath({
  method: "post",
  path: "/auth/register/verify",
  tags,
  summary: "Đăng ký bước 2 (màn 2.1): xác minh OTP",
  description: "Đúng mã thì trả `token`, gửi kèm ở bước 3 dưới tên `registrationToken`.",
  request: body(VerifyOtpBody),
  responses: {
    200: json(StepTokenResponse),
    ...errors({
      400: "OTP_INVALID (details.attemptsLeft), OTP_EXPIRED, VALIDATION_ERROR",
      429: "OTP_TOO_MANY_ATTEMPTS, TOO_MANY_REQUESTS",
    }),
  },
});

authRouter.post("/register", async (req, res) => {
  const { registrationToken, fullName, password } = RegisterBody.parse(req.body);
  res.status(201).json(await auth.register(registrationToken, fullName, password));
});
registry.registerPath({
  method: "post",
  path: "/auth/register",
  tags,
  summary: "Đăng ký bước 3 (màn 2.2): họ tên + mật khẩu, tạo tài khoản",
  description:
    "Tạo tài khoản và đăng nhập luôn. Sau đó Android chuyển sang onboarding (ngày sinh, giới tính, thành phố, sở thích).",
  request: body(RegisterBody),
  responses: {
    201: json(AuthResponse, "Tạo tài khoản thành công"),
    ...errors({ 400: "VALIDATION_ERROR, INVALID_TOKEN", 401: "TOKEN_EXPIRED", 409: "EMAIL_TAKEN" }),
  },
});

// ── Đăng nhập / phiên ──

authRouter.post("/login", loginLimiter, async (req, res) => {
  const { email, password } = LoginBody.parse(req.body);
  res.json(await auth.login(email, password));
});
registry.registerPath({
  method: "post",
  path: "/auth/login",
  tags,
  summary: "Đăng nhập (màn 1)",
  request: body(LoginBody),
  responses: { 200: json(AuthResponse), ...errors({ 400: "VALIDATION_ERROR", 401: "INVALID_CREDENTIALS", 429: "TOO_MANY_REQUESTS (10 lần / 15 phút / IP)" }) },
});

authRouter.post("/refresh", async (req, res) => {
  const { refreshToken } = RefreshBody.parse(req.body);
  res.json(await auth.refresh(refreshToken));
});
registry.registerPath({
  method: "post",
  path: "/auth/refresh",
  tags,
  summary: "Lấy cặp token mới khi accessToken hết hạn",
  description: "refreshToken cũ bị thu hồi, phải lưu refreshToken mới trả về.",
  request: body(RefreshBody),
  responses: { 200: json(TokenPair), ...errors({ 401: "INVALID_REFRESH_TOKEN (bắt đăng nhập lại)" }) },
});

authRouter.post("/logout", async (req, res) => {
  const { refreshToken } = RefreshBody.parse(req.body);
  await auth.logout(refreshToken);
  res.status(204).end();
});
registry.registerPath({
  method: "post",
  path: "/auth/logout",
  tags,
  summary: "Đăng xuất (thu hồi refreshToken của máy này)",
  request: body(RefreshBody),
  responses: { 204: { description: "Đã đăng xuất" } },
});

// ── Quên mật khẩu: email -> OTP -> mật khẩu mới ──

authRouter.post("/password/otp", otpRequestLimiter, async (req, res) => {
  const { email } = EmailBody.parse(req.body);
  res.json(await auth.requestOtp(email, "RESET_PASSWORD"));
});
registry.registerPath({
  method: "post",
  path: "/auth/password/otp",
  tags,
  summary: "Quên mật khẩu bước 1 (màn 3): gửi OTP tới email",
  request: body(EmailBody),
  responses: {
    200: json(OtpSentResponse),
    ...errors({ 404: "EMAIL_NOT_FOUND", 429: "OTP_TOO_SOON (details.retryAfter), OTP_LIMIT, TOO_MANY_REQUESTS" }),
  },
});

authRouter.post("/password/verify", otpVerifyLimiter, async (req, res) => {
  const { email, code } = VerifyOtpBody.parse(req.body);
  res.json(await auth.verifyOtp(email, "RESET_PASSWORD", code));
});
registry.registerPath({
  method: "post",
  path: "/auth/password/verify",
  tags,
  summary: "Quên mật khẩu bước 2 (màn 3.1): xác minh OTP",
  description: "Đúng mã thì trả `token`, gửi kèm ở bước 3 dưới tên `resetToken`.",
  request: body(VerifyOtpBody),
  responses: {
    200: json(StepTokenResponse),
    ...errors({ 400: "OTP_INVALID (details.attemptsLeft), OTP_EXPIRED", 429: "OTP_TOO_MANY_ATTEMPTS, TOO_MANY_REQUESTS" }),
  },
});

authRouter.post("/password/reset", async (req, res) => {
  const { resetToken, newPassword } = ResetPasswordBody.parse(req.body);
  await auth.resetPassword(resetToken, newPassword);
  res.status(204).end();
});
registry.registerPath({
  method: "post",
  path: "/auth/password/reset",
  tags,
  summary: "Quên mật khẩu bước 3 (màn 3.2): đặt mật khẩu mới",
  description: "Thành công thì mọi thiết bị bị đăng xuất; Android chuyển về màn Đăng nhập.",
  request: body(ResetPasswordBody),
  responses: {
    204: { description: "Đã đổi mật khẩu" },
    ...errors({ 400: "VALIDATION_ERROR, INVALID_TOKEN", 401: "TOKEN_EXPIRED" }),
  },
});

authRouter.post("/password/change", requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = ChangePasswordBody.parse(req.body);
  res.json(await auth.changePassword(currentUserId(res), currentPassword, newPassword));
});
registry.registerPath({
  method: "post",
  path: "/auth/password/change",
  tags,
  security: [{ [bearerAuth.name]: [] }],
  summary: "Đổi mật khẩu khi đang đăng nhập (màn 10.2a)",
  description: "Các thiết bị khác bị đăng xuất. Máy hiện tại nhận cặp token mới, phải lưu lại.",
  request: body(ChangePasswordBody),
  responses: {
    200: json(TokenPair),
    ...errors({ 400: "WRONG_PASSWORD, SAME_PASSWORD, VALIDATION_ERROR", 401: "UNAUTHORIZED, TOKEN_EXPIRED" }),
  },
});
