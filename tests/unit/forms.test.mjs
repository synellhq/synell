import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const ROOT_URL = pathToFileURL(process.cwd() + "/").href;
const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    const rel = specifier.startsWith("./") || specifier.startsWith("../");
    if (rel && !/\\.[a-z]+$/i.test(specifier)) {
      for (const e of [".ts", "/index.ts"]) {
        try { return nextResolve(specifier + e, context); } catch {}
      }
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));

const lib = (p) => import(pathToFileURL(join(process.cwd(), "src/lib", p)).href);
const { handleWaitlist, handleInterview } = await lib("forms.ts");
const { createMemoryStore } = await lib("store/memory.ts");
const { __resetRateLimits, TOO_MANY_REQUESTS } = await lib("rate-limit.ts");
const { __resetCaps } = await lib("caps.ts");

let store;
let n = 0;
const req = (ip) =>
  new Request("https://synell.example/api/x", { method: "POST", headers: { "x-forwarded-for": ip ?? `198.51.100.${++n}` } });
const deps = (extra = {}) => ({ store, signupCap: 100, trustProxy: true, ipSalt: "s", requestId: "r1", log: () => {}, ...extra });

beforeEach(() => {
  store = createMemoryStore();
  __resetRateLimits();
  __resetCaps();
});

test("valid waitlist email is saved", async () => {
  const res = await handleWaitlist(req(), { email: "A@Example.com" }, deps());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(await store.countSignups(), 1);
});

test("duplicate gives the same 200 body", async () => {
  const a = await handleWaitlist(req(), { email: "d@example.com" }, deps());
  const b = await handleWaitlist(req(), { email: "d@example.com" }, deps());
  assert.equal(await b.text(), await a.text());
  assert.equal(await store.countSignups(), 1);
});

test("invalid input gives 400 with fieldErrors", async () => {
  const res = await handleWaitlist(req(), { email: "nope" }, deps());
  assert.equal(res.status, 400);
  assert.equal(typeof (await res.json()).fieldErrors.email, "string");
});

test("honeypot gives 200 and saves nothing", async () => {
  const res = await handleWaitlist(req(), { email: "x", company: "Acme" }, deps());
  assert.equal(res.status, 200);
  assert.equal(await store.countSignups(), 0);
});

test("cap reached gives 200 and saves nothing", async () => {
  const d = deps({ signupCap: 1 });
  await handleWaitlist(req(), { email: "one@example.com" }, d);
  const res = await handleWaitlist(req(), { email: "two@example.com" }, d);
  assert.equal(res.status, 200);
  assert.equal(await store.countSignups(), 1);
});

test("rate limit gives 429 with Retry-After", async () => {
  const d = deps();
  const ip = "203.0.113.9";
  for (let i = 0; i < 5; i++) await handleWaitlist(req(ip), { email: `r${i}@example.com` }, d);
  const res = await handleWaitlist(req(ip), { email: "r9@example.com" }, d);
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("retry-after")) >= 1);
  assert.equal((await res.json()).error, TOO_MANY_REQUESTS);
});

test("interview is saved with the age label", async () => {
  const res = await handleInterview(
    req(),
    { name: "Sam", email: "sam@example.com", role: "parent", ageRange: "under-12", consentToContact: true },
    deps(),
  );
  assert.equal(res.status, 200);
  assert.equal((await store.listInterviews({ limit: 5 })).items[0].ageRange, "Under 12");
});

test("store throw gives 500 without leaking", async () => {
  const logs = [];
  const broken = { ...store, addSignup: async () => { throw new Error("secret-boom"); } };
  const res = await handleWaitlist(req(), { email: "e@example.com" }, deps({ store: broken, log: (...a) => logs.push(a) }));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "Something went wrong. Please try again." });
  assert.ok(String(logs[0][0]).includes("r1"));
});
