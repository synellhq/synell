import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findCopyIssues, listCopyFiles } from "../../scripts/copy-guard.mjs";

const root = process.cwd();

test("flags banned copy", () => {
  const issues = findCopyIssues("export const A = () => <p>Learn more!</p>;");
  assert.deepEqual(issues.map((i) => i.match).sort(), ["!", "Learn more"]);
});

test("ignores code operators and Tailwind important", () => {
  const src = 'const f = (a, b, o) => a != b && !o;\nconst c = <i className="!mt-0" />;';
  assert.deepEqual(findCopyIssues(src), []);
});

test("repo copy is clean", () => {
  const hits = [];
  for (const rel of listCopyFiles(root)) {
    for (const i of findCopyIssues(readFileSync(join(root, rel), "utf8"), rel)) {
      hits.push(`${i.file}:${i.line}:${i.match}`);
    }
  }
  assert.deepEqual(hits, [], `copy issues:\n${hits.join("\n")}`);
});
