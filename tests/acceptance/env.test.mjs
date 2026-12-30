import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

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

let modPromise;
function loadSchema() {
  if (!modPromise) {
    modPromise = (async () => {
      const src = read("src/lib/env-schema.ts");
      const ts = (await import("typescript")).default;
      const out = ts.transpileModule(src, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const dir = mkdtempSync(join(tmpdir(), "env-schema-test-"));
      tmpDirs.push(dir);
      const file = join(dir, "env-schema.mjs");
      writeFileSync(file, out);
      const mod = await import(pathToFileURL(file).href);
      assert.equal(typeof mod.parseEnv, "function", "env-schema.ts exports parseEnv");
      return mod;
    })();
  }
  return modPromise;
}

async function thrownMessage(source) {
  const { parseEnv } = await loadSchema();
  let err;
  try {
    parseEnv(source);
  } catch (e) {
    err = e;
  }
  assert.ok(err instanceof Error, `parseEnv should throw for ${JSON.stringify(Object.keys(source))}`);
  return String(err.message);
}

const NO_FEATURES = { supabase: false, email: false, admin: false };

test("env-schema.ts is pure and self-contained; env.ts and instrumentation.ts are wired", () => {
  const schema = read("src/lib/env-schema.ts");
  assert.doesNotMatch(schema, /process\.env/, "parseEnv must not read process.env");
  assert.doesNotMatch(schema, /console\./, "env-schema.ts must not log");
  assert.doesNotMatch(schema, /^\s*import\s/m, "env-schema.ts has no imports");
  const env = read("src/lib/env.ts");
  const firstStmt = env
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("//"));
  assert.match(firstStmt || "", /^import\s+["']server-only["'];?$/, "env.ts starts with import \"server-only\"");
  assert.match(env, /parseEnv\(\s*process\.env\s*\)/);
  assert.match(env, /export\s+(?:const|let)\s+env\b|export\s*\{[^}]*\benv\b/);
  assert.match(env, /export\s+(?:const|let)\s+features\b|export\s*\{[^}]*\bfeatures\b/);
  const inst = read("instrumentation.ts");
  assert.match(inst, /export\s+(async\s+)?function\s+register/);
  assert.match(inst, /import\(\s*["'](?:\.\/|@\/)src\/lib\/env["']\s*\)/);
});

test("empty dev env passes with all features false and one warning per optional group", async () => {
  const { parseEnv } = await loadSchema();
  for (const source of [{}, { NODE_ENV: "development" }]) {
    const r = parseEnv(source);
    assert.deepEqual(r.features, NO_FEATURES);
    assert.equal(r.env.SITE_URL, "http://localhost:3000");
    assert.ok(Array.isArray(r.warnings));
    assert.equal(r.warnings.length, 3, `expected 3 warnings, got ${JSON.stringify(r.warnings)}`);
    for (const w of r.warnings) {
      assert.equal(typeof w, "string");
      assert.ok(!w.includes("\n"), "each warning is one line");
    }
  }
  const blanks = parseEnv({
    NODE_ENV: "development",
    SUPABASE_URL: "",
    SUPABASE_SERVICE_ROLE_KEY: "   ",
    RESEND_API_KEY: "",
    EMAIL_FROM: "",
    ADMIN_PASSWORD_HASH: "",
    ADMIN_SESSION_SECRET: "  ",
  });
  assert.deepEqual(blanks.features, NO_FEATURES, "blank values count as unset");
  assert.equal(blanks.warnings.length, 3);
});

test("a half-set supabase or email group throws naming both vars", async () => {
  let msg = await thrownMessage({ NODE_ENV: "development", SUPABASE_URL: "https://abc.supabase.co" });
  assert.ok(msg.includes("SUPABASE_URL"), msg);
  assert.ok(msg.includes("SUPABASE_SERVICE_ROLE_KEY"), msg);
  msg = await thrownMessage({ NODE_ENV: "development", SUPABASE_URL: "  ", SUPABASE_SERVICE_ROLE_KEY: "service-key-abc" });
  assert.ok(msg.includes("SUPABASE_URL") && msg.includes("SUPABASE_SERVICE_ROLE_KEY"), msg);
  msg = await thrownMessage({ NODE_ENV: "development", RESEND_API_KEY: "re_test_key" });
  assert.ok(msg.includes("RESEND_API_KEY") && msg.includes("EMAIL_FROM"), msg);
});

test("a bad SITE_URL or NODE_ENV throws, and all problems are listed in one error", async () => {
  let msg = await thrownMessage({ NODE_ENV: "development", SITE_URL: "not a url" });
  assert.ok(msg.includes("SITE_URL"), msg);
  msg = await thrownMessage({ NODE_ENV: "staging" });
  assert.ok(msg.includes("NODE_ENV"), msg);
  msg = await thrownMessage({
    NODE_ENV: "development",
    SITE_URL: "not a url",
    SUPABASE_URL: "https://abc.supabase.co",
    EMAIL_DAILY_CAP: "abc",
  });
  for (const name of ["SITE_URL", "SUPABASE_SERVICE_ROLE_KEY", "EMAIL_DAILY_CAP"]) {
    assert.ok(msg.includes(name), `error lists ${name}: ${msg}`);
  }
  assert.match(msg, /Fix:/, "each problem carries a fix hint");
});

test("provided secret values never appear in the error message", async () => {
  const source = {
    NODE_ENV: "development",
    SITE_URL: "not a url VALUE-777",
    SUPABASE_SERVICE_ROLE_KEY: "sk-supa-SECRETVALUE-123456789",
    ADMIN_PASSWORD_HASH: "plaintext-hunter2-QWERTY",
    ADMIN_SESSION_SECRET: "tooShortSecretXYZ",
    RESEND_API_KEY: "re_LEAKME_abcdef123",
    STORAGE_DRIVER: "dropbox-BOGUS-DRIVER",
  };
  const msg = await thrownMessage(source);
  for (const name of ["SITE_URL", "SUPABASE_URL", "ADMIN_PASSWORD_HASH", "ADMIN_SESSION_SECRET", "EMAIL_FROM", "STORAGE_DRIVER"]) {
    assert.ok(msg.includes(name), `error names ${name}: ${msg}`);
  }
  for (const [name, value] of Object.entries(source)) {
    if (name === "NODE_ENV") continue;
    assert.ok(!msg.includes(value), `error message leaks the value of ${name}`);
  }
  for (const frag of ["SECRETVALUE", "hunter2", "tooShortSecretXYZ", "LEAKME", "BOGUS", "VALUE-777"]) {
    assert.ok(!msg.includes(frag), `error message leaks ${frag}`);
  }
});

test("defaults for caps and STORAGE_DRIVER", async () => {
  const { parseEnv } = await loadSchema();
  const dev = parseEnv({ NODE_ENV: "development" });
  assert.equal(dev.env.EMAIL_DAILY_CAP, 80);
  assert.equal(dev.env.SIGNUP_DAILY_CAP, 2000);
  assert.equal(dev.env.EVENTS_DAILY_CAP, 20000);
  assert.equal(dev.env.STORAGE_DRIVER, "file");

  const over = parseEnv({ NODE_ENV: "development", EMAIL_DAILY_CAP: "5", STORAGE_DRIVER: "memory" });
  assert.equal(over.env.EMAIL_DAILY_CAP, 5);
  assert.equal(over.env.STORAGE_DRIVER, "memory");

  for (const bad of ["abc", "0", "-3", "1.5"]) {
    const msg = await thrownMessage({ NODE_ENV: "development", SIGNUP_DAILY_CAP: bad });
    assert.ok(msg.includes("SIGNUP_DAILY_CAP"), `cap ${bad} rejected: ${msg}`);
  }

  const prodNone = await thrownMessage({ NODE_ENV: "production", SITE_URL: "https://synell.example" });
  assert.ok(prodNone.includes("STORAGE_DRIVER"), `production without storage throws: ${prodNone}`);

  const prodPg = parseEnv({
    NODE_ENV: "production",
    SITE_URL: "https://synell.example",
    DATABASE_URL: "postgres://app:pw@db.example.com:5432/synell",
  });
  assert.equal(prodPg.env.STORAGE_DRIVER, "postgres");

  const prodSupa = parseEnv({
    NODE_ENV: "production",
    SITE_URL: "https://synell.example",
    SUPABASE_URL: "https://abc.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key-abc",
  });
  assert.equal(prodSupa.env.STORAGE_DRIVER, "supabase");
  assert.equal(prodSupa.features.supabase, true);
});

function walk(dir) {
  const abs = join(root, dir);
  if (!existsSync(abs)) return [];
  const out = [];
  for (const name of readdirSync(abs)) {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) out.push(...walk(rel));
    else if (/\.(tsx?|jsx?|mjs|cjs)$/.test(name)) out.push(rel);
  }
  return out;
}

test("no NEXT_PUBLIC_ secret names in src or app", () => {
  const bad = /NEXT_PUBLIC_\w*(SECRET|KEY|PASSWORD|HASH|TOKEN|SERVICE_ROLE)/;
  const hits = [...walk("src"), ...walk("app")].filter((f) => bad.test(readFileSync(join(root, f), "utf8")));
  assert.deepEqual(hits, []);
});
