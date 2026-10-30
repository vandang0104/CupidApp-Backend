import bcrypt from "bcryptjs";
import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { SignJWT, errors as joseErrors, jwtVerify } from "jose";
import { env } from "../config/env.js";
import { HttpError } from "./http-error.js";

const jwtKey = new TextEncoder().encode(env.JWT_SECRET);

// ── Mật khẩu ──

export const hashPassword = (password: string) => bcrypt.hash(password, 10);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

// ── OTP ──

export const generateOtp = () => randomInt(0, 1_000_000).toString().padStart(6, "0");

// HMAC (có khóa bí mật) thay vì hash thường: lộ DB cũng không dò ngược được 6 số.
export const hashOtp = (code: string) => createHmac("sha256", jwtKey).update(code).digest("hex");

// ── Refresh token: chuỗi ngẫu nhiên, DB chỉ lưu hash ──

export const generateRefreshToken = () => randomBytes(48).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

// ── JWT ──

type TokenType = "access" | "register" | "reset";

async function sign(type: TokenType, subject: string, ttlSeconds: number, extra: Record<string, unknown> = {}) {
  return new SignJWT({ typ: type, ...extra })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(subject)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
    .sign(jwtKey);
}

async function verify(type: TokenType, token: string) {
  try {
    const { payload } = await jwtVerify(token, jwtKey, { algorithms: ["HS256"] });
    if (payload.typ !== type || !payload.sub) throw new Error("wrong token type");
    return payload;
  } catch (err) {
    if (err instanceof joseErrors.JWTExpired) {
      throw new HttpError(401, "TOKEN_EXPIRED", "Token đã hết hạn");
    }
    throw new HttpError(401, "INVALID_TOKEN", "Token không hợp lệ");
  }
}

export const ACCESS_TOKEN_TTL_SECONDS = env.ACCESS_TOKEN_TTL_MINUTES * 60;

export const signAccessToken = (userId: string) => sign("access", userId, ACCESS_TOKEN_TTL_SECONDS);

export async function verifyAccessToken(token: string) {
  const payload = await verify("access", token);
  return payload.sub!;
}

// Token tạm sau khi nhập đúng OTP, dùng cho bước cuối của đăng ký / đặt lại mật khẩu.
const STEP_TOKEN_TTL_SECONDS = 15 * 60;

export const signStepToken = (type: "register" | "reset", otpId: string, email: string) =>
  sign(type, otpId, STEP_TOKEN_TTL_SECONDS, { email });

export async function verifyStepToken(type: "register" | "reset", token: string) {
  const payload = await verify(type, token);
  return { otpId: payload.sub!, email: String(payload.email) };
}
