import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const root = process.cwd();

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

const analytics = await import(pathToFileURL(join(root, "src/lib/analytics.ts")).href);
const { createMemoryStore } = await import(pathToFileURL(join(root, "src/lib/store/memory.ts")).href);
const { createFileStore } = await import(pathToFileURL(join(root, "src/lib/store/file.ts")).href);

const DAY = 86_400_000;
const NOW = Date.parse("2026-06-30T12:00:00Z");
const OLD = "c".repeat(64);
const KEEP = "d".repeat(64);

const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function clock(t) {
  let v = t;
  return { now: () => new Date(v), set: (x) => { v = x; } };
}

function makeFile(now) {
  const dir = mkdtempSync(join(tmpdir(), "retention-test-"));
  tmpDirs.push(dir);
  return { store: createFileStore({ dir, now }), dir };
}

const DRIVERS = [
  ["memory", (now) => ({ store: createMemoryStore({ now }), dir: null })],
  ["file", makeFile],
];

const cutoff = () => new Date(NOW - 60 * DAY);
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);

async function seed(store, c) {
  c.set(NOW - 61 * DAY);
  await store.addEvent({ type: "pageview", path: "/", visitorHash: OLD });
  await store.addEvent({ type: "pageview", path: "/", visitorHash: OLD });
  await store.addEvent({ type: "waitlist_submitted", path: "/about", visitorHash: OLD });
  c.set(NOW - 59 * DAY);
  await store.addEvent({ type: "pageview", path: "/sources", visitorHash: KEEP });
  c.set(NOW - 1 * DAY);
  await store.addEvent({ type: "pageview", path: "/", visitorHash: KEEP });
  c.set(NOW);
}

test("ANALYTICS_RAW_RETENTION_DAYS is 60", () => {
  assert.equal(analytics.ANALYTICS_RAW_RETENTION_DAYS, 60);
});

for (const [name, make] of DRIVERS) {
  test(`${name}: prune removes 61-day-old events, keeps the 59-day-old one, and summary(90) = raw + rollup`, async () => {
    const c = clock(NOW);
    const { store } = make(c.now);
    assert.equal(typeof store.pruneEvents, "function", "store has pruneEvents");
    await seed(store, c);
    const before = await store.eventSummary({ days: 90 });
    assert.equal(before.total, 5);

    const res = await store.pruneEvents(cutoff());
    assert.equal(res.pruned, 3, "three 61-day-old events pruned");
    assert.equal(await store.countEvents(), 2);
    const left = (await store.listEvents({ limit: 50 })).items;
    assert.deepEqual(left.map((e) => e.path).sort(), ["/", "/sources"], "59-day-old and recent events remain");
    assert.ok(left.every((e) => e.visitorHash === KEEP), "no pruned event left in raw storage");

    const after1 = await store.eventSummary({ days: 90 });
    assert.equal(after1.total, before.total, "total unchanged");
    assert.deepEqual(after1.byDay, before.byDay, "byDay unchanged");
    assert.deepEqual(after1.byPath, before.byPath, "byPath unchanged");
    assert.equal(after1.waitlistSubmitted, 1, "rolled-up waitlist submission still counted");
    assert.equal(after1.byDay.find((d) => d.day === dayOf(NOW - 61 * DAY))?.count, 3, "old day counted from the rollup");
    assert.equal(after1.uniqueVisitors, 1, "uniqueVisitors comes from raw events only");

    const s = await analytics.summary(store, { days: 90 });
    assert.equal(s.total, 5, "summary(90) equals raw + rollup");
    assert.equal((await store.eventSummary({ days: 30 })).total, 1, "short window only sees recent raw events");

    const again = await store.pruneEvents(cutoff());
    assert.equal(again.pruned, 0, "second prune is a no-op");
    assert.deepEqual(await store.eventSummary({ days: 90 }), after1, "second prune changes nothing");
  });

  test(`${name}: a later prune adds to an existing rollup row`, async () => {
    const c = clock(NOW);
    const { store } = make(c.now);
    assert.equal(typeof store.pruneEvents, "function", "store has pruneEvents");
    await seed(store, c);
    await store.pruneEvents(cutoff());
    c.set(NOW - 61 * DAY);
    await store.addEvent({ type: "pageview", path: "/", visitorHash: OLD });
    c.set(NOW);
    const res = await store.pruneEvents(cutoff());
    assert.equal(res.pruned, 1);
    const sum = await store.eventSummary({ days: 90 });
    assert.equal(sum.byDay.find((d) => d.day === dayOf(NOW - 61 * DAY))?.count, 4, "3 + 1, added not overwritten");
    assert.equal(sum.byPath.find((p) => p.path === "/")?.count, 4, "'/' = 2 + 1 rolled up + 1 raw");
    assert.equal(sum.total, 6);
  });
}

