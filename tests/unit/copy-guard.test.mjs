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

test("flags neuro words but not aneurysm or import specifiers", () => {
  const issues = findCopyIssues('const a = "Neuroscience"; const b = <p>neuro data</p>;');
  assert.deepEqual(issues.map((i) => i.match), ["Neuroscience", "neuro"]);
  assert.deepEqual(findCopyIssues('import x from "neuro-lib";\nconst a = <p>An aneurysm</p>;'), []);
});

test("flags '<Noun phrase>, <past-participle>.' headings only", () => {
  const issues = findCopyIssues("const A = () => <h2>Sleep, <em>logged</em>.</h2>;", "a.tsx");
  assert.deepEqual(issues, [{ file: "a.tsx", line: 1, text: "Sleep, logged.", match: "logged" }]);
  assert.equal(findCopyIssues("const A = () => <h3>Doses, written</h3>;")[0].match, "written");
  for (const src of [
    "const A = () => <p>Sleep, logged.</p>;",
    "const A = () => <h2>Mood, appetite and sleep</h2>;",
    "const A = () => <h1>Brain data your doctor can use.</h1>;",
    "const A = () => <p>Not clinically validated yet.</p>;",
  ]) {
    assert.deepEqual(findCopyIssues(src), [], src);
  }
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
