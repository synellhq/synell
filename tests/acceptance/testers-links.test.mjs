import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const root = process.cwd();

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      for (const s of [specifier + ".ts", specifier + "/index.ts"]) {
        try { return nextResolve(s, context); } catch {}
      }
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));

const { createTesterStore } = await import(pathToFileURL(join(root, "src/lib/testers/memory.ts")).href);

const LINKS = "src/lib/testers/links.ts";
const SCRIPT = "scripts/tester-links.mjs";

async function loadLinks() {
  const p = join(root, LINKS);
  assert.ok(existsSync(p), `${LINKS} should exist`);
  const mod = await import(pathToFileURL(p).href);
  for (const name of ["assertLinkAllowed", "createLink", "revokeLink", "LinkGateError"]) {
    assert.equal(typeof mod[name], "function", `${LINKS} exports ${name}`);
  }
  return mod;
}

function fake(over = {}) {
  return {
    timezone: "UTC",
    startDate: "2026-12-02",
    safeSpot: "desk",
    haveToThing: "reading",
    ownQuestion: "Slept well?",
    checkTimes: { morning: "09:00", afternoon: "15:00" },
    tone: "plain",
    hasAdhd: false,
    takesMeds: false,
    personLinkHash: null,
    consentVersion: "v1",
    consentedAt: "2026-12-01T00:00:00.000Z",
    isTeam: false,
    ...over,
  };
}

function newStore() {
  return createTesterStore({ now: () => new Date("2026-12-02T09:00:00.000Z") });
}

test("gate blocks non-team links by default and fails closed on non-boolean values", async () => {
  const { assertLinkAllowed, LinkGateError } = await loadLinks();
  assert.throws(() => assertLinkAllowed({ isTeam: false, open: false }), LinkGateError);
  for (const [isTeam, open] of [
    [undefined, false],
    ["true", false],
    [1, false],
    [false, "true"],
    [false, 1],
    [false, undefined],
  ]) {
    assert.throws(
      () => assertLinkAllowed({ isTeam, open }),
      (err) => err instanceof LinkGateError,
      `blocked for isTeam=${JSON.stringify(isTeam)} open=${JSON.stringify(open)}`
    );
  }
});

test("gate allows team links, and non-team links only when open is true", async () => {
  const { assertLinkAllowed } = await loadLinks();
  assert.doesNotThrow(() => assertLinkAllowed({ isTeam: true, open: false }));
  assert.doesNotThrow(() => assertLinkAllowed({ isTeam: false, open: true }));
});

test("createLink: team link resolves; blocked non-team link stores nothing; open allows non-team", async () => {
  const { createLink, LinkGateError } = await loadLinks();
  const store = newStore();

  await assert.rejects(() => createLink(store, fake({ isTeam: false }), { open: false }), LinkGateError);
  await assert.rejects(() => createLink(store, fake({ isTeam: "true" }), { open: false }), LinkGateError);
  assert.equal(await store.revokeTester("T01"), false, "a blocked create must not write a tester");

  const team = await createLink(store, fake({ isTeam: true }), { open: false });
  assert.equal(typeof team.token, "string");
  assert.equal(team.tester.isTeam, true);
  const resolved = await store.resolveToken(team.token);
  assert.ok(resolved, "team link token resolves");
  assert.equal(resolved.id, team.tester.id);

  const open = await createLink(store, fake({ isTeam: false }), { open: true });
  assert.equal(open.tester.isTeam, false);
  assert.ok(await store.resolveToken(open.token), "open non-team link resolves");
});

test("revokeLink marks the link revoked, is idempotent, and returns false for unknown or malformed ids", async () => {
  const { createLink, revokeLink } = await loadLinks();
  const store = newStore();
  const { tester, token } = await createLink(store, fake({ isTeam: true }), { open: false });
  assert.equal(await revokeLink(store, tester.id), true);
  assert.equal(await store.resolveToken(token), null, "revoked token no longer resolves");
  assert.equal(await revokeLink(store, tester.id), true, "revoking twice is fine");
  assert.equal(await revokeLink(store, "T99"), false);
  for (const bad of ["", undefined, null, 42]) {
    assert.equal(await revokeLink(store, bad), false, `malformed id ${JSON.stringify(bad)}`);
  }
});

function runScript(args, extraEnv = {}) {
  const p = join(root, SCRIPT);
  assert.ok(existsSync(p), `${SCRIPT} should exist`);
  const env = { PATH: process.env.PATH ?? "", NODE_ENV: "test", ...extraEnv };
  return spawnSync(process.execPath, [p, ...args], { cwd: root, env, encoding: "utf8", timeout: 60_000 });
}

test("script: non-team create is blocked unless TESTERS_OPEN is exactly 'true' (checked before the DB)", () => {
  for (const value of [undefined, "", "false", "1", "TRUE", " true"]) {
    const env = value === undefined ? {} : { TESTERS_OPEN: value };
    const r = runScript(["create"], env);
    assert.notEqual(r.status, 0, `TESTERS_OPEN=${JSON.stringify(value)} must fail`);
    assert.match(r.stderr, /TESTERS_OPEN/, `gate message for ${JSON.stringify(value)}`);
    assert.doesNotMatch(r.stderr, /DATABASE_URL/, "gate is checked before the database");
    assert.equal(r.stdout.includes("/t/"), false, "no link printed");
  }
  const open = runScript(["create"], { TESTERS_OPEN: "true" });
  assert.notEqual(open.status, 0, "no DATABASE_URL so it still fails");
  assert.match(open.stderr, /DATABASE_URL/, "with TESTERS_OPEN=true the gate passes and DATABASE_URL is required");
  const team = runScript(["create", "--team"]);
  assert.notEqual(team.status, 0);
  assert.match(team.stderr, /DATABASE_URL/, "team links pass the gate by default");
});

test("script: rejects unknown commands and flags", () => {
  for (const args of [[], ["frobnicate"], ["create", "--everyone"], ["revoke"]]) {
    const r = runScript(args, { TESTERS_OPEN: "true" });
    assert.notEqual(r.status, 0, `${JSON.stringify(args)} must fail`);
    assert.doesNotMatch(r.stderr, /DATABASE_URL/, `${JSON.stringify(args)} is rejected before touching the DB`);
    assert.doesNotMatch(r.stderr, /Cannot find module|ERR_MODULE_NOT_FOUND/, "script loads");
  }
});

test("script never writes to disk and does not import env.ts", () => {
  const p = join(root, SCRIPT);
  assert.ok(existsSync(p), `${SCRIPT} should exist`);
  const src = readFileSync(p, "utf8");
  assert.doesNotMatch(src, /writeFile|appendFile|createWriteStream|writeSync|mkdir/, "no fs writes");
  assert.doesNotMatch(src, /["'][^"']*src\/lib\/env(?:\.ts)?["']/, "does not import env.ts");
  assert.match(src, /TESTERS_OPEN\s*===\s*["']true["']/, "reads TESTERS_OPEN === 'true'");
});
