import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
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

const { handleEvent, summary, visitorHash } = await import(pathToFileURL(join(root, "src/lib/analytics.ts")).href);

const SECRET = "k".repeat(40);
const NOW = new Date("2026-05-01T08:00:00Z");
const UA = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";

function req(headers) {
  return new Request("http://localhost/api/events", { method: "POST", headers });
}

function setup({ capOk = true } = {}) {
  const added = [];
  const calls = { rate: 0, cap: 0 };
  const deps = {
    store: { addEvent: async (e) => { added.push(e); return { id: "1", ...e, createdAt: NOW.toISOString() }; } },
    eventsCap: 10,
    trustProxy: true,
    salt: SECRET,
    now: NOW,
    rateLimit: async () => { calls.rate++; return { ok: true, remaining: 1, retryAfter: 0 }; },
    consumeDaily: () => { calls.cap++; return capOk; },
    log: () => {},
  };
  return { added, calls, deps };
}

const granted = { cookie: "synell_consent=granted", "x-forwarded-for": "192.0.2.10", "user-agent": UA };

test("handleEvent: no consent -> 204 and dropped", async () => {
  const { added, calls, deps } = setup();
  const res = await handleEvent(req({ "user-agent": UA }), { type: "pageview", path: "/" }, deps);
  assert.equal(res.status, 204);
  assert.equal(await res.text(), "");
  assert.equal(added.length, 0);
  assert.deepEqual(calls, { rate: 0, cap: 0 });
});

test("handleEvent: over the daily cap -> 204 and dropped", async () => {
  const { added, calls, deps } = setup({ capOk: false });
  const res = await handleEvent(req(granted), { type: "pageview", path: "/" }, deps);
  assert.equal(res.status, 204);
  assert.equal(added.length, 0);
  assert.equal(calls.cap, 1);
});

test("handleEvent: extra keys -> 400 with fieldErrors", async () => {
  const { added, deps } = setup();
  const res = await handleEvent(req(granted), { type: "pageview", path: "/", referrer: "x" }, deps);
  assert.equal(res.status, 400);
  const json = await res.json();
  assert.equal(json.error, "Invalid input");
  assert.ok(json.fieldErrors.referrer);
  assert.equal(added.length, 0);
});

test("handleEvent: valid event is stored with path only and a hash", async () => {
  const { added, deps } = setup();
  const res = await handleEvent(req(granted), { type: "pageview", path: "/about?x=1#y" }, deps);
  assert.equal(res.status, 204);
  assert.equal(added.length, 1);
  assert.equal(added[0].path, "/about");
  assert.equal("label" in added[0], false);
  assert.match(added[0].visitorHash, /^[0-9a-f]{64}$/);
});

function fixtureStore(over) {
  return {
    eventSummary: async ({ days }) => ({
      days, total: 0, byDay: [], byPath: [], ctaClicks: [], uniqueVisitors: 0, waitlistSubmitted: 0, interactiveCompleted: 0, ...over,
    }),
  };
}

test("summary: conversion math on fixtures, 0 with no visitors", async () => {
  const r = await summary(fixtureStore({ total: 20, uniqueVisitors: 8, waitlistSubmitted: 2 }));
  assert.equal(r.days, 30);
  assert.equal(r.total, 20);
  assert.equal(r.conversion, 0.25);
  assert.equal((await summary(fixtureStore({}))).conversion, 0);
  assert.equal((await summary(fixtureStore({ waitlistSubmitted: 4 }))).conversion, 0);
  assert.equal((await summary(fixtureStore({ uniqueVisitors: 1, waitlistSubmitted: 3 }))).conversion, 1);
  assert.equal((await summary(fixtureStore({}), { days: 7 })).days, 7);
});

test("visitorHash changes across UTC days", () => {
  const a = visitorHash({ ip: "192.0.2.10", ua: UA, secret: SECRET, now: new Date("2026-05-01T23:59:59Z") });
  const a2 = visitorHash({ ip: "192.0.2.10", ua: UA, secret: SECRET, now: new Date("2026-05-01T00:00:00Z") });
  const b = visitorHash({ ip: "192.0.2.10", ua: UA, secret: SECRET, now: new Date("2026-05-02T00:00:00Z") });
  assert.equal(a, a2);
  assert.notEqual(a, b);
});
