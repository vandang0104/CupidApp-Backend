import { Router } from "express";

// Router gốc cho mọi API, gắn ở /api/v1.
// Mỗi module thêm 1 dòng, vd: apiRouter.use("/auth", authRouter);
export const apiRouter = Router();
