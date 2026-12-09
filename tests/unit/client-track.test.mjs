import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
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

const { track, setConsent } = await import(
  pathToFileURL(join(process.cwd(), "src/lib/client/track.ts")).href
);

function define(k, value) {
  Object.defineProperty(globalThis, k, { value, configurable: true, writable: true, enumerable: true });
}

define("location", { pathname: "/x", search: "?a=1", hash: "#h" });

function stub({ beacon = true, withBeacon = true } = {}) {
  const beacons = [];
  const fetches = [];
  const nav = {};
  if (withBeacon) {
    nav.sendBeacon = (url, data) => {
      beacons.push({ url, data });
      return beacon;
    };
  }
  define("navigator", nav);
  define("fetch", async (url, init) => {
    fetches.push({ url, init });
    return new Response(null, { status: 204 });
  });
  return { beacons, fetches };
}

const tick = () => new Promise((r) => setImmediate(r));

test("track before setConsent sends nothing", async () => {
  const s = stub();
  track("pageview");
  await tick();
  assert.equal(s.beacons.length + s.fetches.length, 0);
});

test("denied sends nothing", async () => {
  const s = stub();
  setConsent("denied");
  track("pageview");
  await tick();
  assert.equal(s.beacons.length + s.fetches.length, 0);
});

test("granted sends a beacon with path only", async () => {
  const s = stub();
  setConsent("granted");
  track("cta_click", { label: "nav" });
  await tick();
  assert.equal(s.beacons.length, 1);
  assert.deepEqual(JSON.parse(await s.beacons[0].data.text()), {
    type: "cta_click",
    path: "/x",
    label: "nav",
  });
});

test("falls back to fetch when beacon is unavailable or refused", async () => {
  setConsent("granted");
  let s = stub({ withBeacon: false });
  track("pageview");
  await tick();
  assert.equal(s.fetches.length, 1);
  s = stub({ beacon: false });
  track("sources_opened");
  await tick();
  assert.equal(s.fetches.length, 1);
  assert.deepEqual(JSON.parse(s.fetches[0].init.body), { type: "sources_opened", path: "/x" });
});
