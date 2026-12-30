import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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

const { createMemoryStore } = await import(pathToFileURL(join(root, "src/lib/store/memory.ts")).href);
const validation = await import(pathToFileURL(join(root, "src/lib/validation.ts")).href);

const ADMIN = "src/lib/admin.ts";
let modP;
function admin() {
  assert.ok(existsSync(join(root, ADMIN)), `${ADMIN} should exist`);
  modP ??= import(pathToFileURL(join(root, ADMIN)).href);
  return modP;
}

const NOW = new Date("2026-05-31T12:00:00Z");
const DAY = 86_400_000;
const ago = (d) => new Date(NOW.getTime() - d * DAY);
const hash = (c) => c.repeat(64);

function clockStore() {
  const c = { t: NOW };
  const store = createMemoryStore({ now: () => c.t });
  return { store, at: (d) => { c.t = d; } };
}

function csvLines(csv) {
  assert.equal(typeof csv, "string");
  assert.ok(csv.startsWith("﻿"), "starts with a UTF-8 BOM");
  const body = csv.slice(1);
  assert.doesNotMatch(body, /(^|[^\r])\n/, "uses CRLF line endings");
  return body.replace(/\r\n$/, "").split("\r\n");
}

// Only for test data without commas inside cells.
const unq = (c) => (c.startsWith('"') && c.endsWith('"') && c.length >= 2 ? c.slice(1, -1).replace(/""/g, '"') : c);
const cells = (line) => line.split(",").map(unq);

