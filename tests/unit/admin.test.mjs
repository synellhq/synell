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

const { createMemoryStore } = await import(pathToFileURL(join(root, "src/lib/store/memory.ts")).href);
const validation = await import(pathToFileURL(join(root, "src/lib/validation.ts")).href);
const admin = await import(pathToFileURL(join(root, "src/lib/admin.ts")).href);

const NOW = new Date("2026-03-15T09:30:00Z");
const DAY = 86_400_000;
const ago = (d) => new Date(NOW.getTime() - d * DAY);

function clockStore() {
  let clock = NOW;
  const store = createMemoryStore({ now: () => clock });
  return { store, at: (d) => { clock = d; } };
}

function lines(csv) {
  assert.ok(csv.startsWith("﻿"));
  return csv.slice(1).replace(/\r\n$/, "").split("\r\n");
}

test("re-exports validation's toCsvCell", () => {
  assert.equal(admin.toCsvCell, validation.toCsvCell);
});

test("toCsv: BOM, CRLF, quoted header and cells, formula escaping", () => {
  const out = admin.toCsv(
    [{ a: '=HYPERLINK("x")', b: "plain" }, { a: "", b: undefined }, { a: "@x", b: 0 }],
    [{ key: "a", header: "A" }, { key: "b", header: "B" }],
  );
  assert.ok(out.startsWith("﻿"));
  assert.ok(out.endsWith("\r\n"));
  assert.doesNotMatch(out, /(^|[^\r])\n/);
  assert.deepEqual(lines(out), ['"A","B"', `"'=HYPERLINK(""x"")","plain"`, '"",', `"'@x","0"`]);
});

test("waitlistCsv covers every page and keeps createdAt", async () => {
  const { store, at } = clockStore();
  for (let i = 0; i < 410; i++) {
    at(new Date(ago(10).getTime() + i * 1000));
    await store.addSignup({ email: `w${i}@x.example` });
  }
  const ls = lines(await admin.waitlistCsv(store));
  assert.equal(ls[0], '"id","email","created_at"');
  assert.equal(ls.length, 411);
  assert.ok(ls[1].includes('"w409@x.example"'));
  assert.ok(ls[410].endsWith(`"w0@x.example","${ago(10).toISOString()}"`));
});

test("interviewsCsv lists every column and escapes formulas", async () => {
  const { store, at } = clockStore();
  at(ago(1));
  const r = await store.addInterview({ name: "+cmd", email: "a@x.example", role: "teen", ageRange: "15-17" });
  const ls = lines(await admin.interviewsCsv(store));
  assert.equal(ls[0], '"id","name","email","role","age_range","status","created_at"');
  assert.equal(ls[1], `"${r.id}","'+cmd","a@x.example","teen","15-17","new","${ago(1).toISOString()}"`);
  assert.equal(ls.length, 2);
});

test("eventsSummaryCsv rows are in order and fully quoted", () => {
  const ls = lines(
    admin.eventsSummaryCsv({
      days: 7, total: 4, uniqueVisitors: 2, waitlistSubmitted: 1, interactiveCompleted: 1, conversion: 0.5,
      byDay: [{ day: "2026-03-15", count: 4 }],
      byPath: [{ path: "/", count: 4 }],
      ctaClicks: [{ label: "nav", count: 2 }],
    }),
  );
  assert.deepEqual(ls, [
    '"metric","key","value"',
    '"days","","7"',
    '"total","","4"',
    '"unique_visitors","","2"',
    '"waitlist_submitted","","1"',
    '"interactive_completed","","1"',
    '"conversion","","0.5"',
    '"day","2026-03-15","4"',
    '"path","/","4"',
    '"cta","nav","2"',
  ]);
});

async function seeded() {
  const { store, at } = clockStore();
  for (const [d, n] of [[ago(30), 2], [ago(8), 1], [ago(6), 2], [NOW, 1]]) {
    at(d);
    for (let i = 0; i < n; i++) await store.addSignup({ email: `s${d.getTime()}-${i}@x.example` });
  }
  at(ago(3));
  await store.addInterview({ name: "A", email: "a@x.example", role: "parent", ageRange: "12-14" });
  const pv = async (d, h) => { at(d); await store.addEvent({ type: "pageview", path: "/", visitorHash: h.repeat(64) }); };
  await pv(NOW, "a");
  await pv(ago(1), "b");
  await pv(ago(1), "b");
  await pv(ago(29), "c");
  await pv(ago(45), "d");
  at(NOW);
  return store;
}

test("dashboardFigures", async () => {
  const f = await admin.dashboardFigures(await seeded(), NOW);
  assert.deepEqual(f, { waitlistTotal: 6, waitlistLast7Days: 3, interviewRequests: 1, visitors30d: 3 });
});

test("pageviewSeries is 30 zero-filled days ending today", async () => {
  const s = await admin.pageviewSeries(await seeded(), NOW);
  assert.equal(s.length, 30);
  assert.equal(s[0].day, "2026-02-14");
  assert.equal(s[0].count, 1);
  assert.deepEqual(s[29], { day: "2026-03-15", count: 1, isToday: true });
  assert.equal(s[28].count, 2);
  assert.equal(s.filter((d) => d.isToday).length, 1);
  assert.equal(s.reduce((n, d) => n + d.count, 0), 4);
});

test("parsePage", () => {
  assert.equal(admin.PAGE_SIZE, 50);
  assert.deepEqual(admin.parsePage("1"), { page: 1, limit: 50, offset: 0 });
  assert.deepEqual(admin.parsePage("4"), { page: 4, limit: 50, offset: 150 });
  assert.deepEqual(admin.parsePage(["5", "1"]), { page: 5, limit: 50, offset: 200 });
  assert.equal(admin.parsePage("99999999999999999999").page, 10000);
  for (const bad of [undefined, null, "", " 2", "02x", "0", "-2", "abc", "2.5", "1e3", 3, [], [4], {}]) {
    assert.deepEqual(admin.parsePage(bad), { page: 1, limit: 50, offset: 0 }, JSON.stringify(bad));
  }
});

test("isInterviewStatus", () => {
  assert.deepEqual([...admin.INTERVIEW_STATUSES], ["new", "contacted", "scheduled", "done", "declined"]);
  for (const s of admin.INTERVIEW_STATUSES) assert.equal(admin.isInterviewStatus(s), true);
  for (const s of ["New", "done ", "", null, undefined, 0, ["new"]]) assert.equal(admin.isInterviewStatus(s), false);
});
