import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const root = process.cwd();

for (const k of [
  "STORAGE_DRIVER", "ADMIN_PASSWORD_HASH", "ADMIN_SESSION_SECRET", "RESEND_API_KEY", "EMAIL_FROM",
  "SITE_URL", "TRUST_PROXY", "EMAIL_DAILY_CAP", "SIGNUP_DAILY_CAP", "EVENTS_DAILY_CAP",
]) delete process.env[k];
process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-service-role-key-0123456789";

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      for (const s of [specifier + ".ts", specifier + "/index.ts"]) {
        try { return nextResolve(s, context); } catch {}
      }
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));

const MIGRATION = "supabase/migrations/20261210000000_analytics_events_v2.sql";
const H1 = "a".repeat(64);
const H2 = "b".repeat(64);
const H3 = "0123456789abcdef".repeat(4);
const NAMES = ["pageview", "cta_click", "waitlist_submitted", "interview_submitted", "interactive_completed", "sources_opened"];

const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

async function factory(rel, name) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  const m = await import(pathToFileURL(p).href);
  assert.equal(typeof m[name], "function", `${rel} exports ${name}`);
  return m[name];
}

function clock(iso) {
  let t = new Date(iso).getTime();
  return { now: () => new Date(t), set: (s) => { t = new Date(s).getTime(); } };
}

