import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash, createHmac } from "node:crypto";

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

async function load(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}

const sha = (s) => createHash("sha256").update(s).digest("hex");
const HEX64 = /^[0-9a-f]{64}$/;
const IP = "203.0.113.7";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CHROME_OLD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.109 Safari/537.36";
const EDGE = CHROME + " Edg/131.0.0.0";
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
const SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15";
const SECRET = "s".repeat(40);
const NOW = new Date("2026-03-10T12:00:00Z");

function req(headers = {}) {
  return new Request("http://localhost/api/events", { method: "POST", headers });
}
const GRANTED = { cookie: "synell_consent=granted", "x-forwarded-for": IP, "user-agent": CHROME };

function fakeStore() {
  const added = [];
  return {
    added,
    addEvent: async (e) => { added.push(e); return { id: String(added.length), ...e, createdAt: NOW.toISOString() }; },
  };
}

function fakes({ rlOk = true, capOk = true } = {}) {
  const calls = { rate: [], cap: [] };
  return {
    calls,
    rateLimit: async (key, opts) => { calls.rate.push({ key, opts }); return rlOk ? { ok: true, remaining: 10, retryAfter: 0 } : { ok: false, remaining: 0, retryAfter: 30 }; },
    consumeDaily: (kind, cap, now) => { calls.cap.push({ kind, cap, now }); return capOk; },
  };
}

function deps(store, f, extra = {}) {
  return { store, eventsCap: 100, trustProxy: true, salt: SECRET, now: NOW, rateLimit: f.rateLimit, consumeDaily: f.consumeDaily, ...extra };
}

