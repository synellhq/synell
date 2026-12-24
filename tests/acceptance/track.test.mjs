import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const TRACK = join(root, "src/lib/client/track.ts");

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

// ---------- browser stubs ----------
const saved = {};
for (const k of ["navigator", "location", "window", "fetch"]) {
  saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
}
after(() => {
  for (const [k, d] of Object.entries(saved)) {
    if (d) Object.defineProperty(globalThis, k, d);
    else delete globalThis[k];
  }
});

function define(k, value) {
  Object.defineProperty(globalThis, k, { value, configurable: true, writable: true, enumerable: true });
}

const LOCATION = {
  pathname: "/sources",
  search: "?utm_source=x&email=a@b.co",
  hash: "#adhd-prevalence",
  href: "https://synell.test/sources?utm_source=x&email=a@b.co#adhd-prevalence",
  origin: "https://synell.test",
};
define("location", LOCATION);
define("window", globalThis);

function stub({ beaconResult = true, withBeacon = true, fetchImpl } = {}) {
  const beacons = [];
  const fetches = [];
  const nav = {};
  if (withBeacon) {
    nav.sendBeacon = (url, data) => {
      beacons.push({ url, data });
      return beaconResult;
    };
  }
  define("navigator", nav);
  define("fetch", async (url, init) => {
    fetches.push({ url, init });
    if (fetchImpl) return fetchImpl();
    return new Response(null, { status: 204 });
  });
  return { beacons, fetches };
}

async function bodyText(data) {
  if (typeof data === "string") return data;
  if (data && typeof data.text === "function") return await data.text();
  return String(data);
}

const tick = () => new Promise((r) => setImmediate(r));

async function loadTrack() {
  assert.ok(existsSync(TRACK), "src/lib/client/track.ts should exist");
  const mod = await import(pathToFileURL(TRACK).href);
  assert.equal(typeof mod.track, "function", "track is exported");
  assert.equal(typeof mod.setConsent, "function", "setConsent is exported");
  return mod;
}

// ---------- track() behaviour (order matters: module-level consent state) ----------

test("track() before any setConsent (unset) sends nothing", async () => {
  const mod = await loadTrack();
  const s = stub();
  mod.track("pageview");
  mod.track("cta_click", { label: "nav" });
  await tick();
  assert.equal(s.beacons.length, 0, "no beacon while unset");
  assert.equal(s.fetches.length, 0, "no fetch while unset");
});

test("denied consent sends nothing", async () => {
  const mod = await loadTrack();
  const s = stub();
  mod.setConsent("denied");
  mod.track("pageview");
  mod.track("sources_opened");
  await tick();
  assert.equal(s.beacons.length, 0);
  assert.equal(s.fetches.length, 0);
});

test("granted: exactly one beacon to /api/events with the pathname only", async () => {
  const mod = await loadTrack();
  const s = stub();
  mod.setConsent("granted");
  mod.track("pageview");
  await tick();
  assert.equal(s.beacons.length, 1, "one beacon");
  assert.equal(s.fetches.length, 0, "no fetch when the beacon is queued");
  const { url, data } = s.beacons[0];
  assert.equal(url, "/api/events");
  assert.ok(!url.includes("?") && !url.includes("#"), "no query/hash in the url");
  const text = await bodyText(data);
  assert.ok(!text.includes("?") && !text.includes("#") && !text.includes("utm_source"), "no query/hash in the body");
  assert.deepEqual(JSON.parse(text), { type: "pageview", path: "/sources" });
});

test("granted: cta_click carries its label; label is dropped on other types", async () => {
  const mod = await loadTrack();
  mod.setConsent("granted");
  let s = stub();
  mod.track("cta_click", { label: "nav" });
  await tick();
  assert.equal(s.beacons.length, 1);
  assert.deepEqual(JSON.parse(await bodyText(s.beacons[0].data)), { type: "cta_click", path: "/sources", label: "nav" });

  s = stub();
  mod.track("sources_opened", { label: "nav" });
  await tick();
  assert.equal(s.beacons.length, 1);
  assert.deepEqual(JSON.parse(await bodyText(s.beacons[0].data)), { type: "sources_opened", path: "/sources" });
});

