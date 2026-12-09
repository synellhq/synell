import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { scryptSync, createHmac } from "node:crypto";
import * as nodeModule from "node:module";

const root = process.cwd();
const ORIGIN = "https://synell.example";

const SECRET = "acceptance-session-key-".padEnd(48, "x");
const PASSWORD = "correct horse battery staple";
const SALT = Buffer.alloc(16, 7);
const KEY = scryptSync(PASSWORD, SALT, 64);
const HASH = `scrypt$${SALT.toString("base64url")}$${KEY.toString("base64url")}`;

for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY", "EMAIL_FROM", "EMAIL_DAILY_CAP", "SIGNUP_DAILY_CAP", "EVENTS_DAILY_CAP", "TRUST_PROXY"]) {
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
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));
assert.equal(typeof nodeModule.registerHooks, "function");

const REL = "src/lib/auth.ts";
const T0 = Date.parse("2026-12-09T12:00:00.000Z");
const IAT0 = Math.floor(T0 / 1000);
const TTL = 8 * 60 * 60;

async function auth() {
  const p = join(root, REL);
  assert.ok(existsSync(p), `${REL} should exist`);
  const mod = await import(pathToFileURL(p).href);
  for (const name of ["verifyPassword", "signSession", "verifySession", "adminCookie", "requireAdminWith", "requireAdmin", "isAdminConfigured"]) {
    assert.equal(typeof mod[name], "function", `auth.ts exports ${name}`);
  }
  return mod;
}

function forge(payload, secret, raw) {
  const p = Buffer.from(raw ?? JSON.stringify(payload)).toString("base64url");
  const s = createHmac("sha256", secret).update(p).digest("base64url");
  return `${p}.${s}`;
}

function withCookie(cookie) {
  const headers = cookie === undefined ? {} : { cookie };
  return new Request(ORIGIN + "/admin", { headers });
}

