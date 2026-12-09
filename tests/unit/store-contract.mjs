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
    await store.addEvent({ name: "pageview", path: "/old" });
    c.set("2026-03-09T08:00:00Z");
    await store.addEvent({ name: "pageview", path: "/faq" });
    c.set("2026-03-10T07:00:00Z");
    await store.addEvent({ name: "pageview", path: "/" });
    await store.addEvent({ name: "pageview", path: "/" });
    c.set("2026-03-10T12:00:00Z");
    const sum = await store.eventSummary({ days: 7 });
    assert.equal(sum.total, 3);
    assert.equal(sum.byDay.length, 7);
    assert.equal(sum.byDay[0].day, "2026-03-04");
    assert.equal(sum.byDay[6].count, 2);
    assert.deepEqual(sum.byPath, [{ path: "/", count: 2 }, { path: "/faq", count: 1 }]);
  });
}
