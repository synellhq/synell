import "server-only";
import { randomUUID } from "node:crypto";
import { env } from "../env";
import type {
  AnalyticsEvent,
  EventSummary,
  InterviewRequest,
  InterviewStatus,
  ListOptions,
  NewEvent,
  NewInterview,
  NewSignup,
  Page,
  Store,
  WaitlistSignup,
} from "./types";

type Row = Record<string, unknown>;

export type SqlResult = Row[] & { count?: number | null };

/** The postgres.js surface this store uses: tagged-template queries and begin(). */
export type SqlClient = {
  (strings: TemplateStringsArray, ...values: unknown[]): PromiseLike<SqlResult>;
  begin<T>(cb: (tx: SqlClient) => Promise<T>): Promise<T>;
};

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const DAY_MS = 86_400_000;

function errCode(err: unknown): unknown {
  return typeof err === "object" && err !== null ? (err as { code?: unknown }).code : undefined;
}

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toSignup(r: Row): WaitlistSignup {
  return { id: String(r.id), email: String(r.email), createdAt: iso(r.created_at) };
}

function toInterview(r: Row): InterviewRequest {
  return {
    id: String(r.id),
    name: String(r.name),
    email: String(r.email),
    role: r.role as InterviewRequest["role"],
    ageRange: r.age_range as InterviewRequest["ageRange"],
    status: r.status as InterviewStatus,
    createdAt: iso(r.created_at),
  };
}

const EVENT_NAMES: readonly string[] = [
  "pageview",
  "cta_click",
  "waitlist_submitted",
  "interview_submitted",
  "interactive_completed",
  "sources_opened",
];
const HASH_RE = /^[0-9a-f]{64}$/;

/** Throws on an invalid event; returns the label, or undefined when absent or empty. */
function checkEvent(input: NewEvent): string | undefined {
  if (!EVENT_NAMES.includes(input?.type)) throw new Error("invalid event type");
  const label: unknown = input.label;
  if (label !== undefined && (typeof label !== "string" || label.length > 64)) throw new Error("invalid event label");
  if (typeof input.visitorHash !== "string" || !HASH_RE.test(input.visitorHash)) throw new Error("invalid visitor hash");
  return label ? (label as string) : undefined;
}

function toEvent(r: Row): AnalyticsEvent {
  const ev: AnalyticsEvent = {
    id: String(r.id),
    type: String(r.name) as AnalyticsEvent["type"],
    path: String(r.path),
    visitorHash: typeof r.visitor_hash === "string" ? r.visitor_hash : null,
    createdAt: iso(r.created_at),
  };
  if (typeof r.label === "string" && r.label) ev.label = r.label;
  return ev;
}

async function loadDefaultClient(): Promise<SqlClient> {
  const url = env.DATABASE_URL;
  if (!url) throw new Error("Postgres storage needs DATABASE_URL, which is not set");
  const { default: postgres } = await import("postgres");
  return postgres(url, { max: 1, onnotice: () => {} }) as unknown as SqlClient;
}

