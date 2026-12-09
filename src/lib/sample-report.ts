// Sample Dose Report data. All numbers are sample data, not real results.

export type ReportPoint = { hours: number; score: number };

export type DoseSeries = { name: string; series: ReportPoint[] };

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
  doses: [
    {
      name: "Dose A",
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
