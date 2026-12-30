import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { scryptSync } from "node:crypto";

const root = process.cwd();
const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

const SECRET_KEYS = ["ADMIN_PASSWORD_HASH", "ADMIN_SESSION_SECRET", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY"];

function schemaKeys() {
  const src = read("src/lib/env-schema.ts");
  const m = src.match(/const\s+KEYS\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(m, "KEYS array found in env-schema.ts");
  const keys = [...m[1].matchAll(/["']([A-Z][A-Z0-9_]*)["']/g)].map((x) => x[1]);
  assert.ok(keys.length >= 12, `expected at least 12 keys, got ${keys.length}`);
  return keys;
}

let modPromise;
function loadSchema() {
  if (!modPromise) {
    modPromise = (async () => {
      const src = read("src/lib/env-schema.ts");
      const ts = (await import("typescript")).default;
      const out = ts.transpileModule(src, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const dir = mkdtempSync(join(tmpdir(), "env-docs-test-"));
      tmpDirs.push(dir);
      const file = join(dir, "env-schema.mjs");
      writeFileSync(file, out);
      return import(pathToFileURL(file).href);
    })();
  }
  return modPromise;
}

const SCRIPT = "scripts/hash-password.mjs";
function scriptPath() {
  const p = join(root, SCRIPT);
  assert.ok(existsSync(p), `${SCRIPT} should exist`);
  return p;
}
function runHash(args, input = "") {
  return execFileSync(process.execPath, [scriptPath(), ...args], { input, encoding: "utf8", cwd: root });
}
const HASH_RE = /^scrypt\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/;
function verifies(hash, pw) {
  const m = hash.match(HASH_RE);
  assert.ok(m, `hash format: ${hash}`);
  const salt = Buffer.from(m[1], "base64url");
  const key = Buffer.from(m[2], "base64url");
  return scryptSync(pw, salt, key.length).equals(key);
}

function templateLines() {
  const doc = read("docs/ENV.md");
  const m = doc.match(/```dotenv[^\n]*\n([\s\S]*?)```/);
  assert.ok(m, "docs/ENV.md has a ```dotenv .env.example template block");
  return m[1].split(/\r?\n/);
}

test("docs/ENV.md .env.example template lists every schema variable with a comment and no real values", () => {
  const keys = schemaKeys();
  const lines = templateLines();
  for (const key of keys) {
    const re = new RegExp(`^(#\\s*)?${key}=(.*)$`);
    const idx = lines.findIndex((l) => re.test(l.trim()));
    assert.ok(idx >= 0, `template has a ${key}= line`);
    const [, commented, value] = lines[idx].trim().match(re);
    if (!commented) assert.equal(value.trim(), "", `${key} has no value in the template`);
    if (SECRET_KEYS.includes(key)) {
      assert.ok(!commented && value.trim() === "", `${key} is a bare empty ${key}= line`);
    }
    let j = idx - 1;
    while (j >= 0 && lines[j].trim() === "") j--;
    const prev = j >= 0 ? lines[j].trim() : "";
    assert.ok(
      prev.startsWith("#") && !/^#\s*[A-Z][A-Z0-9_]*=/.test(prev),
      `${key} has a descriptive comment line directly above it`
    );
  }
  for (const l of lines) {
    const t = l.trim();
    if (!t || t.startsWith("#")) continue;
    assert.match(t, /^[A-Z][A-Z0-9_]*=$/, `uncommented template line carries no value: ${t}`);
  }
});

test("docs/ENV.md has a table row per variable, explains hash-password, and README links it", () => {
  const keys = schemaKeys();
  const doc = read("docs/ENV.md");
  const rows = doc.split(/\r?\n/).filter((l) => l.trim().startsWith("|"));
  for (const key of keys) {
    assert.ok(rows.some((r) => r.includes(key)), `docs/ENV.md table has a row for ${key}`);
  }
  assert.match(doc, /npm run hash-password/);
  assert.match(doc, /\.env\.example/, "docs/ENV.md mentions .env.example");
  assert.match(read("README.md"), /\]\((?:\.\/)?docs\/ENV\.md\)/, "README links docs/ENV.md");
});

test(".gitignore ignores .env* and .data/ but keeps .env.example", () => {
  const lines = read(".gitignore").split(/\r?\n/).map((l) => l.trim());
  const envIdx = lines.indexOf(".env*");
  const keepIdx = lines.lastIndexOf("!.env.example");
  assert.ok(envIdx >= 0, ".gitignore has .env*");
  assert.ok(keepIdx > envIdx, "!.env.example comes after .env*");
  assert.ok(lines.some((l) => l === ".data/" || l === ".data" || l === "/.data/"), ".gitignore has .data/");
  const rest = lines.slice(keepIdx + 1).filter((l) => l && !l.startsWith("#"));
  assert.ok(!rest.some((l) => /^\/?\.env/.test(l)), "no .env pattern re-ignores .env.example after the negation");
});

test("package.json has a hash-password script and the script is a plain CLI", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.match(String(pkg.scripts?.["hash-password"] || ""), /node\s+(?:\.\/)?scripts\/hash-password\.mjs/);
  const src = read(SCRIPT);
  assert.doesNotMatch(src, /^\s*export\s/m, "script has no exports");
  assert.match(src, /node:crypto/);
});

test("hash from argv is one base64url line, random-salted, verifiable and accepted by parseEnv", async () => {
  const out1 = runHash(["correct horse battery"]);
  const out2 = runHash(["correct horse battery"]);
  for (const out of [out1, out2]) {
    assert.ok(out.endsWith("\n") && out.indexOf("\n") === out.length - 1, "exactly one output line");
    assert.match(out.trim(), HASH_RE);
    assert.ok(!out.includes("="), "no base64 padding");
  }
  const h1 = out1.trim();
  const h2 = out2.trim();
  assert.notEqual(h1.split("$")[1], h2.split("$")[1], "two runs use different salts");
  assert.ok(verifies(h1, "correct horse battery"), "hash verifies with scrypt");
  assert.ok(!verifies(h1, "wrong password"), "wrong password does not verify");

  const { parseEnv } = await loadSchema();
  const r = parseEnv({
    NODE_ENV: "development",
    ADMIN_PASSWORD_HASH: h1,
    ADMIN_SESSION_SECRET: "s".repeat(40),
  });
  assert.equal(r.features.admin, true, "parseEnv accepts the hash and turns admin on");
});

test("stdin input is trimmed, argv wins over stdin, empty input exits non-zero", () => {
  const fromStdin = runHash([], "hunter2-pass\n").trim();
  assert.match(fromStdin, HASH_RE);
  assert.ok(verifies(fromStdin, "hunter2-pass"), "stdin hash matches the password without the newline");
  const fromCrlf = runHash([], "hunter2-pass\r\n").trim();
  assert.ok(verifies(fromCrlf, "hunter2-pass"), "CRLF is trimmed too");

  const argvWins = runHash(["argv-pass"], "stdin-pass\n").trim();
  assert.ok(verifies(argvWins, "argv-pass"), "argv[2] wins over stdin");

  const p = scriptPath();
  for (const [args, input] of [[[""], ""], [[], ""], [[], "\n"]]) {
    const r = spawnSync(process.execPath, [p, ...args], { input, encoding: "utf8", cwd: root });
    assert.notEqual(r.status, 0, `empty password (${JSON.stringify(args)}, ${JSON.stringify(input)}) exits non-zero`);
    assert.doesNotMatch(r.stdout || "", /scrypt\$/, "no hash printed for empty input");
  }
});
