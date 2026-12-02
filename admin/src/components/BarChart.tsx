// Biểu đồ cột SVG tự vẽ (không cần thư viện): số người đăng ký mới mỗi ngày.
import { useState } from "react";

type Point = { date: string; count: number };

const W = 720;
const H = 220;
const PAD = { top: 16, right: 12, bottom: 28, left: 32 };

export function BarChart({ data }: { data: Point[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.count));
  // Mốc trục dọc là số nguyên, tối đa 4 vạch.
  const step = Math.max(1, Math.ceil(max / 4));
  const top = step * Math.ceil(max / step);
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);

  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / data.length;
  const barW = Math.max(2, slot * 0.7);
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const label = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const every = Math.ceil(data.length / 8); // không chen chúc nhãn ngày

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Số người đăng ký mới theo ngày">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="chart-axis">
              {t}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = PAD.left + i * slot + (slot - barW) / 2;
          return (
            <g key={d.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={innerH} fill="transparent" />
              <rect
                x={x}
                y={y(d.count)}
                width={barW}
                height={Math.max(0, PAD.top + innerH - y(d.count))}
                rx={2}
                className={hover === i ? "chart-bar active" : "chart-bar"}
              />
              {/* Nhãn cách đều; bỏ nhãn quá sát nhãn ngày cuối để không chồng chữ */}
              {((i % every === 0 && data.length - 1 - i >= every / 2) || i === data.length - 1) && (
                <text x={x + barW / 2} y={H - 8} textAnchor="middle" className="chart-axis">
                  {label(d.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="chart-caption">
        {hover !== null ? (
          <>
            Ngày {label(data[hover]!.date)}: <b>{data[hover]!.count}</b> người đăng ký
          </>
        ) : (
          <>Tổng {data.reduce((s, d) => s + d.count, 0)} người đăng ký trong {data.length} ngày</>
        )}
      </div>
    </div>
  );
}
