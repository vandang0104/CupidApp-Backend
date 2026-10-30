import type { RequestHandler, Response } from "express";
import { HttpError } from "../lib/http-error.js";
import { verifyAccessToken } from "../lib/security.js";

// Gắn vào route cần đăng nhập. Đọc header "Authorization: Bearer <accessToken>".
export const requireAuth: RequestHandler = async (req, res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    throw new HttpError(401, "UNAUTHORIZED", "Chưa đăng nhập");
  }
  res.locals.userId = await verifyAccessToken(header.slice(7));
  next();
};

/** Id người dùng đang đăng nhập (chỉ dùng trong route đã qua requireAuth). */
export const currentUserId = (res: Response): string => res.locals.userId as string;
