import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as nodeModule from "node:module";

const root = process.cwd();
const ORIGIN = "https://synell.example";

for (const k of [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_SESSION_SECRET",
  "EMAIL_DAILY_CAP",
  "SIGNUP_DAILY_CAP",
  "EVENTS_DAILY_CAP",
  "TRUST_PROXY",
]) {
  delete process.env[k];
}
process.env.NODE_ENV = "test";
process.env.SITE_URL = ORIGIN;
process.env.STORAGE_DRIVER = "memory";

const ROOT_URL = pathToFileURL(root + "/").href;
const HOOK_SRC = `
import { registerHooks } from "node:module";
const ROOT = ${JSON.stringify(ROOT_URL)};
function tryExt(spec, context, nextResolve, exts) {
  for (const e of exts) {
    try { return nextResolve(spec + e, context); } catch {}
  }
  return null;
}
const TS_EXTS = ["", ".ts", ".tsx", "/index.ts"];
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const r = tryExt(new URL(specifier.slice(2), ROOT).href, context, nextResolve, TS_EXTS);
      if (r) return r;
    }
    const noExt = !/\\.[a-z]+$/i.test(specifier);
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && noExt) {
      const r = tryExt(specifier, context, nextResolve, TS_EXTS);
      if (r) return r;
    }
    const bareSubpath = /^(?:@[^/]+\\/)?[^./@][^/]*\\/.+/.test(specifier) && noExt && !specifier.startsWith("node:");
    if (bareSubpath) {
      const r = tryExt(specifier, context, nextResolve, ["", ".js", "/index.js"]);
      if (r) return r;
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));
assert.equal(typeof nodeModule.registerHooks, "function");

const GENERIC_500 = "Something went wrong. Please try again.";

async function loadTs(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}

const { createMemoryStore } = await loadTs("src/lib/store/memory.ts");
const rl = await loadTs("src/lib/rate-limit.ts");
const caps = await loadTs("src/lib/caps.ts");

async function loadForms() {
  const mod = await loadTs("src/lib/forms.ts");
  assert.equal(typeof mod.handleWaitlist, "function", "forms.ts exports handleWaitlist");
  assert.equal(typeof mod.handleInterview, "function", "forms.ts exports handleInterview");
  return mod;
}

let ipSeq = 0;
function nextIp() {
  ipSeq += 1;
  return `203.0.113.${ipSeq}`;
}

function req(path, headers = {}) {
  return new Request(ORIGIN + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      "sec-fetch-site": "same-origin",
      "x-synell-request": "1",
      ...headers,
    },
  });
}

let logs = [];
function deps(store, extra = {}) {
  return {
    store,
    signupCap: 1000,
    trustProxy: true,
    ipSalt: "acceptance-salt",
    requestId: "req-test-1",
    log: (...a) => logs.push(a.map((x) => (x instanceof Error ? `${x.name}: ${x.message}` : String(x))).join(" ")),
    ...extra,
  };
}

const VALID_IV = { name: "Sam Parent", email: "sam.iv@example.com", role: "parent", ageRange: "under-12", consentToContact: true };

beforeEach(() => {
  rl.__resetRateLimits();
  caps.__resetCaps();
  logs = [];
});

test("waitlist: a valid email is saved (normalised) and answers 200 { ok: true }", async () => {
  const { handleWaitlist } = await loadForms();
  const store = createMemoryStore();
  const res = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), { email: "  New.Person@Example.com " }, deps(store));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(await store.countSignups(), 1);
  const list = await store.listSignups();
  assert.equal(list.items[0].email, "new.person@example.com");
});

test("waitlist: a duplicate email gets a byte-identical 200 to a new one and is not saved twice", async () => {
  const { handleWaitlist } = await loadForms();
  const store = createMemoryStore();
  const d = deps(store);
  const first = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), { email: "dup@example.com" }, d);
  const second = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), { email: " DUP@Example.com " }, d);
  assert.equal(first.status, 200);
  assert.equal(second.status, first.status);
  assert.equal(second.headers.get("content-type"), first.headers.get("content-type"));
  assert.equal(await second.text(), await first.text(), "no account enumeration: same body for new and duplicate");
  assert.equal(await store.countSignups(), 1);
});

test("waitlist: invalid or non-object bodies get 400 with fieldErrors and save nothing", async () => {
  const { handleWaitlist } = await loadForms();
  const store = createMemoryStore();
  const bad = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), { email: "not-an-email" }, deps(store));
  assert.equal(bad.status, 400);
  const data = await bad.json();
  assert.equal(typeof data.fieldErrors?.email, "string", "fieldErrors.email");
  for (const body of [null, [], "just a string", 42, { email: "a@b.co", extra: "x" }]) {
    const res = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), body, deps(store));
    assert.equal(res.status, 400, `body ${JSON.stringify(body)} is a 400`);
    const j = await res.json();
    assert.ok(j.fieldErrors && typeof j.fieldErrors === "object", `body ${JSON.stringify(body)} carries fieldErrors`);
  }
  assert.equal(await store.countSignups(), 0);
});

test("waitlist: a filled honeypot answers 200 { ok: true }, saves nothing and does not use the daily cap", async () => {
  const { handleWaitlist } = await loadForms();
  const store = createMemoryStore();
  const d = deps(store, { signupCap: 1 });
  const bot = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), { email: "bot@example.com", company: "Acme Ltd" }, d);
  assert.equal(bot.status, 200);
  assert.deepEqual(await bot.json(), { ok: true });
  const bot2 = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), { email: "not-an-email", company: "x" }, d);
  assert.equal(bot2.status, 200, "honeypot wins over other field errors");
  assert.deepEqual(await bot2.json(), { ok: true });
  assert.equal(await store.countSignups(), 0, "honeypot submissions are dropped");
  const human = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), { email: "human@example.com", company: "" }, d);
  assert.equal(human.status, 200);
  assert.equal(await store.countSignups(), 1, "cap of 1 was not consumed by the honeypot");
});

test("daily cap reached: 200 with the same body, nothing saved; the cap is shared by both forms", async () => {
  const { handleWaitlist, handleInterview } = await loadForms();
  const store = createMemoryStore();
  const d = deps(store, { signupCap: 1 });
  const first = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), { email: "first@example.com" }, d);
  const firstText = await first.text();
  const second = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), { email: "second@example.com" }, d);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(await second.text(), firstText);
  assert.equal(await store.countSignups(), 1, "second signup dropped at the cap");
  const iv = await handleInterview(req("/api/interview", { "x-forwarded-for": nextIp() }), VALID_IV, d);
  assert.equal(iv.status, 200);
  assert.deepEqual(await iv.json(), { ok: true });
  assert.equal(await store.countInterviews(), 0, "interview dropped: signup cap already reached");
});

test("rate limit: the 6th waitlist request from one IP in 10 minutes is a 429 with Retry-After; keys differ per route and IP", async () => {
  const { handleWaitlist, handleInterview } = await loadForms();
  const store = createMemoryStore();
  const d = deps(store);
  const ip = nextIp();
  const bodies = [
    { email: "nope" },
    { email: "rl1@example.com", company: "bot" },
    { email: "rl2@example.com" },
    { email: "rl2@example.com" },
    { email: "rl3@example.com" },
  ];
  for (const b of bodies) {
    const r = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": ip }), b, d);
    assert.notEqual(r.status, 429, `request ${JSON.stringify(b)} is within the limit`);
  }
  const blocked = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": ip }), { email: "rl4@example.com" }, d);
  assert.equal(blocked.status, 429, "invalid, honeypot and duplicate requests count toward the limit");
  const ra = Number(blocked.headers.get("retry-after"));
  assert.ok(Number.isInteger(ra) && ra >= 1, `Retry-After is a positive integer, got ${blocked.headers.get("retry-after")}`);
  assert.equal((await blocked.json()).error, rl.TOO_MANY_REQUESTS);
  const emails = (await store.listSignups()).items.map((i) => i.email);
  assert.ok(!emails.includes("rl4@example.com"), "rate-limited request saves nothing");

  const iv = await handleInterview(req("/api/interview", { "x-forwarded-for": ip }), VALID_IV, d);
  assert.equal(iv.status, 200, "interview has its own rate-limit key");
  const other = await handleWaitlist(req("/api/waitlist", { "x-forwarded-for": nextIp() }), { email: "rl5@example.com" }, d);
  assert.equal(other.status, 200, "another IP has its own key");
});

test("rate limit honours trustProxy=false: a spoofed X-Forwarded-For does not dodge the limit", async () => {
  const { handleWaitlist } = await loadForms();
  const store = createMemoryStore();
  const d = deps(store, { trustProxy: false });
  const realIp = nextIp();
  for (let i = 0; i < 5; i++) {
    const r = await handleWaitlist(
      req("/api/waitlist", { "x-real-ip": realIp, "x-forwarded-for": `198.51.100.${i + 1}` }),
      { email: `tp${i}@example.com` },
      d,
    );
    assert.equal(r.status, 200);
  }
  const blocked = await handleWaitlist(
    req("/api/waitlist", { "x-real-ip": realIp, "x-forwarded-for": "198.51.100.99" }),
    { email: "tp9@example.com" },
    d,
  );
  assert.equal(blocked.status, 429);
});

test("interview: valid is saved with the store's age label; missing consent is a 400; honeypot drops; 4th from one IP is 429", async () => {
  const { handleInterview } = await loadForms();
  const store = createMemoryStore();
  const d = deps(store);
  const ip = nextIp();
  const ok = await handleInterview(req("/api/interview", { "x-forwarded-for": ip }), VALID_IV, d);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true });
  const list = await store.listInterviews({ limit: 10 });
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].ageRange, "Under 12");
  assert.equal(list.items[0].role, "parent");

  const noConsent = await handleInterview(req("/api/interview", { "x-forwarded-for": ip }), { ...VALID_IV, consentToContact: false }, d);
  assert.equal(noConsent.status, 400);
  assert.equal(typeof (await noConsent.json()).fieldErrors?.consentToContact, "string");

  const bot = await handleInterview(req("/api/interview", { "x-forwarded-for": ip }), { ...VALID_IV, email: "bot.iv@example.com", company: "spam" }, d);
  assert.equal(bot.status, 200);
  assert.equal(await store.countInterviews(), 1, "honeypot interview dropped");

  const blocked = await handleInterview(req("/api/interview", { "x-forwarded-for": ip }), VALID_IV, d);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) >= 1);
});

test("store failure: 500 with the fixed message, no internals leaked, logged with the request id", async () => {
  const { handleWaitlist, handleInterview } = await loadForms();
  const base = createMemoryStore();
  const broken = {
    ...base,
    addSignup: async () => {
      throw new Error("boom db-secret-123");
    },
    addInterview: async () => {
      throw new Error("boom db-secret-456");
    },
  };
  for (const [fn, path, body] of [
    [handleWaitlist, "/api/waitlist", { email: "err@example.com" }],
    [handleInterview, "/api/interview", VALID_IV],
  ]) {
    logs = [];
    const res = await fn(req(path, { "x-forwarded-for": nextIp() }), body, deps(broken));
    assert.equal(res.status, 500, `${path} is a 500`);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { error: GENERIC_500 });
    for (const leak of ["boom", "db-secret", "Error:", "stack"]) {
      assert.ok(!text.includes(leak), `${path} response leaks '${leak}'`);
    }
    assert.ok(logs.some((l) => l.includes("req-test-1")), `${path} logs the request id server-side`);
  }
});

test("routes: runtime nodejs, force-dynamic, delegate to forms handlers; same-origin POST works and missing X-Synell-Request is 403", async () => {
  for (const [rel, fn] of [
    ["app/api/waitlist/route.ts", "handleWaitlist"],
    ["app/api/interview/route.ts", "handleInterview"],
  ]) {
    const src = readFileSync(join(root, rel), "utf8");
    assert.match(src, new RegExp(`\\b${fn}\\s*\\(`), `${rel} calls ${fn}`);
    const mod = await loadTs(rel);
    assert.equal(mod.runtime, "nodejs", `${rel} exports runtime = "nodejs"`);
    assert.equal(mod.dynamic, "force-dynamic", `${rel} exports dynamic = "force-dynamic"`);
  }

  const HEADERS = { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin", "x-synell-request": "1" };
  const mk = (path, body, drop) => {
    const h = { ...HEADERS };
    if (drop) delete h[drop];
    return new Request(ORIGIN + path, { method: "POST", headers: h, body: JSON.stringify(body) });
  };
  const storeMod = await loadTs("src/lib/store/index.ts");
  const store = await storeMod.getStore();

  const { POST: postWaitlist } = await loadTs("app/api/waitlist/route.ts");
  const before = await store.countSignups();
  const ok = await postWaitlist(mk("/api/waitlist", { email: "route@example.com" }));
  assert.equal(ok.status, 200);
  const okText = await ok.text();
  assert.deepEqual(JSON.parse(okText), { ok: true });
  const dup = await postWaitlist(mk("/api/waitlist", { email: "ROUTE@example.com" }));
  assert.equal(dup.status, 200);
  assert.equal(await dup.text(), okText);
  const noMarker = await postWaitlist(mk("/api/waitlist", { email: "nomarker@example.com" }, "x-synell-request"));
  assert.equal(noMarker.status, 403);
  assert.equal(await store.countSignups(), before + 1);

  const { POST: postInterview } = await loadTs("app/api/interview/route.ts");
  const ivBefore = await store.countInterviews();
  const iv = await postInterview(mk("/api/interview", { ...VALID_IV, email: "route.iv@example.com" }));
  assert.equal(iv.status, 200);
  assert.deepEqual(await iv.json(), { ok: true });
  const ivNoMarker = await postInterview(mk("/api/interview", VALID_IV, "x-synell-request"));
  assert.equal(ivNoMarker.status, 403);
  assert.equal(await store.countInterviews(), ivBefore + 1);
});
