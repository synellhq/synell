import { test } from "node:test";
import assert from "node:assert/strict";

function clock(iso) {
  let t = new Date(iso).getTime();
  return {
    now: () => new Date(t),
    set: (s) => { t = new Date(s).getTime(); },
    tick: (ms = 1000) => { t += ms; },
  };
}

export function runStoreContract(label, makeStore) {
  test(`${label}: duplicate email returns created:false`, async () => {
    const c = clock("2026-03-10T12:00:00Z");
    const store = await makeStore({ now: c.now });
    const first = await store.addSignup({ email: "a@example.com" });
    assert.equal(first.created, true);
    const dup = await store.addSignup({ email: "  A@EXAMPLE.com " });
    assert.equal(dup.created, false);
    assert.equal(dup.signup.id, first.signup.id);
    assert.equal(await store.countSignups(), 1);
  });

  test(`${label}: pagination visits each item once`, async () => {
    const c = clock("2026-03-10T12:00:00Z");
    const store = await makeStore({ now: c.now });
    for (let i = 0; i < 5; i++) {
      await store.addSignup({ email: `e${i}@example.com` });
      c.tick(60_000);
    }
    const seen = [];
    const sizes = [];
    let cursor = undefined;
    for (let guard = 0; guard < 10; guard++) {
      const page = await store.listSignups({ limit: 2, cursor });
      sizes.push(page.items.length);
      seen.push(...page.items.map((s) => s.id));
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
    }
    assert.deepEqual(sizes, [2, 2, 1]);
    assert.equal(new Set(seen).size, 5);
  });

  test(`${label}: eventSummary counts by day and path`, async () => {
    const c = clock("2026-03-01T09:00:00Z");
    const store = await makeStore({ now: c.now });
    await store.addEvent({ type: "pageview", path: "/old", visitorHash: "a".repeat(64) });
    c.set("2026-03-09T08:00:00Z");
    await store.addEvent({ type: "pageview", path: "/faq", visitorHash: "a".repeat(64) });
    c.set("2026-03-10T07:00:00Z");
    await store.addEvent({ type: "pageview", path: "/", visitorHash: "a".repeat(64) });
    await store.addEvent({ type: "pageview", path: "/", visitorHash: "a".repeat(64) });
    c.set("2026-03-10T12:00:00Z");
    const sum = await store.eventSummary({ days: 7 });
    assert.equal(sum.total, 3);
    assert.equal(sum.byDay.length, 7);
    assert.equal(sum.byDay[0].day, "2026-03-04");
    assert.equal(sum.byDay[6].count, 2);
    assert.deepEqual(sum.byPath, [{ path: "/", count: 2 }, { path: "/faq", count: 1 }]);
  });

  test(`${label}: eventSummary counts cta labels, visitors and outcomes; rejects bad hashes`, async () => {
    const c = clock("2026-03-10T12:00:00Z");
    const store = await makeStore({ now: c.now });
    const a = "a".repeat(64);
    const b = "b".repeat(64);
    await store.addEvent({ type: "cta_click", path: "/", label: "hero", visitorHash: a });
    await store.addEvent({ type: "cta_click", path: "/", label: "nav", visitorHash: b });
    await store.addEvent({ type: "cta_click", path: "/", label: "nav", visitorHash: a });
    await store.addEvent({ type: "cta_click", path: "/", visitorHash: b });
    await store.addEvent({ type: "waitlist_submitted", path: "/", visitorHash: a });
    await store.addEvent({ type: "interactive_completed", path: "/", visitorHash: b });
    await assert.rejects(Promise.resolve().then(() => store.addEvent({ type: "pageview", path: "/", visitorHash: "not-a-hash" })));
    const sum = await store.eventSummary({ days: 1 });
    assert.equal(sum.total, 6);
    assert.deepEqual(sum.ctaClicks, [
      { label: "nav", count: 2 },
      { label: "(none)", count: 1 },
      { label: "hero", count: 1 },
    ]);
    assert.equal(sum.uniqueVisitors, 2);
    assert.equal(sum.waitlistSubmitted, 1);
    assert.equal(sum.interactiveCompleted, 1);
  });

  // The Supabase pruneEvents is a documented no-op until Postgres retention lands.
  if (/supabase/i.test(label)) return;

  const DAY = 86_400_000;
  const NOW = Date.parse("2026-06-30T12:00:00Z");
  const OLD = "c".repeat(64);
  const KEEP = "d".repeat(64);
  const cutoff = () => new Date(NOW - 60 * DAY);
  const oldDay = new Date(NOW - 61 * DAY).toISOString().slice(0, 10);

  async function seedRetention(store, c) {
    c.set(NOW - 61 * DAY);
    await store.addEvent({ type: "pageview", path: "/", visitorHash: OLD });
    await store.addEvent({ type: "cta_click", path: "/", label: "hero", visitorHash: OLD });
    await store.addEvent({ type: "waitlist_submitted", path: "/about", visitorHash: OLD });
    c.set(NOW - 59 * DAY);
    await store.addEvent({ type: "pageview", path: "/sources", visitorHash: KEEP });
    c.set(NOW);
  }

  test(`${label}: pruneEvents rolls up 61-day-old events and keeps the 59-day-old one`, async () => {
    const c = clock(NOW);
    const store = await makeStore({ now: c.now });
    await seedRetention(store, c);
    const before = await store.eventSummary({ days: 90 });
    assert.equal(before.total, 4);

    const res = await store.pruneEvents(cutoff());
    assert.deepEqual(res, { pruned: 3 });
    assert.equal(await store.countEvents(), 1);
    const left = (await store.listEvents({ limit: 10 })).items;
    assert.deepEqual(left.map((e) => [e.path, e.visitorHash]), [["/sources", KEEP]]);

    const after = await store.eventSummary({ days: 90 });
    assert.equal(after.total, before.total);
    assert.deepEqual(after.byDay, before.byDay);
    assert.deepEqual(after.byPath, before.byPath);
    assert.equal(after.waitlistSubmitted, 1);
    assert.deepEqual(after.ctaClicks, [{ label: "(none)", count: 1 }], "rolled-up clicks count under (none)");
    assert.equal(after.uniqueVisitors, 1, "uniqueVisitors is raw-only");
    assert.equal(after.byDay.find((d) => d.day === oldDay)?.count, 3);
  });

  test(`${label}: pruneEvents keeps an event exactly at the cutoff`, async () => {
    const c = clock(NOW - 60 * DAY);
    const store = await makeStore({ now: c.now });
    await store.addEvent({ type: "pageview", path: "/", visitorHash: KEEP });
    c.set(NOW);
    assert.deepEqual(await store.pruneEvents(cutoff()), { pruned: 0 });
    assert.equal(await store.countEvents(), 1);
  });

  test(`${label}: a second pruneEvents is a no-op`, async () => {
    const c = clock(NOW);
    const store = await makeStore({ now: c.now });
    await seedRetention(store, c);
    await store.pruneEvents(cutoff());
    const once = await store.eventSummary({ days: 90 });
    assert.deepEqual(await store.pruneEvents(cutoff()), { pruned: 0 });
    assert.deepEqual(await store.eventSummary({ days: 90 }), once);
  });

  test(`${label}: a later prune adds to an existing rollup`, async () => {
    const c = clock(NOW);
    const store = await makeStore({ now: c.now });
    await seedRetention(store, c);
    await store.pruneEvents(cutoff());
    c.set(NOW - 61 * DAY);
    await store.addEvent({ type: "pageview", path: "/", visitorHash: OLD });
    c.set(NOW);
    assert.deepEqual(await store.pruneEvents(cutoff()), { pruned: 1 });
    const sum = await store.eventSummary({ days: 90 });
    assert.equal(sum.byDay.find((d) => d.day === oldDay)?.count, 4);
    assert.equal(sum.byPath.find((p) => p.path === "/")?.count, 3);
    assert.equal(sum.total, 5);
  });
}
