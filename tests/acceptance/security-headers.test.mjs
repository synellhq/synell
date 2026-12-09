import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

async function load() {
  const p = join(root, "src/lib/security-headers.ts");
  assert.ok(existsSync(p), "src/lib/security-headers.ts should exist");
  const mod = await import(pathToFileURL(p).href);
  for (const name of ["buildSecurityHeaders", "generateNonce", "httpsRedirectUrl"]) {
    assert.equal(typeof mod[name], "function", `security-headers.ts exports ${name}`);
  }
  return mod;
}

const NONCE = "YWJjZGVmZ2hpamtsbW5vcA==";

function lower(h) {
  const out = {};
  for (const [k, v] of Object.entries(h)) out[k.toLowerCase()] = String(v);
  return out;
}

function directives(csp) {
  return csp.split(";").map((d) => d.trim().replace(/\s+/g, " ")).filter(Boolean);
}

const PROD_CSP = [
  "default-src 'self'",
  `script-src 'self' 'nonce-${NONCE}' 'strict-dynamic'`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
];

const STATIC = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "x-frame-options": "DENY",
};

test("production headers: exact CSP with nonce, no unsafe-eval, HSTS and the static set", async () => {
  const { buildSecurityHeaders } = await load();
  const h = lower(buildSecurityHeaders({ nonce: NONCE, isProd: true }));
  assert.ok(h["content-security-policy"], "CSP present");
  assert.deepEqual(directives(h["content-security-policy"]), PROD_CSP);
  assert.ok(!h["content-security-policy"].includes("unsafe-eval"), "no unsafe-eval in prod");
  assert.equal(h["strict-transport-security"], "max-age=63072000; includeSubDomains; preload");
  for (const [k, v] of Object.entries(STATIC)) assert.equal(h[k], v, `${k} header`);
});

test("dev headers: unsafe-eval added to script-src only, no HSTS, static set kept", async () => {
  const { buildSecurityHeaders } = await load();
  const h = lower(buildSecurityHeaders({ nonce: NONCE, isProd: false }));
  const dirs = directives(h["content-security-policy"] || "");
  const script = dirs.find((d) => d.startsWith("script-src ")) || "";
  const tokens = script.split(" ");
  for (const t of ["'self'", `'nonce-${NONCE}'`, "'strict-dynamic'", "'unsafe-eval'"]) {
    assert.ok(tokens.includes(t), `dev script-src has ${t}: ${script}`);
  }
  assert.deepEqual(
    dirs.filter((d) => !d.startsWith("script-src ")),
    PROD_CSP.filter((d) => !d.startsWith("script-src ")),
    "other directives match prod"
  );
  assert.equal(h["strict-transport-security"], undefined, "no HSTS in dev");
  for (const [k, v] of Object.entries(STATIC)) assert.equal(h[k], v, `${k} header in dev`);
});

test("a nonce that could inject into the CSP is rejected", async () => {
  const { buildSecurityHeaders } = await load();
  for (const bad of ["", "abc' 'unsafe-inline", "abc;script-src *", "a b"]) {
    assert.throws(() => buildSecurityHeaders({ nonce: bad, isProd: true }), `nonce ${JSON.stringify(bad)} rejected`);
  }
});

test("generateNonce returns fresh base64 values", async () => {
  const { generateNonce } = await load();
  const seen = new Set();
  for (let i = 0; i < 20; i++) {
    const n = generateNonce();
    assert.equal(typeof n, "string");
    assert.match(n, /^[A-Za-z0-9+/]+={0,2}$/);
    assert.ok(n.length >= 16, "nonce is long enough");
    seen.add(n);
  }
  assert.equal(seen.size, 20, "every call gives a new nonce");
});

test("httpsRedirectUrl: http in prod goes to https with host, path and query kept", async () => {
  const { httpsRedirectUrl } = await load();
  const base = { host: "synell.com", isProd: true };
  assert.equal(
    httpsRedirectUrl({ ...base, proto: "http", pathname: "/a%20b/c", search: "?q=%3Cx%3E&y=1" }),
    "https://synell.com/a%20b/c?q=%3Cx%3E&y=1"
  );
  assert.equal(httpsRedirectUrl({ ...base, proto: "http", pathname: "/", search: "" }), "https://synell.com/");
  assert.equal(
    httpsRedirectUrl({ ...base, host: "synell.com:8443", proto: "HTTP", pathname: "/x", search: "" }),
    "https://synell.com:8443/x"
  );
  assert.equal(
    httpsRedirectUrl({ ...base, proto: "http, https", pathname: "/p", search: "" }),
    "https://synell.com/p",
    "first value of a comma list wins"
  );
});

test("httpsRedirectUrl: no redirect for https, missing proto or host, or in dev", async () => {
  const { httpsRedirectUrl } = await load();
  const base = { host: "synell.com", pathname: "/", search: "", isProd: true };
  for (const proto of ["https", "https,http", undefined, null, ""]) {
    assert.equal(httpsRedirectUrl({ ...base, proto }), null, `proto ${JSON.stringify(proto)}`);
  }
  assert.equal(httpsRedirectUrl({ ...base, proto: "http", isProd: false }), null, "dev never redirects");
  assert.equal(httpsRedirectUrl({ ...base, proto: "http", host: null }), null, "missing host");
});

test("middleware.ts is thin glue: nonce on forwarded request, 308 redirect, asset-only matcher", () => {
  const src = stripComments(read("middleware.ts"));
  assert.match(src, /from\s+["'](?:\.\/|@\/)src\/lib\/security-headers["']/, "uses the pure builder");
  assert.match(src, /from\s+["'](?:\.\/|@\/)src\/lib\/env["']/, "reads config via src/lib/env");
  assert.match(src, /NextResponse\.next\(\s*\{[\s\S]*?request\s*:/, "forwards modified request headers");
  assert.match(src, /x-nonce/, "sets x-nonce on the request");
  assert.match(src, /content-security-policy/i, "sets CSP on the request");
  assert.match(src, /\b308\b/, "redirects with 308");
  assert.match(src, /export\s+const\s+config/);
  const m = src.match(/matcher\s*:\s*([\s\S]*?)\}/);
  assert.ok(m, "config has a matcher");
  for (const ex of ["_next/static", "_next/image", "favicon"]) assert.ok(m[1].includes(ex), `matcher excludes ${ex}`);
  assert.doesNotMatch(src, /unsafe-eval|max-age=/, "header values live in src/lib/security-headers.ts");
});

test("layout is async and calls await headers() so Next stamps the nonce", () => {
  const src = stripComments(read("app/layout.tsx"));
  assert.match(src, /import\s*\{[^}]*\bheaders\b[^}]*\}\s*from\s*["']next\/headers["']/);
  assert.match(src, /export\s+default\s+async\s+function\s+RootLayout/);
  assert.match(src, /await\s+headers\(\s*\)/);
  assert.match(src, /next\/font/, "fonts stay self-hosted via next/font");
  assert.doesNotMatch(src, /fonts\.googleapis|fonts\.gstatic/, "no runtime Google Fonts");
});
