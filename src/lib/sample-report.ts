// Sample Dose Report data. All numbers are sample data, not real results.

export type ReportPoint = { hours: number; score: number };

export type WeeklyAverage = { checks: number; mean: number; low: number; high: number };

export type DoseSeries = { name: string; series: ReportPoint[]; weekly: WeeklyAverage };

export type ComparisonRow = {
  label: string;
  doseA: string | number;
  doseB: string | number;
};

export type SleepPair = { sleepHours: number; nextDayScore: number };

export type LoggedRow = { name: string; ratings: (number | null)[] };

export type LoggedEffects = {
  label: string;
  caption: string;
  hours: number[];
  levels: string[];
  rows: LoggedRow[];
};

export type SampleReport = {
  header: {
    subject: string;
    days: number;
    checksDone: number;
    checksPlanned: number;
  };
  doses: DoseSeries[];
  minChecks: number;
  thinDataNote: string;
  baseline: { label: string; low: number; high: number };
  comparison: ComparisonRow[];
  sleep: SleepPair[];
  loggedEffects: LoggedEffects;
  questions: string[];
  disclaimer: string;
};

export const SAMPLE_REPORT: SampleReport = {
  header: {
    subject: "Sample teen",
    days: 14,
    checksDone: 25,
    checksPlanned: 28,
  },
  minChecks: 10,
  thinDataNote: "Not enough checks yet to compare",
  baseline: { label: "Before dose (off)", low: 16, high: 28 },
  doses: [
    {
      name: "Dose A",
      weekly: { checks: 12, mean: 66, low: 58, high: 74 },
      series: [
        { hours: 0, score: 22 },
        { hours: 1, score: 48 },
        { hours: 2, score: 72 },
        { hours: 4, score: 84 },
        { hours: 6, score: 66 },
        { hours: 8, score: 38 },
        { hours: 10, score: 24 },
      ],
    },
    {
      name: "Dose B",
      weekly: { checks: 13, mean: 70, low: 63, high: 77 },
      series: [
        { hours: 0, score: 22 },
        { hours: 1, score: 34 },
        { hours: 2, score: 52 },
        { hours: 4, score: 70 },
        { hours: 6, score: 74 },
        { hours: 8, score: 64 },
        { hours: 10, score: 46 },
      ],
    },
  ],
  comparison: [
    { label: "Kicks in", doseA: "about 1 hour", doseB: "about 2 hours" },
    { label: "Wears off", doseA: "about 8 hours", doseB: "about 10 hours" },
    { label: "Peak focus score", doseA: 84, doseB: 74 },
    { label: "Afternoon score", doseA: 52, doseB: 69 },
  ],
  sleep: [
    { sleepHours: 5.5, nextDayScore: 41 },
    { sleepHours: 6, nextDayScore: 48 },
    { sleepHours: 6.5, nextDayScore: 55 },
    { sleepHours: 7, nextDayScore: 61 },
    { sleepHours: 7.5, nextDayScore: 68 },
    { sleepHours: 8, nextDayScore: 73 },
    { sleepHours: 8.5, nextDayScore: 78 },
  ],
  loggedEffects: {
    label: "Sample data",
    caption: "Logged by you, one tap each. Not a test.",
    hours: [0, 2, 4, 6, 8, 10],
    levels: ["Low", "OK", "Good"],
    rows: [
      { name: "Mood", ratings: [2, 3, 3, 2, 2, 1] },
      { name: "Appetite", ratings: [2, 1, 1, 1, 2, 3] },
      { name: "Sleep", ratings: [null, null, null, null, 2, 3] },
    ],
  },
  questions: [
    "Could the afternoon difference between Dose A and Dose B be worth discussing at our next visit?",
    "Does the link between shorter sleep and lower next-day scores change anything we should track?",
    "Is 25 of 28 checks enough data to look at, or should we record for longer?",
  ],
  disclaimer:
    "Shows patterns in recorded data. Not a diagnosis, not a dose recommendation. Your prescriber decides.",
};

export function checksLabel(name: string, checks: number): string {
  return `${name}, ${checks} ${checks === 1 ? "check" : "checks"}`;
}

function clampPct(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(100, Math.max(0, v));
}

export function averageBand(
  w: WeeklyAverage,
  minChecks: number,
): { thin: true } | { thin: false; left: number; width: number; mean: number } {
  if (!(w.checks >= minChecks)) return { thin: true };
  const left = clampPct(w.low);
  const width = Math.max(0, clampPct(w.high) - left);
  return { thin: false, left, width, mean: clampPct(w.mean) };
}

type LeaningInput = { name: string; weekly: WeeklyAverage };

export function leaningLabel(a: LeaningInput, b: LeaningInput, minChecks: number): string {
  const enough = (w: WeeklyAverage) => Number.isFinite(w.checks) && w.checks >= minChecks;
  if (!enough(a.weekly) || !enough(b.weekly)) return SAMPLE_REPORT.thinDataNote;
  const overlap = a.weekly.low <= b.weekly.high && b.weekly.low <= a.weekly.high;
  const lean =
    a.weekly.mean === b.weekly.mean
      ? "No clear lean."
      : `Leans toward ${a.weekly.mean > b.weekly.mean ? a.name : b.name}.`;
  return `${lean} ${overlap ? "Ranges overlap" : "Ranges don't overlap"} — talk it through with your prescriber.`;
}