test("exports EVENT_TYPES (the six store event names) and CTA_LABELS", async () => {
  const m = await load("src/lib/analytics.ts");
  assert.deepEqual([...m.EVENT_TYPES].sort(), ["cta_click", "interactive_completed", "interview_submitted", "pageview", "sources_opened", "waitlist_submitted"]);
  assert.ok(Array.isArray(m.CTA_LABELS) || Object.isFrozen(m.CTA_LABELS), "CTA_LABELS is a list");
  assert.ok(m.CTA_LABELS.includes("hero") && m.CTA_LABELS.includes("nav"));
  const src = readFileSync(join(root, "src/lib/analytics.ts"), "utf8");
  assert.doesNotMatch(src, /from\s+["'](react|@\/src\/lib\/env|\.\/env)["']/, "no React and no env import");
});

test("parseEventPayload accepts valid payloads and strips query and hash from the path", async () => {
  const { parseEventPayload } = await load("src/lib/analytics.ts");
  const a = parseEventPayload({ type: "pageview", path: "/sources?utm_source=x&email=a@b.c#top" });
  assert.equal(a.ok, true);
  assert.equal(a.data.type, "pageview");
  assert.equal(a.data.path, "/sources");
  assert.equal(a.data.label, undefined);
  const b = parseEventPayload({ type: "cta_click", path: "/", label: "hero" });
  assert.equal(b.ok, true);
  assert.deepEqual({ type: b.data.type, path: b.data.path, label: b.data.label }, { type: "cta_click", path: "/", label: "hero" });
  assert.equal(parseEventPayload({ type: "cta_click", path: "/about" }).ok, true, "label optional on cta_click");
});

test("parseEventPayload rejects extra keys, non-objects, bad types, bad labels and unsafe paths", async () => {
  const { parseEventPayload } = await load("src/lib/analytics.ts");
  const bad = [
    null, undefined, "pageview", 42, [], [{ type: "pageview", path: "/" }],
    { type: "pageview", path: "/", extra: 1 },
    { type: "pageview", path: "/", referrer: "https://x.test" },
    { type: "pageview" },
    { path: "/" },
    { type: "page_view", path: "/" },
    { type: "pageview", path: 5 },
    { type: "pageview", path: "" },
    { type: "pageview", path: "sources" },
    { type: "pageview", path: "//evil.example/x" },
    { type: "pageview", path: "/\\evil.example" },
    { type: "pageview", path: "http://evil.example/" },
    { type: "pageview", path: "https://localhost/" },
    { type: "pageview", path: "/" + "a".repeat(600) },
    { type: "cta_click", path: "/", label: "bogus" },
    { type: "cta_click", path: "/", label: 3 },
    { type: "pageview", path: "/", label: "hero" },
  ];
  for (const input of bad) {
    const r = parseEventPayload(input);
    assert.equal(r.ok, false, `rejects ${JSON.stringify(input)?.slice(0, 80)}`);
  }
});

test("uaFamily is a coarse family, never the full UA", async () => {
  const { uaFamily } = await load("src/lib/analytics.ts");
  assert.equal(uaFamily(CHROME), "chrome");
  assert.equal(uaFamily(CHROME_OLD), "chrome");
  assert.equal(uaFamily(EDGE), "edge");
  assert.equal(uaFamily(FIREFOX), "firefox");
  assert.equal(uaFamily(SAFARI), "safari");
  assert.equal(uaFamily(""), "other");
  assert.equal(uaFamily(null), "other");
  assert.equal(uaFamily("curl/8.4.0"), "other");
});

test("dailySalt is HMAC-SHA256(secret, UTC date) and visitorHash follows the formula", async () => {
  const { dailySalt, visitorHash } = await load("src/lib/analytics.ts");
  const ds = createHmac("sha256", SECRET).update("2026-03-10").digest("hex");
  assert.equal(dailySalt(SECRET, new Date("2026-03-10T23:59:59Z")), ds);
  assert.equal(dailySalt(SECRET, new Date("2026-03-10T00:00:00Z")), ds, "same UTC day, same salt");
  const h = visitorHash({ ip: IP, ua: CHROME, secret: SECRET, now: NOW });
  assert.match(h, HEX64);
  assert.equal(h, sha(ds + sha(IP) + "chrome"));
  assert.equal(visitorHash({ ip: IP, ua: CHROME_OLD, secret: SECRET, now: NOW }), h, "browser version does not change the hash");
  assert.notEqual(visitorHash({ ip: IP, ua: FIREFOX, secret: SECRET, now: NOW }), h, "family changes the hash");
  assert.notEqual(visitorHash({ ip: "198.51.100.9", ua: CHROME, secret: SECRET, now: NOW }), h, "ip changes the hash");
});

test("visitorHash changes across UTC days and with the secret", async () => {
  const { visitorHash } = await load("src/lib/analytics.ts");
  const d1 = visitorHash({ ip: IP, ua: CHROME, secret: SECRET, now: new Date("2026-03-10T23:59:00Z") });
  const d1b = visitorHash({ ip: IP, ua: CHROME, secret: SECRET, now: new Date("2026-03-10T01:00:00Z") });
  const d2 = visitorHash({ ip: IP, ua: CHROME, secret: SECRET, now: new Date("2026-03-11T00:01:00Z") });
  assert.equal(d1, d1b);
  assert.notEqual(d1, d2);
  assert.notEqual(visitorHash({ ip: IP, ua: CHROME, secret: "t".repeat(40), now: NOW }), visitorHash({ ip: IP, ua: CHROME, secret: SECRET, now: NOW }));
});

test("visitorHash with a missing or unknown ip still works and does not collapse visitors", async () => {
  const { visitorHash } = await load("src/lib/analytics.ts");
  for (const ip of [undefined, null, "", "unknown"]) {
    const a = visitorHash({ ip, ua: CHROME, secret: SECRET, now: NOW });
    const b = visitorHash({ ip, ua: CHROME, secret: SECRET, now: NOW });
    assert.match(a, HEX64);
    assert.match(b, HEX64);
    assert.notEqual(a, b, `ip=${JSON.stringify(ip)} does not merge visitors into one hash`);
  }
});

test("handleEvent drops with 204 and no side effects unless consent is granted", async () => {
  const { handleEvent } = await load("src/lib/analytics.ts");
  const cases = [
    { "x-forwarded-for": IP, "user-agent": CHROME },
    { ...GRANTED, cookie: "synell_consent=denied" },
    { ...GRANTED, cookie: "synell_consent=maybe" },
    { ...GRANTED, "sec-gpc": "1" },
  ];
  for (const headers of cases) {
    const store = fakeStore();
    const f = fakes();
    const res = await handleEvent(req(headers), { type: "pageview", path: "/" }, deps(store, f));
    assert.equal(res.status, 204, JSON.stringify(headers));
    assert.equal(store.added.length, 0, "nothing stored");
    assert.equal(f.calls.rate.length, 0, "consent checked before the rate limit");
    assert.equal(f.calls.cap.length, 0, "consent checked before the cap");
  }
});

test("handleEvent stores a valid event with consent and returns 204", async () => {
  const { handleEvent } = await load("src/lib/analytics.ts");
  const store = fakeStore();
  const f = fakes();
  const res = await handleEvent(req(GRANTED), { type: "cta_click", path: "/?ref=x#a", label: "hero" }, deps(store, f));
  assert.equal(res.status, 204);
  assert.equal(store.added.length, 1);
  const e = store.added[0];
  assert.equal(e.type, "cta_click");
  assert.equal(e.path, "/");
  assert.equal(e.label, "hero");
  assert.match(e.visitorHash, HEX64);
  assert.equal(f.calls.rate.length, 1);
  assert.match(f.calls.rate[0].key, /^events:/);
  assert.ok(!f.calls.rate[0].key.includes(IP), "rate limit key has no raw ip");
  assert.deepEqual({ kind: f.calls.cap[0].kind, cap: f.calls.cap[0].cap }, { kind: "event", cap: 100 });
});

test("handleEvent: rate limit gives 429 before the cap; cap drops with 204", async () => {
  const { handleEvent } = await load("src/lib/analytics.ts");
  let store = fakeStore();
  let f = fakes({ rlOk: false });
  let res = await handleEvent(req(GRANTED), { type: "pageview", path: "/" }, deps(store, f));
  assert.equal(res.status, 429);
  assert.equal(f.calls.cap.length, 0, "cap not consumed when rate limited");
  assert.equal(store.added.length, 0);

  store = fakeStore();
  f = fakes({ capOk: false });
  res = await handleEvent(req(GRANTED), { type: "pageview", path: "/" }, deps(store, f));
  assert.equal(res.status, 204, "over cap is dropped, not an error");
  assert.equal(store.added.length, 0);

  store = fakeStore();
  f = fakes({ capOk: false });
  res = await handleEvent(req(GRANTED), { type: "pageview", path: "/", extra: 1 }, deps(store, f));
  assert.equal(res.status, 204, "cap is checked before validation");
});

test("handleEvent returns 400 for extra keys and bad payloads, storing nothing", async () => {
  const { handleEvent } = await load("src/lib/analytics.ts");
  for (const body of [{ type: "pageview", path: "/", extra: 1 }, null, [], "x", { type: "pageview", path: "//evil.example" }]) {
    const store = fakeStore();
    const res = await handleEvent(req(GRANTED), body, deps(store, fakes()));
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(store.added.length, 0);
  }
});

test("handleEvent works with the real caps and rate limit when none are injected", async () => {
  const { handleEvent } = await load("src/lib/analytics.ts");
  const store = fakeStore();
  const base = { store, trustProxy: true, salt: SECRET, now: NOW };
  let res = await handleEvent(req(GRANTED), { type: "pageview", path: "/" }, { ...base, eventsCap: 0 });
  assert.equal(res.status, 204);
  assert.equal(store.added.length, 0, "cap 0 drops the event");
  res = await handleEvent(req(GRANTED), { type: "pageview", path: "/" }, { ...base, eventsCap: 1000 });
  assert.equal(res.status, 204);
  assert.equal(store.added.length, 1);
});

test("no raw ip, ua, query or referrer reaches the store or the logs", async () => {
  const { handleEvent } = await load("src/lib/analytics.ts");
  const store = fakeStore();
  const logged = [];
  const orig = {};
  for (const k of ["log", "info", "warn", "error", "debug"]) {
    orig[k] = console[k];
    console[k] = (...a) => { logged.push(a.map(String).join(" ")); };
  }
  try {
    const headers = { ...GRANTED, referer: "https://ref.example/secret-page" };
    await handleEvent(req(headers), { type: "pageview", path: "/about?email=kid@example.com#x" }, deps(store, fakes()));
    await handleEvent(req(headers), { type: "pageview", path: "/", extra: "x" }, deps(store, fakes()));
  } finally {
    for (const k of Object.keys(orig)) console[k] = orig[k];
  }
  const blob = JSON.stringify(store.added) + "\n" + logged.join("\n");
  for (const s of [IP, "Mozilla", "Chrome/131", "email=", "kid@example.com", "ref.example", "#x"]) {
    assert.ok(!blob.includes(s), `${s} must not be stored or logged`);
  }
  assert.equal(store.added[0].path, "/about");
});

test("two visitors without an ip are not merged into one hash", async () => {
  const { handleEvent } = await load("src/lib/analytics.ts");
  const store = fakeStore();
  const headers = { cookie: "synell_consent=granted", "user-agent": CHROME };
  await handleEvent(req(headers), { type: "pageview", path: "/" }, deps(store, fakes(), { trustProxy: false }));
  await handleEvent(req(headers), { type: "pageview", path: "/" }, deps(store, fakes(), { trustProxy: false }));
  assert.equal(store.added.length, 2);
  assert.match(store.added[0].visitorHash, HEX64);
  assert.notEqual(store.added[0].visitorHash, store.added[1].visitorHash);
});

function summaryStore(over = {}) {
  const seen = [];
  const base = {
    days: 30, total: 0, byDay: [], byPath: [], ctaClicks: [], uniqueVisitors: 0, waitlistSubmitted: 0, interactiveCompleted: 0,
  };
  return { seen, eventSummary: async (opts) => { seen.push(opts); return { ...base, days: opts.days, ...over }; } };
}

test("summary computes conversion from the store summary and defaults to 30 days", async () => {
  const { summary } = await load("src/lib/analytics.ts");
  const s = summaryStore({
    total: 12,
    byDay: [{ day: "2026-03-09", count: 4 }, { day: "2026-03-10", count: 8 }],
    byPath: [{ path: "/", count: 10 }, { path: "/sources", count: 2 }],
    ctaClicks: [{ label: "hero", count: 3 }, { label: "nav", count: 1 }],
    uniqueVisitors: 4,
    waitlistSubmitted: 1,
    interactiveCompleted: 2,
  });
  const r = await summary(s);
  assert.deepEqual(s.seen[0], { days: 30 });
  assert.equal(r.conversion, 0.25);
  assert.deepEqual(r.byDay, [{ day: "2026-03-09", count: 4 }, { day: "2026-03-10", count: 8 }]);
  assert.deepEqual(r.byPath[0], { path: "/", count: 10 });
  assert.deepEqual(r.ctaClicks, [{ label: "hero", count: 3 }, { label: "nav", count: 1 }]);
  assert.equal(r.interactiveCompleted, 2);
  assert.equal(r.waitlistSubmitted, 1);
  assert.equal(r.uniqueVisitors, 4);
  const r7 = await summary(summaryStore(), { days: 7 });
  assert.equal(r7.days, 7);
});

test("summary conversion is 0 with no visitors and never NaN or above 1", async () => {
  const { summary } = await load("src/lib/analytics.ts");
  const empty = await summary(summaryStore());
  assert.equal(empty.conversion, 0);
  const odd = await summary(summaryStore({ uniqueVisitors: 0, waitlistSubmitted: 3 }));
  assert.equal(odd.conversion, 0);
  const over = await summary(summaryStore({ uniqueVisitors: 2, waitlistSubmitted: 5 }));
  assert.ok(Number.isFinite(over.conversion) && over.conversion <= 1 && over.conversion >= 0);
});

test("summary on a real memory store reflects handled events", async () => {
  const { handleEvent, summary } = await load("src/lib/analytics.ts");
  const { createMemoryStore } = await load("src/lib/store/memory.ts");
  const store = createMemoryStore({ now: () => NOW });
  const send = (ip, ua, body) => handleEvent(req({ cookie: "synell_consent=granted", "x-forwarded-for": ip, "user-agent": ua }), body, deps(store, fakes()));
  await send("198.51.100.1", CHROME, { type: "pageview", path: "/" });
  await send("198.51.100.1", CHROME, { type: "waitlist_submitted", path: "/" });
  await send("198.51.100.2", FIREFOX, { type: "pageview", path: "/sources?x=1" });
  await send("198.51.100.3", SAFARI, { type: "cta_click", path: "/", label: "nav" });
  await send("198.51.100.4", CHROME, { type: "interactive_completed", path: "/" });
  const r = await summary(store, { days: 30 });
  assert.equal(r.uniqueVisitors, 4);
  assert.equal(r.waitlistSubmitted, 1);
  assert.equal(r.conversion, 0.25);
  assert.equal(r.interactiveCompleted, 1);
  assert.deepEqual(r.ctaClicks, [{ label: "nav", count: 1 }]);
  assert.ok(r.byPath.some((p) => p.path === "/sources"));
  assert.equal(r.byDay.length, 30);
});

test("ANALYTICS_SALT is an optional env var, documented in docs/ENV.md", async () => {
  const { parseEnv } = await load("src/lib/env-schema.ts");
  const unset = parseEnv({ NODE_ENV: "test" });
  assert.ok("ANALYTICS_SALT" in unset.env, "env has an ANALYTICS_SALT key");
  assert.equal(unset.env.ANALYTICS_SALT, undefined);
  assert.ok(!unset.warnings.some((w) => w.includes("ANALYTICS_SALT")), "no warning when unset");
  const set = parseEnv({ NODE_ENV: "test", ANALYTICS_SALT: "  " + "z".repeat(40) + "  " });
  assert.equal(set.env.ANALYTICS_SALT, "z".repeat(40));
  const doc = readFileSync(join(root, "docs/ENV.md"), "utf8");
  assert.ok(doc.split(/\r?\n/).some((l) => l.trim().startsWith("|") && l.includes("ANALYTICS_SALT")), "table row");
  const block = doc.match(/```dotenv[^\n]*\n([\s\S]*?)```/);
  assert.ok(block && /^(#\s*)?ANALYTICS_SALT=/m.test(block[1]), "template line");
});

test("unit tests for the analytics lib exist", () => {
  const p = join(root, "tests/unit/analytics.test.mjs");
  assert.ok(existsSync(p), "tests/unit/analytics.test.mjs should exist");
  const src = readFileSync(p, "utf8");
  assert.match(src, /handleEvent/);
  assert.match(src, /summary/);
  assert.match(src, /visitorHash/);
});