test("file: no stored file keeps the pruned visitor hash; rollup rows are {day,type,path,count} only", async () => {
  const c = clock(NOW);
  const { store, dir } = makeFile(c.now);
  assert.equal(typeof store.pruneEvents, "function", "store has pruneEvents");
  await seed(store, c);
  await store.pruneEvents(cutoff());
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (!statSync(p).isFile()) continue;
    assert.ok(!readFileSync(p, "utf8").includes(OLD), `${f} holds no pruned visitor hash`);
  }
  const rollFile = join(dir, "rollups.jsonl");
  assert.ok(existsSync(rollFile), "rollups.jsonl written");
  const rows = readFileSync(rollFile, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  assert.ok(rows.length >= 2, "one row per day|type|path");
  for (const r of rows) {
    assert.deepEqual(Object.keys(r).sort(), ["count", "day", "path", "type"], "rollup row has no visitorHash or label");
    assert.match(r.day, /^\d{4}-\d{2}-\d{2}$/);
  }
  assert.equal(rows.reduce((n, r) => n + r.count, 0), 3);
});

test("event paths only accept public page paths", () => {
  const parse = analytics.parseEventPayload;
  for (const p of ["/", "/about", "/privacy", "/terms", "/cookies", "/sources"]) {
    const r = parse({ type: "pageview", path: p });
    assert.equal(r.ok, true, `${p} accepted`);
    assert.equal(r.data.path, p);
  }
  const q = parse({ type: "pageview", path: "/sources?x=1#y" });
  assert.equal(q.ok, true);
  assert.equal(q.data.path, "/sources");
  for (const p of ["/admin", "/admin/login", "/api/events", "/faq", "/styleguide", "/t/abc123", "/about/extra", "/nope"]) {
    const r = parse({ type: "pageview", path: p });
    assert.equal(r.ok, false, `${p} rejected`);
    assert.equal(typeof r.fieldErrors.path, "string", `${p} reports a path error`);
  }
});

test("handleEvent prunes at most once per UTC day, does not wait for it, and retries after a failure", async () => {
  const calls = [];
  let mode = "ok";
  const store = {
    addEvent: async (e) => ({ id: "1", ...e, createdAt: "2031-01-01T00:00:00.000Z" }),
    pruneEvents: (cut) => {
      calls.push(cut);
      if (mode === "fail") return Promise.reject(new Error("boom"));
      if (mode === "hang") return new Promise(() => {});
      return Promise.resolve({ pruned: 0 });
    },
  };
  const request = new Request("http://localhost/api/events", {
    method: "POST",
    headers: { cookie: "synell_consent=granted", "x-forwarded-for": "192.0.2.10", "user-agent": "Mozilla/5.0 Firefox/133.0" },
  });
  const deps = (iso) => ({
    store,
    eventsCap: 1000,
    trustProxy: true,
    salt: "k".repeat(40),
    now: new Date(iso),
    rateLimit: async () => ({ ok: true, remaining: 1, retryAfter: 0 }),
    consumeDaily: () => true,
    log: () => {},
  });
  const settle = () => new Promise((r) => setImmediate(r));
  async function send(iso) {
    let timer;
    const res = await Promise.race([
      analytics.handleEvent(request, { type: "pageview", path: "/" }, deps(iso)),
      new Promise((r) => { timer = setTimeout(() => r("timeout"), 2000); }),
    ]);
    clearTimeout(timer);
    assert.notEqual(res, "timeout", "handleEvent does not wait for the prune");
    assert.equal(res.status, 204);
    await settle();
    await settle();
  }

  await send("2031-01-10T08:00:00Z");
  assert.equal(calls.length, 1, "first event of the day prunes");
  assert.ok(calls[0] instanceof Date, "cutoff is a Date");
  assert.equal(calls[0].getTime(), Date.parse("2031-01-10T08:00:00Z") - 60 * DAY, "cutoff = now - 60 days");
  await send("2031-01-10T20:00:00Z");
  assert.equal(calls.length, 1, "no second prune on the same UTC day");
  await send("2031-01-11T00:00:01Z");
  assert.equal(calls.length, 2, "next UTC day prunes again");

  mode = "fail";
  await send("2031-01-12T08:00:00Z");
  assert.equal(calls.length, 3);
  mode = "ok";
  await send("2031-01-12T09:00:00Z");
  assert.equal(calls.length, 4, "a failed prune does not mark the day done");

  mode = "hang";
  await send("2031-01-13T08:00:00Z");
  assert.equal(calls.length, 5);
});
