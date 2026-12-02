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

/**
 * Tài khoản bị admin khóa. Hợp đồng đã giao cho Android (01/12/2026), KHÔNG đổi mã hay mã HTTP:
 * 403 ACCOUNT_LOCKED, message "Tài khoản đã bị khóa", details.reason nếu admin có ghi lý do.
 */
export const accountLockedError = (reason: string | null | undefined) =>
  new HttpError(403, "ACCOUNT_LOCKED", "Tài khoản đã bị khóa", reason ? { reason } : undefined);
