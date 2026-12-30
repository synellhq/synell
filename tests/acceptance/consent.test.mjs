import { test } from "node:test";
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

const PALETTE = /^(bg|text|border|outline|ring|fill|stroke|shadow|decoration|divide|from|via|to)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d/;

test("consent lib: cookie name, max age and cookie parsing", async () => {
  const c = await loadTs("src/lib/consent.ts");
  assert.equal(c.CONSENT_COOKIE, "synell_consent");
  assert.equal(c.CONSENT_MAX_AGE, 180 * 24 * 60 * 60);
  assert.equal(c.parseConsentCookie("a=1; synell_consent=granted; b=2"), "granted");
  assert.equal(c.parseConsentCookie("synell_consent=denied"), "denied");
  assert.equal(c.parseConsentCookie("synell_consent=maybe"), null);
  assert.equal(c.parseConsentCookie("xsynell_consent=granted"), null);
  assert.equal(c.parseConsentCookie(""), null);
  assert.equal(c.parseConsentCookie(null), null);
  assert.equal(c.parseConsentCookie(undefined), null);
});

test("consent lib: resolveConsent reads the cookie and treats GPC or DNT as denied", async () => {
  const c = await loadTs("src/lib/consent.ts");
  assert.equal(c.resolveConsent(new Headers()), "unset");
  assert.equal(c.resolveConsent(new Headers({ cookie: "synell_consent=granted" })), "granted");
  assert.equal(c.resolveConsent(new Headers({ cookie: "synell_consent=denied" })), "denied");
  assert.equal(c.resolveConsent(new Headers({ "sec-gpc": "1" })), "denied");
  assert.equal(c.resolveConsent(new Headers({ dnt: "1" })), "denied");
  assert.equal(c.resolveConsent(new Headers({ cookie: "synell_consent=granted", "sec-gpc": "1" })), "denied", "GPC overrides a granted cookie");
  assert.equal(c.resolveConsent(new Headers({ "sec-gpc": "0" })), "unset");
  assert.equal(c.hasPrivacySignal(new Headers({ "sec-gpc": "1" })), true);
  assert.equal(c.hasPrivacySignal(new Headers({ dnt: "1" })), true);
  assert.equal(c.hasPrivacySignal(new Headers()), false);
});

test("consent lib: parseConsentChoice and buildConsentCookie", async () => {
  const c = await loadTs("src/lib/consent.ts");
  assert.deepEqual(c.parseConsentChoice({ consent: "granted" }), { ok: true, data: { consent: "granted" } });
  assert.deepEqual(c.parseConsentChoice({ consent: "denied" }), { ok: true, data: { consent: "denied" } });
  for (const bad of [{ consent: "yes" }, {}, null, [], "granted", { consent: "denied", extra: 1 }]) {
    const r = c.parseConsentChoice(bad);
    assert.equal(r.ok, false, `${JSON.stringify(bad)} is rejected`);
    assert.ok(r.fieldErrors && typeof r.fieldErrors === "object");
  }
  const dev = c.buildConsentCookie("denied", { secure: false });
  assert.match(dev, /^synell_consent=denied(;|$)/);
  assert.match(dev, /;\s*Path=\/(;|$)/i);
  assert.match(dev, /;\s*Max-Age=15552000(;|$)/i);
  assert.match(dev, /;\s*HttpOnly(;|$)/i);
  assert.match(dev, /;\s*SameSite=Lax(;|$)/i);
  assert.doesNotMatch(dev, /;\s*Secure(;|$)/i);
  const prod = c.buildConsentCookie("granted", { secure: true });
  assert.match(prod, /^synell_consent=granted(;|$)/);
  assert.match(prod, /;\s*Secure(;|$)/i);
});

