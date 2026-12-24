import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DB_INIT = 'db/migrations/0001_init.sql';
const DB_V2 = 'db/migrations/0002_analytics_events_v2.sql';
const SUPA_DIR = 'supabase/migrations';
const SUPA_INIT = 'supabase/migrations/20261209000000_init.sql';
const SUPA_RLS = 'supabase/migrations/20261209000001_supabase_rls.sql';
const SUPA_CAPS_NAME = '20261223000000_daily_caps.sql';
const SUPA_CAPS = `supabase/migrations/${SUPA_CAPS_NAME}`;
const RUNNER = 'scripts/db-migrate.mjs';
const TABLES = ['analytics_events', 'daily_caps', 'interview_requests', 'rate_limits', 'waitlist_signups'];
const BASE_TABLES = ['analytics_events', 'interview_requests', 'rate_limits', 'waitlist_signups'];
const Q = String.raw`(?:"?public"?\.)?"?`;
const CAPS_STMT = /create table (?:if not exists )?(?:"?public"?\.)?"?daily_caps"?\s*\([^;]*;/;
const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function raw(rel) {
  const p = join(ROOT, rel);
  assert.ok(existsSync(p), `${rel} exists`);
  return readFileSync(p, 'utf8');
}

function norm(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ').toLowerCase().replace(/\s+/g, ' ').trim();
}

function tables(s) {
  const re = new RegExp(String.raw`create\s+table\s+(?:if\s+not\s+exists\s+)?` + Q + String.raw`([a-z_][a-z0-9_]*)`, 'g');
  return [...s.matchAll(re)].map((m) => m[1]).sort();
}

function tableBody(s, t) {
  const re = new RegExp(String.raw`create\s+table\s+(?:if\s+not\s+exists\s+)?` + Q + t + String.raw`"?\s*\(`);
  const m = re.exec(s);
  assert.ok(m, `create table ${t}`);
  const end = s.indexOf(';', m.index);
  return s.slice(m.index + m[0].length, end);
}

function capsStmt(s, label) {
  const m = CAPS_STMT.exec(s);
  assert.ok(m, `${label}: create table daily_caps statement`);
  return m[0].replace(/\s+/g, ' ').trim();
}

function lockedDown(s, t, label) {
  const base = String.raw`alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?` + Q + t + String.raw`"?\s+`;
  assert.match(s, new RegExp(base + 'enable row level security'), `${label}: ${t} enable RLS`);
  assert.match(s, new RegExp(base + 'force row level security'), `${label}: ${t} force RLS`);
  assert.match(s, new RegExp(String.raw`revoke\s+all\s+on\s+(?:table\s+)?` + Q + t + String.raw`"?\s+from\s+public\s*,\s*anon\s*,\s*authenticated`), `${label}: ${t} revoke`);
}

test('db/migrations/0001_init.sql defines the plain schema including daily_caps', () => {
  const s = norm(raw(DB_INIT));
  assert.deepEqual(tables(s), TABLES);
  assert.match(s, /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?rate_limit_hit\s*\(/);
  const ext = s.search(/create extension (?:if not exists )?"?citext"?/);
  const ws = s.search(/create table (?:if not exists )?(?:public\.)?waitlist_signups/);
  assert.ok(ext >= 0 && ext < ws, 'citext created before waitlist_signups');
  const b = tableBody(s, 'daily_caps');
  assert.match(b, /\bkind\s+text\b/);
  assert.match(b, /\bday\s+date\b/);
  assert.match(b, /\bcount\s+(?:int|integer|int4|bigint)\b[^,]*default\s+0/);
  assert.match(b, /primary\s+key\s*\(\s*"?kind"?\s*,\s*"?day"?\s*\)/);
});

test('db/migrations/0001_init.sql is plain Postgres with no Supabase roles or RLS', () => {
  const r = raw(DB_INIT).toLowerCase();
  assert.doesNotMatch(r, /\banon\b|\bauthenticated\b|service_role|\bauth\./, 'no Supabase roles or auth schema');
  const s = norm(raw(DB_INIT));
  assert.doesNotMatch(s, /security\s+definer|search_path|row\s+level\s+security|create\s+policy/);
  assert.doesNotMatch(s, /(^|;)\s*(grant|revoke)\b/);
});

test('supabase init is unchanged by daily_caps and matches the db DDL without it', () => {
  const supa = norm(raw(SUPA_INIT));
  assert.doesNotMatch(supa, /daily_caps/, 'daily_caps must not be added to the already-applied init migration');
  assert.deepEqual(tables(supa), BASE_TABLES);
  const db = norm(raw(DB_INIT)).replace(CAPS_STMT, ' ').replace(/\s+/g, ' ').trim();
  assert.equal(supa, db, 'supabase init and db/migrations/0001_init.sql (minus daily_caps) must not drift');
});

test('supabase RLS file locks down only the original tables and the function', () => {
  const s = norm(raw(SUPA_RLS));
  assert.doesNotMatch(s, /daily_caps/, 'RLS file must run on a DB without daily_caps');
  assert.doesNotMatch(s, /create\s+policy|create\s+table|create\s+(?:or\s+replace\s+)?function/);
  for (const t of tables(norm(raw(SUPA_INIT)))) lockedDown(s, t, 'rls file');
  assert.match(s, /revoke\s+all\s+on\s+function\s+(?:public\.)?rate_limit_hit\s*\([^)]*\)\s+from\s+public\s*,\s*anon\s*,\s*authenticated/);
  assert.match(s, /grant\s+execute\s+on\s+function\s+(?:public\.)?rate_limit_hit\s*\([^)]*\)\s+to\s+service_role/);
});

