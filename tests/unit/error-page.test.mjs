import { test } from "node:test";
import assert from "node:assert/strict";
import { ERROR_COPY, NOT_FOUND_COPY, formatDigest } from "../../src/lib/error-page.ts";

test("copy titles", () => {
  assert.equal(ERROR_COPY.title, "Something went wrong");
  assert.equal(ERROR_COPY.retry, "Retry");
  assert.equal(NOT_FOUND_COPY.title, "Page not found");
});

test("formatDigest", () => {
  assert.equal(formatDigest("abc123"), "Error reference: abc123");
  assert.equal(formatDigest("  abc123  "), "Error reference: abc123");
  assert.equal(formatDigest(""), null);
  assert.equal(formatDigest("   "), null);
  assert.equal(formatDigest(undefined), null);
  assert.equal(formatDigest(42), null);
});
