import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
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
      const dir = mkdtempSync(join(tmpdir(), "env-pg-test-"));
      tmpDirs.push(dir);
      const file = join(dir, "env-schema.mjs");
      writeFileSync(file, out);
      const mod = await import(pathToFileURL(file).href);
      assert.equal(typeof mod.parseEnv, "function");
      return mod;
    })();
  }
  return modPromise;
}

async function thrown(source) {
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

const PG = "postgres://app:pw@db.example.com:5432/synell";
const PROD = { NODE_ENV: "production", SITE_URL: "https://synell.example" };
const SUPA = { SUPABASE_URL: "https://abc.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-key-abc" };

test("postgres is an accepted STORAGE_DRIVER with a valid DATABASE_URL", async () => {
  const { parseEnv } = await loadSchema();
  const r = parseEnv({ NODE_ENV: "development", STORAGE_DRIVER: "postgres", DATABASE_URL: PG });
  assert.equal(r.env.STORAGE_DRIVER, "postgres");
  assert.equal(r.env.DATABASE_URL, PG);
  const r2 = parseEnv({ NODE_ENV: "test", STORAGE_DRIVER: "postgres", DATABASE_URL: "postgresql://u:p@h/db" });
  assert.equal(r2.env.STORAGE_DRIVER, "postgres", "postgresql:// is accepted too");
  const r3 = parseEnv({ NODE_ENV: "development", STORAGE_DRIVER: " Postgres ", DATABASE_URL: PG });
  assert.equal(r3.env.STORAGE_DRIVER, "postgres", "driver value is trimmed and case-insensitive");
  const msg = await thrown({ NODE_ENV: "development", STORAGE_DRIVER: "dropbox" });
  assert.ok(msg.includes("postgres"), `unrecognised-driver hint lists postgres: ${msg}`);
});

test("production defaults to postgres when DATABASE_URL is set, and postgres beats supabase", async () => {
  const { parseEnv } = await loadSchema();
  assert.equal(parseEnv({ ...PROD, DATABASE_URL: PG }).env.STORAGE_DRIVER, "postgres");
  assert.equal(parseEnv({ ...PROD, DATABASE_URL: PG, STORAGE_DRIVER: "" }).env.STORAGE_DRIVER, "postgres", "empty driver counts as unset");
  assert.equal(parseEnv({ ...PROD, DATABASE_URL: PG, ...SUPA }).env.STORAGE_DRIVER, "postgres");
  assert.equal(parseEnv({ ...PROD, ...SUPA }).env.STORAGE_DRIVER, "supabase");
});

test("production with no usable storage throws instead of falling back to file", async () => {
  let msg = await thrown({ ...PROD });
  assert.ok(msg.includes("STORAGE_DRIVER"), msg);
  msg = await thrown({ ...PROD, DATABASE_URL: "", STORAGE_DRIVER: "   " });
  assert.ok(msg.includes("STORAGE_DRIVER"), `empty strings count as unset: ${msg}`);
});

test("explicit file or memory stays allowed in production", async () => {
  const { parseEnv } = await loadSchema();
  assert.equal(parseEnv({ ...PROD, STORAGE_DRIVER: "file" }).env.STORAGE_DRIVER, "file");
  assert.equal(parseEnv({ ...PROD, STORAGE_DRIVER: "memory" }).env.STORAGE_DRIVER, "memory");
});

test("STORAGE_DRIVER=postgres without DATABASE_URL, or a malformed DATABASE_URL, throws", async () => {
  let msg = await thrown({ NODE_ENV: "development", STORAGE_DRIVER: "postgres" });
  assert.ok(msg.includes("DATABASE_URL"), msg);
  msg = await thrown({ ...PROD, STORAGE_DRIVER: "postgres" });
  assert.ok(msg.includes("DATABASE_URL"), msg);
  for (const bad of ["not a url", "mysql://u:p@h/db", "https://db.example.com/x"]) {
    msg = await thrown({ NODE_ENV: "development", DATABASE_URL: bad });
    assert.ok(msg.includes("DATABASE_URL"), `${bad} rejected: ${msg}`);
  }
});

test("DATABASE_URL never appears in errors or warnings", async () => {
  const { parseEnv } = await loadSchema();
  const S = "SENTINELpw42xyz";
  for (const bad of [`${S} not a url`, `mysql://u:${S}@h/db`, `postgres://u:${S}@[bad`, `http://u:${S}@h/db`]) {
    for (const base of [{ NODE_ENV: "development" }, { ...PROD }, { NODE_ENV: "development", STORAGE_DRIVER: "postgres" }]) {
      const msg = await thrown({ ...base, DATABASE_URL: bad });
      assert.ok(!msg.includes(S), `error leaks DATABASE_URL: ${msg}`);
      assert.ok(!msg.includes(bad));
    }
  }
  const ok = parseEnv({ ...PROD, DATABASE_URL: `postgres://u:${S}@db.example.com/app` });
  assert.ok(!JSON.stringify(ok.warnings).includes(S), "warnings never echo DATABASE_URL");
});

test("dev and test still default to file, and unset DATABASE_URL adds no warning", async () => {
  const { parseEnv } = await loadSchema();
  assert.equal(parseEnv({}).env.STORAGE_DRIVER, "file");
  assert.equal(parseEnv({ NODE_ENV: "test" }).env.STORAGE_DRIVER, "file");
  assert.equal(parseEnv({ NODE_ENV: "development", DATABASE_URL: PG }).env.STORAGE_DRIVER, "file");
  assert.equal(parseEnv({ NODE_ENV: "development" }).warnings.length, 3);
  assert.equal(parseEnv({ NODE_ENV: "development" }).env.DATABASE_URL, undefined);
});

test("env-schema KEYS and docs/ENV.md cover DATABASE_URL and postgres", () => {
  const src = read("src/lib/env-schema.ts");
  const keys = src.match(/const\s+KEYS\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(keys && /["']DATABASE_URL["']/.test(keys[1]), "KEYS lists DATABASE_URL");
  const doc = read("docs/ENV.md");
  const rows = doc.split(/\r?\n/).filter((l) => l.trim().startsWith("|"));
  assert.ok(rows.some((r) => r.includes("DATABASE_URL")), "table row for DATABASE_URL");
  const driverRow = rows.find((r) => r.includes("`STORAGE_DRIVER`"));
  assert.ok(driverRow && driverRow.includes("postgres"), "STORAGE_DRIVER row mentions postgres");
  const block = doc.match(/```dotenv[^\n]*\n([\s\S]*?)```/);
  assert.ok(block, "dotenv block");
  const lines = block[1].split(/\r?\n/).map((l) => l.trim());
  assert.ok(lines.includes("DATABASE_URL="), "bare DATABASE_URL= line in the template");
});
