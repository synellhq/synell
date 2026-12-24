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

export const RESULT_KINDS = ["Clear difference", "No clear difference", "Not enough days yet"] as const;

export type ResultKind = (typeof RESULT_KINDS)[number];

export type MeasurePoint = { day: number; value: number; low: number; high: number };

export type SampleMeasure = {
  name: string;
  result: ResultKind;
  betterWord: string;
  daysBetter: number;
  daysTotal: number;
  lowerIsBetter: boolean;
  points: MeasurePoint[];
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
  measures: SampleMeasure[];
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
  measures: [
    {
      name: "Response steadiness",
      result: "Clear difference",
      betterWord: "Steadier",
      daysBetter: 11,
      daysTotal: 14,
      lowerIsBetter: true,
      points: [
        { day: 1, value: 34, low: 29, high: 39 },
        { day: 2, value: 30, low: 25, high: 35 },
        { day: 3, value: 36, low: 31, high: 41 },
        { day: 4, value: 28, low: 23, high: 33 },
        { day: 5, value: 26, low: 21, high: 31 },
        { day: 6, value: 31, low: 26, high: 36 },
        { day: 7, value: 24, low: 19, high: 29 },
        { day: 8, value: 22, low: 17, high: 27 },
        { day: 9, value: 27, low: 22, high: 32 },
        { day: 10, value: 21, low: 16, high: 26 },
        { day: 11, value: 23, low: 18, high: 28 },
        { day: 12, value: 25, low: 20, high: 30 },
        { day: 13, value: 19, low: 14, high: 24 },
        { day: 14, value: 20, low: 15, high: 25 },
      ],
    },
    {
      name: "Slips",
      result: "No clear difference",
      betterWord: "Fewer slips",
      daysBetter: 6,
      daysTotal: 14,
      lowerIsBetter: true,
      points: [
        { day: 1, value: 5, low: 3, high: 7 },
        { day: 2, value: 4, low: 2, high: 6 },
        { day: 3, value: 6, low: 4, high: 8 },
        { day: 4, value: 3, low: 1, high: 5 },
        { day: 5, value: 5, low: 3, high: 7 },
        { day: 6, value: 4, low: 2, high: 6 },
        { day: 7, value: 5, low: 3, high: 7 },
        { day: 8, value: 3, low: 1, high: 5 },
        { day: 9, value: 4, low: 2, high: 6 },
        { day: 10, value: 5, low: 3, high: 7 },
        { day: 11, value: 4, low: 2, high: 6 },
        { day: 12, value: 3, low: 1, high: 5 },
        { day: 13, value: 4, low: 2, high: 6 },
        { day: 14, value: 3, low: 1, high: 5 },
      ],
    },
  ],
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

export const UNCLEAR_HELPER =
  "No clear difference means the days went both ways. Bring it up with your prescriber.";

export function dayCountLine(m: { betterWord: string; daysBetter: number; daysTotal: number }): string {
  return `${m.betterWord} after the dose on ${m.daysBetter} of ${m.daysTotal} ${m.daysTotal === 1 ? "day" : "days"}`;
}

export function upIsBetter(value: number, lowerIsBetter: boolean): number {
  return lowerIsBetter ? -value : value;
}

type LeaningInput ={ name: string; weekly: WeeklyAverage };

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
