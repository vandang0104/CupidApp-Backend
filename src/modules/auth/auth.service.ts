import { randomInt } from "node:crypto";
import { env } from "../../config/env.js";
import type { OtpPurpose } from "../../generated/prisma/client.js";
import { HttpError, accountLockedError } from "../../lib/http-error.js";
import { sendOtpEmail } from "../../lib/mailer.js";
import { prisma } from "../../lib/prisma.js";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  generateOtp,
  generateRefreshToken,
  hashOtp,
  hashPassword,
  hashToken,
  signAccessToken,
  signStepToken,
  verifyPassword,
  verifyStepToken,
} from "../../lib/security.js";

const OTP_TTL_SECONDS = 5 * 60;
const OTP_RESEND_SECONDS = 60;
const OTP_MAX_PER_HOUR = 5;
const OTP_MAX_ATTEMPTS = 5;

// ── OTP ──

export async function requestOtp(email: string, purpose: OtpPurpose) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (purpose === "REGISTER" && user) {
    throw new HttpError(409, "EMAIL_TAKEN", "Email này đã được đăng ký");
  }
  if (purpose === "RESET_PASSWORD" && !user) {
    throw new HttpError(404, "EMAIL_NOT_FOUND", "Email này chưa được đăng ký");
  }

  const now = Date.now();
  const recent = await prisma.emailOtp.findMany({
    where: { email, purpose, createdAt: { gt: new Date(now - 60 * 60 * 1000) } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  const last = recent[0];
  if (last && now - last.createdAt.getTime() < OTP_RESEND_SECONDS * 1000) {
    const retryAfter = Math.ceil((last.createdAt.getTime() + OTP_RESEND_SECONDS * 1000 - now) / 1000);
    throw new HttpError(429, "OTP_TOO_SOON", `Vui lòng chờ ${retryAfter} giây rồi gửi lại`, { retryAfter });
  }
  if (recent.length >= OTP_MAX_PER_HOUR) {
    throw new HttpError(429, "OTP_LIMIT", "Bạn đã yêu cầu quá nhiều mã, thử lại sau 1 giờ");
  }

  const code = generateOtp();
  await prisma.emailOtp.create({
    data: { email, purpose, codeHash: hashOtp(code), expiresAt: new Date(now + OTP_TTL_SECONDS * 1000) },
  });
  await sendOtpEmail(email, code, purpose);

  return {
    expiresIn: OTP_TTL_SECONDS,
    resendAfter: OTP_RESEND_SECONDS,
    ...(env.OTP_DEBUG && { devCode: code }),
  };
}

export async function verifyOtp(email: string, purpose: OtpPurpose, code: string) {
  // Chỉ mã mới nhất có hiệu lực: gửi lại mã thì mã cũ bỏ.
  const otp = await prisma.emailOtp.findFirst({
    where: { email, purpose, usedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!otp || otp.expiresAt < new Date()) {
    throw new HttpError(400, "OTP_EXPIRED", "Mã OTP đã hết hạn, vui lòng gửi lại mã");
  }
  if (otp.attempts >= OTP_MAX_ATTEMPTS) {
    throw new HttpError(429, "OTP_TOO_MANY_ATTEMPTS", "Nhập sai quá nhiều lần, vui lòng gửi lại mã");
  }
  if (otp.codeHash !== hashOtp(code)) {
    const { attempts } = await prisma.emailOtp.update({
      where: { id: otp.id },
      data: { attempts: { increment: 1 } },
    });
    const attemptsLeft = OTP_MAX_ATTEMPTS - attempts;
    throw new HttpError(400, "OTP_INVALID", `Mã OTP không đúng, còn ${attemptsLeft} lần thử`, { attemptsLeft });
  }

  await prisma.emailOtp.update({ where: { id: otp.id }, data: { verifiedAt: new Date() } });
  return { token: await signStepToken(purpose === "REGISTER" ? "register" : "reset", otp.id, email) };
}

/** Kiểm tra token tạm và đánh dấu OTP đã dùng (mỗi OTP chỉ hoàn tất được 1 lần). */
async function consumeStepToken(type: "register" | "reset", token: string) {
  const { otpId, email } = await verifyStepToken(type, token);
  const { count } = await prisma.emailOtp.updateMany({
    where: { id: otpId, email, verifiedAt: { not: null }, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (count !== 1) {
    throw new HttpError(400, "INVALID_TOKEN", "Phiên xác minh không hợp lệ hoặc đã được dùng, vui lòng làm lại");
  }
  return email;
}

// ── Token đăng nhập ──

async function issueTokens(userId: string) {
  const refreshToken = generateRefreshToken();
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return {
    accessToken: await signAccessToken(userId),
    accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
    refreshToken,
  };
}

async function authPayload(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      username: true,
      profile: { select: { displayName: true, birthDate: true, gender: true } },
    },
  });
  return {
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      displayName: user.profile?.displayName ?? "",
    },
    ...(await issueTokens(userId)),
    onboardingCompleted: Boolean(user.profile?.birthDate && user.profile.gender),
  };
}

const revokeAllRefreshTokens = (userId: string) =>
  prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });

// ── Đăng ký / đăng nhập ──

async function generateUsername() {
  for (let i = 0; i < 10; i++) {
    const username = `cupid_${randomInt(10_000_000, 100_000_000)}`;
    const taken = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (!taken) return username;
  }
  throw new Error("Không sinh được username");
}

export async function register(registrationToken: string, fullName: string, password: string) {
  const email = await consumeStepToken("register", registrationToken);
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw new HttpError(409, "EMAIL_TAKEN", "Email này đã được đăng ký");
  }
  const user = await prisma.user.create({
    data: {
      email,
      username: await generateUsername(),
      passwordHash: await hashPassword(password),
      profile: { create: { displayName: fullName } },
    },
    select: { id: true },
  });
  return authPayload(user.id);
}

