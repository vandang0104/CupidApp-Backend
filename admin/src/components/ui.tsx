// Thành phần giao diện dùng chung: trạng thái tải / trống / lỗi, ảnh đại diện, phân trang, hộp xác nhận, thông báo.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { UserMini } from "../types";

export function Loading({ text = "Đang tải..." }: { text?: string }) {
  return (
    <div className="state">
      <span className="spinner" aria-hidden /> {text}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="state muted">{text}</div>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state error" role="alert">
      {message}
      {onRetry && (
        <button className="btn btn-sm" onClick={onRetry}>
          Thử lại
        </button>
      )}
    </div>
  );
}

export function Avatar({ user, size = 36 }: { user: Pick<UserMini, "avatarUrl" | "displayName" | "email">; size?: number }) {
  const label = (user.displayName || user.email).trim().charAt(0).toUpperCase();
  return user.avatarUrl ? (
    <img className="avatar" src={user.avatarUrl} alt="" width={size} height={size} loading="lazy" />
  ) : (
    <span className="avatar avatar-text" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {label}
    </span>
  );
}

export function StatusBadge({ lockedAt }: { lockedAt: string | null }) {
  return lockedAt ? <span className="badge badge-danger">Đã khóa</span> : <span className="badge badge-ok">Hoạt động</span>;
}

export function Pagination({
  offset,
  limit,
  total,
  onChange,
}: {
  offset: number;
  limit: number;
  total: number;
  onChange: (offset: number) => void;
}) {
  if (total <= limit) return null;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.ceil(total / limit);
  return (
    <div className="pagination">
      <button className="btn btn-sm" disabled={page <= 1} onClick={() => onChange(offset - limit)}>
        ‹ Trước
      </button>
      <span>
        Trang {page} / {pages} · {total} mục
      </span>
      <button className="btn btn-sm" disabled={page >= pages} onClick={() => onChange(offset + limit)}>
        Sau ›
      </button>
    </div>
  );
}

// ── Hộp xác nhận cho thao tác phá hủy ──

type ConfirmOptions = { title: string; message: ReactNode; confirmText: string; danger?: boolean };
type ConfirmState = ConfirmOptions & { resolve: (ok: boolean) => void };

const ConfirmContext = createContext<(opts: ConfirmOptions) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmContext);

// ── Thông báo kết quả ──

type Toast = { id: number; kind: "ok" | "error"; text: string };
const ToastContext = createContext<(kind: Toast["kind"], text: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function UiProvider({ children }: { children: ReactNode }) {
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const confirm = useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>((resolve) => setConfirmState({ ...opts, resolve })),
    [],
  );
  const close = (ok: boolean) => {
    confirmState?.resolve(ok);
    setConfirmState(null);
  };

  const toast = useCallback((kind: Toast["kind"], text: string) => {
    const id = nextId.current++;
    setToasts((list) => [...list, { id, kind, text }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4000);
  }, []);

  useEffect(() => {
    if (!confirmState) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <ConfirmContext.Provider value={confirm}>
      <ToastContext.Provider value={toast}>
        {children}
        {confirmState && (
          <div className="modal-backdrop" onClick={() => close(false)}>
            <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <h3>{confirmState.title}</h3>
              <div className="modal-body">{confirmState.message}</div>
              <div className="modal-actions">
                <button className="btn" onClick={() => close(false)}>
                  Hủy
                </button>
                <button className={confirmState.danger ? "btn btn-danger" : "btn btn-primary"} onClick={() => close(true)} autoFocus>
                  {confirmState.confirmText}
                </button>
              </div>
            </div>
          </div>
        )}
        <div className="toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast toast-${t.kind}`}>
              {t.text}
            </div>
          ))}
        </div>
      </ToastContext.Provider>
    </ConfirmContext.Provider>
  );
}
