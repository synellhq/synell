import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as nodeModule from "node:module";

const root = process.cwd();

for (const k of [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_SESSION_SECRET",
  "EMAIL_DAILY_CAP",
  "SIGNUP_DAILY_CAP",
  "EVENTS_DAILY_CAP",
  "TRUST_PROXY",
  "STORAGE_DRIVER",
]) {
  delete process.env[k];
}
process.env.NODE_ENV = "test";
process.env.SITE_URL = "https://synell.example/";

const ROOT_URL = pathToFileURL(root + "/").href;
const HOOK_SRC = `
import { registerHooks } from "node:module";
const ROOT = ${JSON.stringify(ROOT_URL)};
function tryExt(spec, context, nextResolve) {
  for (const s of [spec, spec + ".ts", spec + ".tsx", spec + "/index.ts"]) {
    try { return nextResolve(s, context); } catch {}
  }
  return null;
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const r = tryExt(new URL(specifier.slice(2), ROOT).href, context, nextResolve);
      if (r) return r;
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      const r = tryExt(specifier, context, nextResolve);
      if (r) return r;
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));
assert.equal(typeof nodeModule.registerHooks, "function");

const ALL_PATHS = ["/", "/sources", "/about", "/privacy", "/terms", "/cookies"];

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

async function load(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}

function noDoubleSlash(url) {
  assert.match(url, /^https?:\/\//, `${url} is absolute`);
  assert.doesNotMatch(url.replace(/^https?:\/\//, ""), /\/\//, `${url} has no double slash`);
}

test("site.ts is pure: no imports and no React", () => {
  const src = read("src/lib/site.ts");
  assert.doesNotMatch(src, /^\s*import\s/m, "site.ts has no imports");
  assert.doesNotMatch(src, /\breact\b|jsx/i, "no React");
});

test("registry has the six routes with unique titles, descriptions and paths, descriptions at most 155 chars", async () => {
  const site = await load("src/lib/site.ts");
  assert.ok(Array.isArray(site.SITE_ROUTES), "SITE_ROUTES is an array");
  const routes = site.SITE_ROUTES;
  assert.deepEqual(routes.map((r) => r.path).sort(), [...ALL_PATHS].sort());
  for (const r of routes) {
    assert.equal(typeof r.title, "string");
    assert.ok(r.title.trim().length > 0, `${r.path} has a title`);
    assert.equal(typeof r.description, "string");
    assert.ok(r.description.trim().length > 0, `${r.path} has a description`);
    assert.ok(r.description.length <= 155, `${r.path} description is ${r.description.length} chars`);
    assert.equal(typeof r.live, "boolean", `${r.path} has a live flag`);
    assert.match(r.path, /^\//, `${r.path} starts with /`);
    if (r.path !== "/") assert.doesNotMatch(r.path, /\/$/, `${r.path} has no trailing slash`);
  }
  assert.equal(new Set(routes.map((r) => r.path)).size, routes.length, "paths unique");
  assert.equal(new Set(routes.map((r) => r.title)).size, routes.length, "titles unique");
  assert.equal(new Set(routes.map((r) => r.description)).size, routes.length, "descriptions unique");
  const live = routes.filter((r) => r.live).map((r) => r.path).sort();
  assert.deepEqual(live, ["/", "/about", "/sources"], "only /, /about and /sources are live");
  assert.deepEqual(site.LIVE_ROUTES.map((r) => r.path).sort(), ["/", "/about", "/sources"]);
});

test("canonicalUrl builds absolute URLs with no double slashes", async () => {
  const { canonicalUrl } = await load("src/lib/site.ts");
  assert.equal(typeof canonicalUrl, "function");
  assert.equal(canonicalUrl("/", "https://synell.example"), "https://synell.example/");
  assert.equal(canonicalUrl("/", "https://synell.example/"), "https://synell.example/");
  assert.equal(canonicalUrl("/sources", "https://synell.example/"), "https://synell.example/sources");
  assert.equal(canonicalUrl("/sources", "https://synell.example"), "https://synell.example/sources");
  assert.equal(canonicalUrl("/sources", "https://x.example/app/"), "https://x.example/app/sources");
  assert.equal(canonicalUrl("/", "https://x.example/app"), "https://x.example/app/");
  assert.equal(canonicalUrl("sources", "http://localhost:3000"), "http://localhost:3000/sources");
  for (const u of [
    canonicalUrl("/", "https://synell.example//"),
    canonicalUrl("/sitemap.xml", "https://synell.example/"),
  ]) {
    noDoubleSlash(u);
  }
});

test("sitemap lists exactly the live routes from SITE_URL with a fresh lastModified", async () => {
  const src = read("app/sitemap.ts");
  assert.doesNotMatch(src, /from\s+["']react["']/, "no React import");
  assert.doesNotMatch(src, /["'`]\/sources["'`]/, "paths come from the registry, not hardcoded");
  const mod = await load("app/sitemap.ts");
  assert.equal(typeof mod.default, "function", "default export is a function");
  const entries = await mod.default();
  assert.ok(Array.isArray(entries));
  const urls = entries.map((e) => e.url).sort();
  assert.deepEqual(urls, ["https://synell.example/", "https://synell.example/about", "https://synell.example/sources"]);
  for (const u of urls) noDoubleSlash(u);
  for (const p of ["/privacy", "/terms", "/cookies"]) {
    assert.ok(!urls.some((u) => u.endsWith(p)), `${p} is not in the sitemap yet`);
  }
  for (const e of entries) {
    const t = e.lastModified instanceof Date ? e.lastModified.getTime() : Date.parse(String(e.lastModified));
    assert.ok(Number.isFinite(t), `lastModified is a valid date: ${e.lastModified}`);
    assert.ok(Math.abs(Date.now() - t) < 24 * 60 * 60 * 1000, "lastModified is generated, not a stale constant");
  }
});

test("robots allows all, disallows /admin and /api, and links the absolute sitemap", async () => {
  const src = read("app/robots.ts");
  assert.doesNotMatch(src, /from\s+["']react["']/, "no React import");
  const mod = await load("app/robots.ts");
  assert.equal(typeof mod.default, "function", "default export is a function");
  const r = await mod.default();
  const rules = Array.isArray(r.rules) ? r.rules : [r.rules];
  const star = rules.find((x) => x && (x.userAgent === "*" || (Array.isArray(x.userAgent) && x.userAgent.includes("*"))));
  assert.ok(star, "has a rule for userAgent *");
  const allow = Array.isArray(star.allow) ? star.allow : [star.allow];
  assert.deepEqual(allow, ["/"]);
  const disallow = (Array.isArray(star.disallow) ? star.disallow : [star.disallow]).slice().sort();
  assert.deepEqual(disallow, ["/admin", "/api"]);
  const sitemap = Array.isArray(r.sitemap) ? r.sitemap[0] : r.sitemap;
  assert.equal(sitemap, "https://synell.example/sitemap.xml");
});
