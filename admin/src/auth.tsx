// Phiên đăng nhập admin: đăng nhập bằng POST /auth/login như app, rồi GET /admin/me để chắc là admin.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ApiError, api, get, setSessionExpiredHandler, tokens } from "./api";
import type { AdminMe } from "./types";

type AuthState = {
  me: AdminMe | null;
  checking: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<AdminMe | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    setSessionExpiredHandler(() => setMe(null));
    // Mở lại tab khi còn token trong sessionStorage: kiểm tra quyền lại.
    if (!tokens.access()) {
      setChecking(false);
      return;
    }
    get<AdminMe>("/admin/me")
      .then(setMe)
      .catch(() => tokens.clear())
      .finally(() => setChecking(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const pair = await api<{ accessToken: string; refreshToken: string }>("POST", "/auth/login", { email, password }, false);
    tokens.save(pair);
    try {
      setMe(await get<AdminMe>("/admin/me"));
    } catch (err) {
      // Tài khoản thường: thu hồi phiên vừa tạo, báo không có quyền.
      await api("POST", "/auth/logout", { refreshToken: pair.refreshToken }, false).catch(() => {});
      tokens.clear();
      if (err instanceof ApiError && err.code === "FORBIDDEN") {
        throw new ApiError(403, "FORBIDDEN", "Không có quyền quản trị");
      }
      throw err;
    }
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = tokens.refresh();
    if (refreshToken) await api("POST", "/auth/logout", { refreshToken }, false).catch(() => {});
    tokens.clear();
    setMe(null);
  }, []);

  return <AuthContext.Provider value={{ me, checking, login, logout }}>{children}</AuthContext.Provider>;
}
