import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const doc = () => readFileSync(join(root, "docs/DATABASE.md"), "utf8");
const readme = () => readFileSync(join(root, "README.md"), "utf8");
const headings = (md) => md.split(/\r?\n/).filter((l) => /^#{1,4}\s/.test(l));

test("DATABASE.md explains Neon setup with the pooled DATABASE_URL and db:migrate", () => {
  const d = doc();
  assert.ok(headings(d).some((h) => /neon/i.test(h)), "has a Neon heading");
  assert.match(d, /pooled/i, "mentions the pooled connection string");
  assert.match(d, /-pooler/, "shows the Neon -pooler host form");
  assert.match(d, /DATABASE_URL/);
  assert.match(d, /STORAGE_DRIVER=postgres/, "explains selecting the postgres driver");
  assert.match(d, /npm run db:migrate/);
  assert.match(d, /db\/migrations/);
  assert.match(d, /schema_migrations/);
});

test("DATABASE.md explains setting DATABASE_URL in Vercel", () => {
  const d = doc();
  assert.match(d, /Vercel/);
  assert.match(d, /Environment Variables|vercel env add/i);
  assert.match(d, /redeploy/i);
});

test("DATABASE.md gives exact steps to move from Neon to Supabase", () => {
  const d = doc();
  assert.ok(headings(d).some((h) => /supabase/i.test(h) && /(move|migrat|switch)/i.test(h)), "has a move-to-Supabase heading");
  assert.match(d, /```[\s\S]*?pg_dump[\s\S]*?```/, "pg_dump command in a code block");
  assert.match(d, /```[\s\S]*?pg_restore[\s\S]*?```/, "pg_restore command in a code block");
  assert.match(d, /--no-owner/);
  assert.match(d, /unpooled|direct/i, "dump uses the direct (unpooled) connection");
  assert.match(d, /20261209000001_supabase_rls\.sql/, "names the Supabase-only RLS file");
  assert.match(d, /optional/i, "RLS step marked optional");
  const swap = d.slice(d.search(/pg_restore/));
  assert.match(swap, /DATABASE_URL/, "swap DATABASE_URL after restoring");
});

test("DATABASE.md uses placeholder credentials only", () => {
  const d = doc();
  for (const m of d.matchAll(/postgres(?:ql)?:\/\/[^\s:@\/`]+:([^\s@`]+)@/g)) {
    assert.match(m[1], /^<[^>]+>$|^\[[^\]]+\]$|^\$\{?[A-Z_]+\}?$|password/i, `connection string password must be a placeholder: ${m[0]}`);
  }
});

test("README lists db:migrate and points to docs/DATABASE.md", () => {
  const md = readme();
  assert.match(md, /npm run db:migrate/);
  assert.match(md, /docs\/DATABASE\.md/, "README links the database guide");
});
