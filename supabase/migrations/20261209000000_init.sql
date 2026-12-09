-- synell init migration.
-- Row level security is enabled and forced on every table with no policies,
-- so the anon and authenticated roles can do nothing. Only the server, using
-- the service_role key (which bypasses RLS), reads or writes these tables.

create extension if not exists citext;

-- waitlist ------------------------------------------------------------------

create table if not exists public.waitlist_signups (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique check (char_length(email) between 3 and 254),
  role text check (role in ('parent', 'teen', 'adult', 'clinician')),
  created_at timestamptz not null default now()
);

alter table public.waitlist_signups enable row level security;
alter table public.waitlist_signups force row level security;
revoke all on table public.waitlist_signups from public, anon, authenticated;

-- interview requests --------------------------------------------------------

create table if not exists public.interview_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  email citext not null check (char_length(email) between 3 and 254),
  role text not null check (role in ('parent', 'teen', 'adult')),
  age_range text not null check (age_range in ('Under 12', 'under-12', '12-14', '15-17', '18-25', 'Over 25', 'over-25')),
  status text not null default 'new' check (status in ('new', 'contacted', 'scheduled', 'done', 'declined')),
  created_at timestamptz not null default now()
);

create index if not exists interview_requests_created_at_id_idx
  on public.interview_requests (created_at desc, id desc);

alter table public.interview_requests enable row level security;
alter table public.interview_requests force row level security;
revoke all on table public.interview_requests from public, anon, authenticated;

-- analytics events ----------------------------------------------------------

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name in ('page_view', 'cta_click')),
  path text not null check (char_length(path) between 1 and 512 and left(path, 1) = '/'),
  created_at timestamptz not null default now()
);

create index if not exists analytics_events_created_at_idx
  on public.analytics_events (created_at);

alter table public.analytics_events enable row level security;
alter table public.analytics_events force row level security;
revoke all on table public.analytics_events from public, anon, authenticated;

-- rate limits ---------------------------------------------------------------

create table if not exists public.rate_limits (
  key text primary key check (char_length(key) between 1 and 256),
  window_start timestamptz not null,
  count integer not null default 0 check (count >= 0)
);

alter table public.rate_limits enable row level security;
alter table public.rate_limits force row level security;
revoke all on table public.rate_limits from public, anon, authenticated;

-- rate_limit_hit: fixed window per key, one atomic upsert.
-- Contract matches SupabaseRateLimitStore.hit in src/lib/rate-limit.ts.
create or replace function public.rate_limit_hit(p_key text, p_limit integer, p_window_ms bigint, p_now_ms bigint)
returns table (allowed boolean, count integer, retry_after_ms bigint)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_now timestamptz;
  v_window interval;
  v_start timestamptz;
  v_count integer;
begin
  if p_key is null or char_length(p_key) = 0 or char_length(p_key) > 256 then
    raise exception 'rate_limit_hit: invalid key';
  end if;

  if p_limit is null or p_window_ms is null or p_limit <= 0 or p_window_ms <= 0 then
    return query select false, 0, greatest(coalesce(p_window_ms, 0), 1000)::bigint;
    return;
  end if;

  v_now := to_timestamp(coalesce(p_now_ms, (extract(epoch from now()) * 1000)::bigint) / 1000.0);
  v_window := make_interval(secs => p_window_ms / 1000.0);

  insert into public.rate_limits as r (key, window_start, count)
  values (p_key, v_now, 1)
  on conflict (key) do update set
    window_start = case when r.window_start + v_window <= v_now then v_now else r.window_start end,
    count = case when r.window_start + v_window <= v_now then 1 else least(r.count + 1, p_limit + 1) end
  returning r.window_start, r.count into v_start, v_count;

  if v_count <= p_limit then
    return query select true, v_count, 0::bigint;
  else
    return query select false, p_limit,
      greatest(1, ceil(extract(epoch from (v_start + v_window - v_now)) * 1000))::bigint;
  end if;
end;
$$;

revoke all on function public.rate_limit_hit(text, integer, bigint, bigint) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, bigint, bigint) to service_role;

-- retention -----------------------------------------------------------------
-- analytics_events rows older than 13 months are deleted.
-- Enable pg_cron in the Supabase dashboard, then run this once:
-- select cron.schedule('purge-analytics-events', '0 3 * * *', $$delete from public.analytics_events where created_at < now() - interval '13 months'$$);
