import { test, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { clientIpHash, hashIp } from "../../src/lib/client-ip.ts";

const root = process.cwd();
const MIN = 60 * 1000;
const T0 = Date.parse("2026-12-09T12:00:00.000Z");
const SALT = "rl-test-salt";

async function load() {
  const p = join(root, "src/lib/rate-limit.ts");
  assert.ok(existsSync(p), "src/lib/rate-limit.ts should exist");
  const mod = await import(pathToFileURL(p).href);
  for (const n of ["rateLimit", "withRateLimit", "checkAdminAccount", "MemoryRateLimitStore", "setRateLimitStore", "__resetRateLimits"]) {
    assert.equal(typeof mod[n], "function", `rate-limit.ts exports ${n}`);
  }
  mod.__resetRateLimits();
  return mod;
}

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

const ipKey = (trustProxy) => (r) => clientIpHash(r.headers, { trustProxy, salt: SALT });
const TRUSTED = { ipKey: ipKey(true) };

function req(ip, extra = {}) {
  return new Request("http://localhost/api/x", { method: "POST", headers: { "x-forwarded-for": `${ip}, 10.0.0.1`, ...extra } });
}

const okHandler = async () => Response.json({ ok: true }, { status: 200 });

test("presets match the ticket", async () => {
  const { RATE_LIMITS } = await load();
  assert.deepEqual(RATE_LIMITS.waitlist, { limit: 5, windowMs: 10 * MIN });
  assert.deepEqual(RATE_LIMITS.interview, { limit: 3, windowMs: 10 * MIN });
  assert.deepEqual(RATE_LIMITS.events, { limit: 120, windowMs: MIN });
  assert.deepEqual(RATE_LIMITS.adminLogin, { limit: 5, windowMs: 15 * MIN });
  assert.deepEqual(RATE_LIMITS.adminLoginAccount, { limit: 10, windowMs: 60 * MIN });
  assert.deepEqual(RATE_LIMITS.adminApi, { limit: 60, windowMs: MIN });
});

test("rateLimit trips at N+1 and resets after the window", async () => {
  const { rateLimit } = await load();
  mock.timers.enable({ apis: ["Date"], now: T0 });
  const opts = { limit: 3, windowMs: 10_000 };
  for (let i = 0; i < 3; i++) {
    const r = await rateLimit("k", opts);
    assert.equal(r.ok, true, `hit ${i + 1} allowed`);
  }
  const blocked = await rateLimit("k", opts);
  assert.equal(blocked.ok, false, "N+1 blocked");
  assert.equal(blocked.retryAfter, 10, "retryAfter in whole seconds");
  mock.timers.setTime(T0 + 9_999);
  assert.equal((await rateLimit("k", opts)).ok, false, "still blocked inside the window");
  mock.timers.setTime(T0 + 10_000);
  assert.equal((await rateLimit("k", opts)).ok, true, "allowed once the window passes");
});

test("window slides rather than resetting on fixed boundaries", async () => {
  const { rateLimit } = await load();
  const opts = { limit: 2, windowMs: 10_000 };
  mock.timers.enable({ apis: ["Date"], now: T0 });
  assert.equal((await rateLimit("s", opts)).ok, true);
  mock.timers.setTime(T0 + 6_000);
  assert.equal((await rateLimit("s", opts)).ok, true);
  mock.timers.setTime(T0 + 11_000);
  assert.equal((await rateLimit("s", opts)).ok, true, "first hit has slid out");
  mock.timers.setTime(T0 + 12_000);
  const r = await rateLimit("s", opts);
  assert.equal(r.ok, false, "hits at 6s and 11s still in window");
  assert.equal(r.retryAfter, 4, "retry when the 6s hit expires");
});

test("withRateLimit requires a caller-supplied ipKey", async () => {
  const { withRateLimit } = await load();
  assert.throws(() => withRateLimit(okHandler, "interview"), TypeError, "no opts");
  assert.throws(() => withRateLimit(okHandler, "interview", {}), TypeError, "no ipKey");
});

test("rate-limit.ts never parses proxy headers itself", async () => {
  await load();
  const src = readFileSync(join(root, "src/lib/rate-limit.ts"), "utf8");
  assert.doesNotMatch(src, /x-forwarded-for|x-real-ip/i, "IP extraction belongs to client-ip.ts");
});

test("withRateLimit returns 429 JSON with Retry-After on N+1", async () => {
  const { withRateLimit } = await load();
  mock.timers.enable({ apis: ["Date"], now: T0 });
  const h = withRateLimit(okHandler, "interview", TRUSTED);
  for (let i = 0; i < 3; i++) assert.equal((await h(req("1.1.1.1"))).status, 200, `hit ${i + 1}`);
  const res = await h(req("1.1.1.1"));
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: "Too many requests. Try again in a few minutes." });
  const ra = res.headers.get("retry-after");
  assert.ok(ra, "Retry-After header present");
  assert.equal(Number(ra), 600);
  mock.timers.setTime(T0 + 10 * MIN);
  assert.equal((await h(req("1.1.1.1"))).status, 200, "resets after 10 minutes");
});