test("falls back to postJson when sendBeacon returns false", async () => {
  const mod = await loadTrack();
  mod.setConsent("granted");
  const s = stub({ beaconResult: false });
  mod.track("pageview");
  await tick();
  assert.equal(s.fetches.length, 1, "one fetch fallback");
  const { url, init } = s.fetches[0];
  assert.equal(url, "/api/events");
  assert.equal(init.method, "POST");
  assert.equal(new Headers(init.headers).get("x-synell-request"), "1");
  assert.deepEqual(JSON.parse(init.body), { type: "pageview", path: "/sources" });
});

test("falls back to postJson when sendBeacon is missing, and swallows errors", async () => {
  const mod = await loadTrack();
  mod.setConsent("granted");
  const s = stub({ withBeacon: false, fetchImpl: () => Promise.reject(new Error("offline")) });
  assert.doesNotThrow(() => mod.track("pageview"));
  await tick();
  await tick();
  assert.equal(s.fetches.length, 1);
  assert.equal(s.fetches[0].url, "/api/events");
});

test("switching back to denied stops sending", async () => {
  const mod = await loadTrack();
  mod.setConsent("denied");
  const s = stub();
  mod.track("pageview");
  await tick();
  assert.equal(s.beacons.length + s.fetches.length, 0);
});

// ---------- wiring ----------

test("PageviewTracker is a client component that sets consent and tracks pageviews on pathname change", () => {
  const src = stripComments(read("src/components/PageviewTracker.tsx"));
  assert.match(src, /^\s*["']use client["']/, "client component");
  assert.match(src, /export\s+default\s+function\s+PageviewTracker\b/);
  assert.match(src, /\busePathname\s*\(/, "uses usePathname");
  assert.match(src, /\bsetConsent\s*\(/, "calls setConsent");
  assert.match(src, /\btrack\s*\(\s*["']pageview["']/, "tracks pageview");
  const iSet = src.search(/\bsetConsent\s*\(/);
  const iTrack = src.search(/\btrack\s*\(\s*["']pageview["']/);
  assert.ok(iSet < iTrack, "setConsent runs before the pageview effect");
});

test("layout renders PageviewTracker with the server-resolved consent", () => {
  const src = stripComments(read("app/layout.tsx"));
  assert.match(src, /import\s+PageviewTracker\s+from\s+["'](?:@\/src\/components|(?:\.\.\/)+src\/components)\/PageviewTracker["']/);
  assert.match(src, /<PageviewTracker\b[^>]*\bconsent=\{\s*consent\s*\}/);
});

test("ConsentBanner updates the client consent state after the choice is saved", () => {
  const src = stripComments(read("src/components/ConsentBanner.tsx"));
  assert.match(src, /import\s*\{[^}]*\bsetConsent\b[^}]*\}\s*from\s*["'](?:@\/src|(?:\.\.\/)+)\/?(?:lib\/)?client\/track["']|import\s*\{[^}]*\bsetConsent\b[^}]*\}\s*from\s*["']@\/src\/lib\/client\/track["']/);
  const iPost = src.search(/postJson\s*\(\s*["']\/api\/consent["']/);
  const iSet = src.search(/\bsetConsent\s*\(/);
  assert.ok(iPost >= 0 && iSet > iPost, "setConsent is called after posting the choice");
});

test("Nav's 'Join the waitlist' button tracks cta_click with the nav label", () => {
  const src = stripComments(read("components/Nav.tsx"));
  assert.match(src, /from\s+["'](?:@\/src\/lib|(?:\.\.\/)+src\/lib)\/client\/track["']/);
  assert.match(src, /\btrack\s*\(\s*["']cta_click["']\s*,\s*\{\s*label\s*:\s*["']nav["']\s*\}\s*\)/);
  assert.match(src, /<Button\b[^>]*\bonClick=/, "the waitlist Button has an onClick");
});

test("Cite tracks sources_opened on the /sources link", () => {
  const src = stripComments(read("components/Cite.tsx"));
  assert.match(src, /^\s*["']use client["']/, "Cite is a client component");
  assert.match(src, /from\s+["'](?:@\/src\/lib|(?:\.\.\/)+src\/lib)\/client\/track["']/);
  assert.match(src, /\btrack\s*\(\s*["']sources_opened["']\s*\)/, "sources_opened without a label");
  assert.match(src, /\/sources#/);
});
