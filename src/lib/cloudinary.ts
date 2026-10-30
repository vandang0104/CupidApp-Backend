import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { env } from "../config/env.js";
import { HttpError } from "./http-error.js";

// Thư viện cloudinary tự đọc biến môi trường CLOUDINARY_URL.
export const uploadsEnabled = Boolean(env.CLOUDINARY_URL);

function ensureEnabled() {
  if (!uploadsEnabled) {
    throw new HttpError(503, "UPLOAD_NOT_CONFIGURED", "Server chưa cấu hình nơi lưu ảnh");
  }
}

export function uploadImage(buffer: Buffer, folder: string): Promise<UploadApiResponse> {
  ensureEnabled();
  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        // Thu nhỏ ảnh quá lớn để tiết kiệm dung lượng free tier và băng thông của app.
        { folder, resource_type: "image", transformation: [{ width: 1080, height: 1350, crop: "limit" }] },
        (err, result) => (err || !result ? reject(err) : resolve(result)),
      )
      .end(buffer);
  });
}

export async function deleteImage(publicId: string) {
  // Ảnh của dữ liệu mẫu (publicId "demo:...") không nằm trên Cloudinary.
  if (!uploadsEnabled || publicId.startsWith("demo:")) return;
  await cloudinary.uploader.destroy(publicId).catch((err) => console.error("Xóa ảnh Cloudinary lỗi:", err));
}