test("POST /api/consent sets the cookie for a guarded same-origin request and nothing otherwise", async () => {
  const rel = "app/api/consent/route.ts";
  const src = stripComments(read(rel));
  assert.doesNotMatch(src, /^\s*import\s+(?!type\b)[^;]*?from\s*["'][^"']*\/env(?:\.ts)?["']/m, "env is loaded lazily inside POST");
  const mod = await loadTs(rel);
  assert.equal(mod.dynamic, "force-dynamic");
  assert.equal(typeof mod.POST, "function");
  for (const m of ["GET", "PUT", "DELETE", "OPTIONS"]) assert.equal(mod[m], undefined, `no ${m} export`);

  const HEADERS = { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin", "x-synell-request": "1" };
  const mk = (body, drop) => {
    const h = { ...HEADERS };
    if (drop) delete h[drop];
    return new Request(ORIGIN + "/api/consent", { method: "POST", headers: h, body: JSON.stringify(body) });
  };

  const ok = await mod.POST(mk({ consent: "denied" }));
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get("set-cookie") ?? "";
  assert.match(cookie, /synell_consent=denied/);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.match(cookie, /Path=\//i);
  assert.match(cookie, /Max-Age=15552000/i);
  assert.doesNotMatch(cookie, /;\s*Secure(;|$)/i, "no Secure outside production");

  const granted = await mod.POST(mk({ consent: "granted" }));
  assert.equal(granted.status, 200);
  assert.match(granted.headers.get("set-cookie") ?? "", /synell_consent=granted/);

  const noMarker = await mod.POST(mk({ consent: "granted" }, "x-synell-request"));
  assert.equal(noMarker.status, 403);
  assert.equal(noMarker.headers.get("set-cookie"), null);

  const bad = await mod.POST(mk({ consent: "maybe" }));
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get("set-cookie"), null);
});

test("middleware answers GET/OPTIONS on /api/consent with 405 Allow: POST", async () => {
  const mw = await import(pathToFileURL(join(root, "middleware.ts")).href);
  const { NextRequest } = await import("next/server.js");
  for (const method of ["GET", "OPTIONS"]) {
    const res = await mw.middleware(new NextRequest(ORIGIN + "/api/consent", { method }));
    assert.ok(res, `${method} gets a response`);
    assert.equal(res.status, 405, `${method} /api/consent is 405`);
    assert.match(res.headers.get("allow") ?? "", /\bPOST\b/);
  }
});

test("ConsentBanner: client component with the exact copy, equal choices, /cookies link, posts via postJson, not a modal", () => {
  const src = stripComments(read("src/components/ConsentBanner.tsx"));
  assert.match(src, /^\s*["']use client["']/, "client component");
  assert.match(src, /We(?:'|&apos;|’|&#39;|&rsquo;)d like to count page visits to improve this site\./);
  assert.match(src, /No ads, no tracking across sites\./);
  assert.match(src, /Allow analytics/);
  assert.match(src, /\bDecline\b/);
  assert.match(src, /href=\{?["']\/cookies["']/);
  assert.match(src, /\bpostJson\b/);
  assert.match(src, /["']\/api\/consent["']/);
  assert.match(src, /data-cookie-settings/, "listens for the footer Cookie settings link");
  assert.doesNotMatch(src, /aria-modal/, "not a modal");
  assert.doesNotMatch(src, /\bfetch\s*\(/, "uses postJson, not fetch");
  const toks = src.split(/[\s"'`{}(),;<>=]+/).filter(Boolean).map((t) => t.split(":").pop());
  assert.deepEqual(toks.filter((t) => PALETTE.test(t)), [], "BRAND tokens only");
  assert.doesNotMatch(src, /\b(bg|text|border)-\[/, "no arbitrary colours");
});

test("layout resolves consent server-side and renders the banner; footer has Cookie settings", () => {
  const layout = stripComments(read("app/layout.tsx"));
  assert.match(layout, /import\s+ConsentBanner\s+from\s+["'](?:@\/src\/components|(?:\.\.\/)+src\/components)\/ConsentBanner["']/);
  assert.match(layout, /\bresolveConsent\s*\(/);
  assert.match(layout, /<ConsentBanner\b[^>]*\bconsent=\{/);
  const footer = stripComments(read("components/Footer.tsx"));
  assert.match(footer, /Cookie settings/);
  assert.match(footer, /data-cookie-settings/);
  assert.match(footer, /(?:©|&copy;) 2026 Synell/, "footer text kept");
});
