import type { RequestHandler, Response } from "express";
import { HttpError } from "../lib/http-error.js";
import { prisma } from "../lib/prisma.js";
import { verifyAccessToken } from "../lib/security.js";

// Gắn vào route cần đăng nhập. Đọc header "Authorization: Bearer <accessToken>".
export const requireAuth: RequestHandler = async (req, res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    throw new HttpError(401, "UNAUTHORIZED", "Chưa đăng nhập");
  }
  const userId = await verifyAccessToken(header.slice(7));
  // Token còn hạn nhưng tài khoản đã bị xóa: trả 401 để app refresh (sẽ thất bại) rồi về màn đăng nhập,
  // thay vì để từng service gặp lỗi Prisma P2025 và trả 500.
  const exists = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!exists) throw new HttpError(401, "INVALID_TOKEN", "Tài khoản không còn tồn tại");
  res.locals.userId = userId;
  next();
};

/** Id người dùng đang đăng nhập (chỉ dùng trong route đã qua requireAuth). */
export const currentUserId = (res: Response): string => res.locals.userId as string;
