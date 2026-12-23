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

export type SupabaseQueryResult = {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
};

export type SupabaseQueryBuilder = PromiseLike<SupabaseQueryResult> & {
  select(columns?: string, opts?: { count?: "exact"; head?: boolean }): SupabaseQueryBuilder;
  insert(values: Record<string, unknown>): SupabaseQueryBuilder;
  update(values: Record<string, unknown>): SupabaseQueryBuilder;
  eq(column: string, value: unknown): SupabaseQueryBuilder;
  gte(column: string, value: unknown): SupabaseQueryBuilder;
  order(column: string, opts?: { ascending?: boolean }): SupabaseQueryBuilder;
  range(from: number, to: number): SupabaseQueryBuilder;
  limit(n: number): SupabaseQueryBuilder;
  single(): SupabaseQueryBuilder;
  maybeSingle(): SupabaseQueryBuilder;
};

export type SupabaseQueryClient = {
  from(table: string): SupabaseQueryBuilder;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<SupabaseQueryResult>;
};

type Row = Record<string, unknown>;

const SIGNUPS = "waitlist_signups";
const INTERVIEWS = "interview_requests";
const EVENTS = "analytics_events";
const ROLLUPS = "analytics_rollups";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const DAY_MS = 86_400_000;
/** PostgREST default max-rows per response. */
const PAGE_SIZE = 1000;

function check(op: string, res: SupabaseQueryResult): SupabaseQueryResult {
  if (res.error) {
    throw new Error(`supabase ${op} failed: ${res.error.code ?? ""} ${res.error.message ?? ""}`);
  }
  return res;
}

function rows(data: unknown): Row[] {
  return Array.isArray(data) ? (data as Row[]) : [];
}

/** Postgres "undefined table" and PostgREST "table not in schema cache". */
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

/**
 * Reads every matching row, one stable-ordered page of PAGE_SIZE at a time.
 * With allowMissing, a missing table (migration not applied yet) reads as empty;
 * every other error still rejects.
 */
async function readAll(
  op: string,
  build: () => SupabaseQueryBuilder,
  order: string[],
  allowMissing = false
): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let q = build();
    for (const col of order) q = q.order(col, { ascending: true });
    const res = await q.range(from, from + PAGE_SIZE - 1);
    if (allowMissing && res.error?.code && MISSING_TABLE.has(res.error.code)) return out;
    const page = rows(check(op, res).data);
    out.push(...page);
    if (page.length < PAGE_SIZE) return out;
  }
}

function toSignup(r: Row): WaitlistSignup {
  return { id: String(r.id), email: String(r.email), createdAt: String(r.created_at) };
}

function toInterview(r: Row): InterviewRequest {
  return {
    id: String(r.id),
    name: String(r.name),
    email: String(r.email),
    role: r.role as InterviewRequest["role"],
    ageRange: r.age_range as InterviewRequest["ageRange"],
    status: r.status as InterviewStatus,
    createdAt: String(r.created_at),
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
    createdAt: String(r.created_at),
  };
  if (typeof r.label === "string" && r.label) ev.label = r.label;
  return ev;
}

