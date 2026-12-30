import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const ALLOWLIST = "src/lib/csp-allowlist.json";
const NONCE = "YWJjZGVmZ2hpamtsbW5vcA==";

const BANNED = [
  "connect.facebook.net",
  "googletagmanager.com",
  "google-analytics.com",
  "analytics.tiktok.com",
  "sc-static.net",
  "snap.licdn.com",
  "cdn.amplitude.com",
  "cdn.mxpnl.com",
];
const SCAN_DIRS = ["app", "components", "src", "public"];
const TEXT_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css", ".svg", ".html", ".txt", ".md", ".xml", ".webmanifest"]);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (TEXT_EXT.has(extname(p).toLowerCase())) out.push(p);
  }
  return out;
}

function loadAllowlist() {
  const p = join(root, ALLOWLIST);
  assert.ok(existsSync(p), `${ALLOWLIST} should exist`);
  const data = JSON.parse(readFileSync(p, "utf8"));
  assert.ok(Array.isArray(data), "allow-list is a JSON array");
  return data;
}

function directiveTokens(csp, name) {
  const d = csp.split(";").map((x) => x.trim()).find((x) => x.startsWith(`${name} `) || x === name);
  assert.ok(d, `CSP has ${name}`);
  return d.split(/\s+/).slice(1);
}

test("csp-allowlist.json is an array of { host, reason } entries", () => {
  const list = loadAllowlist();
  for (const e of list) {
    assert.equal(typeof e?.host, "string", "entry has host");
    assert.equal(typeof e?.reason, "string", "entry has reason");
    assert.ok(e.host.trim() && e.reason.trim(), "host and reason are non-empty");
    assert.match(e.host, /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/i, `host ${e.host} is a bare hostname`);
  }
});

test("script-src and connect-src only allow self, nonce, strict-dynamic (dev unsafe-eval) or allow-listed hosts", async () => {
  const list = loadAllowlist();
  const hosts = new Set(list.map((e) => e.host));
  const mod = await import(pathToFileURL(join(root, "src/lib/security-headers.ts")).href);
  for (const isProd of [true, false]) {
    const h = mod.buildSecurityHeaders({ nonce: NONCE, isProd });
    const csp = h["Content-Security-Policy"];
    for (const name of ["script-src", "connect-src"]) {
      for (const tok of directiveTokens(csp, name)) {
        const ok =
          tok === "'self'" ||
          tok === `'nonce-${NONCE}'` ||
          tok === "'strict-dynamic'" ||
          (tok === "'unsafe-eval'" && !isProd) ||
          hosts.has(tok.replace(/^https:\/\//, ""));
        assert.ok(ok, `${name} token ${tok} (isProd=${isProd}) must be allow-listed`);
      }
    }
  }
});

test("unit test for the allow-list exists", () => {
  const p = join(root, "tests/unit/csp-allowlist.test.mjs");
  assert.ok(existsSync(p), "tests/unit/csp-allowlist.test.mjs should exist");
  const src = readFileSync(p, "utf8");
  assert.match(src, /csp-allowlist\.json/, "reads the allow-list");
  assert.match(src, /buildSecurityHeaders/, "checks buildSecurityHeaders");
});

test("no banned tracker hosts in app/, components/, src/ or public/", () => {
  const hits = [];
  for (const dir of SCAN_DIRS) {
    for (const f of walk(join(root, dir))) {
      const text = readFileSync(f, "utf8").toLowerCase();
      for (const host of BANNED) {
        if (text.includes(host)) hits.push(`${relative(root, f)}: ${host}`);
      }
    }
  }
  assert.deepEqual(hits, [], `banned tracker hosts found:\n${hits.join("\n")}`);
});
