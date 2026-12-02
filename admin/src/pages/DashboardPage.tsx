import { BarChart } from "../components/BarChart";
import { ErrorBox, Loading } from "../components/ui";
import { fmtNumber } from "../format";
import type { Stats } from "../types";
import { useApi } from "../useApi";

export function DashboardPage() {
  const { data, error, loading, reload } = useApi<Stats>("/admin/stats?days=30");

  return (
    <>
      <div className="page-head">
        <h1>Tổng quan</h1>
        <button className="btn btn-sm" onClick={reload} disabled={loading}>
          Làm mới
        </button>
      </div>
      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="stat-grid">
            <Stat label="Người dùng" value={data.totals.users} />
            <Stat label="Match còn hiệu lực" value={data.totals.activeMatches} />
            <Stat label="Tin nhắn" value={data.totals.messages} />
            <Stat label="Bài viết" value={data.totals.posts} />
            <Stat label="Tài khoản đang khóa" value={data.totals.lockedUsers} danger={data.totals.lockedUsers > 0} />
          </div>
          <section className="card">
            <h2>Người đăng ký mới (30 ngày gần nhất)</h2>
            <BarChart data={data.signups} />
          </section>
        </>
      )}
    </>
  );
}

function Stat({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <div className={danger ? "stat stat-danger" : "stat"}>
      <div className="stat-value">{fmtNumber(value)}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}
