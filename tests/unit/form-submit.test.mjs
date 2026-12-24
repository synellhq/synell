import { test } from "node:test";
import assert from "node:assert/strict";
import { mapSubmitError, firstInvalid } from "../../src/lib/form-submit.ts";

test("null maps to the network message", () => {
  const r = mapSubmitError(null);
  assert.deepEqual(r.fieldErrors, {});
  assert.match(r.formError, /Couldn't reach the server/);
});

test("400 keeps only string field errors", () => {
  const r = mapSubmitError({ status: 400, data: { fieldErrors: { email: "bad", name: 3 } } });
  assert.deepEqual(r.fieldErrors, { email: "bad" });
  assert.equal(r.formError, "");
});

test("400 without usable fields gives a form error", () => {
  for (const data of [null, "x", {}, { fieldErrors: [] }]) {
    const r = mapSubmitError({ status: 400, data });
    assert.deepEqual(r.fieldErrors, {});
    assert.equal(r.formError, "Check your details and try again.");
  }
});

test("429 uses server message or fallback", () => {
  assert.equal(mapSubmitError({ status: 429, data: { error: "Slow down" } }).formError, "Slow down");
  assert.match(mapSubmitError({ status: 429, data: {} }).formError, /Too many requests/);
});

test("other statuses are generic", () => {
  const r = mapSubmitError({ status: 500, data: { error: "secret" } });
  assert.equal(r.formError, "Something went wrong. Please try again.");
  assert.deepEqual(r.fieldErrors, {});
});

test("firstInvalid picks the first non-empty key in order", () => {
  assert.equal(firstInvalid(["a", "b"], { b: "x", a: "y" }), "a");
  assert.equal(firstInvalid(["a", "b"], { a: "", b: "x" }), "b");
  assert.equal(firstInvalid(["a"], {}), null);
});
