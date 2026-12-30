import type {
  AnalyticsEvent,
  EventRollup,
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

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const DAY_MS = 86_400_000;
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

function paginate<T extends { createdAt: string }>(items: T[], opts?: ListOptions): Page<T> {
  const raw = opts?.limit;
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number.isFinite(raw) ? (raw as number) : DEFAULT_LIMIT)));
  // items are in insertion order; newest first = by createdAt desc, later insertion first
  const sorted = items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      if (a.item.createdAt !== b.item.createdAt) return a.item.createdAt < b.item.createdAt ? 1 : -1;
      return b.idx - a.idx;
    })
    .map((x) => x.item);
  const parsed = opts?.cursor ? Number.parseInt(opts.cursor, 10) : 0;
  const start = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  const slice = sorted.slice(start, start + limit);
  const end = start + slice.length;
  return {
    items: slice.map((i) => ({ ...i })),
    nextCursor: end < sorted.length ? String(end) : null,
  };
}

export function createMemoryStore(opts?: { now?: () => Date }): Store {
  const now = opts?.now ?? (() => new Date());
  const signups: WaitlistSignup[] = [];
  const interviews: InterviewRequest[] = [];
  let events: AnalyticsEvent[] = [];
  // Hash-free daily totals of pruned events, keyed `${day}|${type}|${path}`.
  const rollups = new Map<string, EventRollup>();

  return {
    async addSignup(input: NewSignup) {
      const email = String(input.email).trim().toLowerCase();
      const existing = signups.find((s) => s.email === email);
      if (existing) return { created: false, signup: { ...existing } };
      const signup: WaitlistSignup = {
        id: crypto.randomUUID(),
        email,
        createdAt: now().toISOString(),
      };
      signups.push(signup);
      return { created: true, signup: { ...signup } };
    },
    async addInterview(input: NewInterview) {
      const rec: InterviewRequest = {
        id: crypto.randomUUID(),
        name: input.name,
        email: input.email,
        role: input.role,
        ageRange: input.ageRange,
        status: "new",
        createdAt: now().toISOString(),
      };
      interviews.push(rec);
      return { ...rec };
    },
    async addEvent(input: NewEvent) {
      const label = checkEvent(input);
      const rec: AnalyticsEvent = {
        id: crypto.randomUUID(),
        type: input.type,
        path: input.path,
        ...(label ? { label } : {}),
        visitorHash: input.visitorHash,
        createdAt: now().toISOString(),
      };
      events.push(rec);
      return { ...rec };
    },
    async listSignups(o?: ListOptions) {
      return paginate(signups, o);
    },
    async listInterviews(o?: ListOptions) {
      return paginate(interviews, o);
    },
    async listEvents(o?: ListOptions) {
      return paginate(events, o);
    },
    async countSignups() {
      return signups.length;
    },
    async countInterviews() {
      return interviews.length;
    },
    async countEvents() {
      return events.length;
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
      const paths = new Map<string, number>();
      const ctas = new Map<string, number>();
      const visitors = new Set<string>();
      let total = 0;
      let waitlistSubmitted = 0;
      let interactiveCompleted = 0;
      for (const e of events) {
        const at = index.get(e.createdAt.slice(0, 10));
        if (at === undefined) continue;
        byDay[at].count++;
        total++;
        paths.set(e.path, (paths.get(e.path) ?? 0) + 1);
        if (e.type === "cta_click") {
          const label = e.label || "(none)";
          ctas.set(label, (ctas.get(label) ?? 0) + 1);
        } else if (e.type === "waitlist_submitted") waitlistSubmitted++;
        else if (e.type === "interactive_completed") interactiveCompleted++;
        if (e.visitorHash) visitors.add(e.visitorHash);
      }
      // Rollups add to every count except uniqueVisitors, which stays raw-only.
      for (const r of rollups.values()) {
        const at = index.get(r.day);
        if (at === undefined) continue;
        byDay[at].count += r.count;
        total += r.count;
        paths.set(r.path, (paths.get(r.path) ?? 0) + r.count);
        if (r.type === "cta_click") ctas.set("(none)", (ctas.get("(none)") ?? 0) + r.count);
        else if (r.type === "waitlist_submitted") waitlistSubmitted += r.count;
        else if (r.type === "interactive_completed") interactiveCompleted += r.count;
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
      const rec = interviews.find((i) => i.id === id);
      if (!rec) return null;
      rec.status = status;
      return { ...rec };
    },
    async pruneEvents(cutoff: Date) {
      const cut = cutoff.getTime();
      const kept: AnalyticsEvent[] = [];
      let pruned = 0;
      for (const e of events) {
        if (!(Date.parse(e.createdAt) < cut)) {
          kept.push(e);
          continue;
        }
        pruned++;
        const day = new Date(Date.parse(e.createdAt)).toISOString().slice(0, 10);
        const key = `${day}|${e.type}|${e.path}`;
        const row = rollups.get(key);
        if (row) row.count++;
        else rollups.set(key, { day, type: e.type, path: e.path, count: 1 });
      }
      events = kept;
      return { pruned };
    },
  };
}
