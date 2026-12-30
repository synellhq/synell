import { linearScale, seriesToPath, windowRect, SAMPLE_DAY } from "@/src/lib/chart";
import ScrollDraw from "@/src/components/motion/ScrollDraw";

const W = 560;
const H = 320;
const TOP = 24;
const BOTTOM = 270;
const LEFT = 24;
const RIGHT = 536;
const TICKS = [8, 10, 12, 14, 16, 18];

export default function FocusChart() {
  const x = linearScale([7, 18], [LEFT, RIGHT]);
  const y = linearScale([0, 100], [BOTTOM, TOP]);
  const win = windowRect(SAMPLE_DAY.window, x, [TOP, BOTTOM]);
  const doseX = x(SAMPLE_DAY.doseTime);

  return (
    <>
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full max-w-full"
      role="img"
      aria-label="Sample chart of a focus score from 7:00 to 18:00 with the dose time and working window marked. Sample data, not real."
    >
      <rect x={win.x} y={win.y} width={win.width} height={win.height} className="fill-brand-soft" />
      <line x1={LEFT} y1={BOTTOM} x2={RIGHT} y2={BOTTOM} className="stroke-muted" strokeWidth={1} />
      <line
        x1={doseX}
        y1={TOP}
        x2={doseX}
        y2={BOTTOM}
        className="stroke-brand"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      <text x={doseX + 4} y={TOP + 10} className="fill-muted text-[12px]">
        Dose
      </text>
      <path
        d={seriesToPath(SAMPLE_DAY.points, x, y)}
        fill="none"
        pathLength={1}
        className="stroke-ink draw-line"
        strokeWidth={2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {TICKS.map((t) => (
        <text
          key={t}
          x={x(t)}
          y={BOTTOM + 18}
          textAnchor="middle"
          className="fill-muted text-[12px] tabular-nums"
        >
          {`${t}:00`}
        </text>
      ))}
      <text x={RIGHT} y={H - 12} textAnchor="end" className="fill-muted text-[12px]">
        Sample data
      </text>
    </svg>
    <ScrollDraw />
    </>
  );
}
