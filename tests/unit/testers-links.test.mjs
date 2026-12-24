import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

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
const { assertLinkAllowed, createLink, revokeLink, LinkGateError } = await import(
  pathToFileURL(join(root, "src/lib/testers/links.ts")).href
);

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

test("gate blocks non-team links by default", () => {
  assert.throws(() => assertLinkAllowed({ isTeam: false, open: false }), LinkGateError);
  try {
    assertLinkAllowed({ isTeam: false, open: false });
  } catch (err) {
    assert.equal(err.name, "LinkGateError");
    assert.match(err.message, /TESTERS_OPEN/);
  }
});

test("gate allows team links", () => {
  assert.doesNotThrow(() => assertLinkAllowed({ isTeam: true, open: false }));
  assert.doesNotThrow(() => assertLinkAllowed({ isTeam: true, open: undefined }));
});

test("non-team links pass only when open is strictly true", () => {
  assert.doesNotThrow(() => assertLinkAllowed({ isTeam: false, open: true }));
  for (const open of ["true", "TRUE", 1, "1", undefined, null, {}, []]) {
    assert.throws(() => assertLinkAllowed({ isTeam: false, open }), LinkGateError, `open=${JSON.stringify(open)}`);
  }
  for (const isTeam of ["true", 1, undefined, null, {}]) {
    assert.throws(() => assertLinkAllowed({ isTeam, open: false }), LinkGateError, `isTeam=${JSON.stringify(isTeam)}`);
  }
});

test("createLink stores nothing when blocked", async () => {
  let calls = 0;
  const store = newStore();
  const spy = { ...store, createTester: async (input) => (calls++, store.createTester(input)) };
  await assert.rejects(() => createLink(spy, fake({ isTeam: false }), { open: false }), LinkGateError);
  await assert.rejects(() => createLink(spy, fake({ isTeam: "true" }), { open: "true" }), LinkGateError);
  assert.equal(calls, 0);
  assert.equal(await store.revokeTester("T01"), false);
});

test("createLink coerces isTeam to a strict boolean", async () => {
  const store = newStore();
  const { tester, token } = await createLink(store, fake({ isTeam: "yes" }), { open: true });
  assert.equal(tester.isTeam, false);
  assert.ok(await store.resolveToken(token));
});

test("revokeLink marks the link revoked", async () => {
  const store = newStore();
  const { tester, token } = await createLink(store, fake({ isTeam: true }), { open: false });
  assert.ok(await store.resolveToken(token));
  assert.equal(await revokeLink(store, tester.id), true);
  assert.equal(await store.resolveToken(token), null);
});

test("revokeLink is idempotent; unknown or malformed ids return false", async () => {
  const store = newStore();
  const { tester } = await createLink(store, fake({ isTeam: true }), { open: false });
  assert.equal(await revokeLink(store, tester.id), true);
  assert.equal(await revokeLink(store, tester.id), true);
  assert.equal(await revokeLink(store, "T99"), false);
  let calls = 0;
  const spy = { ...store, revokeTester: async (id) => (calls++, store.revokeTester(id)) };
  for (const bad of ["", undefined, null, 42, {}]) {
    assert.equal(await revokeLink(spy, bad), false, `malformed id ${JSON.stringify(bad)}`);
  }
  assert.equal(calls, 0);
});