test('a new forward supabase migration creates daily_caps with RLS on', () => {
  const others = readdirSync(join(ROOT, SUPA_DIR)).filter((f) => f.endsWith('.sql') && f !== SUPA_CAPS_NAME);
  for (const f of others) assert.ok(SUPA_CAPS_NAME > f, `${SUPA_CAPS_NAME} sorts after ${f}`);
  const s = norm(raw(SUPA_CAPS));
  assert.deepEqual(tables(s), ['daily_caps']);
  assert.match(s, /create table if not exists (?:public\.)?daily_caps/);
  assert.equal(capsStmt(s, SUPA_CAPS), capsStmt(norm(raw(DB_INIT)), DB_INIT), 'same daily_caps DDL as the plain migration');
  lockedDown(s, 'daily_caps', SUPA_CAPS);
  assert.doesNotMatch(s, /create\s+policy|(^|;)\s*grant\b/);
});

test('every table created by any supabase migration enables and forces RLS', () => {
  const files = readdirSync(join(ROOT, SUPA_DIR)).filter((f) => f.endsWith('.sql'));
  const all = files.map((f) => norm(raw(`${SUPA_DIR}/${f}`))).join(' ');
  const created = tables(all);
  assert.ok(created.includes('daily_caps'), 'supabase migrations create daily_caps');
  for (const t of created) {
    const base = String.raw`alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?` + Q + t + String.raw`"?\s+`;
    assert.match(all, new RegExp(base + 'enable row level security'), `${t} enable`);
    assert.match(all, new RegExp(base + 'force row level security'), `${t} force`);
  }
});

test('db/migrations/0002 carries the analytics_events v2 columns', () => {
  const s = norm(raw(DB_V2));
  assert.match(s, /add column if not exists label text/);
  assert.match(s, /add column if not exists visitor_hash text/);
  assert.match(s, /analytics_events_name_check/);
});

test('package.json adds the postgres dependency and a db:migrate script', () => {
  const pkg = JSON.parse(raw('package.json'));
  assert.ok(pkg.dependencies && pkg.dependencies.postgres, 'postgres dependency');
  assert.match(String(pkg.scripts?.['db:migrate'] || ''), /^node\s+(?:\.\/)?scripts\/db-migrate\.mjs$/);
});

function envWithoutDb(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.DATABASE_URL;
  return env;
}

test('db-migrate exits non-zero with a clear message and no stack when DATABASE_URL is missing', () => {
  const p = join(ROOT, RUNNER);
  assert.ok(existsSync(p), `${RUNNER} exists`);
  for (const env of [envWithoutDb(), envWithoutDb({ DATABASE_URL: '' }), envWithoutDb({ DATABASE_URL: '   ' })]) {
    const r = spawnSync(process.execPath, [p], { cwd: ROOT, env, encoding: 'utf8', timeout: 20000 });
    assert.notEqual(r.status, 0, 'exits non-zero');
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    assert.match(out, /DATABASE_URL/, 'message names DATABASE_URL');
    assert.doesNotMatch(out, /\n\s+at\s/, `no stack trace: ${out}`);
  }
  const src = raw(RUNNER);
  assert.match(src, /schema_migrations/);
  assert.match(src, /db\/migrations|['"]migrations['"]/);
});

test('listMigrations returns .sql files in filename order and importing does not run the CLI', () => {
  const p = join(ROOT, RUNNER);
  assert.ok(existsSync(p), `${RUNNER} exists`);
  const dir = mkdtempSync(join(tmpdir(), 'db-migrate-list-'));
  tmpDirs.push(dir);
  for (const f of ['0010_c.sql', '0002_b.sql', 'README.md', '0001_a.sql', 'notes.txt']) writeFileSync(join(dir, f), '-- x\n');
  const code = `import(${JSON.stringify(pathToFileURL(p).href)}).then((m) => m.listMigrations(${JSON.stringify(dir)})).then((r) => { process.stdout.write('RESULT' + JSON.stringify(r)); })`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, env: envWithoutDb(), encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 0, `import + listMigrations succeeds without DATABASE_URL: ${r.stderr}`);
  const m = /RESULT(.*)$/.exec(r.stdout || '');
  assert.ok(m, `printed a result: ${r.stdout}`);
  assert.deepEqual(JSON.parse(m[1]), ['0001_a.sql', '0002_b.sql', '0010_c.sql']);
});
