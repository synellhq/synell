import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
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

export function createFileStore(opts?: { dir?: string; now?: () => Date }): Store {
  const dir = opts?.dir ?? join(process.cwd(), ".data");
  const now = opts?.now ?? (() => new Date());
  const pathOf = (name: string) => join(dir, `${name}.jsonl`);

  async function readAll<T>(name: string): Promise<T[]> {
    let text: string;
    try {
      text = await readFile(pathOf(name), "utf8");
    } catch {
      return [];
    }
    const out: T[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const v = JSON.parse(line);
        if (v && typeof v === "object") out.push(v as T);
      } catch {
        // skip torn or corrupt line
      }
    }
    return out;
  }

  async function append(name: string, rec: unknown): Promise<void> {
    await mkdir(dir, { recursive: true });
    await appendFile(pathOf(name), JSON.stringify(rec) + "\n");
  }

  let tail: Promise<unknown> = Promise.resolve();
  function enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  }

  return {
    addSignup(input: NewSignup) {
      return enqueue(async () => {
        const email = String(input.email).trim().toLowerCase();
        const existing = (await readAll<WaitlistSignup>("signups")).find((s) => s.email === email);
        if (existing) return { created: false, signup: { ...existing } };
        const signup: WaitlistSignup = { id: randomUUID(), email, createdAt: now().toISOString() };
        await append("signups", signup);
        return { created: true, signup: { ...signup } };
      });
    },
    addInterview(input: NewInterview) {
      return enqueue(async () => {
        const rec: InterviewRequest = {
          id: randomUUID(),
          name: input.name,
          email: input.email,
          role: input.role,
          ageRange: input.ageRange,
          status: "new",
          createdAt: now().toISOString(),
        };
        await append("interviews", rec);
        return { ...rec };
      });
    },
    addEvent(input: NewEvent) {
      return enqueue(async () => {
        const rec: AnalyticsEvent = {
          id: randomUUID(),
          name: input.name,
          path: input.path,
          createdAt: now().toISOString(),
        };
        await append("events", rec);
        return { ...rec };
      });
    },
    async listSignups(o?: ListOptions) {
      return paginate(await readAll<WaitlistSignup>("signups"), o);
    },
    async listInterviews(o?: ListOptions) {
      return paginate(await readAll<InterviewRequest>("interviews"), o);
    },
    async listEvents(o?: ListOptions) {
      return paginate(await readAll<AnalyticsEvent>("events"), o);
    },
    async countSignups() {
      return (await readAll("signups")).length;
    },
    async countInterviews() {
      return (await readAll("interviews")).length;
    },
    async countEvents() {
      return (await readAll("events")).length;
    },
    async eventSummary({ days }: { days: number }): Promise<EventSummary> {
      const events = await readAll<AnalyticsEvent>("events");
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
        const at = index.get(String(e.createdAt).slice(0, 10));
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
    updateInterviewStatus(id: string, status: InterviewStatus) {
      return enqueue(async () => {
        const all = await readAll<InterviewRequest>("interviews");
        const rec = all.find((i) => i.id === id);
        if (!rec) return null;
        rec.status = status;
        const target = pathOf("interviews");
        const tmp = `${target}.${randomUUID()}.tmp`;
        await writeFile(tmp, all.map((r) => JSON.stringify(r) + "\n").join(""));
        await rename(tmp, target);
        return { ...rec };
      });
    },
  };
}
