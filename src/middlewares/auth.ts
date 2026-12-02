import type { RequestHandler, Response } from "express";
import { HttpError, accountLockedError } from "../lib/http-error.js";
import { prisma } from "../lib/prisma.js";
import { verifyAccessToken } from "../lib/security.js";

/**
 * Kiểm tra accessToken và trả về id người dùng. Dùng chung cho REST (requireAuth) và Socket.IO (handshake).
 * Ném HttpError 401: UNAUTHORIZED (thiếu token), TOKEN_EXPIRED, INVALID_TOKEN (token sai hoặc tài khoản đã bị xóa);
 * 403 ACCOUNT_LOCKED khi admin đã khóa tài khoản (token cũ còn hạn cũng bị chặn ngay).
 */
export async function authenticate(token: string | undefined): Promise<string> {
  if (!token) throw new HttpError(401, "UNAUTHORIZED", "Chưa đăng nhập");
  const userId = await verifyAccessToken(token);
  // Token còn hạn nhưng tài khoản đã bị xóa: trả 401 để app refresh (sẽ thất bại) rồi về màn đăng nhập,
  // thay vì để từng service gặp lỗi Prisma P2025 và trả 500.
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { lockedAt: true, lockedReason: true } });
  if (!user) throw new HttpError(401, "INVALID_TOKEN", "Tài khoản không còn tồn tại");
  if (user.lockedAt) throw accountLockedError(user.lockedReason);
  return userId;
}

// Gắn vào route cần đăng nhập. Đọc header "Authorization: Bearer <accessToken>".
export const requireAuth: RequestHandler = async (req, res, next) => {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  res.locals.userId = await authenticate(token);
  next();
};

/**
 * Gắn SAU requireAuth cho route quản trị. Đọc role từ database ở mỗi request (không tin claim trong JWT),
 * nên gỡ quyền admin là có hiệu lực ngay.
 */
export const requireAdmin: RequestHandler = async (_req, res, next) => {
  const user = await prisma.user.findUnique({ where: { id: currentUserId(res) }, select: { role: true } });
  if (user?.role !== "ADMIN") throw new HttpError(403, "FORBIDDEN", "Không có quyền quản trị");
  next();
};

/** Id người dùng đang đăng nhập (chỉ dùng trong route đã qua requireAuth). */
export const currentUserId = (res: Response): string => res.locals.userId as string;