async function loadDefaultClient(): Promise<SupabaseQueryClient> {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) throw new Error("Supabase storage needs SUPABASE_URL, which is not set");
  if (!key) throw new Error("Supabase storage needs SUPABASE_SERVICE_ROLE_KEY, which is not set");
  const SDK: string = "@supabase/supabase-js";
  let mod: {
    createClient?: (...args: unknown[]) => SupabaseQueryClient;
    default?: { createClient?: (...args: unknown[]) => SupabaseQueryClient };
  };
  try {
    mod = await import(/* webpackIgnore: true */ SDK);
  } catch {
    throw new Error("Supabase storage needs the @supabase/supabase-js package, which is not installed");
  }
  const createClient = mod.createClient ?? mod.default?.createClient;
  if (typeof createClient !== "function") {
    throw new Error("Supabase storage needs the @supabase/supabase-js package, which is not installed");
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function createSupabaseStore(opts?: { client?: SupabaseQueryClient; now?: () => Date }): Store {
  const now = opts?.now ?? (() => new Date());
  let clientPromise: Promise<SupabaseQueryClient> | null = opts?.client ? Promise.resolve(opts.client) : null;

  function db(): Promise<SupabaseQueryClient> {
    if (!clientPromise) {
      clientPromise = loadDefaultClient().catch((err) => {
        clientPromise = null;
        throw err;
      });
    }
    return clientPromise;
  }

  async function list<T>(table: string, op: string, map: (r: Row) => T, o?: ListOptions): Promise<Page<T>> {
    const raw = o?.limit;
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number.isFinite(raw) ? (raw as number) : DEFAULT_LIMIT)));
    const parsed = o?.cursor ? Number.parseInt(o.cursor, 10) : 0;
    const start = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    const client = await db();
    const res = check(
      op,
      await client
        .from(table)
        .select("*")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(start, start + limit)
    );
    const got = rows(res.data);
    const items = got.slice(0, limit).map(map);
    return { items, nextCursor: got.length > limit ? String(start + limit) : null };
  }

  async function count(table: string, op: string): Promise<number> {
    const client = await db();
    const res = check(op, await client.from(table).select("id", { count: "exact", head: true }));
    return res.count ?? 0;
  }

  async function signupByEmail(email: string): Promise<Row | null> {
    const client = await db();
    const res = check("select signup", await client.from(SIGNUPS).select("*").eq("email", email).maybeSingle());
    return (res.data as Row | null) ?? null;
  }

  return {
    async addSignup(input: NewSignup) {
      const email = String(input.email).trim().toLowerCase();
      const existing = await signupByEmail(email);
      if (existing) return { created: false, signup: toSignup(existing) };
      const client = await db();
      const row = { id: randomUUID(), email, created_at: now().toISOString() };
      const res = await client.from(SIGNUPS).insert(row).select().single();
      if (res.error?.code === "23505") {
        const again = await signupByEmail(email);
        if (again) return { created: false, signup: toSignup(again) };
      }
      check("insert signup", res);
      return { created: true, signup: toSignup((res.data as Row | null) ?? row) };
    },
    async addInterview(input: NewInterview) {
      const client = await db();
      const row = {
        id: randomUUID(),
        name: input.name,
        email: input.email,
        role: input.role,
        age_range: input.ageRange,
        status: "new",
        created_at: now().toISOString(),
      };
      const res = check("insert interview", await client.from(INTERVIEWS).insert(row).select().single());
      return toInterview((res.data as Row | null) ?? row);
    },
    async addEvent(input: NewEvent) {
      const label = checkEvent(input);
      const client = await db();
      const row = {
        id: randomUUID(),
        name: input.type,
        path: input.path,
        label: label ?? null,
        visitor_hash: input.visitorHash,
        created_at: now().toISOString(),
      };
      const res = check("insert event", await client.from(EVENTS).insert(row).select().single());
      return toEvent((res.data as Row | null) ?? row);
    },
    listSignups(o?: ListOptions) {
      return list(SIGNUPS, "list signups", toSignup, o);
    },
    listInterviews(o?: ListOptions) {
      return list(INTERVIEWS, "list interviews", toInterview, o);
    },
    listEvents(o?: ListOptions) {
      return list(EVENTS, "list events", toEvent, o);
    },
    countSignups() {
      return count(SIGNUPS, "count signups");
    },
    countInterviews() {
      return count(INTERVIEWS, "count interviews");
    },
    countEvents() {
      return count(EVENTS, "count events");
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
      const client = await db();
      const events = await readAll(
        "event summary",
        () => client.from(EVENTS).select("created_at, path, name, label, visitor_hash").gte("created_at", windowStart),
        ["created_at", "id"]
      );
      const rollups = await readAll(
        "event rollups",
        () => client.from(ROLLUPS).select("day, name, path, label, count").gte("day", windowStart.slice(0, 10)),
        ["day", "name", "path", "label"],
        true
      );
      const paths = new Map<string, number>();
      const ctas = new Map<string, number>();
      const visitors = new Set<string>();
      let total = 0;
      let waitlistSubmitted = 0;
      let interactiveCompleted = 0;
      for (const e of events) {
        const at = index.get(String(e.created_at).slice(0, 10));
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
        const at = index.get(String(r.day).slice(0, 10));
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
      const client = await db();
      const res = check(
        "update interview",
        await client.from(INTERVIEWS).update({ status }).eq("id", id).select()
      );
      const first = rows(res.data)[0];
      return first ? toInterview(first) : null;
    },
    async pruneEvents(cutoff: Date) {
      const client = await db();
      const res = check(
        "prune events",
        await client.rpc("prune_analytics_events", { p_cutoff: cutoff.toISOString() })
      );
      const pruned = res.data === null || res.data === undefined ? NaN : Number(res.data);
      if (!Number.isInteger(pruned) || pruned < 0) throw new Error("supabase prune events returned an invalid count");
      return { pruned };
    },
  };
}
