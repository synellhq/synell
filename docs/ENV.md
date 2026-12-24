# Environment variables

All variables are parsed by `src/lib/env-schema.ts`. Feature pairs must be both set or both unset; a half-set pair is an error.

| Variable | Default | Feature / purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime mode: `development`, `production` or `test`. |
| `SITE_URL` | `http://localhost:3000` | Public base URL of the site. Required in production. |
| `STORAGE_DRIVER` | `file` | Storage backend: `memory`, `file`, `supabase` or `postgres`. When unset in production it becomes `postgres` if `DATABASE_URL` is set, else `supabase` if Supabase is configured, else startup fails with an error. An explicit `memory` or `file` is still allowed in production. |
| `DATABASE_URL` | unset | Postgres storage. Pooled Postgres connection string (`postgres://` or `postgresql://`). Required when `STORAGE_DRIVER=postgres`. Secret, server only, never logged. |
| `EMAIL_DAILY_CAP` | `80` | Max emails sent per day. |
| `SIGNUP_DAILY_CAP` | `2000` | Max sign-ups accepted per day. |
| `EVENTS_DAILY_CAP` | `20000` | Max analytics events stored per day. |
| `ADMIN_PASSWORD_HASH` | unset | Admin feature (pair with `ADMIN_SESSION_SECRET`). scrypt hash from `npm run hash-password`. Secret. |
| `ADMIN_SESSION_SECRET` | unset | Admin feature (pair with `ADMIN_PASSWORD_HASH`). 32+ random characters used to sign admin sessions. Secret. |
| `SUPABASE_URL` | unset | Supabase feature (pair with `SUPABASE_SERVICE_ROLE_KEY`). Project URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | unset | Supabase feature (pair with `SUPABASE_URL`). Service role key. Secret, server only. |
| `RESEND_API_KEY` | unset | Email feature (pair with `EMAIL_FROM`). Resend API key. Secret. |
| `EMAIL_FROM` | unset | Email feature (pair with `RESEND_API_KEY`). Sender address, e.g. `Synell <hello@example.com>`. |
| `TRUST_PROXY` | `true` | When `true`, the first `x-forwarded-for` value is trusted as the client IP (only a salted hash is kept). Set `false` if the app is not behind a proxy that overwrites that header; then only `x-real-ip` is used. Accepts `true`/`false`/`1`/`0`. |
| `ANALYTICS_SALT` | unset | Secret used for the daily HMAC salt of the analytics visitor hash. If unset, the events route falls back to `ADMIN_SESSION_SECRET`, then a per-process random value, and hashes then change on restart. Secret. |
| `CONTACT_EMAIL` | unset | Contact address shown on the Privacy Policy (`/privacy`). Invalid values are ignored with a warning; unset or invalid falls back to `privacy@synell.example`. |
| `TESTERS_OPEN` | `false` | When `true`, the tester pages and tester sign-up are open. Accepts `true`/`false`/`1`/`0`; unset means `false`. |

## .env.example template

Copy this block to `.env.example` (committed, no real values) and to `.env.local` (git-ignored) and fill in the values you need in `.env.local`.

```dotenv
# Runtime mode: development, production or test
# NODE_ENV=development

# Public base URL of the site (required in production)
# SITE_URL=http://localhost:3000

# Storage backend: memory, file, supabase or postgres
# STORAGE_DRIVER=file

# Postgres: pooled connection string (postgres:// or postgresql://), server only
DATABASE_URL=

# Max emails sent per day
# EMAIL_DAILY_CAP=80

# Max sign-ups accepted per day
# SIGNUP_DAILY_CAP=2000

# Max analytics events stored per day
# EVENTS_DAILY_CAP=20000

# Admin: scrypt hash from `npm run hash-password` (set together with the session secret)
ADMIN_PASSWORD_HASH=

# Admin: 32+ random characters used to sign admin sessions
ADMIN_SESSION_SECRET=

# Supabase: project URL (set together with the service role key)
SUPABASE_URL=

# Supabase: service role key, server only
SUPABASE_SERVICE_ROLE_KEY=

# Email: Resend API key (set together with the sender address)
RESEND_API_KEY=

# Email: sender address
EMAIL_FROM=

# Trust the first x-forwarded-for value as the client IP (set false if not behind a proxy that overwrites it)
# TRUST_PROXY=true

# Analytics: secret for the daily visitor-hash salt (falls back to ADMIN_SESSION_SECRET, then a per-process random value)
ANALYTICS_SALT=

# Contact address shown on the Privacy Policy (falls back to privacy@synell.example)
CONTACT_EMAIL=

# Open the tester pages and tester sign-up (true/false, default false)
# TESTERS_OPEN=false
```

## Generating ADMIN_PASSWORD_HASH

Pass the password as an argument:

```sh
npm run hash-password -- 'your password'
```

or pipe it on stdin (keeps it out of the process list):

```sh
echo 'your password' | npm run hash-password
```

The script prints one line, `scrypt$<salt>$<key>` (16-byte random salt, 64-byte scrypt key, both base64url). Put it in `ADMIN_PASSWORD_HASH`. When piping, run npm with `--silent` (`npm run --silent hash-password`) if you want only the hash on stdout.

Also set `ADMIN_SESSION_SECRET` to 32+ random characters, for example the output of `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
