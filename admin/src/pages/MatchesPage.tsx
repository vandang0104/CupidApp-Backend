import { useState } from "react";
import { Link } from "wouter";
import { ApiError, del, qs } from "../api";
import { Avatar, Empty, ErrorBox, Loading, Pagination, useConfirm, useToast } from "../components/ui";
import { fmtDateTime } from "../format";
import type { AdminMatch, Page, UserMini } from "../types";
import { useApi } from "../useApi";

const LIMIT = 20;

export function MatchesPage() {
  const [offset, setOffset] = useState(0);
  const { data, error, loading, reload } = useApi<Page<AdminMatch>>(`/admin/matches${qs({ limit: LIMIT, offset })}`);
  const confirm = useConfirm();
  const toast = useToast();

  async function cancel(m: AdminMatch) {
    const name = (u: UserMini) => u.displayName || u.email;
    const ok = await confirm({
      title: "Hủy match",
      message: (
        <>
          Hủy match giữa <b>{name(m.userA)}</b> và <b>{name(m.userB)}</b>? Hai người không còn thấy nhau trong danh sách match
          và không nhắn tin được nữa (trừ khi là bạn bè).
        </>
      ),
      confirmText: "Hủy match",
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/admin/matches/${m.id}`);
      toast("ok", "Đã hủy match");
      reload();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Có lỗi xảy ra");
    }
  }

  return (
    <>
      <div className="page-head">
        <h1>Match</h1>
        <button className="btn btn-sm" onClick={reload} disabled={loading}>
          Làm mới
        </button>
      </div>
      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.items.length === 0 ? (
        <Empty text="Chưa có match nào còn hiệu lực" />
      ) : (
        <section className={loading ? "card loading" : "card"}>
          <table className="table">
            <thead>
              <tr>
                <th>Người thứ nhất</th>
                <th>Người thứ hai</th>
                <th>Ngày match</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((m) => (
                <tr key={m.id}>
                  <td>
                    <UserLink user={m.userA} />
                  </td>
                  <td>
                    <UserLink user={m.userB} />
                  </td>
                  <td>{fmtDateTime(m.createdAt)}</td>
                  <td className="right">
                    <button className="btn btn-sm btn-danger" onClick={() => void cancel(m)}>
                      Hủy match
                    </button>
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

function UserLink({ user }: { user: UserMini }) {
  return (
    <Link href={`/users/${user.id}`} className="user-cell">
      <Avatar user={user} />
      <div>
        <div className="strong">{user.displayName || "(chưa có tên)"}</div>
        <small className="muted">{user.email}</small>
      </div>
    </Link>
  );
}
