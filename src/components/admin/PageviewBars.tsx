import type { SeriesPoint } from "@/src/lib/admin";
import { linearScale } from "@/src/lib/chart";

const W = 600;
const H = 160;
const GAP = 4;

export default function PageviewBars({ series }: { series: SeriesPoint[] }) {
  const max = Math.max(0, ...series.map((p) => p.count));
  const scale = linearScale([0, max || 1], [0, H]);
  const barW = series.length > 0 ? (W - GAP * (series.length - 1)) / series.length : 0;
  return (
    <svg
      role="img"
      aria-label="Pageviews, last 30 days"
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
    >
      {series.map((p, i) => {
        const h = scale(p.count);
        return (
          <rect
            key={p.day}
            x={i * (barW + GAP)}
            y={H - h}
            width={barW}
            height={h}
            className={p.isToday ? "fill-brand" : "fill-ink"}
          >
            <title>{`${p.day}: ${p.count}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}
