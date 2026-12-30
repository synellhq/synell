-- daily_caps (forward-only): per-kind, per-day submission counters.
-- Same create statement as db/migrations/0001_init.sql. Row level security is
-- enabled and forced with no policies, and table access is revoked from public,
-- anon and authenticated. Only the service role (which bypasses RLS) uses it.

create table if not exists public.daily_caps (kind text not null, day date not null, count integer not null default 0 check (count >= 0), primary key (kind, day));

alter table public.daily_caps enable row level security;
alter table public.daily_caps force row level security;
revoke all on table public.daily_caps from public, anon, authenticated;
