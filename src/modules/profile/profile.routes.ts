import { Router } from "express";
import multer from "multer";
import { HttpError } from "../../lib/http-error.js";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import {
  LocationBody,
  MAX_PHOTOS,
  MeResponse,
  PhotoIdParams,
  PreferencesBody,
  PreferencesResponse,
  SetInterestsBody,
  UpdateProfileBody,
} from "./profile.schemas.js";
import * as profile from "./profile.service.js";

// Mọi route ở đây là của người đang đăng nhập, gắn tại /api/v1/me.
export const meRouter = Router();
meRouter.use(requireAuth);

const MAX_PHOTO_MB = 5;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    /^image\/(jpeg|png|webp|heic|heif)$/.test(file.mimetype)
      ? cb(null, true)
      : cb(new HttpError(400, "INVALID_FILE_TYPE", "Chỉ nhận ảnh JPEG, PNG, WEBP hoặc HEIC")),
});

const security = [{ [bearerAuth.name]: [] }];
const tags = ["Hồ sơ của tôi"];
const body = (schema: z.ZodType) => ({ body: { content: { "application/json": { schema } } } });
const authErrors = { 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN" };

meRouter.get("/", async (_req, res) => {
  res.json(await profile.getMe(currentUserId(res)));
});
registry.registerPath({
  method: "get",
  path: "/me",
  tags,
  security,
  summary: "Hồ sơ của tôi (màn 10, 10.1)",
  responses: { 200: json(MeResponse), ...errors(authErrors) },
});

meRouter.patch("/", async (req, res) => {
  const input = UpdateProfileBody.parse(req.body);
  res.json(await profile.updateProfile(currentUserId(res), input));
});
registry.registerPath({
  method: "patch",
  path: "/me",
  tags,
  security,
  summary: "Sửa hồ sơ: dùng cho onboarding (4.1 ngày sinh, 4.2 giới tính, 4.3 thành phố, 4.5 chiều cao) và Chỉnh sửa hồ sơ (10.1)",
  description:
    "Chỉ gửi trường muốn đổi, vd onboarding 4.1 gửi `{ \"birthDate\": \"2004-06-12\" }`, 4.5 gửi `{ \"heightCm\": 170 }`. " +
    "Khi hồ sơ lần đầu có đủ ngày sinh + giới tính, server tự tạo bộ lọc mặc định (tuổi ±5, 15 km).",
  request: body(UpdateProfileBody),
  responses: {
    200: json(MeResponse),
    ...errors({ ...authErrors, 400: "VALIDATION_ERROR, CITY_NOT_FOUND", 409: "USERNAME_TAKEN" }),
  },
});

meRouter.put("/interests", async (req, res) => {
  const { interestIds } = SetInterestsBody.parse(req.body);
  res.json(await profile.setInterests(currentUserId(res), interestIds));
});
registry.registerPath({
  method: "put",
  path: "/me/interests",
  tags,
  security,
  summary: "Đặt sở thích của tôi (4.4 và 10.1), tối đa 5",
  description: "Thay toàn bộ danh sách. id lấy từ GET /interests.",
  request: body(SetInterestsBody),
  responses: { 200: json(MeResponse), ...errors({ ...authErrors, 400: "VALIDATION_ERROR, INTEREST_NOT_FOUND" }) },
});

meRouter.put("/location", async (req, res) => {
  const { latitude, longitude } = LocationBody.parse(req.body);
  await profile.setLocation(currentUserId(res), latitude, longitude);
  res.status(204).end();
});
registry.registerPath({
  method: "put",
  path: "/me/location",
  tags,
  security,
  summary: "Cập nhật vị trí GPS",
  description:
    "Gọi khi người dùng cho phép quyền vị trí (vd mỗi lần mở Khám phá). Không có GPS thì khoảng cách tính theo thành phố đã chọn.",
  request: body(LocationBody),
  responses: { 204: { description: "Đã lưu" }, ...errors(authErrors) },
});

// ── Ảnh ──

meRouter.post("/photos", upload.single("photo"), async (req, res) => {
  if (!req.file) throw new HttpError(400, "FILE_REQUIRED", "Thiếu file ảnh (field \"photo\")");
  res.status(201).json(await profile.addPhoto(currentUserId(res), req.file));
});
registry.registerPath({
  method: "post",
  path: "/me/photos",
  tags,
  security,
  summary: `Thêm ảnh (10.1 "Thêm ảnh mới"), tối đa ${MAX_PHOTOS} ảnh, mỗi ảnh ≤ ${MAX_PHOTO_MB} MB`,
  description: "multipart/form-data, field tên `photo`. Ảnh đầu tiên tự thành ảnh chính.",
  request: {
    body: {
      content: {
        "multipart/form-data": {
          schema: z.object({ photo: z.string().openapi({ type: "string", format: "binary" }) }),
        },
      },
    },
  },
  responses: {
    201: json(MeResponse),
    ...errors({
      ...authErrors,
      400: "FILE_REQUIRED, FILE_TOO_LARGE, INVALID_FILE_TYPE, PHOTO_LIMIT",
      503: "UPLOAD_NOT_CONFIGURED",
    }),
  },
});

meRouter.delete("/photos/:photoId", async (req, res) => {
  const { photoId } = PhotoIdParams.parse(req.params);
  res.json(await profile.deletePhoto(currentUserId(res), photoId));
});
registry.registerPath({
  method: "delete",
  path: "/me/photos/{photoId}",
  tags,
  security,
  summary: "Xóa ảnh (nút X ở 10.1)",
  request: { params: PhotoIdParams },
  responses: { 200: json(MeResponse), ...errors({ ...authErrors, 404: "PHOTO_NOT_FOUND" }) },
});

meRouter.put("/photos/:photoId/main", async (req, res) => {
  const { photoId } = PhotoIdParams.parse(req.params);
  res.json(await profile.setMainPhoto(currentUserId(res), photoId));
});
registry.registerPath({
  method: "put",
  path: "/me/photos/{photoId}/main",
  tags,
  security,
  summary: "Đặt làm ảnh chính (10.1)",
  request: { params: PhotoIdParams },
  responses: { 200: json(MeResponse), ...errors({ ...authErrors, 404: "PHOTO_NOT_FOUND" }) },
});

// ── Bộ lọc ──

meRouter.get("/preferences", async (_req, res) => {
  res.json(await profile.getPreferences(currentUserId(res)));
});
registry.registerPath({
  method: "get",
  path: "/me/preferences",
  tags: ["Khám phá"],
  security,
  summary: "Bộ lọc hiện tại (màn 5.1, và 2 chip ở đầu màn Khám phá)",
  responses: { 200: json(PreferencesResponse), ...errors({ ...authErrors, 409: "PROFILE_INCOMPLETE" }) },
});

meRouter.put("/preferences", async (req, res) => {
  const input = PreferencesBody.parse(req.body);
  res.json(await profile.updatePreferences(currentUserId(res), input));
});
registry.registerPath({
  method: "put",
  path: "/me/preferences",
  tags: ["Khám phá"],
  security,
  summary: "Lưu bộ lọc nâng cao (nút \"Lưu bộ lọc\" ở 5.1)",
  request: body(PreferencesBody),
  responses: {
    200: json(PreferencesResponse),
    ...errors({ ...authErrors, 400: "VALIDATION_ERROR, INTEREST_NOT_FOUND", 409: "PROFILE_INCOMPLETE" }),
  },
});
