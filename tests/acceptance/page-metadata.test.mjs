import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";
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
const SITE_URL = "https://synell.example";
process.env.SITE_URL = SITE_URL;

const ROOT_URL = pathToFileURL(root + "/").href;
const req = createRequire(join(root, "package.json"));
const ts = req("typescript");

const dataMod = (src) => "data:text/javascript," + encodeURIComponent(src);
const STUBS = {
  "server-only": dataMod("export{}"),
  "next/headers": dataMod("export async function headers(){return new Headers()} export async function cookies(){return {get(){return undefined},getAll(){return []}}}"),
  "next/font/google": dataMod("const f=()=>({variable:'font-var',className:'font-class',style:{}}); export const Inter_Tight=f; export const Inter=f;"),
};
const COMPONENT_STUB = dataMod("export default function Stub(){return null}");
const EMPTY = dataMod("export default {}");

function tryExt(spec, context, nextResolve) {
  for (const s of [spec, spec + ".ts", spec + ".tsx", spec + "/index.ts", spec + "/index.tsx"]) {
    try {
      return nextResolve(s, context);
    } catch {}
  }
  return null;
}

assert.equal(typeof nodeModule.registerHooks, "function", "node:module registerHooks is available");
nodeModule.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true };
    if (/\.css$/.test(specifier)) return { url: EMPTY, shortCircuit: true };
    if (specifier.startsWith("@/components/") || specifier.startsWith("@/src/components/")) {
      return { url: COMPONENT_STUB, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const r = tryExt(new URL(specifier.slice(2), ROOT_URL).href, context, nextResolve);
      if (r) return r;
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[a-z]+$/i.test(specifier)) {
      const r = tryExt(specifier, context, nextResolve);
      if (r) return r;
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(ROOT_URL) && !url.includes("/node_modules/") && /\.tsx?$/.test(url) && !/\.d\.ts$/.test(url)) {
      const src = readFileSync(fileURLToPath(url), "utf8");
      const out = ts.transpileModule(src, {
        fileName: fileURLToPath(url),
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      });
      return { format: "module", source: out.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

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

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

const HOME_TITLE = "Synell — Brain data your doctor can use";

function resolveTitle(parent, own) {
  const template = parent && typeof parent === "object" ? parent.template : undefined;
  const def = typeof parent === "string" ? parent : parent && parent.default;
  if (own === undefined || own === null) return def;
  if (typeof own === "string") return template ? template.replace("%s", own) : own;
  if (own.absolute) return own.absolute;
  if (own.default) return template ? template.replace("%s", own.default) : own.default;
  return def;
}

async function layoutMeta() {
  const mod = await load("app/layout.tsx");
  assert.equal(typeof mod.generateMetadata, "function", "layout exports generateMetadata");
  assert.equal(mod.metadata, undefined, "layout must not also export a static metadata object");
  const m = await mod.generateMetadata();
  assert.ok(m && typeof m === "object", "generateMetadata returns an object");
  return { mod, m };
}

async function resolvedFor(rel) {
  const { m: parent } = await layoutMeta();
  const page = await load(rel);
  let own = page.metadata;
  if (!own && typeof page.generateMetadata === "function") own = await page.generateMetadata({ params: Promise.resolve({}), searchParams: Promise.resolve({}) });
  assert.ok(own && typeof own === "object", `${rel} exports metadata`);
  const og = own.openGraph ?? parent.openGraph ?? {};
  const tw = own.twitter ?? parent.twitter ?? {};
  const canonicalRaw = own.alternates?.canonical;
  assert.ok(parent.metadataBase instanceof URL, "layout metadataBase is a URL");
  return {
    own,
    title: resolveTitle(parent.title, own.title),
    description: own.description ?? parent.description,
    ogTitle: og.title,
    ogSiteName: og.siteName,
    twitterCard: tw.card,
    twitterTitle: tw.title,
    canonicalRaw,
    canonical: typeof canonicalRaw === "string" ? new URL(canonicalRaw, parent.metadataBase).href : undefined,
  };
}

const PAGES = [
  { path: "/", rel: "app/page.tsx" },
  { path: "/sources", rel: "app/sources/page.tsx" },
];

test("layout: generateMetadata uses SITE_URL, title default/template, siteName and summary_large_image", async () => {
  const { m } = await layoutMeta();
  assert.ok(m.metadataBase instanceof URL, "metadataBase is a URL");
  assert.equal(m.metadataBase.origin, SITE_URL, "metadataBase comes from env SITE_URL");
  assert.deepEqual(
    { default: m.title?.default, template: m.title?.template },
    { default: HOME_TITLE, template: "%s · Synell" },
  );
  assert.equal(m.openGraph?.siteName, "Synell");
  assert.equal(m.twitter?.card, "summary_large_image");
  assert.ok(!("themeColor" in m) && !("viewport" in m), "themeColor/viewport are not in metadata");
});

test("layout: viewport export has themeColor #F7F7F5", async () => {
  const mod = await load("app/layout.tsx");
  assert.ok(mod.viewport && typeof mod.viewport === "object", "layout exports viewport");
  const tc = mod.viewport.themeColor;
  const value = typeof tc === "string" ? tc : Array.isArray(tc) ? tc[0]?.color : tc?.color;
  assert.equal(String(value).toLowerCase(), "#f7f7f5");
});

test("env is never imported at module top level in layout or pages", () => {
  const layout = stripComments(read("app/layout.tsx"));
  assert.doesNotMatch(layout, /^\s*import\s[^;]*["']@\/src\/lib\/env["']/m, "layout has no static env import");
  assert.match(layout, /await\s+import\(\s*["']@\/src\/lib\/env["']\s*\)/, "layout loads env lazily");
  for (const rel of ["app/page.tsx", "app/sources/page.tsx", "app/styleguide/page.tsx"]) {
    assert.doesNotMatch(stripComments(read(rel)), /src\/lib\/env/, `${rel} does not import env`);
  }
});

test("home and /sources resolve to unique titles, descriptions, og:titles, canonicals and a twitter card", async () => {
  const { SITE_ROUTES, canonicalUrl } = await load("src/lib/site.ts");
  const seen = { title: new Set(), description: new Set(), ogTitle: new Set(), canonical: new Set() };
  for (const { path, rel } of PAGES) {
    const route = SITE_ROUTES.find((r) => r.path === path);
    assert.ok(route, `${path} is in SITE_ROUTES`);
    const r = await resolvedFor(rel);
    if (path === "/") assert.equal(r.title, HOME_TITLE, "home title is not passed through the template");
    if (path === "/sources") assert.equal(r.title, "Sources · Synell");
    assert.equal(r.description, route.description, `${path} description comes from SITE_ROUTES`);
    assert.equal(typeof r.ogTitle, "string", `${path} sets og:title`);
    assert.ok(r.ogTitle.includes(route.title), `${path} og:title includes '${route.title}'`);
    assert.equal(r.ogSiteName, "Synell", `${path} openGraph keeps siteName (child openGraph replaces parent)`);
    assert.equal(r.twitterCard, "summary_large_image", `${path} twitter card is summary_large_image`);
    assert.equal(typeof r.twitterTitle, "string", `${path} sets twitter title`);
    assert.ok(r.twitterTitle.includes(route.title), `${path} twitter title includes '${route.title}'`);
    assert.equal(typeof r.canonicalRaw, "string", `${path} sets alternates.canonical`);
    assert.equal(r.canonicalRaw, path, `${path} canonical is the relative route path`);
    assert.doesNotMatch(r.canonicalRaw, /\?/, "no query string");
    assert.equal(r.canonical, canonicalUrl(path, SITE_URL), `${path} canonical matches the sitemap URL`);
    for (const k of Object.keys(seen)) {
      assert.ok(!seen[k].has(r[k]), `${k} '${r[k]}' is unique`);
      seen[k].add(r[k]);
    }
  }
  assert.deepEqual([...seen.canonical].sort(), [`${SITE_URL}/`, `${SITE_URL}/sources`]);
});

test("/styleguide stays noindex and out of the canonical set", () => {
  const src = stripComments(read("app/styleguide/page.tsx"));
  assert.match(src, /robots\s*:\s*\{[^}]*index\s*:\s*false/, "styleguide robots noindex");
  assert.doesNotMatch(src, /canonical\s*:/, "styleguide has no canonical");
});
