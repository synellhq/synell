-- Daily analytics rollups and an atomic prune function.
-- Forward-only: this migration only adds objects; earlier migrations are untouched.
-- Rollups keep no per-visitor identifier of any kind, only per-day totals.
-- Row level security is enabled and forced with no policies, and table access is
-- revoked from public, anon and authenticated. Only the service role (which
-- bypasses RLS) reads it, and only the service role may execute the prune function.

create table public.analytics_rollups (
  day date not null,
  name text not null check (name in ('pageview', 'cta_click', 'waitlist_submitted', 'interview_submitted', 'interactive_completed', 'sources_opened')),
  path text not null check (char_length(path) <= 512),
  label text not null default '' check (char_length(label) <= 64),
  count bigint not null check (count >= 0),
  primary key (day, name, path, label)
);

alter table public.analytics_rollups enable row level security;
alter table public.analytics_rollups force row level security;
revoke all on table public.analytics_rollups from public, anon, authenticated;

-- Rolls every raw event older than p_cutoff (strict <) into UTC daily totals and
-- deletes it, in one statement, so a row is never lost or counted twice.
-- Returns the number of raw events pruned (0 for an empty window).
create or replace function public.prune_analytics_events(p_cutoff timestamptz)
returns bigint
language sql
security definer
set search_path = public
as $$
  with deleted as (
    delete from public.analytics_events
    where created_at < p_cutoff
    returning name, path, label, created_at
  ),
  rolled as (
    insert into public.analytics_rollups (day, name, path, label, count)
    select (created_at at time zone 'utc')::date, name, path, coalesce(label, ''), count(*)
    from deleted
    group by 1, 2, 3, 4
    on conflict (day, name, path, label)
    do update set count = analytics_rollups.count + excluded.count
    returning 1
  )
  select count(*) from deleted;
$$;

revoke all on function public.prune_analytics_events(timestamptz) from public, anon, authenticated;
grant execute on function public.prune_analytics_events(timestamptz) to service_role;
