// Gọi API backend cùng nguồn (/api/v1). Token lưu trong sessionStorage: đóng tab là hết phiên.
// accessToken hết hạn (401 TOKEN_EXPIRED) thì tự gọi /auth/refresh rồi gọi lại request; refresh thất bại thì báo
// hết phiên để App đưa về màn đăng nhập.

const BASE = "/api/v1";
const ACCESS_KEY = "cupid_admin_access";
const REFRESH_KEY = "cupid_admin_refresh";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

type TokenPair = { accessToken: string; refreshToken: string };

export const tokens = {
  access: () => sessionStorage.getItem(ACCESS_KEY),
  refresh: () => sessionStorage.getItem(REFRESH_KEY),
  save(pair: TokenPair) {
    sessionStorage.setItem(ACCESS_KEY, pair.accessToken);
    sessionStorage.setItem(REFRESH_KEY, pair.refreshToken);
  },
  clear() {
    sessionStorage.removeItem(ACCESS_KEY);
    sessionStorage.removeItem(REFRESH_KEY);
  },
};

let onSessionExpired: () => void = () => {};
export const setSessionExpiredHandler = (fn: () => void) => {
  onSessionExpired = fn;
};

async function toError(res: Response): Promise<ApiError> {
  try {
    const body = await res.json();
    if (body?.error) return new ApiError(res.status, body.error.code, body.error.message, body.error.details);
  } catch {
    // body không phải JSON (vd 502 khi server đang khởi động lại)
  }
  if (res.status === 502 || res.status === 503) {
    return new ApiError(res.status, "SERVER_UNAVAILABLE", "Máy chủ đang khởi động lại, thử lại sau ít giây");
  }
  return new ApiError(res.status, "UNKNOWN", `Lỗi máy chủ (${res.status})`);
}

// Nhiều request cùng hết hạn một lúc thì chỉ refresh 1 lần (refresh token xoay vòng, gọi 2 lần sẽ hỏng).
let refreshing: Promise<boolean> | null = null;
function refreshTokens(): Promise<boolean> {
  refreshing ??= (async () => {
    const refreshToken = tokens.refresh();
    if (!refreshToken) return false;
    const res = await fetch(`${BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    }).catch(() => null);
    if (!res?.ok) return false;
    tokens.save(await res.json());
    return true;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function api<T = unknown>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  const headers: Record<string, string> = {};
  const access = tokens.access();
  if (access) headers.Authorization = `Bearer ${access}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "NETWORK", "Không kết nối được máy chủ");
  }

  if (res.status === 401 && retry && access) {
    if (await refreshTokens()) return api<T>(method, path, body, false);
    tokens.clear();
    onSessionExpired();
    throw new ApiError(401, "SESSION_EXPIRED", "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại");
  }
  if (!res.ok) {
    const err = await toError(res);
    // Admin bị gỡ quyền hoặc tài khoản bị khóa giữa chừng: về màn đăng nhập.
    if (err.code === "ACCOUNT_LOCKED" || (err.code === "FORBIDDEN" && path.startsWith("/admin"))) {
      tokens.clear();
      onSessionExpired();
    }
    throw err;
  }
  if (res.status === 204) return null as T;
  return (await res.json()) as T;
}

export const get = <T>(path: string) => api<T>("GET", path);
export const post = <T>(path: string, body?: unknown) => api<T>("POST", path, body ?? {});
export const del = (path: string) => api<null>("DELETE", path);

/** Tạo query string, bỏ qua giá trị rỗng. */
export function qs(params: Record<string, string | number | undefined | null>) {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") search.set(k, String(v));
  const s = search.toString();
  return s ? `?${s}` : "";
}
