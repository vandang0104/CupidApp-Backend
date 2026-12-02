import { useState } from "react";
import { Link } from "wouter";
import { ApiError, post } from "../api";
import { Avatar, ErrorBox, Loading, StatusBadge, useConfirm, useToast } from "../components/ui";
import { fmtDate, fmtDateTime, genderLabel } from "../format";
import type { AdminUserDetail } from "../types";
import { useApi } from "../useApi";

export function UserDetailPage({ id }: { id: string }) {
  const { data, error, loading, reload } = useApi<AdminUserDetail>(`/admin/users/${id}`);
  const [user, setUser] = useState<AdminUserDetail | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();
  const u = user?.id === id ? user : data;

  async function lock() {
    if (!u) return;
    const ok = await confirm({
      title: "Khóa tài khoản",
      message: (
        <>
          Khóa <b>{u.displayName || u.email}</b>? Người này bị đăng xuất khỏi mọi thiết bị, không đăng nhập được và biến khỏi
          Khám phá, tìm kiếm, bảng tin của người khác.
          {reason.trim() && (
            <p>
              Lý do: <i>{reason.trim()}</i>
            </p>
          )}
        </>
      ),
      confirmText: "Khóa",
      danger: true,
    });
    if (!ok) return;
    await run(async () => {
      setUser(await post<AdminUserDetail>(`/admin/users/${u.id}/lock`, { reason: reason.trim() || undefined }));
      setReason("");
      toast("ok", "Đã khóa tài khoản");
    });
  }

  async function unlock() {
    if (!u) return;
    const ok = await confirm({
      title: "Mở khóa tài khoản",
      message: (
        <>
          Mở khóa <b>{u.displayName || u.email}</b>? Người này đăng nhập lại được bình thường.
        </>
      ),
      confirmText: "Mở khóa",
    });
    if (!ok) return;
    await run(async () => {
      setUser(await post<AdminUserDetail>(`/admin/users/${u.id}/unlock`));
      toast("ok", "Đã mở khóa tài khoản");
    });
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Có lỗi xảy ra");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <h1>
          <Link href="/users" className="back">
            ‹ Người dùng
          </Link>{" "}
          / Chi tiết
        </h1>
      </div>
      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !u || loading ? (
        <Loading />
      ) : (
        <div className="detail-grid">
          <section className="card">
            <div className="profile-head">
              <Avatar user={u} size={72} />
              <div>
                <h2>
                  {u.displayName || "(chưa có tên)"} {u.role === "ADMIN" && <span className="badge">Admin</span>}
                </h2>
                <div className="muted">
                  @{u.username} · {u.email}
                </div>
                <StatusBadge lockedAt={u.lockedAt} />
              </div>
            </div>
            <dl className="info">
              <dt>UID</dt>
              <dd className="mono">{u.id}</dd>
              <dt>Giới tính</dt>
              <dd>{genderLabel(u.gender)}</dd>
              <dt>Ngày sinh</dt>
              <dd>
                {u.birthDate ? fmtDate(u.birthDate) : "—"}
                {u.age !== null && ` (${u.age} tuổi)`}
              </dd>
              <dt>Chiều cao</dt>
              <dd>{u.heightCm ? `${u.heightCm} cm` : "—"}</dd>
              <dt>Thành phố</dt>
              <dd>{u.city?.name ?? "—"}</dd>
              <dt>Giới thiệu</dt>
              <dd>{u.bio || "—"}</dd>
              <dt>Sở thích</dt>
              <dd>{u.interests.length ? u.interests.map((i) => <span key={i} className="chip">{i}</span>) : "—"}</dd>
              <dt>Ngày tạo</dt>
              <dd>{fmtDateTime(u.createdAt)}</dd>
              <dt>Hoạt động gần nhất</dt>
              <dd>{fmtDateTime(u.lastActiveAt)}</dd>
            </dl>
            {u.photos.length > 0 && (
              <div className="photos">
                {u.photos.map((p) => (
                  <a key={p.id} href={p.url} target="_blank" rel="noreferrer">
                    <img src={p.url} alt={`Ảnh ${p.position + 1}`} loading="lazy" />
                  </a>
                ))}
              </div>
            )}
          </section>

          <div className="side-col">
            <section className="card">
              <h2>Số liệu</h2>
              <div className="mini-stats">
                <div>
                  <b>{u.counts.matches}</b> match
                </div>
                <div>
                  <b>{u.counts.friends}</b> bạn bè
                </div>
                <div>
                  <b>{u.counts.posts}</b> bài viết
                </div>
                <div>
                  <b>{u.counts.swipes}</b> lượt vuốt
                </div>
                <div>
                  <b>{u.counts.messagesSent}</b> tin đã gửi
                </div>
              </div>
              {u.counts.posts > 0 && (
                <Link href={`/posts?authorId=${u.id}`} className="btn btn-sm">
                  Xem bài viết
                </Link>
              )}
            </section>

            <section className="card">
              <h2>Trạng thái tài khoản</h2>
              {u.role === "ADMIN" ? (
                <p className="muted">Tài khoản quản trị không thể bị khóa.</p>
              ) : u.lockedAt ? (
                <>
                  <p>
                    Đã khóa lúc <b>{fmtDateTime(u.lockedAt)}</b>
                  </p>
                  <p>Lý do: {u.lockedReason ? <i>{u.lockedReason}</i> : <span className="muted">(không ghi)</span>}</p>
                  <button className="btn btn-primary" onClick={() => void unlock()} disabled={busy}>
                    Mở khóa
                  </button>
                </>
              ) : (
                <>
                  <label>
                    Lý do khóa (không bắt buộc, người dùng sẽ thấy)
                    <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} />
                  </label>
                  <button className="btn btn-danger" onClick={() => void lock()} disabled={busy}>
                    Khóa tài khoản
                  </button>
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
