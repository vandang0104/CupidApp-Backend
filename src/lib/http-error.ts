// Lỗi "có chủ đích" trả về cho client, vd: throw new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng").
// `code` để Android rẽ nhánh xử lý, `message` để hiển thị.
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
