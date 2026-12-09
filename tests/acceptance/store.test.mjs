import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, appendFileSync, statSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import * as nodeModule from "node:module";
import { runStoreContract } from "../unit/store-contract.mjs";

const root = process.cwd();
const FILE_TS = join(root, "src/lib/store/file.ts");
const INDEX_TS = join(root, "src/lib/store/index.ts");
const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});
function freshDir() {
  const d = mkdtempSync(join(tmpdir(), "store-acc-"));
  tmpDirs.push(d);
  return d;
}

// Resolve hook: stub "server-only" and resolve extensionless relative imports to .ts
const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      try { return nextResolve(specifier + ".ts", context); } catch {}
      try { return nextResolve(specifier + "/index.ts", context); } catch {}
    }
    return nextResolve(specifier, context);
  },
});
`;
const HOOK_URL = "data:text/javascript," + encodeURIComponent(HOOK_SRC);
await import(HOOK_URL);
assert.equal(typeof nodeModule.registerHooks, "function");

async function loadFileStore() {
  assert.ok(existsSync(FILE_TS), "src/lib/store/file.ts should exist");
  const mod = await import(pathToFileURL(FILE_TS).href);
  assert.equal(typeof mod.createFileStore, "function", "file.ts exports createFileStore");
  return mod;
}

function readAllLines(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) continue;
    const text = readFileSync(p, "utf8");
    out.push({ name, text });
  }
  return out;
}

runStoreContract("file store (acceptance)", async ({ now }) => {
  const { createFileStore } = await loadFileStore();
  return createFileStore({ dir: join(freshDir(), "data"), now });
});

test("file store persists across instances, including status updates", async () => {
  const { createFileStore } = await loadFileStore();
  const dir = join(freshDir(), "data");
  const a = createFileStore({ dir });
  const s = await a.addSignup({ email: "Persist@Example.com" });
  assert.equal(s.created, true);
  const iv = await a.addInterview({ name: "Pat", email: "pat@example.com", role: "parent", ageRange: "6-9" });
  await a.addEvent({ type: "pageview", path: "/", visitorHash: "a".repeat(64) });
  const upd = await a.updateInterviewStatus(iv.id, "contacted");
  assert.equal(upd?.status, "contacted");

  const b = createFileStore({ dir });
  assert.equal(await b.countSignups(), 1);
  assert.equal(await b.countInterviews(), 1);
  assert.equal(await b.countEvents(), 1);
  const dup = await b.addSignup({ email: " persist@example.com " });
  assert.equal(dup.created, false);
  assert.equal(dup.signup.id, s.signup.id);
  const list = await b.listInterviews();
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].status, "contacted");
  assert.equal(await b.updateInterviewStatus("no-such-id", "done"), null);
});

test("file store writes newline-terminated JSON lines and is lazy about the directory", async () => {
  const { createFileStore } = await loadFileStore();
  const dir = join(freshDir(), "nested", "data");
  const store = createFileStore({ dir });
  assert.equal(existsSync(dir), false, "creating the store must not touch disk");
  const empty = await store.listSignups();
  assert.deepEqual(empty, { items: [], nextCursor: null });
  assert.equal(await store.countEvents(), 0);
  assert.equal(existsSync(dir), false, "reads must not create the directory");

  await store.addSignup({ email: "lines@example.com" });
  await store.addEvent({ type: "pageview", path: "/faq", visitorHash: "a".repeat(64) });
  const files = readAllLines(dir);
  assert.ok(files.length >= 1, "at least one data file written");
  let sawEmail = false;
  for (const { name, text } of files) {
    if (!text) continue;
    assert.ok(text.endsWith("\n"), `${name} ends with a newline`);
    for (const line of text.split("\n").filter(Boolean)) {
      assert.doesNotThrow(() => JSON.parse(line), `${name} line is JSON: ${line}`);
    }
    if (text.includes("lines@example.com")) sawEmail = true;
  }
  assert.ok(sawEmail, "signup email stored in a JSON line");
});

test("concurrent writes are serialized: no lost events, one signup per email", async () => {
  const { createFileStore } = await loadFileStore();
  const dir = join(freshDir(), "data");
  const store = createFileStore({ dir });
  await Promise.all(Array.from({ length: 40 }, (_, i) => store.addEvent({ type: "pageview", path: `/p${i % 4}`, visitorHash: "a".repeat(64) })));
  const results = await Promise.all(Array.from({ length: 6 }, () => store.addSignup({ email: "race@example.com" })));
  assert.equal(results.filter((r) => r.created).length, 1, "exactly one signup created");
  assert.equal(new Set(results.map((r) => r.signup.id)).size, 1);

  const fresh = createFileStore({ dir });
  assert.equal(await fresh.countEvents(), 40);
  assert.equal(await fresh.countSignups(), 1);
  for (const { name, text } of readAllLines(dir)) {
    for (const line of text.split("\n").filter(Boolean)) {
      assert.doesNotThrow(() => JSON.parse(line), `${name} has an interleaved line: ${line}`);
    }
  }
});

test("a torn trailing line is skipped on read", async () => {
  const { createFileStore } = await loadFileStore();
  const dir = join(freshDir(), "data");
  const a = createFileStore({ dir });
  await a.addSignup({ email: "one@example.com" });
  await a.addEvent({ type: "pageview", path: "/", visitorHash: "a".repeat(64) });
  for (const { name } of readAllLines(dir)) appendFileSync(join(dir, name), '{"broken');
  const b = createFileStore({ dir });
  assert.equal(await b.countSignups(), 1);
  assert.equal(await b.countEvents(), 1);
  assert.equal((await b.listSignups()).items[0].email, "one@example.com");
});

function runChild(envVars) {
  assert.ok(existsSync(INDEX_TS), "src/lib/store/index.ts should exist");
  const cwd = freshDir();
  const script = `
