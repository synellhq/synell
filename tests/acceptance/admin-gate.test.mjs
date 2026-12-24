import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { randomBytes, scryptSync } from "node:crypto";
import * as nodeModule from "node:module";

const root = process.cwd();
const ORIGIN = "https://synell.example";
const PASSWORD = "correct horse battery staple";
const SECRET = "test-session-secret-placeholder-0123456789abcdef";
const SALT = randomBytes(16);
const HASH = `scrypt$${SALT.toString("base64url")}$${scryptSync(PASSWORD, SALT, 64).toString("base64url")}`;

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

async function loadTs(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}

const auth = await loadTs("src/lib/auth.ts");
const mw = await loadTs("middleware.ts");
const { NextRequest } = await import("next/server.js");

function req(path, { method = "GET", cookie } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  return new NextRequest(ORIGIN + path, { method, headers });
}

function passed(res) {
  return res.status === 200 && res.headers.get("x-middleware-next") === "1" && !res.headers.get("location");
}

function assertLoginRedirect(res, label) {
  assert.ok([302, 303, 307, 308].includes(res.status), `${label}: redirect status, got ${res.status}`);
  const loc = res.headers.get("location");
  assert.ok(loc, `${label}: has a location header`);
  assert.equal(new URL(loc, ORIGIN).pathname, "/admin/login", `${label}: redirects to /admin/login`);
  assert.ok(res.headers.get("content-security-policy"), `${label}: redirect carries the security headers`);
}

const validCookie = () => `synell_admin=${auth.signSession(SECRET)}`;

test("unauthenticated /admin pages redirect to /admin/login with security headers", async () => {
  for (const path of ["/admin", "/admin/", "/admin/waitlist", "/admin/deep/page"]) {
    assertLoginRedirect(await mw.middleware(req(path)), path);
  }
});

test("invalid, forged, wrong-secret or expired sessions are treated as unauthenticated", async () => {
  const token = auth.signSession(SECRET);
  const [p, s] = token.split(".");
  const flipped = s.slice(0, -1) + (s.endsWith("A") ? "B" : "A");
  const cases = {
    forged: "synell_admin=forged.token",
    tampered: `synell_admin=${p}.${flipped}`,
    wrongSecret: `synell_admin=${auth.signSession("another-secret-placeholder-0123456789abcdefgh")}`,
    expired: `synell_admin=${auth.signSession(SECRET, Date.now() - 9 * 3600 * 1000)}`,
    wrongName: `__Host-synell_admin=${token}`,
  };
  for (const [label, cookie] of Object.entries(cases)) {
    assertLoginRedirect(await mw.middleware(req("/admin", { cookie })), label);
    const api = await mw.middleware(req("/api/admin/stats", { cookie }));
    assert.equal(api.status, 401, `${label}: API is 401`);
  }
});

test("/admin/login is reachable without a session and is no-store", async () => {
  const res = await mw.middleware(req("/admin/login"));
  assert.ok(passed(res), `login page passes through, got ${res.status}`);
  assert.match(res.headers.get("cache-control") ?? "", /no-store/, "login page is no-store");
  assert.ok(res.headers.get("content-security-policy"), "security headers kept");
});

test("a valid session cookie lets /admin through with Cache-Control: no-store", async () => {
  for (const path of ["/admin", "/admin/waitlist"]) {
    const res = await mw.middleware(req(path, { cookie: validCookie() }));
    assert.ok(passed(res), `${path} passes with a valid session, got ${res.status}`);
    assert.match(res.headers.get("cache-control") ?? "", /no-store/, `${path} is no-store`);
    assert.ok(res.headers.get("content-security-policy"), `${path} keeps security headers`);
  }
});

test("unauthenticated /api/admin/* returns 401 JSON; login and logout are exempt; valid session passes", async () => {
  for (const [method, path] of [["GET", "/api/admin/stats"], ["POST", "/api/admin/export"], ["GET", "/api/admin/waitlist/csv"]]) {
    const res = await mw.middleware(req(path, { method }));
    assert.equal(res.status, 401, `${method} ${path} is 401`);
    assert.match(res.headers.get("content-type") ?? "", /application\/json/, `${path} is JSON`);
    const body = await res.json();
    assert.equal(typeof body.error, "string", "401 body has an error string");
    assert.equal(res.headers.get("location"), null, "API is not redirected");
    assert.ok(res.headers.get("content-security-policy"), "401 carries security headers");
  }
  for (const path of ["/api/admin/login", "/api/admin/logout"]) {
    const res = await mw.middleware(req(path, { method: "POST" }));
    assert.ok(passed(res), `${path} is not gated, got ${res.status}`);
  }
  const ok = await mw.middleware(req("/api/admin/stats", { cookie: validCookie() }));
  assert.ok(passed(ok), `valid session passes the API gate, got ${ok.status}`);
});

