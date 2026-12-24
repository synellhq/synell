// Pure admin helpers: CSV export, dashboard figures, the 30-day pageview series,
// pagination and interview-status checks. No React, no env import.
// Every CSV cell goes through validation's toCsvCell (always quoted, formula-safe).
import { toCsvCell } from "./validation";
import { summary } from "./analytics";
import type { AnalyticsSummary } from "./analytics";
import type { InterviewStatus, ListOptions, Page, Store } from "./store/types";

export { toCsvCell } from "./validation";

export const PAGE_SIZE = 50;
export const MAX_PAGE = 10_000;

export const INTERVIEW_STATUSES: readonly InterviewStatus[] = Object.freeze([
  "new",
  "contacted",
  "scheduled",
  "done",
  "declined",
] as const);

const BOM = "﻿";
const CRLF = "\r\n";
const FETCH_LIMIT = 200;
const DAY_MS = 86_400_000;

export type CsvColumn<T> = { key: keyof T & string; header: string };

export function toCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const lines = [columns.map((c) => toCsvCell(c.header)).join(",")];
  for (const row of rows) lines.push(columns.map((c) => toCsvCell(row[c.key])).join(","));
  return BOM + lines.join(CRLF) + CRLF;
}

async function listAll<T>(list: (opts: ListOptions) => Promise<Page<T>>): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | null = null;
  do {
    const page: Page<T> = await list({ limit: FETCH_LIMIT, cursor });
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return all;
}

export async function waitlistCsv(store: Pick<Store, "listSignups">): Promise<string> {
  const signups = await listAll((o) => store.listSignups(o));
  const rows = signups.map((s) => ({ id: s.id, email: s.email, created_at: s.createdAt }));
  return toCsv(rows, [
    { key: "id", header: "id" },
    { key: "email", header: "email" },
    { key: "created_at", header: "created_at" },
  ]);
}

export async function interviewsCsv(store: Pick<Store, "listInterviews">): Promise<string> {
  const interviews = await listAll((o) => store.listInterviews(o));
  const rows = interviews.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    age_range: r.ageRange,
    status: r.status,
    created_at: r.createdAt,
  }));
  return toCsv(rows, [
    { key: "id", header: "id" },
    { key: "name", header: "name" },
    { key: "email", header: "email" },
    { key: "role", header: "role" },
    { key: "age_range", header: "age_range" },
    { key: "status", header: "status" },
    { key: "created_at", header: "created_at" },
  ]);
}

type MetricRow = { metric: string; key: string; value: string | number };

export function eventsSummaryCsv(s: AnalyticsSummary): string {
  const rows: MetricRow[] = [
    { metric: "days", key: "", value: s.days },
    { metric: "total", key: "", value: s.total },
    { metric: "unique_visitors", key: "", value: s.uniqueVisitors },
    { metric: "waitlist_submitted", key: "", value: s.waitlistSubmitted },
    { metric: "interactive_completed", key: "", value: s.interactiveCompleted },
    { metric: "conversion", key: "", value: s.conversion },
  ];
  for (const d of s.byDay) rows.push({ metric: "day", key: d.day, value: d.count });
  for (const p of s.byPath) rows.push({ metric: "path", key: p.path, value: p.count });
  for (const c of s.ctaClicks) rows.push({ metric: "cta", key: c.label, value: c.count });
  return toCsv(rows, [
    { key: "metric", header: "metric" },
    { key: "key", header: "key" },
    { key: "value", header: "value" },
  ]);
}

export type DashboardFigures = {
  waitlistTotal: number;
  waitlistLast7Days: number;
  interviewRequests: number;
  visitors30d: number;
};

async function countSignupsSince(store: Pick<Store, "listSignups">, cutoffMs: number): Promise<number> {
  let n = 0;
  let cursor: string | null = null;
  do {
    const page: Page<{ createdAt: string }> = await store.listSignups({ limit: FETCH_LIMIT, cursor });
    for (const s of page.items) {
      if (Date.parse(s.createdAt) < cutoffMs) return n;
      n++;
    }
    cursor = page.nextCursor;
  } while (cursor !== null);
  return n;
}

export async function dashboardFigures(
  store: Pick<Store, "countSignups" | "countInterviews" | "listSignups" | "eventSummary">,
  now: Date = new Date(),
): Promise<DashboardFigures> {
  const [waitlistTotal, waitlistLast7Days, interviewRequests, s] = await Promise.all([
    store.countSignups(),
    countSignupsSince(store, now.getTime() - 7 * DAY_MS),
    store.countInterviews(),
    summary(store, { days: 30 }),
  ]);
  return { waitlistTotal, waitlistLast7Days, interviewRequests, visitors30d: s.uniqueVisitors };
}

export type SeriesPoint = { day: string; count: number; isToday: boolean };

export async function pageviewSeries(
  store: Pick<Store, "eventSummary">,
  now: Date = new Date(),
): Promise<SeriesPoint[]> {
  const days = 30;
  const s = await store.eventSummary({ days });
  const counts = new Map<string, number>();
  for (const d of s.byDay) counts.set(d.day, (counts.get(d.day) ?? 0) + d.count);
  const todayMs = Date.parse(now.toISOString().slice(0, 10) + "T00:00:00Z");
  const out: SeriesPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(todayMs - i * DAY_MS).toISOString().slice(0, 10);
    out.push({ day, count: counts.get(day) ?? 0, isToday: i === 0 });
  }
  return out;
}

export type PageParams = { page: number; limit: number; offset: number };

export function parsePage(raw: unknown): PageParams {
  const v = Array.isArray(raw) ? raw[0] : raw;
  let page = 1;
  if (typeof v === "string" && /^[1-9][0-9]*$/.test(v)) {
    page = Math.min(Number(v), MAX_PAGE);
  }
  return { page, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };
}

export function isInterviewStatus(v: unknown): v is InterviewStatus {
  return typeof v === "string" && (INTERVIEW_STATUSES as readonly string[]).includes(v);
}
