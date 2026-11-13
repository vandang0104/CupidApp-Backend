import type { ErrorRequestHandler, RequestHandler } from "express";
import multer from "multer";
import { ZodError } from "zod";
import { Prisma } from "../generated/prisma/client.js";
import { HttpError } from "../lib/http-error.js";

// Mọi lỗi trả về cùng một dạng: { "error": { "code", "message", "details"? } }

export const notFound: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, "NOT_FOUND", `Không có endpoint ${req.method} ${req.path}`));
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
    return;
  }

  // Dữ liệu đầu vào sai: schema.parse(...) trong controller ném ZodError.
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Dữ liệu gửi lên không hợp lệ",
        details: err.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      },
    });
    return;
  }

  // Lỗi upload file (multer), vd ảnh quá lớn.
  if (err instanceof multer.MulterError) {
    const tooMany = err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE";
    const code = err.code === "LIMIT_FILE_SIZE" ? "FILE_TOO_LARGE" : tooMany ? "TOO_MANY_FILES" : "UPLOAD_ERROR";
    const message = err.code === "LIMIT_FILE_SIZE" ? "Ảnh quá lớn" : tooMany ? "Quá nhiều file hoặc sai tên field" : "Upload file không hợp lệ";
    res.status(400).json({ error: { code, message } });
    return;
  }

  // Body không phải JSON hợp lệ (express.json() ném lỗi này).
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "INVALID_JSON", message: "Body không phải JSON hợp lệ" } });
    return;
  }

  // Vi phạm ràng buộc unique, vd email đã tồn tại.
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    res.status(409).json({ error: { code: "CONFLICT", message: "Dữ liệu đã tồn tại" } });
    return;
  }

  console.error(err);
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Lỗi máy chủ" } });
};
