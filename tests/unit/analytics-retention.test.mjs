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

const { handleEvent, parseEventPayload, ANALYTICS_RAW_RETENTION_DAYS } = await import(
  pathToFileURL(join(root, "src/lib/analytics.ts")).href
);
const { SITE_ROUTES } = await import(pathToFileURL(join(root, "src/lib/site.ts")).href);

const DAY = 86_400_000;

function req() {
  return new Request("http://localhost/api/events", {
    method: "POST",
    headers: { cookie: "synell_consent=granted", "x-forwarded-for": "192.0.2.10", "user-agent": "Firefox/133.0" },
  });
}

function makeDeps(store, iso, logs) {
  return {
    store,
    eventsCap: 1000,
    trustProxy: true,
    salt: "k".repeat(40),
    now: new Date(iso),
    rateLimit: async () => ({ ok: true, remaining: 1, retryAfter: 0 }),
    consumeDaily: () => true,
    log: (...a) => logs.push(a),
  };
}

const settle = () => new Promise((r) => setImmediate(r));

test("parseEventPayload accepts every SITE_ROUTES path", () => {
  for (const { path } of SITE_ROUTES) {
    const r = parseEventPayload({ type: "pageview", path });
    assert.equal(r.ok, true, path);
    assert.equal(r.data.path, path);
  }
});

test("parseEventPayload strips query and hash, then checks the allow-list", () => {
  const ok = parseEventPayload({ type: "pageview", path: "/about?ref=x#top" });
  assert.equal(ok.ok, true);
  assert.equal(ok.data.path, "/about");
  for (const path of ["/admin", "/api/events", "/about/", "/About", "/nope?x=/about"]) {
    const r = parseEventPayload({ type: "pageview", path });
    assert.equal(r.ok, false, path);
    assert.equal(r.fieldErrors.path, "Invalid path");
  }
});

test("handleEvent prunes once per UTC day with a 60-day cutoff, logs failures without event data, and retries", async () => {
  assert.equal(ANALYTICS_RAW_RETENTION_DAYS, 60);
  const calls = [];
  let mode = "ok";
  const store = {
    addEvent: async (e) => ({ id: "1", ...e, createdAt: "2032-01-01T00:00:00.000Z" }),
    pruneEvents: (cut) => {
      calls.push(cut);
      if (mode === "throw") throw new Error("sync boom");
      if (mode === "reject") return Promise.reject(new Error("boom"));
      return Promise.resolve({ pruned: 0 });
    },
  };
  const logs = [];
  async function send(iso) {
    const res = await handleEvent(req(), { type: "pageview", path: "/" }, makeDeps(store, iso, logs));
    assert.equal(res.status, 204);
    await settle();
  }

  await send("2032-02-01T10:00:00Z");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].getTime(), Date.parse("2032-02-01T10:00:00Z") - 60 * DAY);
  await send("2032-02-01T23:59:59Z");
  assert.equal(calls.length, 1);

  mode = "throw";
  await send("2032-02-02T01:00:00Z");
  assert.equal(calls.length, 2);
  mode = "reject";
  await send("2032-02-02T02:00:00Z");
  assert.equal(calls.length, 3, "a sync throw does not mark the day done");
  mode = "ok";
  await send("2032-02-02T03:00:00Z");
  assert.equal(calls.length, 4, "a rejection does not mark the day done");
  await send("2032-02-02T04:00:00Z");
  assert.equal(calls.length, 4);

  assert.deepEqual(logs, [["event_prune_error"], ["event_prune_error"]]);
});

test("handleEvent works with a store that has no pruneEvents", async () => {
  const added = [];
  const store = { addEvent: async (e) => { added.push(e); return { id: "1", ...e, createdAt: "x" }; } };
  const res = await handleEvent(req(), { type: "pageview", path: "/" }, makeDeps(store, "2033-01-01T00:00:00Z", []));
  assert.equal(res.status, 204);
  assert.equal(added.length, 1);
});

test("handleEvent does not prune when the event is rejected", async () => {
  const calls = [];
  const store = {
    addEvent: async () => { throw new Error("nope"); },
    pruneEvents: async (c) => { calls.push(c); return { pruned: 0 }; },
  };
  const logs = [];
  const res = await handleEvent(req(), { type: "pageview", path: "/" }, makeDeps(store, "2034-01-01T00:00:00Z", logs));
  assert.equal(res.status, 204);
  await settle();
  assert.equal(calls.length, 0);
  assert.deepEqual(logs, [["event_error"]]);
});