test("keys are isolated per route and per IP", async () => {
  const { withRateLimit } = await load();
  mock.timers.enable({ apis: ["Date"], now: T0 });
  const interview = withRateLimit(okHandler, "interview", TRUSTED);
  const waitlist = withRateLimit(okHandler, "waitlist", TRUSTED);
  for (let i = 0; i < 3; i++) await interview(req("2.2.2.2"));
  assert.equal((await interview(req("2.2.2.2"))).status, 429);
  assert.equal((await interview(req("3.3.3.3"))).status, 200, "other IP unaffected");
  assert.equal((await waitlist(req("2.2.2.2"))).status, 200, "other route unaffected");
});

test("trustProxy=false: rotating x-forwarded-for cannot bypass the limit", async () => {
  const { withRateLimit } = await load();
  mock.timers.enable({ apis: ["Date"], now: T0 });
  const h = withRateLimit(okHandler, "interview", { ipKey: ipKey(false) });
  const mk = (xff, real) => new Request("http://localhost/api/x", { method: "POST", headers: { "x-forwarded-for": xff, "x-real-ip": real } });
  for (let i = 0; i < 3; i++) assert.equal((await h(mk(`9.9.9.${i}`, "198.51.100.2"))).status, 200, `hit ${i + 1}`);
  assert.equal((await h(mk("9.9.9.99", "198.51.100.2"))).status, 429, "spoofed XFF does not reset the count");
  assert.equal((await h(mk("9.9.9.99", "198.51.100.3"))).status, 200, "a different real IP is separate");
});

test("trustProxy=true: first x-forwarded-for entry is the salted key", async () => {
  const { withRateLimit, setRateLimitStore, MemoryRateLimitStore } = await load();
  mock.timers.enable({ apis: ["Date"], now: T0 });
  const inner = new MemoryRateLimitStore();
  const keys = [];
  setRateLimitStore({ hit: (k, l, w, n) => { keys.push(k); return inner.hit(k, l, w, n); } });
  const h = withRateLimit(okHandler, "interview", TRUSTED);
  const mk = (xff, real) => new Request("http://localhost/api/x", { method: "POST", headers: { "x-forwarded-for": xff, "x-real-ip": real } });
  for (let i = 0; i < 3; i++) assert.equal((await h(mk(`203.0.113.7, 10.0.0.${i}`, `198.51.100.${i}`))).status, 200);
  assert.equal((await h(mk("203.0.113.7, 10.0.0.9", "198.51.100.9"))).status, 429, "same first XFF entry trips");
  assert.equal((await h(mk("203.0.113.8, 10.0.0.1", "198.51.100.0"))).status, 200, "different first entry is separate");
  assert.equal(keys[0], `interview:${hashIp("203.0.113.7", SALT)}`, "key is the salted client IP hash");
  for (const k of keys) assert.ok(!k.includes("203.0.113") && !k.includes("198.51.100"), "raw IP never used as a key");
});

test("adminApi uses the session key and falls back to the IP key", async () => {
  const { withRateLimit } = await load();
  mock.timers.enable({ apis: ["Date"], now: T0 });
  const h = withRateLimit(okHandler, "adminApi", { ...TRUSTED, key: (r) => r.headers.get("x-session") });
  for (let i = 0; i < 60; i++) assert.equal((await h(req(`5.5.${i}.1`, { "x-session": "sessA" }))).status, 200);
  assert.equal((await h(req("5.5.200.1", { "x-session": "sessA" }))).status, 429, "per session, across IPs");
  assert.equal((await h(req("5.5.200.1", { "x-session": "sessB" }))).status, 200, "other session unaffected");
  for (let i = 0; i < 60; i++) assert.equal((await h(req("6.6.6.6"))).status, 200);
  assert.equal((await h(req("6.6.6.6"))).status, 429, "no session falls back to the IP key");
});

test("admin account lockout after 10 attempts per hour with a message", async () => {
  const { checkAdminAccount } = await load();
  mock.timers.enable({ apis: ["Date"], now: T0 });
  for (let i = 0; i < 10; i++) assert.equal((await checkAdminAccount("admin")).ok, true, `attempt ${i + 1}`);
  const r = await checkAdminAccount("admin");
  assert.equal(r.ok, false);
  assert.equal(typeof r.message, "string");
  assert.match(r.message, /too many login attempts/i);
  assert.ok(r.retryAfter > 0);
  assert.equal((await checkAdminAccount("other")).ok, true, "accounts isolated");
  mock.timers.setTime(T0 + 60 * MIN);
  assert.equal((await checkAdminAccount("admin")).ok, true, "unlocks after an hour");
});

test("memory store evicts least recently used keys past maxKeys", async () => {
  const { rateLimit, MemoryRateLimitStore } = await load();
  mock.timers.enable({ apis: ["Date"], now: T0 });
  const store = new MemoryRateLimitStore({ maxKeys: 2 });
  const opts = { limit: 1, windowMs: MIN, store };
  assert.equal((await rateLimit("a", opts)).ok, true);
  assert.equal((await rateLimit("a", opts)).ok, false);
  await rateLimit("b", opts);
  await rateLimit("c", opts);
  assert.equal((await rateLimit("a", opts)).ok, true, "a was evicted so it starts fresh");
});