test("admin.ts reuses validation's toCsvCell instead of defining its own", async () => {
  const mod = await admin();
  const src = readFileSync(join(root, ADMIN), "utf8");
  assert.doesNotMatch(src, /function\s+toCsvCell\b|(const|let|var)\s+toCsvCell\s*=/, "no second toCsvCell definition");
  assert.match(src, /from\s+["']\.\/validation(\.ts)?["']/, "imports from ./validation");
  if ("toCsvCell" in mod) assert.equal(mod.toCsvCell, validation.toCsvCell, "re-export is the same function");
});

test("toCsv writes a BOM, a quoted header row and CRLF rows through validation's toCsvCell", async () => {
  const { toCsv } = await admin();
  const out = toCsv(
    [{ a: "1", b: "x,y" }, { a: "=1+1", b: null }, { a: '=HYPERLINK("x")', b: 42 }],
    [{ key: "a", header: "A" }, { key: "b", header: "B" }],
  );
  assert.deepEqual(csvLines(out), [
    '"A","B"',
    '"1","x,y"',
    `"'=1+1",`,
    `"'=HYPERLINK(""x"")","42"`,
  ]);
});

test("waitlistCsv pages through every signup, newest first", async () => {
  const { waitlistCsv } = await admin();
  const { store, at } = clockStore();
  for (let i = 0; i < 205; i++) {
    at(new Date(ago(3).getTime() + i * 1000));
    await store.addSignup({ email: `u${i}@x.example` });
  }
  const lines = csvLines(await waitlistCsv(store));
  assert.equal(lines[0], '"id","email","created_at"');
  assert.equal(lines.length, 206, "header plus all 205 signups (more than one store page)");
  assert.equal(lines[1].split(",")[1], '"u204@x.example"', "newest first, quoted");
  assert.equal(cells(lines[205])[1], "u0@x.example", "oldest last");
  assert.equal(cells(lines[205])[2], ago(3).toISOString(), "created_at is the ISO timestamp");
  assert.equal(new Set(lines.slice(1).map((l) => cells(l)[1])).size, 205, "no duplicates");
});

test("interviewsCsv escapes a formula name and lists every column", async () => {
  const { interviewsCsv } = await admin();
  const { store, at } = clockStore();
  at(ago(2));
  await store.addInterview({ name: "Sam", email: "sam@x.example", role: "adult", ageRange: "18-25" });
  at(ago(1));
  const evil = await store.addInterview({ name: '=HYPERLINK("x")', email: "e@x.example", role: "parent", ageRange: "Under 12" });
  const lines = csvLines(await interviewsCsv(store));
  assert.equal(lines[0], '"id","name","email","role","age_range","status","created_at"');
  assert.equal(lines.length, 3);
  assert.equal(
    lines[1],
    `"${evil.id}","'=HYPERLINK(""x"")","e@x.example","parent","Under 12","new","${ago(1).toISOString()}"`,
  );
  assert.ok(lines[2].includes(',"Sam","sam@x.example","adult","18-25","new",'), "older row second");
});

test("eventsSummaryCsv flattens the analytics summary into metric,key,value rows", async () => {
  const { eventsSummaryCsv } = await admin();
  const s = {
    days: 30,
    total: 5,
    byDay: [{ day: "2026-05-30", count: 2 }, { day: "2026-05-31", count: 3 }],
    byPath: [{ path: "/", count: 3 }, { path: "/about", count: 2 }],
    ctaClicks: [{ label: "hero", count: 1 }],
    uniqueVisitors: 3,
    waitlistSubmitted: 1,
    interactiveCompleted: 0,
    conversion: 1 / 3,
  };
  const lines = csvLines(eventsSummaryCsv(s));
  assert.equal(lines[0], '"metric","key","value"');
  const rows = lines.map((l) => cells(l).join("|"));
  for (const row of ["total||5", "unique_visitors||3", "day|2026-05-31|3", "day|2026-05-30|2", "path|/about|2", "cta|hero|1"]) {
    assert.ok(rows.includes(row), `has row ${row}`);
  }
  assert.ok(lines.includes('"day","2026-05-31","3"'), "cells are always quoted");
});

async function seededFigures() {
  const { store, at } = clockStore();
  for (const [d, n] of [[ago(20), 3], [ago(2), 2], [NOW, 1]]) {
    at(d);
    for (let i = 0; i < n; i++) await store.addSignup({ email: `s${d.getTime()}-${i}@x.example` });
  }
  at(ago(1));
  await store.addInterview({ name: "A", email: "a@x.example", role: "parent", ageRange: "12-14" });
  await store.addInterview({ name: "B", email: "b@x.example", role: "teen", ageRange: "15-17" });
  const pv = async (d, h) => { at(d); await store.addEvent({ type: "pageview", path: "/", visitorHash: h }); };
  await pv(NOW, hash("a"));
  await pv(NOW, hash("b"));
  await pv(NOW, hash("a"));
  await pv(ago(5), hash("c"));
  await pv(ago(5), hash("c"));
  await pv(ago(40), hash("d"));
  at(NOW);
  return store;
}

test("dashboardFigures: totals, last 7 days, interview requests and 30-day visitors", async () => {
  const { dashboardFigures } = await admin();
  const f = await dashboardFigures(await seededFigures(), NOW);
  assert.equal(f.waitlistTotal, 6);
  assert.equal(f.waitlistLast7Days, 3);
  assert.equal(f.interviewRequests, 2);
  assert.equal(f.visitors30d, 3, "visitor d is older than 30 days");
});

test("pageviewSeries: 30 zero-filled days ending today, only today flagged", async () => {
  const { pageviewSeries } = await admin();
  const series = await pageviewSeries(await seededFigures(), NOW);
  assert.equal(series.length, 30);
  assert.equal(series[0].day, "2026-05-02");
  const last = series[29];
  assert.equal(last.day, "2026-05-31");
  assert.equal(last.count, 3);
  assert.equal(last.isToday, true);
  assert.equal(series.filter((d) => d.isToday).length, 1, "only today is flagged");
  assert.equal(series.find((d) => d.day === "2026-05-26")?.count, 2);
  assert.equal(series.reduce((n, d) => n + d.count, 0), 5, "older events excluded, rest zero");
  for (let i = 1; i < series.length; i++) assert.ok(series[i - 1].day < series[i].day, "oldest first");
});

test("parsePage: 50 per page, invalid input falls back to page 1", async () => {
  const { parsePage, PAGE_SIZE } = await admin();
  assert.equal(PAGE_SIZE, 50);
  assert.deepEqual(parsePage("3"), { page: 3, limit: 50, offset: 100 });
  assert.deepEqual(parsePage(["2", "9"]), { page: 2, limit: 50, offset: 50 });
  for (const bad of [undefined, null, "", "0", "-2", "abc", "2.5", "1e3", 7]) {
    assert.deepEqual(parsePage(bad), { page: 1, limit: 50, offset: 0 }, `page 1 for ${JSON.stringify(bad)}`);
  }
});

test("isInterviewStatus accepts only the five statuses", async () => {
  const { isInterviewStatus } = await admin();
  for (const s of ["new", "contacted", "scheduled", "done", "declined"]) assert.equal(isInterviewStatus(s), true, s);
  for (const s of ["NEW", "", "pending", null, undefined, 1, {}]) assert.equal(isInterviewStatus(s), false, String(s));
});