test("auth.ts has no React, no top-level env import, and uses timingSafeEqual", async () => {
  await auth();
  const src = readFileSync(join(root, REL), "utf8");
  assert.doesNotMatch(src, /from\s*["']react["']/, "no React");
  assert.doesNotMatch(src, /^\s*import\s+(?!type\b)[^;]*?from\s*["'][^"']*\/env(?:\.ts)?["']/m, "env is imported lazily, not at top level");
  assert.match(src, /timingSafeEqual/);
  assert.match(src, /scrypt/);
});

test("verifyPassword accepts the right password for the scrypt$salt$key format and rejects everything else without throwing", async () => {
  const { verifyPassword } = await auth();
  assert.equal(await verifyPassword(PASSWORD, HASH), true);
  assert.equal(await verifyPassword("wrong password", HASH), false);
  assert.equal(await verifyPassword(PASSWORD + " ", HASH), false);
  const salt = SALT.toString("base64url");
  const key = KEY.toString("base64url");
  const malformed = [
    "",
    undefined,
    null,
    42,
    "bcrypt$" + salt + "$" + key,
    "scrypt$",
    "scrypt$" + salt,
    `scrypt$${salt}$${key}$extra`,
    `scrypt$$${key}`,
    `scrypt$${salt}$`,
    "scrypt$!!!$???",
    `scrypt$${salt}$${KEY.subarray(0, 32).toString("base64url")}`,
  ];
  for (const stored of malformed) {
    let out;
    await assert.doesNotReject(async () => {
      out = await verifyPassword(PASSWORD, stored);
    }, `stored=${String(stored)} must not throw`);
    assert.equal(out, false, `stored=${String(stored)} is rejected`);
  }
  for (const pw of [undefined, null, 123, {}]) {
    let out;
    await assert.doesNotReject(async () => {
      out = await verifyPassword(pw, HASH);
    });
    assert.equal(out, false, `password=${String(pw)} is rejected`);
  }
});

test("signSession/verifySession: 8h admin token with random id; expires exactly at 8h", async () => {
  const { signSession, verifySession } = await auth();
  const token = signSession(SECRET, T0);
  assert.equal(typeof token, "string");
  assert.equal(token.split(".").length, 2, "payload.signature");
  const claims = verifySession(token, SECRET, T0);
  assert.ok(claims, "fresh token verifies");
  assert.equal(claims.role, "admin");
  assert.equal(claims.iat, IAT0);
  assert.equal(claims.exp, IAT0 + TTL);
  assert.equal(typeof claims.id, "string");
  assert.ok(claims.id.length >= 16, "random id");
  assert.notEqual(signSession(SECRET, T0), token, "ids differ between tokens");
  assert.ok(verifySession(token, SECRET, T0 + TTL * 1000 - 1000), "valid 1s before expiry");
  assert.equal(verifySession(token, SECRET, T0 + TTL * 1000), null, "expired at 8h");
  assert.throws(() => signSession("", T0), "empty secret refuses to sign");
});

test("verifySession rejects tampering, wrong secrets, bad shapes and junk without throwing", async () => {
  const { signSession, verifySession } = await auth();
  const token = signSession(SECRET, T0);
  const [p, s] = token.split(".");

  const flipped = (s[0] === "A" ? "B" : "A") + s.slice(1);
  const payload = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  const tamperedPayload = Buffer.from(JSON.stringify({ ...payload, exp: payload.exp + 3600 })).toString("base64url");
  const good = { iat: IAT0, exp: IAT0 + TTL, role: "admin", id: "abcdefghijklmnopqrstuv" };

  const cases = [
    ["tampered signature", `${p}.${flipped}`],
    ["tampered payload", `${tamperedPayload}.${s}`],
    ["wrong secret", forge(good, "another-secret-".padEnd(48, "y"))],
    ["empty", ""],
    ["three segments", `${p}.${s}.x`],
    ["one segment", p],
    ["not base64", "!!!.???"],
    ["role user", forge({ ...good, role: "user" }, SECRET)],
    ["missing exp", forge({ iat: IAT0, role: "admin", id: good.id }, SECRET)],
    ["missing id", forge({ iat: IAT0, exp: IAT0 + TTL, role: "admin" }, SECRET)],
    ["lifetime over 8h", forge({ ...good, exp: IAT0 + 10 * 24 * 3600 }, SECRET)],
    ["not JSON", forge(null, SECRET, "not json at all")],
    ["JSON array", forge([1, 2], SECRET)],
    ["undefined", undefined],
    ["null", null],
    ["number", 123],
  ];
  for (const [label, tok] of cases) {
    let out;
    assert.doesNotThrow(() => {
      out = verifySession(tok, SECRET, T0);
    }, `${label} must not throw`);
    assert.equal(out, null, `${label} is rejected`);
  }

  const forged = verifySession(forge(good, SECRET), SECRET, T0);
  assert.ok(forged, "a correctly signed token in the documented format verifies");
  assert.equal(forged.role, "admin");

  const emptySigned = forge(good, "");
  assert.equal(verifySession(emptySigned, "", T0), null, "empty secret never verifies");
  assert.equal(verifySession(emptySigned, SECRET, T0), null);
});

test("adminCookie: __Host- strict cookie in production, synell_admin without Secure otherwise", async () => {
  const { adminCookie } = await auth();
  const prod = adminCookie("production");
  assert.equal(prod.name, "__Host-synell_admin");
  assert.equal(prod.options.secure, true);
  assert.equal(prod.options.httpOnly, true);
  assert.equal(String(prod.options.sameSite).toLowerCase(), "strict");
  assert.equal(prod.options.path, "/");
  assert.equal(prod.options.maxAge, TTL);
  assert.equal(prod.options.domain, undefined, "no Domain on a __Host- cookie");
  for (const envName of ["development", "test"]) {
    const dev = adminCookie(envName);
    assert.equal(dev.name, "synell_admin", `${envName} cookie name`);
    assert.equal(dev.options.secure, false, `${envName} is not Secure`);
    assert.equal(dev.options.httpOnly, true);
    assert.equal(dev.options.path, "/");
    assert.equal(dev.options.maxAge, TTL);
  }
});

test("requireAdminWith: denies when unconfigured, 401 on missing/bad/expired cookie, claims on a valid one", async () => {
  const { requireAdminWith, signSession } = await auth();
  const devCfg = { secret: SECRET, passwordHash: HASH, nodeEnv: "test" };
  const token = signSession(SECRET, T0);

  const unconfigured = await requireAdminWith(withCookie(`synell_admin=${forge({ iat: IAT0, exp: IAT0 + TTL, role: "admin", id: "abcdefghijklmnopqrstuv" }, "")}`), { secret: undefined, passwordHash: undefined, nodeEnv: "test" }, T0);
  assert.ok(unconfigured instanceof Response, "unconfigured admin is denied with a Response");
  assert.ok([401, 404].includes(unconfigured.status), `unconfigured status ${unconfigured.status}`);

  const none = await requireAdminWith(withCookie(undefined), devCfg, T0);
  assert.ok(none instanceof Response);
  assert.equal(none.status, 401);

  const ok = await requireAdminWith(withCookie(`a=1; synell_admin=${token}; b=2`), devCfg, T0);
  assert.ok(!(ok instanceof Response), "valid cookie passes");
  assert.equal(ok.role, "admin");

  const bad = await requireAdminWith(withCookie(`synell_admin=${token}x`), devCfg, T0);
  assert.ok(bad instanceof Response);
  assert.equal(bad.status, 401);

  const expired = await requireAdminWith(withCookie(`synell_admin=${token}`), devCfg, T0 + TTL * 1000);
  assert.ok(expired instanceof Response);
  assert.equal(expired.status, 401);

  const prodCfg = { ...devCfg, nodeEnv: "production" };
  const wrongName = await requireAdminWith(withCookie(`synell_admin=${token}`), prodCfg, T0);
  assert.ok(wrongName instanceof Response, "production only reads __Host-synell_admin");
  assert.equal(wrongName.status, 401);
  const prodOk = await requireAdminWith(withCookie(`__Host-synell_admin=${token}`), prodCfg, T0);
  assert.ok(!(prodOk instanceof Response));
  assert.equal(prodOk.role, "admin");
});

test("env-bound wrappers: isAdminConfigured and requireAdmin read env.ts lazily", async () => {
  const { isAdminConfigured, requireAdmin, signSession } = await auth();
  assert.equal(await isAdminConfigured(), true);
  const none = await requireAdmin(withCookie(undefined));
  assert.ok(none instanceof Response);
  assert.equal(none.status, 401);
  const ok = await requireAdmin(withCookie(`synell_admin=${signSession(SECRET)}`));
  assert.ok(!(ok instanceof Response), "valid session from env secret passes");
  assert.equal(ok.role, "admin");
});
