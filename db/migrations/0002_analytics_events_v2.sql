-- analytics_events v2 (forward-only).
-- Plain copy of supabase/migrations/20261210000000_analytics_events_v2.sql.
-- Renames page_view to pageview, widens the event name check to six names,
-- and adds nullable label (max 64 chars) and visitor_hash (64 lowercase hex).
-- Existing rows get NULL for both new columns. No policies, grants, functions
-- or indexes here.

-- a) Drop the old two-name check so the rename below is allowed.
alter table public.analytics_events drop constraint if exists analytics_events_name_check;

-- b) Rename legacy page_view rows.
update public.analytics_events set name = 'pageview' where name = 'page_view';

-- c) Re-add the name check with the six event names.
alter table public.analytics_events add constraint analytics_events_name_check
  check (name in ('pageview', 'cta_click', 'waitlist_submitted', 'interview_submitted', 'interactive_completed', 'sources_opened'));

-- d) New nullable columns.
alter table public.analytics_events
  add column if not exists label text check (label is null or char_length(label) <= 64),
  add column if not exists visitor_hash text check (visitor_hash is null or visitor_hash ~ '^[0-9a-f]{64}$');
