-- Testers (forward-only, plain Postgres).
-- Testers sign in with an opaque token; only its sha256 hash is stored.
-- Every child row carries tester_id, and taps/answers point at their check
-- through (check_id, tester_id) so a row can never reference another
-- tester's check. No policies, grants or Supabase roles here.

create sequence if not exists testers_seq;

create table if not exists testers (
  id text primary key,
  token_hash text not null unique,
  timezone text,
  start_date date,
  safe_spot text,
  have_to_thing text,
  own_question text,
  check_times jsonb,
  tone text,
  has_adhd boolean,
  takes_meds boolean,
  person_link_hash text null,
  consent_version text,
  consented_at timestamptz,
  is_team boolean not null default false,
  created_at timestamptz not null default now(),
  revoked_at timestamptz null
);

create table if not exists checks (
  id uuid primary key,
  tester_id text not null references testers(id),
  day date,
  slot text check (slot in ('morning', 'afternoon')),
  started_at timestamptz,
  ended_at timestamptz null,
  end_reason text null check (end_reason in ('completed', 'quit', 'timeout')),
  device_info text null,
  unique (id, tester_id)
);

create table if not exists taps (
  id uuid primary key,
  tester_id text not null references testers(id),
  check_id uuid not null,
  t_ms bigint not null,
  created_at timestamptz,
  foreign key (check_id, tester_id) references checks(id, tester_id)
);

create table if not exists answers (
  id uuid primary key,
  tester_id text not null references testers(id),
  check_id uuid not null,
  question text not null,
  value jsonb not null,
  created_at timestamptz,
  foreign key (check_id, tester_id) references checks(id, tester_id)
);

create table if not exists answer_access_log (
  id bigint generated always as identity primary key,
  tester_id text not null references testers(id),
  actor text not null,
  accessed_at timestamptz not null default now()
);

create index if not exists checks_tester_id_idx on checks (tester_id);
create index if not exists taps_tester_id_idx on taps (tester_id);
create index if not exists answers_tester_id_idx on answers (tester_id);
