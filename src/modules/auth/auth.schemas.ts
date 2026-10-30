import { z } from "../../lib/zod.js";

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email("Email không hợp lệ"))
  .openapi({ type: "string", format: "email", example: "linh@example.com" });

// Theo màn 10.2a: ≥ 8 ký tự, có chữ hoa và chữ số. bcrypt chỉ dùng 72 byte đầu nên giới hạn 72.
export const passwordField = z
  .string()
  .min(8, "Mật khẩu cần ít nhất 8 ký tự")
  .max(72, "Mật khẩu tối đa 72 ký tự")
  .regex(/[A-Z]/, "Mật khẩu cần có chữ hoa")
  .regex(/[0-9]/, "Mật khẩu cần có chữ số")
  .openapi({ example: "Cupid123" });

const otpCode = z
  .string()
  .regex(/^\d{6}$/, "Mã OTP gồm 6 chữ số")
  .openapi({ example: "512834" });

export const EmailBody = z.object({ email: emailField }).openapi("EmailBody");
export const VerifyOtpBody = z.object({ email: emailField, code: otpCode }).openapi("VerifyOtpBody");

export const OtpSentResponse = z
  .object({
    expiresIn: z.number().openapi({ example: 300, description: "Số giây mã còn hiệu lực" }),
    resendAfter: z.number().openapi({ example: 60, description: "Số giây phải chờ trước khi gửi lại" }),
    devCode: z.string().optional().openapi({ description: "Chỉ có khi server bật OTP_DEBUG (test)" }),
  })
  .openapi("OtpSentResponse");

export const RegisterBody = z
  .object({
    registrationToken: z.string().min(1).openapi({ description: "Lấy từ /auth/register/verify" }),
    fullName: z.string().trim().min(1, "Vui lòng nhập họ và tên").max(50).openapi({ example: "Thảo Linh" }),
    password: passwordField,
  })
  .openapi("RegisterBody");

export const LoginBody = z
  .object({
    email: emailField,
    password: z.string().min(1, "Vui lòng nhập mật khẩu").max(72),
  })
  .openapi("LoginBody");

export const RefreshBody = z.object({ refreshToken: z.string().min(1) }).openapi("RefreshBody");

export const ResetPasswordBody = z
  .object({
    resetToken: z.string().min(1).openapi({ description: "Lấy từ /auth/password/verify" }),
    newPassword: passwordField,
  })
  .openapi("ResetPasswordBody");

export const ChangePasswordBody = z
  .object({
    currentPassword: z.string().min(1).max(72),
    newPassword: passwordField,
  })
  .openapi("ChangePasswordBody");

export const StepTokenResponse = z
  .object({ token: z.string().openapi({ description: "Token tạm, hiệu lực 15 phút" }) })
  .openapi("StepTokenResponse");

export const AuthResponse = z
  .object({
    user: z.object({
      id: z.uuid(),
      email: z.string(),
      username: z.string().openapi({ example: "cupid_83920417" }),
      displayName: z.string(),
    }),
    accessToken: z.string(),
    accessTokenExpiresIn: z.number().openapi({ example: 900, description: "Giây" }),
    refreshToken: z.string(),
    onboardingCompleted: z
      .boolean()
      .openapi({ description: "false: chưa có ngày sinh/giới tính, Android mở lại các màn onboarding" }),
  })
  .openapi("AuthResponse");
