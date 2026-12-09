import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as nodeModule from "node:module";

const root = process.cwd();
const ORIGIN = "https://synell.example";
const SECRET = "test-session-secret-placeholder-0123456789abcdef";
// Any non-empty scrypt-shaped hash; these tests never log in with a password.
const HASH = "scrypt$c2FsdHNhbHRzYWx0c2FsdA$" + "A".repeat(86);

for (const k of [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "RESEND_API_KEY",
  "EMAIL_FROM",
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
process.env.ADMIN_PASSWORD_HASH = HASH;
process.env.ADMIN_SESSION_SECRET = SECRET;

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

async function loadTs(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}

const auth = await loadTs("src/lib/auth.ts");
const storeMod = await loadTs("src/lib/store/index.ts");

const EXPORT = "app/api/admin/export/[kind]/route.ts";
const PATCH_ROUTE = "app/api/admin/interviews/[id]/route.ts";

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

function cookie() {
  return `synell_admin=${auth.signSession(SECRET)}`;
}

function getReq(kind, { withCookie = true } = {}) {
  const h = {};
  if (withCookie) h.cookie = cookie();
  return new Request(`${ORIGIN}/api/admin/export/${kind}`, { method: "GET", headers: h });
}

function patchReq(id, body, { withCookie = true, drop } = {}) {
  const h = {
    "content-type": "application/json",
    origin: ORIGIN,
    "sec-fetch-site": "same-origin",
    "x-synell-request": "1",
  };
  if (withCookie) h.cookie = cookie();
  if (drop) delete h[drop];
  return new Request(`${ORIGIN}/api/admin/interviews/${id}`, { method: "PATCH", headers: h, body: JSON.stringify(body) });
}

async function exportGet() {
  const mod = await loadTs(EXPORT);
  assert.equal(typeof mod.GET, "function", "export route exports GET");
  return mod.GET;
}

async function interviewPatch() {
  const mod = await loadTs(PATCH_ROUTE);
  assert.equal(typeof mod.PATCH, "function", "interviews route exports PATCH");
  return mod.PATCH;
}

const kindCtx = (kind) => ({ params: Promise.resolve({ kind }) });
const idCtx = (id) => ({ params: Promise.resolve({ id }) });

function assertNoStore(res, what) {
  assert.match(res.headers.get("cache-control") ?? "", /no-store/, `${what} has Cache-Control: no-store`);
}

test("both routes are nodejs, force-dynamic and import env lazily", async () => {
  for (const rel of [EXPORT, PATCH_ROUTE]) {
    const p = join(root, rel);
    assert.ok(existsSync(p), `${rel} should exist`);
    const src = readFileSync(p, "utf8");
    assert.doesNotMatch(src, /^\s*import\b[^;]*["'](?:@\/src\/lib\/env|(?:\.\.\/)+src\/lib\/env)["']/m, `${rel} has no top-level env import`);
    const mod = await loadTs(rel);
    assert.equal(mod.runtime, "nodejs");
    assert.equal(mod.dynamic, "force-dynamic");
  }
});

test("export route is GET-only and checks requireAdmin before store work; PATCH route guards first", () => {
  const ex = join(root, EXPORT);
  assert.ok(existsSync(ex), `${EXPORT} should exist`);
  const exSrc = stripComments(readFileSync(ex, "utf8"));
  assert.doesNotMatch(exSrc, /export\s+(?:async\s+)?(?:function|const)\s+(?:POST|PUT|PATCH|DELETE|OPTIONS)\b/, "export route exports only GET");
  const ra = exSrc.search(/\brequireAdmin\s*\(/);
  const gs = exSrc.search(/\bgetStore\s*\(/);
  assert.ok(ra >= 0, "export route calls requireAdmin");
  assert.ok(gs < 0 || ra < gs, "requireAdmin runs before getStore in the export route");

  const pr = join(root, PATCH_ROUTE);
  assert.ok(existsSync(pr), `${PATCH_ROUTE} should exist`);
  const prSrc = stripComments(readFileSync(pr, "utf8"));
  assert.match(prSrc, /import\s*\{[^}]*\bguardRequest\b[^}]*\}\s*from\s*["'][^"']*request-guard(?:\.ts)?["']/, "PATCH route imports guardRequest");
  const g = prSrc.search(/\bguardRequest\s*\(/);
  const r = prSrc.search(/\brequireAdmin\s*\(/);
  const s = prSrc.search(/\bgetStore\s*\(/);
  assert.ok(g >= 0 && r >= 0, "PATCH route calls guardRequest and requireAdmin");
  assert.ok(g < r, "guardRequest runs before requireAdmin");
  assert.ok(s < 0 || g < s, "guardRequest runs before getStore");
});

test("export and PATCH return 401 with no-store when logged out", async () => {
  const GET = await exportGet();
  for (const kind of ["waitlist.csv", "interviews.csv", "events.csv"]) {
    const res = await GET(getReq(kind, { withCookie: false }), kindCtx(kind));
    assert.equal(res.status, 401, `${kind} logged out is 401`);
    assertNoStore(res, `401 for ${kind}`);
  }
  const forged = await GET(new Request(`${ORIGIN}/api/admin/export/waitlist.csv`, { headers: { cookie: "synell_admin=forged.token" } }), kindCtx("waitlist.csv"));
  assert.equal(forged.status, 401, "forged session is 401");

  const PATCH = await interviewPatch();
  const res = await PATCH(patchReq("whatever", { status: "done" }, { withCookie: false }), idCtx("whatever"));
  assert.equal(res.status, 401, "PATCH logged out is 401");
  assertNoStore(res, "PATCH 401");
});

test("waitlist.csv returns the CSV body with text/csv, attachment and no-store headers", async () => {
  const store = await storeMod.getStore();
  await store.addSignup({ email: "csv-reader@example.com" });
  const GET = await exportGet();
  const res = await GET(getReq("waitlist.csv"), kindCtx("waitlist.csv"));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /^text\/csv;\s*charset=utf-8$/i);
  const cd = res.headers.get("content-disposition") ?? "";
  assert.match(cd, /^attachment/i);
  assert.match(cd, /waitlist\.csv/);
  assertNoStore(res, "waitlist.csv");
  const body = await res.text();
  assert.match(body, /email/, "has the header row");
  assert.match(body, /created_at/);
  assert.ok(body.includes("csv-reader@example.com"), "includes the signup");
  assert.ok(body.includes("\r\n"), "CRLF line endings");
});

test("interviews.csv and events.csv return CSV; an unknown kind is 404 with no-store", async () => {
  const store = await storeMod.getStore();
  await store.addInterview({ name: "Csv Person", email: "csv-person@example.com", role: "parent", ageRange: "15-17" });
  const GET = await exportGet();

  const iv = await GET(getReq("interviews.csv"), kindCtx("interviews.csv"));
  assert.equal(iv.status, 200);
  assert.match(iv.headers.get("content-type") ?? "", /^text\/csv/i);
  assert.match(iv.headers.get("content-disposition") ?? "", /attachment.*interviews\.csv/i);
  assertNoStore(iv, "interviews.csv");
  const ivBody = await iv.text();
  assert.match(ivBody, /status/);
  assert.ok(ivBody.includes("csv-person@example.com"));

  const ev = await GET(getReq("events.csv"), kindCtx("events.csv"));
  assert.equal(ev.status, 200);
  assert.match(ev.headers.get("content-disposition") ?? "", /attachment.*events\.csv/i);
  assertNoStore(ev, "events.csv");
  const evBody = await ev.text();
  assert.match(evBody, /metric/);
  assert.match(evBody, /unique_visitors/);

  const bad = await GET(getReq("secrets.csv"), kindCtx("secrets.csv"));
  assert.equal(bad.status, 404, "unknown kind is 404");
  assertNoStore(bad, "unknown kind 404");
});

test("PATCH persists a valid status; bad status is 400, unknown id is 404, unguarded is 403, all no-store", async () => {
  const store = await storeMod.getStore();
  const rec = await store.addInterview({ name: "Patch Me", email: "patch-me@example.com", role: "parent", ageRange: "15-17" });
  const PATCH = await interviewPatch();

  const ok = await PATCH(patchReq(rec.id, { status: "contacted" }), idCtx(rec.id));
  assert.equal(ok.status, 200);
  assertNoStore(ok, "PATCH 200");
  const page = await store.listInterviews({ limit: 200 });
  const saved = page.items.find((i) => i.id === rec.id);
  assert.ok(saved, "interview still exists");
  assert.equal(saved.status, "contacted", "status persisted in the store");

  const done = await PATCH(patchReq(rec.id, { status: "done" }), idCtx(rec.id));
  assert.equal(done.status, 200);
  const again = (await store.listInterviews({ limit: 200 })).items.find((i) => i.id === rec.id);
  assert.equal(again.status, "done");

  for (const body of [{ status: "bogus" }, { status: "scheduled" }, {}, { status: 1 }]) {
    const res = await PATCH(patchReq(rec.id, body), idCtx(rec.id));
    assert.equal(res.status, 400, `body ${JSON.stringify(body)} is 400`);
    assertNoStore(res, "PATCH 400");
  }
  const after = (await store.listInterviews({ limit: 200 })).items.find((i) => i.id === rec.id);
  assert.equal(after.status, "done", "invalid statuses do not change the row");

  const missing = await PATCH(patchReq("no-such-id", { status: "done" }), idCtx("no-such-id"));
  assert.equal(missing.status, 404, "unknown id is 404");
  assertNoStore(missing, "PATCH 404");

  const unguarded = await PATCH(patchReq(rec.id, { status: "new" }, { drop: "x-synell-request" }), idCtx(rec.id));
  assert.equal(unguarded.status, 403, "PATCH runs the request guard");
  assertNoStore(unguarded, "PATCH 403");
  const still = (await store.listInterviews({ limit: 200 })).items.find((i) => i.id === rec.id);
  assert.equal(still.status, "done", "a guarded-out request changes nothing");
});