export function createPostgresStore(opts?: { sql?: SqlClient; now?: () => Date }): Store {
  const now = opts?.now ?? (() => new Date());
  let clientPromise: Promise<SqlClient> | null = opts?.sql ? Promise.resolve(opts.sql) : null;

  function db(): Promise<SqlClient> {
    if (!clientPromise) {
      clientPromise = loadDefaultClient().catch((err) => {
        clientPromise = null;
        throw err;
      });
    }
    return clientPromise;
  }

  function clamp(o?: ListOptions): { limit: number; start: number } {
    const raw = o?.limit;
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number.isFinite(raw) ? (raw as number) : DEFAULT_LIMIT)));
    const parsed = o?.cursor ? Number.parseInt(o.cursor, 10) : 0;
    const start = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    return { limit, start };
  }

  function page<T>(got: SqlResult, limit: number, start: number, map: (r: Row) => T): Page<T> {
    const items = got.slice(0, limit).map(map);
    return { items, nextCursor: got.length > limit ? String(start + limit) : null };
  }

  function countOf(got: SqlResult): number {
    return Number(got[0]?.count ?? 0);
  }

  return {
    async addSignup(input: NewSignup) {
      const email = String(input.email).trim().toLowerCase();
      const sql = await db();
      const inserted = await sql`
        insert into waitlist_signups (id, email, created_at)
        values (${randomUUID()}, ${email}, ${now().toISOString()})
        on conflict (email) do nothing
        returning *`;
      if (inserted[0]) return { created: true, signup: toSignup(inserted[0]) };
      const existing = await sql`select * from waitlist_signups where email = ${email}`;
      if (!existing[0]) throw new Error("postgres insert signup failed: no row after conflict");
      return { created: false, signup: toSignup(existing[0]) };
    },
    async addInterview(input: NewInterview) {
      const sql = await db();
      const got = await sql`
        insert into interview_requests (id, name, email, role, age_range, status, created_at)
        values (${randomUUID()}, ${input.name}, ${input.email}, ${input.role}, ${input.ageRange}, ${"new"}, ${now().toISOString()})
        returning *`;
      if (!got[0]) throw new Error("postgres insert interview returned no row");
      return toInterview(got[0]);
    },
    async addEvent(input: NewEvent) {
      const label = checkEvent(input);
      const sql = await db();
      const got = await sql`
        insert into analytics_events (id, name, path, label, visitor_hash, created_at)
        values (${randomUUID()}, ${input.type}, ${input.path}, ${label ?? null}, ${input.visitorHash}, ${now().toISOString()})
        returning *`;
      if (!got[0]) throw new Error("postgres insert event returned no row");
      return toEvent(got[0]);
    },
    async listSignups(o?: ListOptions) {
      const { limit, start } = clamp(o);
      const sql = await db();
      const got = await sql`
        select * from waitlist_signups order by created_at desc, id desc limit ${limit + 1} offset ${start}`;
      return page(got, limit, start, toSignup);
    },
    async listInterviews(o?: ListOptions) {
      const { limit, start } = clamp(o);
      const sql = await db();
      const got = await sql`
        select * from interview_requests order by created_at desc, id desc limit ${limit + 1} offset ${start}`;
      return page(got, limit, start, toInterview);
    },
    async listEvents(o?: ListOptions) {
      const { limit, start } = clamp(o);
      const sql = await db();
      const got = await sql`
        select * from analytics_events order by created_at desc, id desc limit ${limit + 1} offset ${start}`;
      return page(got, limit, start, toEvent);
    },
    async countSignups() {
      const sql = await db();
      return countOf(await sql`select count(*) as count from waitlist_signups`);
    },
    async countInterviews() {
      const sql = await db();
      return countOf(await sql`select count(*) as count from interview_requests`);
    },
    async countEvents() {
      const sql = await db();
      return countOf(await sql`select count(*) as count from analytics_events`);
    },
    async eventSummary({ days }: { days: number }): Promise<EventSummary> {
      const n = Math.max(0, Math.floor(days));
      const today = now().toISOString().slice(0, 10);
      const todayMs = Date.parse(today + "T00:00:00Z");
      const byDay: { day: string; count: number }[] = [];
      const index = new Map<string, number>();
      for (let i = n - 1; i >= 0; i--) {
        const day = new Date(todayMs - i * DAY_MS).toISOString().slice(0, 10);
        index.set(day, byDay.length);
        byDay.push({ day, count: 0 });
      }
      const windowStart = new Date(todayMs - Math.max(0, n - 1) * DAY_MS).toISOString();
      const windowStartDay = windowStart.slice(0, 10);
      const sql = await db();
      const events = await sql`
        select name, path, label, visitor_hash, created_at
        from analytics_events
        where created_at >= ${windowStart}`;
      let rollups: Row[];
      try {
        rollups = await sql`
          select day::text as day, name, path, label, count
          from analytics_rollups
          where day >= ${windowStartDay}`;
      } catch (err) {
        // analytics_rollups is not in db/migrations yet; a missing table reads as empty.
        if (errCode(err) !== "42P01") throw err;
        rollups = [];
      }
      const paths = new Map<string, number>();
      const ctas = new Map<string, number>();
      const visitors = new Set<string>();
      let total = 0;
      let waitlistSubmitted = 0;
      let interactiveCompleted = 0;
      for (const e of events) {
        const at = index.get(iso(e.created_at).slice(0, 10));
        if (at === undefined) continue;
        byDay[at].count++;
        total++;
        const path = String(e.path);
        paths.set(path, (paths.get(path) ?? 0) + 1);
        if (e.name === "cta_click") {
          const label = typeof e.label === "string" && e.label ? e.label : "(none)";
          ctas.set(label, (ctas.get(label) ?? 0) + 1);
        } else if (e.name === "waitlist_submitted") waitlistSubmitted++;
        else if (e.name === "interactive_completed") interactiveCompleted++;
        if (typeof e.visitor_hash === "string" && e.visitor_hash) visitors.add(e.visitor_hash);
      }
      // Rolled-up days add to every count except uniqueVisitors (rollups keep no visitor identity).
      for (const r of rollups) {
        const at = index.get(iso(r.day).slice(0, 10));
        if (at === undefined) continue;
        const c = Number(r.count);
        if (!Number.isFinite(c) || c <= 0) continue;
        byDay[at].count += c;
        total += c;
        const path = String(r.path);
        paths.set(path, (paths.get(path) ?? 0) + c);
        if (r.name === "cta_click") {
          const label = typeof r.label === "string" && r.label ? r.label : "(none)";
          ctas.set(label, (ctas.get(label) ?? 0) + c);
        } else if (r.name === "waitlist_submitted") waitlistSubmitted += c;
        else if (r.name === "interactive_completed") interactiveCompleted += c;
      }
      const byPath = [...paths.entries()]
        .map(([path, count]) => ({ path, count }))
        .sort((a, b) => b.count - a.count || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      const ctaClicks = [...ctas.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
      return {
        days: n,
        total,
        byDay,
        byPath,
        ctaClicks,
        uniqueVisitors: visitors.size,
        waitlistSubmitted,
        interactiveCompleted,
      };
    },
    async updateInterviewStatus(id: string, status: InterviewStatus) {
      const sql = await db();
      let got: SqlResult;
      try {
        got = await sql`update interview_requests set status = ${status} where id = ${id} returning *`;
      } catch (err) {
        // A malformed uuid is an unknown id, like supabase's empty result.
        if (errCode(err) === "22P02") return null;
        throw err;
      }
      return got[0] ? toInterview(got[0]) : null;
    },
    async pruneEvents(cutoff: Date) {
      const sql = await db();
      const pruned = await sql.begin(async (tx) => {
        await tx`
          insert into analytics_rollups (day, name, path, label, count)
          select (created_at at time zone 'utc')::date, name, path, coalesce(label, ''), count(*)
          from analytics_events
          where created_at < ${cutoff}
          group by 1, 2, 3, 4
          on conflict (day, name, path, label)
          do update set count = analytics_rollups.count + excluded.count`;
        const deleted = await tx`delete from analytics_events where created_at < ${cutoff} returning id`;
        return deleted.length;
      });
      return { pruned };
    },
  };
}