test("other routes keep their behaviour", async () => {
  const home = await mw.middleware(req("/"));
  assert.ok(passed(home), "home passes");
  assert.ok(home.headers.get("content-security-policy"), "home has CSP");
  const lookalike = await mw.middleware(req("/administration"));
  assert.ok(passed(lookalike), "/administration is not gated");
  const get = await mw.middleware(req("/api/waitlist"));
  assert.equal(get.status, 405, "POST-only API still 405 on GET");
});

test("middleware and auth-edge are Edge-safe: no node:crypto, no Buffer, no src/lib/auth import", () => {
  const mwSrc = stripComments(read("middleware.ts"));
  assert.doesNotMatch(mwSrc, /["'][^"']*src\/lib\/auth["']/, "middleware does not import src/lib/auth");
  assert.match(mwSrc, /src\/lib\/auth-edge["']/, "middleware uses src/lib/auth-edge");
  const edge = stripComments(read("src/lib/auth-edge.ts"));
  for (const [name, src] of [["middleware.ts", mwSrc], ["src/lib/auth-edge.ts", edge]]) {
    assert.doesNotMatch(src, /node:crypto|["']crypto["']/, `${name} has no node crypto import`);
    assert.doesNotMatch(src, /\bBuffer\b/, `${name} does not use Buffer`);
  }
  assert.match(edge, /crypto\.subtle/, "auth-edge uses Web Crypto");
});

test("verifySessionEdge accepts tokens from signSession and rejects bad ones", async () => {
  assert.ok(existsSync(join(root, "src/lib/auth-edge.ts")), "src/lib/auth-edge.ts exists");
  const edge = await loadTs("src/lib/auth-edge.ts");
  assert.equal(typeof edge.verifySessionEdge, "function", "exports verifySessionEdge");
  const now = Date.now();
  const token = auth.signSession(SECRET, now);
  const claims = await edge.verifySessionEdge(token, SECRET, now);
  assert.ok(claims, "valid token verifies");
  assert.equal(claims.role, "admin");
  assert.deepEqual(claims, auth.verifySession(token, SECRET, now), "same claims as verifySession");
  assert.equal(await edge.verifySessionEdge(token, SECRET + "x", now), null, "wrong secret");
  assert.equal(await edge.verifySessionEdge(token, SECRET, now + 8 * 3600 * 1000 + 1000), null, "expired");
  assert.equal(await edge.verifySessionEdge(token + "x", SECRET, now), null, "tampered");
  for (const bad of [undefined, null, 42, "", "a.b.c", "nodot"]) {
    assert.equal(await edge.verifySessionEdge(bad, SECRET, now), null, `rejects ${JSON.stringify(bad)}`);
  }
  assert.equal(await edge.verifySessionEdge(token, "", now), null, "empty secret");
});

test("admin layout sets robots noindex", () => {
  const src = stripComments(read("app/admin/layout.tsx"));
  assert.match(src, /export\s+const\s+metadata/, "exports metadata");
  assert.match(src, /robots\s*:\s*\{[^}]*index\s*:\s*false/, "robots index:false");
  assert.match(src, /children/, "renders children");
});

test("login page: one h1, force-dynamic, checks isAdminConfigured and renders AdminLoginForm", () => {
  const src = stripComments(read("app/admin/login/page.tsx"));
  const form = stripComments(read("components/AdminLoginForm.tsx"));
  assert.equal((src.match(/<h1\b/g) || []).length + (form.match(/<h1\b/g) || []).length, 1, "exactly one h1");
  assert.match(src, /export\s+const\s+dynamic\s*=\s*["']force-dynamic["']/, "login page is force-dynamic");
  assert.match(src, /isAdminConfigured\s*\(/, "calls isAdminConfigured");
  assert.match(src, /<AdminLoginForm\b/, "renders AdminLoginForm");
  assert.doesNotMatch(src, /^\s*["']use client["']/, "page is a server component");
});

test("AdminLoginForm posts the password as JSON via postJson and handles the unconfigured state", () => {
  const form = stripComments(read("components/AdminLoginForm.tsx"));
  assert.match(form, /^\s*["']use client["']/, "client component");
  assert.match(form, /import\s*\{[^}]*\bpostJson\b[^}]*\}\s*from\s*["'](?:@\/src\/lib\/client\/post|(?:\.\.\/)+src\/lib\/client\/post)["']/, "imports postJson");
  assert.match(form, /postJson\s*(?:<[^>]*>)?\(\s*["']\/api\/admin\/login["']/, "posts to /api/admin/login");
  assert.match(form, /\bpassword\b/, "sends a password field");
  assert.match(form, /type=["']password["']/, "password input");
  assert.match(form, /<label\b/, "visible label");
  assert.match(form, /\bdisabled=/, "controls can be disabled");
  assert.match(form, /Admin is not configured/, "unconfigured message");
  assert.match(form, /role=["']alert["']/, "errors announced");
  assert.doesNotMatch(form, /\bfetch\(/, "no raw fetch");
});

test("admin placeholder page exists with one h1", () => {
  const src = stripComments(read("app/admin/page.tsx"));
  assert.match(src, /export\s+default\s+(?:async\s+)?function/, "default export page");
  assert.equal((src.match(/<h1\b/g) || []).length, 1, "one h1");
});
