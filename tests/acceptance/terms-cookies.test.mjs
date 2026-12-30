import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import * as nodeModule from "node:module";

const root = process.cwd();
process.env.NODE_ENV = "test";
process.env.CONTACT_EMAIL = "  hello@contact.example  ";

const ROOT_URL = pathToFileURL(root + "/").href;
const req = createRequire(join(root, "package.json"));
const ts = req("typescript");
const React = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
globalThis.__pvReact = React;

const dataMod = (src) => "data:text/javascript," + encodeURIComponent(src);
const EMPTY = dataMod("export default {}");
const STUBS = {
  "server-only": dataMod("export{}"),
  "next/link": dataMod(
    "export default function Link(p){const R=globalThis.__pvReact;return R.createElement('a',{href:typeof p.href==='string'?p.href:'',className:p.className},p.children);}",
  ),
};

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

function decode(s) {
  return s
    .replace(/&#x27;|&#39;|&apos;|&rsquo;|’/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ");
}

function textOf(html) {
  return decode(
    html
      .replace(/<([a-z0-9]+)\b[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

const TERMS_HEADINGS = [
  "About these terms",
  "The service today",
  "Not medical advice",
  "Who can use it",
  "Acceptable use",
  "Our content and sample data",
  "Third-party links",
  "Disclaimers and limitation of liability",
  "Changes",
  "Governing law",
  "Contact",
  "Last updated",
];

const COOKIE_HEADINGS = [
  "Cookies we set",
  "Analytics without cookies",
  "How to change your choice",
  "Changes",
  "Contact",
  "Last updated",
];

const cache = {};
function render(rel) {
  if (!cache[rel]) {
    cache[rel] = (async () => {
      const mod = await load(rel);
      assert.equal(typeof mod.default, "function", `${rel} has a default export`);
      const el = await mod.default({});
      return { mod, html: renderToStaticMarkup(el) };
    })();
  }
  return cache[rel];
}

function h2s(html) {
  return [...html.matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)].map((m) => ({ attrs: m[1], inner: m[2], text: textOf(m[2]) }));
}

function checkHeadings(html, h1, headings) {
  const levels = [...html.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
  assert.equal(levels.filter((l) => l === 1).length, 1, "exactly one h1");
  assert.equal(levels[0], 1, "first heading is the h1");
  for (let i = 1; i < levels.length; i++) {
    assert.ok(levels[i] <= levels[i - 1] + 1, `h${levels[i]} after h${levels[i - 1]} skips a level`);
  }
  assert.equal(textOf(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)[1]), h1);
  assert.deepEqual(h2s(html).map((h) => h.text), headings);
}

function checkAnchors(html, sections) {
  const ids = sections.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, "section ids are unique");
  for (const id of ids) {
    assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `slug id ${id}`);
    assert.equal(html.split(`id="${id}"`).length - 1, 1, `exactly one element with id="${id}"`);
    assert.ok(html.split(`href="#${id}"`).length - 1 >= 2, `#${id} linked from the TOC and the heading`);
  }
  h2s(html).forEach((h, i) => {
    assert.ok(h.inner.includes(`href="#${ids[i]}"`), `h2 '${h.text}' anchors to #${ids[i]}`);
  });
}

test("legal.ts exports TERMS_SECTIONS and COOKIE_SECTIONS with the ticket's headings", async () => {
  const legal = await load("src/lib/legal.ts");
  assert.ok(Array.isArray(legal.TERMS_SECTIONS), "TERMS_SECTIONS is an array");
  assert.ok(Array.isArray(legal.COOKIE_SECTIONS), "COOKIE_SECTIONS is an array");
  assert.deepEqual(legal.TERMS_SECTIONS.map((s) => s.title.replace(/’/g, "'")), TERMS_HEADINGS);
  assert.deepEqual(legal.COOKIE_SECTIONS.map((s) => s.title.replace(/’/g, "'")), COOKIE_HEADINGS);
});

test("consent.ts COOKIE_INVENTORY lists exactly the two real cookies, pinned to their sources", async () => {
  const consent = await load("src/lib/consent.ts");
  const auth = await load("src/lib/auth.ts");
  assert.ok(Array.isArray(consent.COOKIE_INVENTORY), "COOKIE_INVENTORY is an array");
  assert.equal(typeof consent.formatDuration, "function", "formatDuration exported");
  const inv = consent.COOKIE_INVENTORY;
  assert.deepEqual(inv.map((c) => c.name), ["synell_consent", "__Host-synell_admin"]);
  const [choice, admin] = inv;
  assert.equal(choice.name, consent.CONSENT_COOKIE);
  assert.equal(choice.durationSeconds, consent.CONSENT_MAX_AGE);
  assert.equal(admin.name, auth.adminCookie("production").name);
  assert.equal(admin.durationSeconds, auth.SESSION_TTL_SECONDS);
  assert.equal(admin.durationSeconds, auth.adminCookie("production").options.maxAge);
  for (const c of inv) {
    assert.equal(typeof c.purpose, "string");
    assert.ok(c.purpose.trim().length > 0, `${c.name} has a purpose`);
    assert.match(String(c.category), /strictly necessary/i, `${c.name} is strictly necessary`);
  }
  assert.equal(consent.formatDuration(15552000), "180 days");
  assert.equal(consent.formatDuration(28800), "8 hours");
  assert.equal(consent.formatDuration(3600), "1 hour");
  assert.equal(consent.formatDuration(86400), "1 day");
});

test("/terms: metadata from the registry, one h1 'Terms of Use', all 12 sections as h2 with anchors", async () => {
  const { mod, html } = await render("app/terms/page.tsx");
  const legal = await load("src/lib/legal.ts");
  assert.ok(mod.metadata, "exports metadata");
  assert.equal(mod.metadata.title, "Terms of Use");
  assert.equal(mod.metadata.alternates?.canonical, "/terms");
  checkHeadings(html, "Terms of Use", TERMS_HEADINGS);
  checkAnchors(html, legal.TERMS_SECTIONS);
});

test("/terms content: not medical advice with 911/988, 18+ rule, Hawaii law, sample data, acceptable use, contact", async () => {
  const { html } = await render("app/terms/page.tsx");
  const legal = await load("src/lib/legal.ts");
  const text = textOf(html);
  assert.match(text, /\b911\b/, "911 emergency line");
  assert.match(text, /\b988\b/, "988 crisis line");
  assert.match(text, /diagnos/i, "says it does not diagnose");
  assert.match(text, /dos(e|es|ing)\b/i, "says it does not recommend doses");
  assert.match(text, /prescriber/i, "talk to your prescriber");
  assert.match(text, /\b18\b/, "18+ rule");
  assert.match(text, /parent's permission/i, "under 18 with a parent's permission");
  assert.match(text, /Hawaii/, "governing law: State of Hawaii");
  assert.match(text, /not real patients/i, "sample reports are not real patients");
  assert.match(text, /scrap/i, "no scraping");
  assert.match(text, /automated/i, "no automated sign-ups");
  assert.match(text, /waitlist/i, "pre-launch service: waitlist");
  assert.match(text, /interview/i, "pre-launch service: interview sign-up");
  assert.ok(html.includes('href="/sources"'), "third-party links section points to our cited sources");
  assert.ok(html.includes("mailto:hello@contact.example"), "contact email from CONTACT_EMAIL via env");
  assert.ok(html.includes(String(legal.LEGAL_LAST_UPDATED)), "shows the last-updated constant");
});

test("/cookies: metadata, one h1 'Cookie Policy', sections as h2 with anchors", async () => {
  const { mod, html } = await render("app/cookies/page.tsx");
  const legal = await load("src/lib/legal.ts");
  assert.ok(mod.metadata, "exports metadata");
  assert.equal(mod.metadata.title, "Cookie Policy");
  assert.equal(mod.metadata.alternates?.canonical, "/cookies");
  checkHeadings(html, "Cookie Policy", COOKIE_HEADINGS);
  checkAnchors(html, legal.COOKIE_SECTIONS);
  assert.ok(html.includes("mailto:hello@contact.example"), "contact email from CONTACT_EMAIL via env");
});

test("/cookies table rows equal COOKIE_INVENTORY entries, in order", async () => {
  const { html } = await render("app/cookies/page.tsx");
  const consent = await load("src/lib/consent.ts");
  const tables = [...html.matchAll(/<table\b[\s\S]*?<\/table>/g)].map((m) => m[0]);
  assert.equal(tables.length, 1, "exactly one cookie table");
  const table = tables[0];
  assert.match(table, /<th\b/, "table has header cells");
  const tbody = table.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/);
  assert.ok(tbody, "table has a tbody");
  const rows = [...tbody[1].matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => textOf(m[0]));
  assert.equal(rows.length, consent.COOKIE_INVENTORY.length, "one row per inventory entry");
  consent.COOKIE_INVENTORY.forEach((c, i) => {
    assert.ok(rows[i].includes(c.name), `row ${i} names ${c.name}`);
    assert.ok(rows[i].includes(consent.formatDuration(c.durationSeconds)), `row ${i} shows the duration`);
    assert.ok(rows[i].toLowerCase().includes(String(c.category).toLowerCase()), `row ${i} shows the category`);
    assert.ok(rows[i].includes(c.purpose.trim()), `row ${i} shows the purpose`);
  });
  assert.ok(rows.join(" ").includes("180 days"));
  assert.ok(rows.join(" ").includes("8 hours"));
  const src = read("src/content/cookies.tsx") + read("app/cookies/page.tsx");
  assert.match(src, /COOKIE_INVENTORY/, "table is generated from COOKIE_INVENTORY");
});

test("/cookies: analytics use no cookie, GPC honoured, browser settings, and a real Cookie settings button", async () => {
  const { html } = await render("app/cookies/page.tsx");
  const text = textOf(html);
  assert.match(text, /analytics\s+(?:use|set)s?\s+no\s+cookies?/i, "states analytics use no cookie");
  assert.match(text, /only\s+(?:run\s+)?after you allow/i, "analytics only run after you allow them");
  assert.match(text, /Global Privacy Control/, "mentions Global Privacy Control");
  assert.match(text, /\bGPC\b/, "mentions GPC");
  assert.match(text, /browser settings/i, "browser settings route");
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].filter((m) => /data-cookie-settings/.test(m[1]));
  assert.equal(buttons.length, 1, "exactly one data-cookie-settings button on /cookies");
  assert.match(buttons[0][1], /type="button"/, "it is type=button");
  assert.equal(textOf(buttons[0][2]), "Cookie settings");
  for (const rel of ["app/cookies/page.tsx", "src/content/cookies.tsx", "app/terms/page.tsx", "src/content/terms.tsx"]) {
    assert.doesNotMatch(read(rel), /^\s*["']use client["']/m, `${rel} stays a server module`);
  }
  const banner = read("src/components/ConsentBanner.tsx");
  assert.match(banner, /closest\(\s*"\[data-cookie-settings\]"\s*\)/, "banner still listens for data-cookie-settings");
  assert.match(banner, /setVisible\(true\)/, "listener reopens the banner");
});

test("no draft text on either page; docs/LEGAL.md covers terms and cookies", async () => {
  const banned = /\bdraft\b|counsel/i;
  for (const rel of ["app/terms/page.tsx", "app/cookies/page.tsx"]) {
    const { html, mod } = await render(rel);
    assert.doesNotMatch(textOf(html), banned, `no draft text in ${rel} output`);
    assert.doesNotMatch(JSON.stringify(mod.metadata), banned, `no draft text in ${rel} metadata`);
    assert.doesNotMatch(read(rel), banned, `no draft text in ${rel} source`);
  }
  for (const rel of ["src/content/terms.tsx", "src/content/cookies.tsx"]) {
    assert.doesNotMatch(read(rel), banned, `no draft text in ${rel}`);
  }
  const doc = read("docs/LEGAL.md");
  assert.match(doc, /^Draft — counsel review before launch/, "original header kept (append only)");
  assert.match(doc, /`?\/privacy`?/, "privacy notes kept");
  assert.match(doc, /\/terms/, "LEGAL.md mentions /terms");
  assert.match(doc, /\/cookies/, "LEGAL.md mentions /cookies");
  assert.match(doc, /Hawaii/, "LEGAL.md lists governing law to confirm");
  assert.match(doc, /COOKIE_INVENTORY/, "LEGAL.md points to the cookie inventory");
});
