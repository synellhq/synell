import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { parseEnv } from "../../src/lib/env-schema.ts";

const root = process.cwd();
const SALT = "test-salt-123";

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

async function load() {
  const p = join(root, "src/lib/client-ip.ts");
  assert.ok(existsSync(p), "src/lib/client-ip.ts should exist");
  const mod = await import(pathToFileURL(p).href);
  assert.equal(typeof mod.clientIpHash, "function", "exports clientIpHash");
  assert.equal(typeof mod.hashIp, "function", "exports hashIp");
  return mod;
}

test("hashIp is salted SHA-256 hex and never contains the raw IP", async () => {
  const { hashIp } = await load();
  const h = hashIp("203.0.113.7", SALT);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(hashIp("203.0.113.7", SALT), h, "deterministic");
  assert.notEqual(hashIp("203.0.113.7", "other-salt"), h, "salt changes the hash");
  assert.notEqual(hashIp("203.0.113.8", SALT), h, "ip changes the hash");
  assert.notEqual(h, createHash("sha256").update("203.0.113.7").digest("hex"), "not an unsalted hash");
  assert.ok(!h.includes("203.0.113.7"));
});

test("trusted proxy: first x-forwarded-for value wins", async () => {
  const { clientIpHash, hashIp } = await load();
  const headers = new Headers({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1", "x-real-ip": "198.51.100.2" });
  const out = clientIpHash(headers, { trustProxy: true, salt: SALT });
  assert.equal(out, hashIp("203.0.113.7", SALT));
  assert.ok(!out.includes("203.0.113.7"), "raw IP never returned");
  const single = new Headers({ "x-forwarded-for": "2001:db8::1" });
  assert.equal(clientIpHash(single, { trustProxy: true, salt: SALT }), hashIp("2001:db8::1", SALT));
});

test("untrusted proxy ignores x-forwarded-for and uses x-real-ip", async () => {
  const { clientIpHash, hashIp } = await load();
  const headers = new Headers({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "198.51.100.2" });
  assert.equal(clientIpHash(headers, { trustProxy: false, salt: SALT }), hashIp("198.51.100.2", SALT));
  const xffOnly = new Headers({ "x-forwarded-for": "203.0.113.7" });
  assert.equal(clientIpHash(xffOnly, { trustProxy: false, salt: SALT }), hashIp("unknown", SALT));
});

test("falls back to x-real-ip, then 'unknown'", async () => {
  const { clientIpHash, hashIp } = await load();
  const realOnly = new Headers({ "x-real-ip": " 198.51.100.2 " });
  assert.equal(clientIpHash(realOnly, { trustProxy: true, salt: SALT }), hashIp("198.51.100.2", SALT));
  const emptyFirst = new Headers({ "x-forwarded-for": " , 10.0.0.1", "x-real-ip": "198.51.100.2" });
  assert.equal(clientIpHash(emptyFirst, { trustProxy: true, salt: SALT }), hashIp("198.51.100.2", SALT));
  assert.equal(clientIpHash(new Headers(), { trustProxy: true, salt: SALT }), hashIp("unknown", SALT));
  assert.equal(clientIpHash(new Headers(), { trustProxy: false, salt: SALT }), hashIp("unknown", SALT));
});

test("TRUST_PROXY is a boolean env var defaulting to true", async () => {
  const empty = parseEnv({ NODE_ENV: "development" });
  assert.equal(empty.env.TRUST_PROXY, true);
  assert.equal(empty.warnings.length, 3, "no extra warning");
  for (const [v, want] of [["true", true], ["TRUE", true], ["1", true], ["false", false], ["False", false], ["0", false], ["", true]]) {
    assert.equal(parseEnv({ NODE_ENV: "development", TRUST_PROXY: v }).env.TRUST_PROXY, want, `TRUST_PROXY=${v}`);
  }
  let err;
  try {
    parseEnv({ NODE_ENV: "development", TRUST_PROXY: "maybe-XYZ" });
  } catch (e) {
    err = e;
  }
  assert.ok(err instanceof Error, "invalid TRUST_PROXY throws");
  assert.ok(err.message.includes("TRUST_PROXY"));
  assert.ok(!err.message.includes("maybe-XYZ"), "value not leaked");
});

test("docs/ENV.md documents TRUST_PROXY in the table and the template", () => {
  const doc = read("docs/ENV.md");
  const rows = doc.split(/\r?\n/).filter((l) => l.trim().startsWith("|"));
  assert.ok(rows.some((r) => r.includes("TRUST_PROXY")), "table row for TRUST_PROXY");
  const m = doc.match(/```dotenv[^\n]*\n([\s\S]*?)```/);
  assert.ok(m, "dotenv template present");
  assert.match(m[1], /^#?\s*TRUST_PROXY=/m, "template line for TRUST_PROXY");
});
