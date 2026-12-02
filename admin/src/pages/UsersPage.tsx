import { useState } from "react";
import { Link } from "wouter";
import { qs } from "../api";
import { Avatar, Empty, ErrorBox, Loading, Pagination, StatusBadge } from "../components/ui";
import { fmtDate, genderLabel } from "../format";
import type { AdminUser, Page } from "../types";
import { useApi, useDebounced } from "../useApi";

const LIMIT = 20;

export function UsersPage() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "locked">("all");
  const [offset, setOffset] = useState(0);
  const term = useDebounced(q.trim());
  const { data, error, loading, reload } = useApi<Page<AdminUser>>(`/admin/users${qs({ q: term, status, limit: LIMIT, offset })}`);

  return (
    <>
      <div className="page-head">
        <h1>Người dùng</h1>
      </div>
      <div className="toolbar">
        <input
          type="search"
          placeholder="Tìm theo email, username, tên (không cần dấu) hoặc UID"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOffset(0);
          }}
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as typeof status);
            setOffset(0);
          }}
        >
          <option value="all">Tất cả</option>
          <option value="active">Đang hoạt động</option>
          <option value="locked">Đã khóa</option>
        </select>
      </div>

      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.items.length === 0 ? (
        <Empty text={term ? `Không có người dùng khớp "${term}"` : "Chưa có người dùng"} />
      ) : (
        <section className={loading ? "card loading" : "card"}>
          <table className="table">
            <thead>
              <tr>
                <th>Người dùng</th>
                <th>Email</th>
                <th>Giới tính / tuổi</th>
                <th>Ngày tạo</th>
                <th>Trạng thái</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="user-cell">
                      <Avatar user={u} />
                      <div>
                        <div className="strong">
                          {u.displayName || "(chưa có tên)"} {u.role === "ADMIN" && <span className="badge">Admin</span>}
                        </div>
                        <small className="muted">@{u.username}</small>
                      </div>
                    </div>
                  </td>
                  <td>{u.email}</td>
                  <td>
                    {genderLabel(u.gender)}
                    {u.age !== null && `, ${u.age}`}
                  </td>
                  <td>{fmtDate(u.createdAt)}</td>
                  <td>
                    <StatusBadge lockedAt={u.lockedAt} />
                  </td>
                  <td className="right">
                    <Link href={`/users/${u.id}`} className="btn btn-sm">
                      Xem
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} />
        </section>
      )}
    </>
  );
}
