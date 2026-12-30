-- Supabase hardening for the objects created by 20261209000000_init.sql.
-- Row level security is enabled and forced on every table with no policies,
-- so the anon and authenticated roles can do nothing. Only the server, using
-- the service_role key (which bypasses RLS), reads or writes these tables.
-- Every statement is idempotent: on an already-migrated database it only
-- re-asserts the existing state. daily_caps is handled in its own migration.

alter table public.waitlist_signups enable row level security;
alter table public.waitlist_signups force row level security;
revoke all on table public.waitlist_signups from public, anon, authenticated;

alter table public.interview_requests enable row level security;
alter table public.interview_requests force row level security;
revoke all on table public.interview_requests from public, anon, authenticated;

alter table public.analytics_events enable row level security;
alter table public.analytics_events force row level security;
revoke all on table public.analytics_events from public, anon, authenticated;

alter table public.rate_limits enable row level security;
alter table public.rate_limits force row level security;
revoke all on table public.rate_limits from public, anon, authenticated;

alter function public.rate_limit_hit(text, integer, bigint, bigint) security definer set search_path = public;
revoke all on function public.rate_limit_hit(text, integer, bigint, bigint) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, bigint, bigint) to service_role;
