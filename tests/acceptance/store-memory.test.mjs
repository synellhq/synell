import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

async function load() {
  const p = join(root, "src/lib/store/memory.ts");
  assert.ok(existsSync(p), "src/lib/store/memory.ts should exist");
  const mod = await import(pathToFileURL(p).href);
  assert.equal(typeof mod.createMemoryStore, "function", "memory.ts exports createMemoryStore");
  return mod;
}

function clock(iso) {
  let t = new Date(iso).getTime();
  return {
    now: () => new Date(t),
    set: (s) => { t = new Date(s).getTime(); },
    tick: (ms = 1000) => { t += ms; },
  };
}

test("types.ts declares the Store interface and record types", () => {
  const src = read("src/lib/store/types.ts");
  for (const name of ["Store", "WaitlistSignup", "InterviewRequest", "AnalyticsEvent"]) {
    assert.match(src, new RegExp(`export\\s+(interface|type)\\s+${name}\\b`), `types.ts exports ${name}`);
  }
  for (const m of ["addSignup", "addInterview", "addEvent", "listSignups", "listInterviews", "listEvents", "countSignups", "countInterviews", "countEvents", "eventSummary", "updateInterviewStatus"]) {
    assert.ok(src.includes(m), `Store declares ${m}`);
  }
  assert.doesNotMatch(src, /\b(ip|ipAddress|userAgent|user_agent|selections)\s*\??:/, "no ip, user agent or selections fields");
});

test("addSignup is idempotent on email (case and whitespace insensitive)", async () => {
  const { createMemoryStore } = await load();
  const c = clock("2026-03-10T12:00:00Z");
  const store = createMemoryStore({ now: c.now });
  const first = await store.addSignup({ email: "a@example.com" });
  assert.equal(first.created, true);
  assert.equal(first.signup.email, "a@example.com");
  assert.equal(typeof first.signup.id, "string");
  c.tick();
  const dup = await store.addSignup({ email: "  A@Example.COM " });
  assert.equal(dup.created, false, "duplicate returns created:false");
  assert.equal(dup.signup.id, first.signup.id, "duplicate returns the existing signup");
  assert.equal(await store.countSignups(), 1);
  const page = await store.listSignups();
  assert.equal(page.items.length, 1);
});

test("no IP, user agent or selections are stored", async () => {
  const { createMemoryStore } = await load();
  const c = clock("2026-03-10T12:00:00Z");
  const store = createMemoryStore({ now: c.now });
  const extra = { ip: "203.0.113.77", userAgent: "SentinelAgent/9.9", selections: ["sentinel-choice"] };
  await store.addSignup({ email: "b@example.com", ...extra });
  await store.addInterview({ name: "Sam", email: "s@example.com", role: "parent", ageRange: "15-17", ...extra });
  await store.addEvent({ type: "pageview", path: "/", visitorHash: "a".repeat(64), ...extra });
  const dump = JSON.stringify([
    await store.listSignups(),
    await store.listInterviews(),
    await store.listEvents(),
  ]);
  for (const s of ["203.0.113.77", "SentinelAgent", "sentinel-choice", "userAgent", "selections", '"ip"']) {
    assert.ok(!dump.includes(s), `stored data must not contain ${s}`);
  }
});

test("listSignups paginates newest-first with a cursor and ends with nextCursor null", async () => {
  const { createMemoryStore } = await load();
  const c = clock("2026-03-10T12:00:00Z");
  const store = createMemoryStore({ now: c.now });
  for (let i = 0; i < 5; i++) {
    await store.addSignup({ email: `e${i}@example.com` });
    c.tick(60_000);
  }
  const sizes = [];
  const seen = [];
  let cursor = undefined;
  for (let guard = 0; guard < 10; guard++) {
    const page = await store.listSignups({ limit: 2, cursor });
    sizes.push(page.items.length);
    seen.push(...page.items.map((s) => s.email));
    if (page.nextCursor === null) break;
    assert.equal(typeof page.nextCursor, "string", "nextCursor is a string while more items remain");
    cursor = page.nextCursor;
  }
  assert.deepEqual(sizes, [2, 2, 1]);
  assert.deepEqual(seen, ["e4@example.com", "e3@example.com", "e2@example.com", "e1@example.com", "e0@example.com"]);
  const all = await store.listSignups();
  assert.equal(all.items.length, 5, "default limit returns all 5");
  assert.equal(all.nextCursor, null);
});

test("interviews start as new and updateInterviewStatus changes status or returns null", async () => {
  const { createMemoryStore } = await load();
  const c = clock("2026-03-10T12:00:00Z");
  const store = createMemoryStore({ now: c.now });
  const iv = await store.addInterview({ name: "Sam", email: "s@example.com", role: "parent", ageRange: "15-17" });
  assert.equal(typeof iv.id, "string");
  assert.equal(iv.status, "new");
  const upd = await store.updateInterviewStatus(iv.id, "scheduled");
  assert.ok(upd, "returns the updated interview");
  assert.equal(upd.status, "scheduled");
  const page = await store.listInterviews();
  assert.equal(page.items[0].status, "scheduled");
  assert.equal(await store.updateInterviewStatus("no-such-id", "done"), null);
  assert.equal(await store.countInterviews(), 1);
});

test("eventSummary counts events by UTC day and by path within the window", async () => {
  const { createMemoryStore } = await load();
  const c = clock("2026-03-01T09:00:00Z");
  const store = createMemoryStore({ now: c.now });
  await store.addEvent({ type: "pageview", path: "/old", visitorHash: "a".repeat(64) });
  c.set("2026-03-09T08:00:00Z");
  await store.addEvent({ type: "pageview", path: "/faq", visitorHash: "a".repeat(64) });
  c.set("2026-03-10T07:00:00Z");
  await store.addEvent({ type: "pageview", path: "/", visitorHash: "a".repeat(64) });
  c.set("2026-03-10T11:00:00Z");
  await store.addEvent({ type: "pageview", path: "/", visitorHash: "a".repeat(64) });
  c.set("2026-03-10T12:00:00Z");

  const sum = await store.eventSummary({ days: 7 });
  assert.equal(sum.total, 3, "event from 2026-03-01 is outside a 7-day window");
  assert.equal(sum.byDay.length, 7, "byDay has one entry per day, zeros included");
  assert.equal(sum.byDay[0].day, "2026-03-04");
  assert.equal(sum.byDay[6].day, "2026-03-10");
  const byDay = Object.fromEntries(sum.byDay.map((d) => [d.day, d.count]));
  assert.equal(byDay["2026-03-10"], 2);
  assert.equal(byDay["2026-03-09"], 1);
  assert.equal(byDay["2026-03-05"], 0);
  assert.deepEqual(sum.byPath, [{ path: "/", count: 2 }, { path: "/faq", count: 1 }]);
  assert.equal(await store.countEvents(), 4, "countEvents is all-time");
});
