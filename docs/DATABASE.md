# Database

The Supabase schema lives in `supabase/migrations/`. There are two
migrations, applied in order:

- `20261209000000_init.sql` creates four tables: `waitlist_signups`,
  `interview_requests`, `analytics_events` and `rate_limits`. It also creates
  one function, `rate_limit_hit`.
- `20261210000000_analytics_events_v2.sql` extends `analytics_events` (see
  [Analytics events v2](#analytics-events-v2)).

## How to apply

Against a hosted project:

```sh
supabase link --project-ref <your-project-ref>
supabase db push
```

For a local stack, run `supabase start`. It applies every migration in
`supabase/migrations/` to the local database.

The static test `tests/unit/migration.test.mjs` checks the SQL. Nothing in the
test suite connects to a live project.

## Why there are no anon or authenticated policies

Every table has row level security (RLS) **enabled and forced**, and the
migration creates **zero policies**. With RLS on and no policies, Postgres
denies everything, so the `anon` and `authenticated` roles (the public anon
key) can't read or write any row. The migration also revokes all table
privileges from `public`, `anon` and `authenticated`, and it never grants them
anything.

Only the server talks to the database, using the `service_role` key, which
bypasses RLS:

- `src/lib/store/supabase.ts`: waitlist signups, interview requests and
  analytics events.
- `src/lib/rate-limit.ts` (`SupabaseRateLimitStore`): calls the
  `rate_limit_hit` RPC.

The key is read only through `src/lib/env.ts` as `SUPABASE_SERVICE_ROLE_KEY`.
It must never reach the browser.

## The `rate_limit_hit` contract

```sql
public.rate_limit_hit(p_key text, p_limit integer, p_window_ms bigint, p_now_ms bigint)
returns table (allowed boolean, count integer, retry_after_ms bigint)
```

- `p_key`: the bucket key, from 1 to 256 characters. Anything else raises an
  exception, and the caller then fails closed.
- `p_limit`: the number of hits allowed per window.
- `p_window_ms`: the window length in milliseconds.
- `p_now_ms`: the caller's clock in epoch milliseconds.

It returns one row:

- `allowed`: true when this hit fits in the window.
- `count`: the hits in the current window, capped at `p_limit` when blocked.
- `retry_after_ms`: 0 when allowed. When blocked it's at least 1, never 0.

Each key has one fixed window. A single atomic
`insert ... on conflict do update` resets the window once it expires and caps
the stored count at `p_limit + 1`. If `p_limit <= 0` or `p_window_ms <= 0`, the
function returns a blocked row without writing anything. It's
`security definer` with `search_path = public`. Execute is revoked from
`public`, `anon` and `authenticated` and granted only to `service_role`.

The original proposal had a `p_window_seconds` parameter. The migration
replaces it with `p_window_ms` and `p_now_ms` so the function matches the
arguments `SupabaseRateLimitStore.hit` actually sends.

## `age_range` dual spelling

`interview_requests.age_range` accepts both spellings of the edge buckets:
`'Under 12'`/`'under-12'` and `'Over 25'`/`'over-25'`, plus `'12-14'`,
`'15-17'` and `'18-25'`. The interview form (`src/lib/interview-form.ts`)
uses the display labels, and the validation module (`src/lib/validation.ts`)
uses the slug form. The check constraint allows both, so either path can
insert.

## Analytics events v2

`20261210000000_analytics_events_v2.sql` is forward-only. It:

1. Drops the old `analytics_events_name_check`.
2. Renames existing `page_view` rows to `pageview`.
3. Re-adds `analytics_events_name_check` with six names: `pageview`,
   `cta_click`, `waitlist_submitted`, `interview_submitted`,
   `interactive_completed` and `sources_opened`.
4. Adds two nullable columns. Existing rows get `NULL` for both.
   - `label text`: at most 64 characters (`char_length(label) <= 64`).
   - `visitor_hash text`: exactly 64 lowercase hex characters
     (`visitor_hash ~ '^[0-9a-f]{64}$'`).

RLS is unchanged: still enabled and forced, no policies, no grants to `public`,
`anon` or `authenticated`.

The stores (`src/lib/store/*.ts`) use different names from the columns:

| TypeScript (`AnalyticsEvent`/`NewEvent`) | Column         |
| ---------------------------------------- | -------------- |
| `type`                                   | `name`         |
| `label` (omitted when absent)            | `label` (NULL) |
| `visitorHash` (`null` for legacy rows)   | `visitor_hash` |
| `createdAt`                              | `created_at`   |

`addEvent` rejects an unknown type, a label over 64 characters or a
`visitorHash` that isn't 64 lowercase hex characters before writing anything.
An empty label counts as no label.

## Retention

`analytics_events` rows older than **13 months** are deleted. The migration
holds the pg_cron job as a comment. To turn it on, enable the `pg_cron`
extension in the dashboard, then run:

```sql
select cron.schedule('purge-analytics-events', '0 3 * * *', $$delete from public.analytics_events where created_at < now() - interval '13 months'$$);
```

## Rotating the service key

1. In the Supabase dashboard, open Project Settings → API and roll the
   `service_role` key.
2. Update `SUPABASE_SERVICE_ROLE_KEY` in the host environment.
3. Redeploy so the server picks up the new key.
4. Confirm the old key is revoked: a request made with it should be rejected.

Never commit a key, and never paste one into docs or tickets.
