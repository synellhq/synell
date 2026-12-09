import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

const DASH = "app/admin/page.tsx";
const WAIT = "app/admin/waitlist/page.tsx";
const INTV = "app/admin/interviews/page.tsx";
const BARS = "src/components/admin/PageviewBars.tsx";
const SELECT = "src/components/admin/StatusSelect.tsx";
const PAGER = "src/components/admin/Pager.tsx";
const PAGES = [DASH, WAIT, INTV];
const COMPONENTS = [BARS, SELECT, PAGER];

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

const src = (rel) => stripComments(read(rel));

const STATIC_STORE_OR_ENV = /^\s*import\s+(?!type\b)[^;]*from\s*["'](?:@\/src\/lib\/(?:store|env)(?:\/index)?|(?:\.\.\/)+(?:src\/)?lib\/(?:store|env)(?:\/index)?)["']/m;

test("all admin files exist", () => {
  for (const rel of [...PAGES, ...COMPONENTS]) read(rel);
});

test("each admin page: server component, force-dynamic, exactly one h1, no static store/env import", () => {
  for (const rel of PAGES) {
    const s = src(rel);
    assert.doesNotMatch(s, /^\s*["']use client["']/, `${rel} is a server component`);
    assert.match(s, /export\s+const\s+dynamic\s*=\s*["']force-dynamic["']/, `${rel} is force-dynamic`);
    assert.equal((s.match(/<h1\b/g) || []).length, 1, `${rel} has exactly one h1`);
    assert.doesNotMatch(s, STATIC_STORE_OR_ENV, `${rel} must load the store lazily (no top-level store/env import)`);
    assert.match(s, /await\s+import\(\s*["']@\/src\/lib\/store["']\s*\)/, `${rel} lazily imports the store`);
  }
  for (const rel of COMPONENTS) {
    assert.equal((src(rel).match(/<h1\b/g) || []).length, 0, `${rel} renders no h1`);
  }
});

test("no dangerouslySetInnerHTML in any admin page or component", () => {
  for (const rel of [...PAGES, ...COMPONENTS]) {
    assert.doesNotMatch(read(rel), /dangerouslySetInnerHTML/, `${rel} renders plain text only`);
  }
});

test("dashboard: figures with tabular numerals, chart, storage banner and CSV links", () => {
  const s = src(DASH);
  assert.match(s, /\bdashboardFigures\s*\(/, "uses dashboardFigures");
  assert.match(s, /\bpageviewSeries\s*\(/, "uses pageviewSeries");
  assert.match(s, /\btabular-nums\b/, "figures use tabular numerals");
  assert.match(s, /<PageviewBars\b/, "renders PageviewBars");
  assert.match(s, /\bstorageStatus\s*\(/, "checks storageStatus()");
  assert.match(s, /\.persistent\b/, "checks persistent");
  assert.match(s, /role=["']alert["']/, "banner is role=alert");
  assert.match(s, /\b(?:bg|border|text)-red-\d{2,3}\b/, "banner is red");
  assert.match(s, /\brounded-sm\b/, "uses the 6px radius");
  for (const kind of ["waitlist.csv", "interviews.csv", "events.csv"]) {
    assert.ok(s.includes(`/api/admin/export/${kind}`), `links to /api/admin/export/${kind}`);
  }
  assert.ok(s.includes("/admin/waitlist"), "links to the waitlist page");
  assert.ok(s.includes("/admin/interviews"), "links to the interviews page");
});

test("PageviewBars: SVG bars from linearScale, ink bars, brand for today", () => {
  const s = src(BARS);
  assert.doesNotMatch(s, /^\s*["']use client["']/, "server component");
  assert.match(s, /<svg\b/, "renders an svg");
  assert.match(s, /<rect\b/, "draws rect bars");
  assert.match(s, /\blinearScale\b/, "uses linearScale from src/lib/chart");
  assert.match(s, /\bisToday\b/, "highlights today");
  assert.match(s, /fill-ink|var\(--color-ink\)/, "ink bars");
  assert.match(s, /fill-brand|var\(--color-brand\)|var\(--brand\)/, "brand colour for today");
  assert.match(s, /aria-label=|<title\b/, "chart has an accessible name");
});

test("waitlist and interviews pages: paginated tables in their own overflow-x container", () => {
  for (const [rel, list, base, csv] of [
    [WAIT, "listSignups", "/admin/waitlist", "/api/admin/export/waitlist.csv"],
    [INTV, "listInterviews", "/admin/interviews", "/api/admin/export/interviews.csv"],
  ]) {
    const s = src(rel);
    assert.match(s, /\bparsePage\s*\(/, `${rel} uses parsePage (50 per page)`);
    assert.match(s, /\bsearchParams\b/, `${rel} reads ?page= from searchParams`);
    assert.match(s, new RegExp(`\\b${list}\\s*\\(`), `${rel} calls ${list}`);
    assert.match(s, /\bnextCursor\b/, `${rel} uses nextCursor for the next page`);
    assert.match(s, /<table\b/, `${rel} renders a table`);
    assert.match(s, /\boverflow-x-auto\b/, `${rel} wraps the table in overflow-x-auto`);
    assert.ok(s.indexOf("overflow-x-auto") < s.indexOf("<table"), `${rel}: overflow container comes before the table`);
    assert.match(s, /\brounded-sm\b/, `${rel} uses the 6px radius`);
    assert.match(s, /<Pager\b/, `${rel} renders Pager`);
    assert.ok(s.includes(base), `${rel} passes its base path ${base}`);
    assert.ok(s.includes(csv), `${rel} links to ${csv}`);
  }
  assert.match(src(INTV), /<StatusSelect\b/, "interviews page renders StatusSelect");
  assert.doesNotMatch(src(WAIT), /<StatusSelect\b/, "waitlist page has no status select");
});

test("Pager builds ?page= links", () => {
  const s = src(PAGER);
  assert.doesNotMatch(s, /^\s*["']use client["']/, "server component");
  assert.match(s, /\?page=/, "links use ?page=");
});

test("StatusSelect: client component that PATCHes only the statuses the route accepts", () => {
  const s = src(SELECT);
  assert.match(s, /^\s*["']use client["']/, "client component");
  assert.match(s, /<select\b/, "renders a select");
  assert.match(s, /method\s*:\s*["']PATCH["']/, "uses PATCH");
  assert.match(s, /\/api\/admin\/interviews\//, "targets /api/admin/interviews/{id}");
  assert.match(s, /X-Synell-Request/i, "sends the X-Synell-Request header guardRequest needs");
  assert.match(s, /application\/json/, "sends JSON");
  for (const st of ["new", "contacted", "done"]) {
    assert.match(s, new RegExp(`["']${st}["']`), `offers ${st}`);
  }
  assert.doesNotMatch(s, /["'](?:scheduled|declined)["']/, "does not offer statuses the PATCH route rejects");
  assert.doesNotMatch(s, /\bINTERVIEW_STATUSES\b/, "does not offer every store status");
  assert.match(s, /\bdisabled\b/, "can disable (pending state / non-editable current value)");
  assert.match(s, /aria-label=|<label\b/, "select has an accessible name");
});