import { existsSync } from "node:fs";
const m = await import(${JSON.stringify(pathToFileURL(INDEX_TS).href)});
const out = {};
out.status1 = m.storageStatus();
out.dataAfterStatus = existsSync(".data");
const s1 = await m.getStore();
const s2 = await m.getStore();
out.same = s1 === s2;
out.status2 = m.storageStatus();
out.created = (await s1.addSignup({ email: "child@example.com" })).created;
out.count = await s1.countSignups();
process.stdout.write("RESULT" + JSON.stringify(out));
`;
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--import", HOOK_URL, "--input-type=module", "-e", script],
    { cwd, env: { PATH: process.env.PATH ?? "", ...envVars }, encoding: "utf8", timeout: 60_000 }
  );
  assert.equal(r.status, 0, `child failed: ${r.stderr}`);
  const idx = r.stdout.indexOf("RESULT");
  assert.ok(idx >= 0, `no result: ${r.stdout} ${r.stderr}`);
  return { out: JSON.parse(r.stdout.slice(idx + 6)), stderr: r.stderr, cwd };
}

test("index: no env set picks persistent file storage under .data/ lazily", () => {
  const { out, stderr, cwd } = runChild({});
  assert.deepEqual(out.status1, { driver: "file", persistent: true });
  assert.deepEqual(out.status2, { driver: "file", persistent: true });
  assert.equal(out.dataAfterStatus, false, "storageStatus() must not create .data");
  assert.equal(out.same, true, "getStore() is memoized");
  assert.equal(out.created, true);
  assert.equal(out.count, 1);
  const data = join(cwd, ".data");
  assert.ok(existsSync(data), ".data/ created on first write");
  assert.ok(readAllLines(data).some((f) => f.text.includes("child@example.com")), "signup written under .data/");
  assert.doesNotMatch(stderr, /file storage/i, "no production warning in development");
});

test("index: STORAGE_DRIVER=memory is not persistent and writes nothing to disk", () => {
  const { out, cwd } = runChild({ NODE_ENV: "development", STORAGE_DRIVER: "memory" });
  assert.deepEqual(out.status1, { driver: "memory", persistent: false });
  assert.equal(out.same, true);
  assert.equal(out.created, true);
  assert.equal(out.count, 1);
  assert.equal(existsSync(join(cwd, ".data")), false);
});

test("index: file storage in production logs one loud warning", () => {
  const { out, stderr } = runChild({
    NODE_ENV: "production",
    SITE_URL: "https://synell.example",
    STORAGE_DRIVER: "file",
  });
  assert.deepEqual(out.status1, { driver: "file", persistent: true });
  const lines = stderr.split("\n").filter((l) => /file storage/i.test(l));
  assert.equal(lines.length, 1, `expected exactly one file-storage warning, got: ${stderr}`);
  assert.match(lines[0], /WARNING/);
});
