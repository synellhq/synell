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

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const DAY_MS = 86_400_000;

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
  const events: AnalyticsEvent[] = [];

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
      const rec: AnalyticsEvent = {
        id: crypto.randomUUID(),
        name: input.name,
        path: input.path,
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
      let total = 0;
      for (const e of events) {
        const at = index.get(e.createdAt.slice(0, 10));
        if (at === undefined) continue;
        byDay[at].count++;
        total++;
        paths.set(e.path, (paths.get(e.path) ?? 0) + 1);
      }
      const byPath = [...paths.entries()]
        .map(([path, count]) => ({ path, count }))
        .sort((a, b) => b.count - a.count || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      return { days: n, total, byDay, byPath };
    },
    async updateInterviewStatus(id: string, status: InterviewStatus) {
      const rec = interviews.find((i) => i.id === id);
      if (!rec) return null;
      rec.status = status;
      return { ...rec };
    },
  };
}
