import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileStore } from "../../src/lib/store/file.ts";
import { runStoreContract } from "./store-contract.mjs";

const dirs = [];
function freshDir() {
  const d = mkdtempSync(join(tmpdir(), "store-file-"));
  dirs.push(d);
  return d;
}
after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

runStoreContract("file store", ({ now }) => createFileStore({ dir: freshDir(), now }));

test("file store persists across instances", async () => {
  const dir = freshDir();
  const a = createFileStore({ dir });
  const s = await a.addSignup({ email: "A@Example.com" });
  const iv = await a.addInterview({ name: "Pat", email: "p@example.com", role: "parent", ageRange: "6-9" });
  await a.updateInterviewStatus(iv.id, "done");
  const b = createFileStore({ dir });
  assert.equal(await b.countSignups(), 1);
  assert.equal((await b.addSignup({ email: "a@example.com" })).signup.id, s.signup.id);
  assert.equal((await b.listInterviews()).items[0].status, "done");
});
