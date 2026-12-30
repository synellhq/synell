// Runs against the built app (`npm run build` first). Not part of the default gate.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import net from "node:net";

const root = process.cwd();
const TIMEOUT = 180_000;
let server;
let base;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitReady(url, deadline) {
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`next start exited with ${server.exitCode}`);
    try {
      const res = await fetch(url, { redirect: "manual" });
      await res.arrayBuffer();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("next start did not become ready in time");
}

function assertNoCors(res, label) {
  for (const k of res.headers.keys()) {
    assert.ok(!k.toLowerCase().startsWith("access-control-"), `${label}: unexpected CORS header ${k}`);
  }
}

before(
  async () => {
    assert.ok(existsSync(join(root, ".next/BUILD_ID")), "run npm run build first");
    const port = await freePort();
    base = `http://localhost:${port}`;
    server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
      cwd: root,
      env: { ...process.env, NODE_ENV: "production", SITE_URL: base, STORAGE_DRIVER: "memory" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout.resume();
    server.stderr.resume();
    await waitReady(base + "/", Date.now() + TIMEOUT);
  },
  { timeout: TIMEOUT }
);

after(() => {
  if (server && server.exitCode === null) server.kill("SIGTERM");
});

test(
  "cross-site POST /api/waitlist is rejected with 403",
  async () => {
    const res = await fetch(base + "/api/waitlist", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
        "Sec-Fetch-Site": "cross-site",
        "X-Synell-Request": "1",
      },
      body: JSON.stringify({ email: "evil@example.com" }),
    });
    assert.equal(res.status, 403);
    assertNoCors(res, "cross-site POST");
  },
  { timeout: TIMEOUT }
);

test(
  "OPTIONS /api/waitlist is 405 with no CORS headers",
  async () => {
    const res = await fetch(base + "/api/waitlist", {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
    });
    assert.equal(res.status, 405);
    assertNoCors(res, "OPTIONS");
  },
  { timeout: TIMEOUT }
);

test(
  "GET /api/interview is 405 with Allow: POST",
  async () => {
    const res = await fetch(base + "/api/interview");
    assert.equal(res.status, 405);
    assert.match(res.headers.get("allow") ?? "", /\bPOST\b/);
    assertNoCors(res, "GET");
  },
  { timeout: TIMEOUT }
);
