#!/usr/bin/env node
// Applies db/migrations/*.sql to DATABASE_URL in filename order.
// Applied files are tracked in schema_migrations; each file runs in its own
// transaction together with its schema_migrations insert.
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const MIGRATIONS_DIR = join(repoRoot, "db/migrations");

export async function listMigrations(dir) {
  const names = await readdir(dir);
  return names.filter((n) => n.endsWith(".sql")).sort();
}

async function main() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.error("DATABASE_URL is not set: set it to the Postgres connection string to migrate.");
    process.exitCode = 1;
    return;
  }

  let sql;
  let current = "";
  try {
    const { default: postgres } = await import("postgres");
    sql = postgres(url, { max: 1, onnotice: () => {} });
    await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
    const rows = await sql`select name from schema_migrations`;
    const applied = new Set(rows.map((r) => r.name));
    let ran = 0;
    for (const name of await listMigrations(MIGRATIONS_DIR)) {
      if (applied.has(name)) continue;
      current = name;
      const fileText = await readFile(join(MIGRATIONS_DIR, name), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(fileText);
        await tx`insert into schema_migrations (name) values (${name})`;
      });
      console.log(`applied ${name}`);
      ran += 1;
    }
    current = "";
    if (ran === 0) console.log("up to date");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`migration failed: ${current || "(setup)"}: ${message}`);
    process.exitCode = 1;
  } finally {
    if (sql) await sql.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
