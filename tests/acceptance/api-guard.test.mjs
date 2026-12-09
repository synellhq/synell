import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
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

const ROUTES = ["app/api/waitlist/route.ts", "app/api/interview/route.ts"];

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function stripComments(src) {
  return src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

function walk(abs) {
  if (!existsSync(abs)) return [];
  const out = [];
  for (const name of readdirSync(abs)) {
    const p = join(abs, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

async function loadRoute(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}

async function loadStore() {
  const mod = await import(pathToFileURL(join(root, "src/lib/store/index.ts")).href);
  return await mod.getStore();
}

function mkReq(path, { method = "POST", headers = {}, body } = {}) {
  const h = {
    "content-type": "application/json",
    origin: ORIGIN,
    "sec-fetch-site": "same-origin",
    "x-synell-request": "1",
    ...headers,
  };
  for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
  const init = { method, headers: h };
  if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  return new Request(ORIGIN + path, init);
}

function assertNoCors(res, label) {
  for (const k of res.headers.keys()) {
    assert.ok(!k.toLowerCase().startsWith("access-control-"), `${label}: unexpected CORS header ${k}`);
  }
}

// Must stay the FIRST test: it simulates `next build` evaluating route modules with
// NODE_ENV=production and no SITE_URL, before anything else has loaded src/lib/env.ts.
test("route modules load without SITE_URL in production (as next build does) and are force-dynamic", async () => {
  for (const rel of ROUTES) assert.ok(existsSync(join(root, rel)), `${rel} should exist`);
  const staticEnvOrStore = /^\s*import\s+(?!type\b)[^;]*?from\s*["'][^"']*\/(?:env|store|store\/index)(?:\.ts)?["']/m;
  for (const rel of ROUTES) {
    const src = stripComments(read(rel));
    assert.doesNotMatch(src, staticEnvOrStore, `${rel} must load env/store lazily inside the handler, not via a top-level import`);
  }
  const saved = { NODE_ENV: process.env.NODE_ENV, SITE_URL: process.env.SITE_URL };
  process.env.NODE_ENV = "production";
  delete process.env.SITE_URL;
  try {
    for (const rel of ROUTES) {
      let mod;
      try {
        mod = await import(pathToFileURL(join(root, rel)).href + "?build-sim");
      } catch (err) {
        assert.fail(`${rel} threw while loading with NODE_ENV=production and no SITE_URL: ${err && err.message}`);
      }
      assert.equal(mod.dynamic, "force-dynamic", `${rel} exports dynamic = "force-dynamic"`);
      assert.equal(typeof mod.POST, "function", `${rel} exports POST`);
    }
  } finally {
    process.env.NODE_ENV = saved.NODE_ENV;
    process.env.SITE_URL = saved.SITE_URL;
  }
});

test("every app/api route imports guardRequest and calls it before any body or store work", () => {
  for (const rel of ROUTES) assert.ok(existsSync(join(root, rel)), `${rel} should exist`);
  const routeFiles = walk(join(root, "app/api")).filter((f) => /[\\/]route\.(ts|tsx|js|mjs)$/.test(f));
  assert.ok(routeFiles.length >= 2, "found the API route files");
  for (const f of routeFiles) {
    const rel = relative(root, f);
    const src = stripComments(readFileSync(f, "utf8"));
    const relPosix = rel.split(/[\\/]/).join("/");
    if (
      relPosix.startsWith("app/api/admin/export/") &&
      !/export\s+(?:async\s+)?(?:function|const|let|var)\s+(?:POST|PUT|PATCH|DELETE)\b|export\s*\{[^}]*\b(?:POST|PUT|PATCH|DELETE)\b/.test(src)
    ) {
      // GET-only admin download link: requireAdmin protects it instead of guardRequest.
      const ra = src.search(/\brequireAdmin\s*\(/);
      assert.ok(ra >= 0, `${rel} calls requireAdmin`);
      const gs = src.search(/\bgetStore\s*\(/);
      if (gs >= 0) assert.ok(ra < gs, `${rel}: requireAdmin runs before getStore`);
      assert.doesNotMatch(src, /\.(?:json|text|formData|arrayBuffer|blob)\s*\(\s*\)/, `${rel} never reads the body itself`);
      assert.doesNotMatch(
        src,
        /export\s+(?:async\s+)?function\s+OPTIONS\b|export\s+(?:const|let|var)\s+OPTIONS\b|export\s*\{[^}]*\bOPTIONS\b/,
        `${rel} must not export OPTIONS`
      );
      continue;
    }
    assert.match(
      src,
      /import\s*\{[^}]*\bguardRequest\b[^}]*\}\s*from\s*["'][^"']*request-guard(?:\.ts)?["']/,
      `${rel} imports guardRequest`
    );
    const call = src.search(/\bguardRequest\s*\(/);
    assert.ok(call >= 0, `${rel} calls guardRequest`);
    for (const later of [/\bgetStore\s*\(/, /\bparse(?:Waitlist|Interview)\s*\(/]) {
      const i = src.search(later);
      if (i >= 0) assert.ok(call < i, `${rel}: guardRequest runs before ${later}`);
    }
    assert.doesNotMatch(src, /\.(?:json|text|formData|arrayBuffer|blob)\s*\(\s*\)/, `${rel} never reads the body itself`);
    assert.doesNotMatch(
      src,
      /export\s+(?:async\s+)?function\s+OPTIONS\b|export\s+(?:const|let|var)\s+OPTIONS\b|export\s*\{[^}]*\bOPTIONS\b/,
      `${rel} must not export OPTIONS`
    );
  }
});

test("no Access-Control-* header anywhere in app/api, middleware.ts or next.config.ts", () => {
  for (const rel of ROUTES) assert.ok(existsSync(join(root, rel)), `${rel} should exist`);
  const files = [...walk(join(root, "app/api")), join(root, "middleware.ts"), join(root, "next.config.ts")];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    assert.doesNotMatch(src, /Access-Control-Allow-Origin/i, `${relative(root, f)} mentions Access-Control-Allow-Origin`);
    assert.doesNotMatch(src, /Access-Control-/i, `${relative(root, f)} sets an Access-Control-* header`);
  }
});

test("route modules export POST and no other HTTP method handler", async () => {
  for (const rel of ROUTES) {
    const mod = await loadRoute(rel);
    assert.equal(typeof mod.POST, "function", `${rel} exports POST`);
    for (const m of ["GET", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]) {
      assert.equal(mod[m], undefined, `${rel} must not export ${m}`);
    }
  }
});

test("waitlist: same-origin JSON is stored; foreign cross-site requests get 403 and write nothing", async () => {
  const { POST } = await loadRoute("app/api/waitlist/route.ts");
  const store = await loadStore();
  const before = await store.countSignups();

  const foreign = await POST(
    mkReq("/api/waitlist", {
      headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      body: { email: "evil@example.com" },
    })
  );
  assert.equal(foreign.status, 403);
  assertNoCors(foreign, "foreign");

  const foreignBadJson = await POST(
    mkReq("/api/waitlist", {
      headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      body: "{not json",
    })
  );
  assert.equal(foreignBadJson.status, 403, "guard runs before any body parsing");

  const noMarker = await POST(mkReq("/api/waitlist", { headers: { "x-synell-request": null }, body: { email: "nomarker@example.com" } }));
  assert.equal(noMarker.status, 403);
  assert.equal(await store.countSignups(), before, "rejected requests write nothing");

  const ok = await POST(mkReq("/api/waitlist", { body: { email: "Parent.One@Example.com" } }));
  assert.ok(ok.status >= 200 && ok.status < 300, `valid signup is 2xx, got ${ok.status}`);
  assertNoCors(ok, "success");
  assert.equal(await store.countSignups(), before + 1, "signup stored");
});

test("waitlist: bad bodies get 4xx and write nothing", async () => {
  const { POST } = await loadRoute("app/api/waitlist/route.ts");
  const store = await loadStore();
  const before = await store.countSignups();

  assert.equal((await POST(mkReq("/api/waitlist", { body: "{oops" }))).status, 400, "invalid JSON");
  assert.equal((await POST(mkReq("/api/waitlist", { body: "" }))).status, 400, "empty body");
  assert.equal(
    (await POST(mkReq("/api/waitlist", { headers: { "content-type": "text/plain" }, body: { email: "a@b.co" } }))).status,
    415,
    "wrong content type"
  );
  const big = JSON.stringify({ email: "a@b.co", pad: "x".repeat(9000) });
  assert.equal((await POST(mkReq("/api/waitlist", { body: big }))).status, 413, "oversized body");

  const invalid = await POST(mkReq("/api/waitlist", { body: { email: "not-an-email" } }));
  assert.equal(invalid.status, 400);
  const data = await invalid.json();
  assert.equal(typeof data.fieldErrors?.email, "string", "400 carries fieldErrors.email");
  assert.equal(await store.countSignups(), before, "nothing stored");
});

test("interview: valid request is stored with the store's age label; missing consent is a 400; foreign is 403", async () => {
  const { POST } = await loadRoute("app/api/interview/route.ts");
  const store = await loadStore();
  const before = await store.countInterviews();
  const valid = { name: "Sam Parent", email: "sam.iv@example.com", role: "parent", ageRange: "under-12", consentToContact: true };

  const foreign = await POST(
    mkReq("/api/interview", { headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" }, body: valid })
  );
  assert.equal(foreign.status, 403);
  assertNoCors(foreign, "foreign interview");

  const noConsent = await POST(mkReq("/api/interview", { body: { ...valid, consentToContact: false } }));
  assert.equal(noConsent.status, 400);
  const errData = await noConsent.json();
  assert.equal(typeof errData.fieldErrors?.consentToContact, "string");
  assert.equal(await store.countInterviews(), before, "rejected requests write nothing");

  const ok = await POST(mkReq("/api/interview", { body: valid }));
  assert.ok(ok.status >= 200 && ok.status < 300, `valid interview is 2xx, got ${ok.status}`);
  assert.equal(await store.countInterviews(), before + 1);
  const list = await store.listInterviews({ limit: 100 });
  const item = list.items.find((i) => i.email === "sam.iv@example.com");
  assert.ok(item, "interview stored");
  assert.equal(item.ageRange, "Under 12", "slug mapped to the store's AgeRange label");
  assert.equal(item.role, "parent");
});

test("middleware answers OPTIONS/GET/PUT on the API routes with 405, Allow: POST and no CORS headers; POST passes", async () => {
  const mw = await import(pathToFileURL(join(root, "middleware.ts")).href);
  const { NextRequest } = await import("next/server.js");
  for (const [method, path] of [
    ["OPTIONS", "/api/waitlist"],
    ["OPTIONS", "/api/interview"],
    ["GET", "/api/interview"],
    ["PUT", "/api/waitlist"],
  ]) {
    const res = await mw.middleware(new NextRequest(ORIGIN + path, { method, headers: { origin: "https://evil.example" } }));
    assert.ok(res, `${method} ${path} gets a response`);
    assert.equal(res.status, 405, `${method} ${path} is 405`);
    assert.match(res.headers.get("allow") ?? "", /\bPOST\b/, `${method} ${path} has Allow: POST`);
    assertNoCors(res, `${method} ${path}`);
  }
  const post = await mw.middleware(
    new NextRequest(ORIGIN + "/api/waitlist", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: "{}",
    })
  );
  assert.notEqual(post.status, 405, "POST is passed through to the route");
});

test("forms post through postJson with a disabled button while submitting", () => {
  const wl = stripComments(read("components/WaitlistForm.tsx"));
  const iv = stripComments(read("components/InterviewForm.tsx"));
  const importRe = /import\s*\{[^}]*\bpostJson\b[^}]*\}\s*from\s*["'](?:@\/src\/lib\/client\/post|(?:\.\.\/)+src\/lib\/client\/post)["']/;
  assert.match(wl, importRe, "WaitlistForm imports postJson");
  assert.match(iv, importRe, "InterviewForm imports postJson");
  assert.match(wl, /postJson\s*(?:<[^>]*>)?\(\s*["']\/api\/waitlist["']/, "WaitlistForm posts to /api/waitlist");
  assert.match(iv, /postJson\s*(?:<[^>]*>)?\(\s*["']\/api\/interview["']/, "InterviewForm posts to /api/interview");
  for (const [name, src] of [["WaitlistForm", wl], ["InterviewForm", iv]]) {
    assert.match(src, /\bPostJsonError\b/, `${name} handles PostJsonError`);
    assert.match(src, /disabled=\{/, `${name} disables the button while submitting`);
    assert.match(src, /\bfinally\b/, `${name} clears the loading state in finally`);
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${name} does not call fetch directly`);
  }
  assert.match(iv, /consentToContact/, "InterviewForm sends consentToContact");
  assert.match(iv, /type=["']checkbox["']/, "InterviewForm has a consent checkbox");
});

test("server test for the built app exists and covers cross-site 403 and OPTIONS 405", () => {
  const src = read("tests/server/api-guard.test.mjs");
  assert.match(src, /node:test/);
  assert.match(src, /cross-site/i);
  assert.match(src, /OPTIONS/);
  assert.match(src, /\b403\b/);
  assert.match(src, /\b405\b/);
  assert.match(src, /access-control-/i);
});