export async function login(email: string, password: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, passwordHash: true, lockedAt: true, lockedReason: true },
  });
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw new HttpError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng");
  }
  // Xét khóa SAU khi mật khẩu đúng: người đoán mò không biết được email nào đang bị khóa.
  if (user.lockedAt) throw accountLockedError(user.lockedReason);
  await prisma.user.update({ where: { id: user.id }, data: { lastActiveAt: new Date() } });
  return authPayload(user.id);
}

/** Đổi refresh token cũ lấy cặp token mới (token cũ bị thu hồi). */
export async function refresh(refreshToken: string) {
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(refreshToken) },
    include: { user: { select: { lockedAt: true, lockedReason: true } } },
  });
  // Xét khóa TRƯỚC khi xét token: khóa tài khoản đã thu hồi mọi refresh token, nhưng app cần biết đúng lý do
  // (ACCOUNT_LOCKED) để hiện thông báo, thay vì INVALID_REFRESH_TOKEN chung chung.
  if (stored?.user.lockedAt) throw accountLockedError(stored.user.lockedReason);
  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
    throw new HttpError(401, "INVALID_REFRESH_TOKEN", "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại");
  }
  await prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
  return issueTokens(stored.userId);
}

export async function logout(refreshToken: string) {
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(refreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// ── Mật khẩu ──

export async function resetPassword(resetToken: string, newPassword: string) {
  const email = await consumeStepToken("reset", resetToken);
  const user = await prisma.user.update({
    where: { email },
    data: { passwordHash: await hashPassword(newPassword) },
    select: { id: true },
  });
  await revokeAllRefreshTokens(user.id);
}

/** Đổi mật khẩu: đăng xuất mọi thiết bị khác, trả cặp token mới cho thiết bị hiện tại. */
export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
  // 400 chứ không 401: 401 sẽ làm Android tưởng hết phiên đăng nhập.
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new HttpError(400, "WRONG_PASSWORD", "Mật khẩu hiện tại không đúng");
  }
  if (currentPassword === newPassword) {
    throw new HttpError(400, "SAME_PASSWORD", "Mật khẩu mới phải khác mật khẩu hiện tại");
  }
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(newPassword) } });
  await revokeAllRefreshTokens(userId);
  return issueTokens(userId);
}
