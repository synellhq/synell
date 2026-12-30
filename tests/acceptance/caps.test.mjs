import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const HOUR = 60 * 60 * 1000;

async function load() {
  const p = join(root, "src/lib/caps.ts");
  assert.ok(existsSync(p), "src/lib/caps.ts should exist");
  const mod = await import(pathToFileURL(p).href);
  for (const n of ["consumeDaily", "allowConfirmationEmail", "__resetCaps"]) {
    assert.equal(typeof mod[n], "function", `caps.ts exports ${n}`);
  }
  mod.__resetCaps();
  return mod;
}

let calls;
beforeEach(() => {
  calls = [];
  for (const m of ["log", "info", "warn", "error"]) {
    mock.method(console, m, (...args) => {
      calls.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
    });
  }
});

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

function capLogs(kind) {
  return calls.filter((c) => c.includes("cap_reached") && c.includes(kind)).length;
}

test("consumeDaily stops at the cap and logs cap_reached once", async () => {
  const { consumeDaily } = await load();
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-09T12:00:00.000Z") });
  for (let i = 0; i < 3; i++) assert.equal(await consumeDaily("signup", 3), true, `attempt ${i + 1} allowed`);
  assert.equal(await consumeDaily("signup", 3), false, "cap+1 skipped");
  assert.equal(await consumeDaily("signup", 3), false);
  assert.equal(await consumeDaily("signup", 3), false);
  assert.equal(capLogs("signup"), 1, "cap_reached logged exactly once");
  assert.equal(await consumeDaily("event", 2), true, "kinds are tracked independently");
  assert.equal(capLogs("event"), 0);
});

test("counts reset at the next UTC day and cap_reached logs again", async () => {
  const { consumeDaily } = await load();
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-09T23:59:59.999Z") });
  assert.equal(await consumeDaily("email", 1), true);
  assert.equal(await consumeDaily("email", 1), false);
  assert.equal(capLogs("email"), 1);
  mock.timers.setTime(Date.parse("2026-12-10T00:00:00.000Z"));
  assert.equal(await consumeDaily("email", 1), true, "new UTC day resets the count");
  assert.equal(await consumeDaily("email", 1), false);
  assert.equal(await consumeDaily("email", 1), false);
  assert.equal(capLogs("email"), 2, "logged once per day");
});

test("an explicit now argument picks the UTC day bucket", async () => {
  const { consumeDaily } = await load();
  assert.equal(await consumeDaily("event", 1, new Date("2026-01-01T10:00:00.000Z")), true);
  assert.equal(await consumeDaily("event", 1, new Date("2026-01-01T23:00:00.000Z")), false);
  assert.equal(await consumeDaily("event", 1, new Date("2026-01-02T00:00:00.000Z")), true);
});

test("cap 0 and invalid caps block without throwing", async () => {
  const { consumeDaily } = await load();
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-09T08:00:00.000Z") });
  assert.equal(await consumeDaily("signup", 0), false);
  assert.equal(await consumeDaily("signup", 0), false);
  assert.equal(capLogs("signup"), 1);
  await assert.doesNotReject(() => consumeDaily("event", Number.NaN));
  assert.equal(await consumeDaily("event", Number.NaN), false);
  assert.equal(await consumeDaily("email", -1), false);
});

test("one confirmation email per address per 24h, normalised, raw address never logged", async () => {
  const { allowConfirmationEmail } = await load();
  const t0 = Date.parse("2026-12-09T10:00:00.000Z");
  mock.timers.enable({ apis: ["Date"], now: t0 });
  assert.equal(await allowConfirmationEmail(" Ana@Example.com "), true);
  assert.equal(await allowConfirmationEmail("ana@example.com"), false, "same address after normalising");
  assert.equal(await allowConfirmationEmail("bob@example.com"), true, "other address unaffected");
  mock.timers.setTime(t0 + 23 * HOUR);
  assert.equal(await allowConfirmationEmail("ana@example.com"), false);
  mock.timers.setTime(t0 + 24 * HOUR - 1);
  assert.equal(await allowConfirmationEmail("ANA@example.com"), false);
  mock.timers.setTime(t0 + 24 * HOUR);
  assert.equal(await allowConfirmationEmail("ana@example.com"), true, "allowed again at exactly 24h");
  assert.equal(await allowConfirmationEmail("ana@example.com"), false);
  assert.equal(await allowConfirmationEmail("ana@example.com", new Date(t0 + 48 * HOUR)), true, "explicit now works");
  assert.ok(!calls.some((c) => /ana@example\.com|bob@example\.com/i.test(c)), "raw address never logged");
});
