import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { randomBytes, scryptSync } from "node:crypto";
import * as nodeModule from "node:module";

const root = process.cwd();
const ORIGIN = "https://synell.example";
const PASSWORD = "correct horse battery staple";
const SECRET = "test-session-secret-placeholder-0123456789abcdef";
const SALT = randomBytes(16);
const HASH = `scrypt$${SALT.toString("base64url")}$${scryptSync(PASSWORD, SALT, 64).toString("base64url")}`;
const WRONG = "Wrong password.";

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

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

const rl = await loadTs("src/lib/rate-limit.ts");
const auth = await loadTs("src/lib/auth.ts");

const LOGIN = "app/api/admin/login/route.ts";
const LOGOUT = "app/api/admin/logout/route.ts";

async function loadRoute(rel) {
  const mod = await loadTs(rel);
  assert.equal(typeof mod.POST, "function", `${rel} exports POST`);
  return mod;
}

let ipSeq = 0;
function nextIp() {
  ipSeq += 1;
  return `192.0.2.${ipSeq}`;
}

function post(path, body, { ip, cookie, drop } = {}) {
  const h = {
    "content-type": "application/json",
    origin: ORIGIN,
    "sec-fetch-site": "same-origin",
    "x-synell-request": "1",
    "x-forwarded-for": ip ?? nextIp(),
  };
  if (cookie) h.cookie = cookie;
  if (drop) delete h[drop];
  return new Request(ORIGIN + path, { method: "POST", headers: h, body: JSON.stringify(body) });
}

async function loginCookie() {
  const { POST } = await loadRoute(LOGIN);
  const res = await POST(post("/api/admin/login", { password: PASSWORD }));
  assert.equal(res.status, 200, "login with the right password is 200");
  const sc = res.headers.get("set-cookie") ?? "";
  const m = sc.match(/(?:^|,\s*)synell_admin=([^;]+)/);
  assert.ok(m, `login sets the synell_admin cookie, got: ${sc}`);
  return { res, sc, token: decodeURIComponent(m[1]) };
}

beforeEach(() => {
  rl.__resetRateLimits();
});

test("both routes exist, run on nodejs, are force-dynamic and import env lazily", async () => {
  for (const rel of [LOGIN, LOGOUT]) {
    const src = read(rel);
    assert.doesNotMatch(src, /^\s*import\b[^;]*["'](?:@\/src\/lib\/env|(?:\.\.\/)+src\/lib\/env)["']/m, `${rel} has no top-level env import`);
    const mod = await loadRoute(rel);
    assert.equal(mod.runtime, "nodejs", `${rel} runtime`);
    assert.equal(mod.dynamic, "force-dynamic", `${rel} dynamic`);
  }
});

test("login: the right password returns 200 and sets an HttpOnly, SameSite=Strict, 8h session cookie that requireAdmin accepts", async () => {
  const { res, sc, token } = await loginCookie();
  assert.deepEqual(await res.json(), { ok: true });
  assert.match(sc, /HttpOnly/i);
  assert.match(sc, /SameSite=Strict/i);
  assert.match(sc, /Path=\//);
  assert.match(sc, /Max-Age=28800/);
  const claims = auth.verifySession(token, SECRET);
  assert.ok(claims, "cookie value is a valid signed session");
  assert.equal(claims.role, "admin");
  const ok = await auth.requireAdmin(new Request(ORIGIN + "/api/admin/x", { headers: { cookie: `synell_admin=${token}` } }));
  assert.ok(!(ok instanceof Response), "requireAdmin accepts the cookie");
});

test("login: every failure is the same 401 'Wrong password.' with no cookie", async () => {
  const { POST } = await loadRoute(LOGIN);
  let first;
  for (const body of [{ password: "nope" }, { password: "" }, {}, { password: 123 }, { password: PASSWORD + " " }, null, [], "just a string"]) {
    const res = await POST(post("/api/admin/login", body));
    assert.equal(res.status, 401, `body ${JSON.stringify(body)} is 401`);
    const t = await res.text();
    assert.deepEqual(JSON.parse(t), { error: WRONG });
    if (first === undefined) first = t;
    assert.equal(t, first, "identical body for every failure");
    assert.equal(res.headers.get("set-cookie"), null, "no cookie on failure");
  }
});

test("login: the 6th attempt from one IP within 15 minutes is a 429 even with the right password; other IPs are unaffected", async () => {
  const { POST } = await loadRoute(LOGIN);
  const ip = nextIp();
  for (let i = 0; i < 5; i++) {
    const r = await POST(post("/api/admin/login", { password: `wrong-${i}` }, { ip }));
    assert.equal(r.status, 401, `attempt ${i + 1} is 401`);
  }
  const blocked = await POST(post("/api/admin/login", { password: PASSWORD }, { ip }));
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) >= 1, "Retry-After is set");
  assert.equal(blocked.headers.get("set-cookie"), null, "no cookie when rate limited");
  const other = await POST(post("/api/admin/login", { password: PASSWORD }, { ip: nextIp() }));
  assert.equal(other.status, 200, "another IP can still log in");
});

test("login is guarded: a request without X-Synell-Request is 403 and sets no cookie", async () => {
  const { POST } = await loadRoute(LOGIN);
  const res = await POST(post("/api/admin/login", { password: PASSWORD }, { drop: "x-synell-request" }));
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("set-cookie"), null);
});

test("logout: with a valid session clears the cookie; without one it is 401", async () => {
  const { token } = await loginCookie();
  const { POST } = await loadRoute(LOGOUT);
  const res = await POST(post("/api/admin/logout", {}, { cookie: `synell_admin=${token}` }));
  assert.equal(res.status, 200);
  const sc = res.headers.get("set-cookie") ?? "";
  assert.match(sc, /(?:^|,\s*)synell_admin=/, "clears the synell_admin cookie");
  assert.match(sc, /Max-Age=0|Expires=Thu, 01 Jan 1970/i, "cookie is expired");
  assert.match(sc, /Path=\//);

  const none = await POST(post("/api/admin/logout", {}));
  assert.equal(none.status, 401, "no session is 401");
  const bad = await POST(post("/api/admin/logout", {}, { cookie: "synell_admin=forged.token" }));
  assert.equal(bad.status, 401, "forged session is 401");
  const guarded = await POST(post("/api/admin/logout", {}, { cookie: `synell_admin=${token}`, drop: "x-synell-request" }));
  assert.equal(guarded.status, 403, "logout is guarded too");
});

function walk(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name === "route.ts") out.push(p);
  }
  return out;
}

test("lint: every handler in app/api/admin/**/route.ts calls requireAdmin (login is exempt)", () => {
  const files = walk(join(root, "app", "api", "admin")).map((p) => relative(root, p).split(sep).join("/"));
  assert.ok(files.includes(LOGIN), "login route exists");
  assert.ok(files.includes(LOGOUT), "logout route exists");
  for (const rel of files) {
    if (rel === LOGIN) continue;
    const src = readFileSync(join(root, rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
    const starts = [...src.matchAll(/export\s+(?:async\s+function\s+|function\s+|const\s+)(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)];
    assert.ok(starts.length > 0, `${rel} exports at least one handler`);
    for (let i = 0; i < starts.length; i++) {
      const end = i + 1 < starts.length ? starts[i + 1].index : src.length;
      const body = src.slice(starts[i].index, end);
      assert.match(body, /\brequireAdmin\s*\(/, `${rel} ${starts[i][1]} calls requireAdmin`);
    }
  }
});