function makeFake() {
  const tables = { analytics_events: [] };
  class Q {
    constructor(t) {
      this.t = t; this.op = "select"; this.payload = null; this.filters = []; this.orders = [];
      this.from_ = null; this.to_ = null; this.lim = null; this.mode = null; this.count = null; this.head = false;
    }
    select(_cols, o = {}) { if (this.op === "select") { this.count = o?.count ?? null; this.head = !!o?.head; } return this; }
    insert(r) { this.op = "insert"; this.payload = Array.isArray(r) ? r : [r]; return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
    gte(c, v) { this.filters.push((r) => String(r[c]) >= String(v)); return this; }
    order(c, o = {}) { this.orders.push({ c, asc: o?.ascending !== false }); return this; }
    range(a, b) { this.from_ = a; this.to_ = b; return this; }
    limit(n) { this.lim = n; return this; }
    single() { this.mode = "single"; return this; }
    maybeSingle() { this.mode = "maybe"; return this; }
    then(res, rej) { return Promise.resolve().then(() => this.run()).then(res, rej); }
    run() {
      const rows = tables[this.t] ?? (tables[this.t] = []);
      if (this.op === "insert") {
        const out = this.payload.map((p) => {
          const r = { ...p };
          if (r.label === undefined) r.label = null;
          if (r.visitor_hash === undefined) r.visitor_hash = null;
          return r;
        });
        rows.push(...out);
        const data = this.mode === "single" ? { ...out[0] } : out.map((r) => ({ ...r }));
        return { data, error: null, count: null };
      }
      let list = rows.filter((r) => this.filters.every((f) => f(r))).map((r) => ({ ...r }));
      if (this.orders.length) {
        list.sort((a, b) => {
          for (const o of this.orders) {
            const x = String(a[o.c]); const y = String(b[o.c]);
            if (x !== y) return (x < y ? -1 : 1) * (o.asc ? 1 : -1);
          }
          return 0;
        });
      }
      const total = list.length;
      if (this.head) return { data: null, error: null, count: total };
      if (this.from_ !== null) list = list.slice(this.from_, this.to_ + 1);
      if (this.lim !== null) list = list.slice(0, this.lim);
      const data = this.mode === "single" ? list[0] ?? null : this.mode === "maybe" ? list[0] ?? null : list;
      return { data, error: null, count: this.count ? total : null };
    }
  }
  return { tables, client: { from: (t) => new Q(t) } };
}

const KINDS = {
  memory: async (now) => ({ store: (await factory("src/lib/store/memory.ts", "createMemoryStore"))({ now }), fake: null }),
  file: async (now) => {
    const dir = mkdtempSync(join(tmpdir(), "analytics-store-"));
    tmpDirs.push(dir);
    return { store: (await factory("src/lib/store/file.ts", "createFileStore"))({ dir, now }), fake: null };
  },
  supabase: async (now) => {
    const fake = makeFake();
    return { store: (await factory("src/lib/store/supabase.ts", "createSupabaseStore"))({ client: fake.client, now }), fake };
  },
};

async function seed(store, c) {
  c.set("2026-03-01T09:00:00Z");
  await store.addEvent({ type: "pageview", path: "/", visitorHash: H3 });
  c.set("2026-03-09T08:00:00Z");
  await store.addEvent({ type: "pageview", path: "/", visitorHash: H1 });
  await store.addEvent({ type: "cta_click", path: "/", label: "hero", visitorHash: H1 });
  await store.addEvent({ type: "cta_click", path: "/", label: "hero", visitorHash: H2 });
  c.set("2026-03-10T07:00:00Z");
  await store.addEvent({ type: "cta_click", path: "/", label: "nav", visitorHash: H2 });
  await store.addEvent({ type: "cta_click", path: "/sources", visitorHash: H2 });
  await store.addEvent({ type: "cta_click", path: "/", label: "", visitorHash: H1 });
  await store.addEvent({ type: "waitlist_submitted", path: "/", visitorHash: H1 });
  await store.addEvent({ type: "interactive_completed", path: "/", visitorHash: H2 });
  await store.addEvent({ type: "interactive_completed", path: "/", visitorHash: H1 });
  await store.addEvent({ type: "interview_submitted", path: "/", visitorHash: H2 });
  await store.addEvent({ type: "sources_opened", path: "/", visitorHash: H1 });
  c.set("2026-03-10T12:00:00Z");
}

const summaries = {};

for (const [kind, make] of Object.entries(KINDS)) {
  test(`${kind}: addEvent stores type, path, label and visitorHash`, async () => {
    const c = clock("2026-03-10T12:00:00Z");
    const { store } = await make(c.now);
    const ev = await store.addEvent({ type: "cta_click", path: "/", label: "hero", visitorHash: H1 });
    assert.equal(ev.type, "cta_click");
    assert.equal(ev.path, "/");
    assert.equal(ev.label, "hero");
    assert.equal(ev.visitorHash, H1);
    assert.ok(!("name" in ev), "event exposes type, not name");
    const plain = await store.addEvent({ type: "pageview", path: "/sources", visitorHash: H2 });
    assert.equal(plain.label ?? undefined, undefined, "no label when none given");
    const listed = (await store.listEvents()).items;
    assert.equal(listed.length, 2);
    assert.ok(listed.some((e) => e.type === "cta_click" && e.label === "hero" && e.visitorHash === H1));
  });

  test(`${kind}: empty store summary has zeros and empty ctaClicks`, async () => {
    const c = clock("2026-03-10T12:00:00Z");
    const { store } = await make(c.now);
    const sum = await store.eventSummary({ days: 3 });
    assert.equal(sum.total, 0);
    assert.equal(sum.byDay.length, 3);
    assert.deepEqual(sum.byPath, []);
    assert.deepEqual(sum.ctaClicks, []);
    assert.equal(sum.uniqueVisitors, 0);
    assert.equal(sum.waitlistSubmitted, 0);
    assert.equal(sum.interactiveCompleted, 0);
  });

  test(`${kind}: eventSummary adds ctaClicks by label, uniqueVisitors and outcome counts`, async () => {
    const c = clock("2026-03-10T12:00:00Z");
    const { store } = await make(c.now);
    await seed(store, c);
    const sum = await store.eventSummary({ days: 7 });
    summaries[kind] = sum;
    assert.equal(sum.days, 7);
    assert.equal(sum.total, 11, "window excludes the 2026-03-01 event");
    assert.equal(sum.byDay.length, 7);
    assert.equal(sum.byDay[5].count, 3);
    assert.equal(sum.byDay[6].count, 8);
    assert.deepEqual(sum.byPath, [{ path: "/", count: 10 }, { path: "/sources", count: 1 }]);
    assert.deepEqual(sum.ctaClicks, [
      { label: "(none)", count: 2 },
      { label: "hero", count: 2 },
      { label: "nav", count: 1 },
    ]);
    assert.equal(sum.uniqueVisitors, 2, "distinct hashes in the window");
    assert.equal(sum.waitlistSubmitted, 1);
    assert.equal(sum.interactiveCompleted, 2);
  });

  test(`${kind}: addEvent rejects bad names, long labels and bad hashes`, async () => {
    const c = clock("2026-03-10T12:00:00Z");
    const { store, fake } = await make(c.now);
    const bad = [
      { type: "page_view", path: "/", visitorHash: H1 },
      { type: "bogus", path: "/", visitorHash: H1 },
      { name: "pageview", path: "/", visitorHash: H1 },
      { type: "cta_click", path: "/", label: "x".repeat(65), visitorHash: H1 },
      { type: "pageview", path: "/", visitorHash: "A".repeat(64) },
      { type: "pageview", path: "/", visitorHash: "a".repeat(63) },
      { type: "pageview", path: "/", visitorHash: "a".repeat(65) },
      { type: "pageview", path: "/", visitorHash: "g".repeat(64) },
      { type: "pageview", path: "/" },
    ];
    for (const input of bad) {
      await assert.rejects(Promise.resolve().then(() => store.addEvent(input)), `rejects ${JSON.stringify(input).slice(0, 80)}`);
    }
    const ok = await store.addEvent({ type: "cta_click", path: "/", label: "y".repeat(64), visitorHash: H3 });
    assert.equal(ok.label, "y".repeat(64), "64-char label accepted");
    assert.equal(await store.countEvents(), 1, "only the valid event was stored");
    if (fake) assert.equal(fake.tables.analytics_events.length, 1, "nothing invalid reached the database");
  });
}

test("memory, file and supabase return identical summaries", () => {
  assert.ok(summaries.memory && summaries.file && summaries.supabase, "all three summaries computed");
  assert.deepEqual(summaries.file, summaries.memory);
  assert.deepEqual(summaries.supabase, summaries.memory);
});

test("supabase maps type->name and visitorHash->visitor_hash and tolerates legacy NULL rows", async () => {
  const c = clock("2026-03-10T12:00:00Z");
  const { store, fake } = await KINDS.supabase(c.now);
  await store.addEvent({ type: "cta_click", path: "/", label: "hero", visitorHash: H1 });
  const row = fake.tables.analytics_events[0];
  assert.equal(row.name, "cta_click");
  assert.equal(row.label, "hero");
  assert.equal(row.visitor_hash, H1);
  assert.ok(!("type" in row) && !("visitorHash" in row), "row uses snake_case db columns");
  fake.tables.analytics_events.push({ id: "legacy", name: "pageview", path: "/", created_at: "2026-03-10T08:00:00.000Z", label: null, visitor_hash: null });
  const sum = await store.eventSummary({ days: 1 });
  assert.equal(sum.total, 2);
  assert.equal(sum.uniqueVisitors, 1, "NULL hash is not a visitor");
  assert.deepEqual(sum.ctaClicks, [{ label: "hero", count: 1 }]);
  const legacy = (await store.listEvents()).items.find((e) => e.id === "legacy");
  assert.ok(legacy, "legacy row listed");
  assert.equal(legacy.type, "pageview");
  assert.equal(legacy.visitorHash, null);
  assert.equal(legacy.label ?? undefined, undefined);
});

function sql() {
  const p = join(root, MIGRATION);
  assert.ok(existsSync(p), `${MIGRATION} should exist`);
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ");
}

test("migration: drop old check, rename page_view, add six-name check, in that order", () => {
  const s = sql();
  const drop = s.search(/drop\s+constraint/);
  const upd = s.search(/update\s+(?:public\.)?"?analytics_events"?\s+set\s+name\s*=\s*'pageview'\s+where\s+name\s*=\s*'page_view'/);
  const add = s.search(/add\s+constraint\s+\S+\s+check\s*\(\s*name\s+in\s*\(/);
  assert.ok(drop >= 0, "drops the old name check");
  assert.ok(upd > drop, "updates page_view to pageview after dropping the old check");
  assert.ok(add > upd, "adds the new check after the update");
  const list = s.slice(add).match(/name\s+in\s*\(([^)]*)\)/)[1];
  const vals = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(vals, [...NAMES].sort(), "exactly the six event names");
});

test("migration: nullable label (max 64) and visitor_hash (64 lowercase hex), RLS untouched", () => {
  const s = sql();
  assert.match(s, /add\s+column\s+(?:if\s+not\s+exists\s+)?label\s+text\b/, "adds label text");
  assert.match(s, /char_length\s*\(\s*label\s*\)\s*(?:<=\s*64|between\s+\d+\s+and\s+64)\b/, "label max 64");
  assert.match(s, /add\s+column\s+(?:if\s+not\s+exists\s+)?visitor_hash\s+text\b/, "adds visitor_hash text");
  assert.match(s, /visitor_hash\s*~\s*'\^\[0-9a-f\]\{64\}\$'/, "visitor_hash anchored 64 lowercase hex");
  assert.doesNotMatch(s, /label\s+text\s+not\s+null/, "label nullable");
  assert.doesNotMatch(s, /visitor_hash\s+text\s+not\s+null/, "visitor_hash nullable");
  assert.doesNotMatch(s, /create\s+policy/, "no policies");
  assert.doesNotMatch(s, /disable\s+row\s+level\s+security|no\s+force\s+row\s+level\s+security/, "RLS stays on");
  assert.doesNotMatch(s, /grant\s[^;]*\bto\s[^;]*\b(anon|authenticated|public)\b/, "no grants to anon/authenticated/public");
  assert.doesNotMatch(s, /create\s+(?:or\s+replace\s+)?function|create\s+(?:unique\s+)?index|drop\s+table/, "no functions, indexes or table drops");
});

test("migration unit test and DATABASE.md cover the new migration", () => {
  const unit = readFileSync(join(root, "tests/unit/migration.test.mjs"), "utf8");
  assert.match(unit, /20261210000000_analytics_events_v2\.sql/, "unit migration test reads the v2 migration");
  const doc = readFileSync(join(root, "docs/DATABASE.md"), "utf8");
  assert.match(doc, /20261210000000_analytics_events_v2\.sql/, "DATABASE.md names the v2 migration");
  assert.match(doc, /visitor_hash/);
  assert.match(doc, /\blabel\b/);
  assert.match(doc, /pageview/);
});
