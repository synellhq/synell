import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const NONCE = "YWJjZGVmZ2hpamtsbW5vcA==";

function loadAllowlist() {
  return JSON.parse(readFileSync(join(root, "src/lib/csp-allowlist.json"), "utf8"));
}

function tokens(csp, name) {
  const d = csp
    .split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith(`${name} `) || x === name);
  assert.ok(d, `CSP has ${name}`);
  return d.split(/\s+/).slice(1);
}

test("csp-allowlist.json is an array of { host, reason } entries", () => {
  const list = loadAllowlist();
  assert.ok(Array.isArray(list));
  for (const e of list) {
    assert.equal(typeof e?.host, "string");
    assert.equal(typeof e?.reason, "string");
    assert.ok(e.host.trim().length > 0, "host is non-empty");
    assert.ok(e.reason.trim().length > 0, "reason is non-empty");
    assert.doesNotMatch(e.host, /[:/]/, `host ${e.host} has no scheme or path`);
    assert.match(e.host, /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/i, `host ${e.host} is a bare hostname`);
  }
});

test("buildSecurityHeaders script-src and connect-src stay within the allow-list", async () => {
  const hosts = new Set(loadAllowlist().map((e) => e.host));
  const mod = await import(pathToFileURL(join(root, "src/lib/security-headers.ts")).href);
  for (const isProd of [true, false]) {
    const csp = mod.buildSecurityHeaders({ nonce: NONCE, isProd })["Content-Security-Policy"];
    for (const name of ["script-src", "connect-src"]) {
      const toks = tokens(csp, name);
      for (const tok of toks) {
        const ok =
          tok === "'self'" ||
          tok === `'nonce-${NONCE}'` ||
          tok === "'strict-dynamic'" ||
          (tok === "'unsafe-eval'" && !isProd) ||
          hosts.has(tok.replace(/^https:\/\//, ""));
        assert.ok(ok, `${name} token ${tok} (isProd=${isProd}) must be allow-listed`);
      }
      if (isProd) assert.ok(!toks.includes("'unsafe-eval'"), `${name} has no unsafe-eval in prod`);
    }
  }
});
