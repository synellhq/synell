# synell
Synell: the measurement layer for the brain, starting with ADHD medication (60-second daily brain check + watch data + one-tap med log -> one-page Dose Report for the prescriber). Pre-launch marketing site with waitlist and interview sign-up. Next.js 15 App Router, TypeScript strict, Tailwind v4, no component libraries, server build.

## Prerequisites

- Node.js 22 (matches CI) with npm.
- Playwright browsers, installed with `npx playwright install` (CI uses `npx playwright install --with-deps chromium`). Needed for `npm run test:e2e`.
- The lychee binary, a separate tool and not an npm package (for example `brew install lychee` or `cargo install lychee`). Needed for `npm run check:links`.

## Commands

```sh
npm install                # install dependencies
npm run dev                # start the dev server
npm run build              # production server build
npm run start              # serve the production build (next start)
npm run lint               # ESLint (flat config: next/core-web-vitals + next/typescript)
npm run typecheck          # tsc --noEmit
npm test                   # runs the unit tests, then the acceptance tests
npm run test:unit          # node:test unit tests in tests/unit (no extra dependencies)
npm run test:acceptance    # acceptance suite (not yet defined in package.json)
npm run test:e2e           # Playwright end-to-end tests (chromium); run npm run build first
npm run check:links        # lychee link check against http://localhost:3000
npm run hash-password      # generate the admin password hash (see docs/ENV.md)
npm run db:migrate         # apply db/migrations/*.sql to DATABASE_URL, tracked in schema_migrations
```

Database setup (Neon, Vercel, moving to Supabase): see docs/DATABASE.md.

`test:acceptance` is not in package.json yet. Today the equivalent is `node --test 'tests/acceptance/*.test.mjs'`, which `npm test` also runs.

`test:e2e` runs Playwright (config in `playwright.config.ts`, specs in `tests/e2e`). It starts the production server with `npm run start` (SITE_URL=http://localhost:3000) or reuses one already on port 3000, so run `npm run build` first. The HTML report goes to `playwright-report/`.

`npm run check:links` needs the site running on localhost:3000 (`npm run build && npm run start`) and lychee installed.

`npm run build` produces a server build in `.next`; run it with `next start`.

## CI

`.github/workflows/ci.yml` runs on push and pull_request on ubuntu-latest with Node 22. In order, after `npm ci`, it runs:

1. Lint (`npm run lint`)
2. Typecheck (`npm run typecheck`)
3. Unit tests (`npm run test:unit`)
4. Acceptance tests (`node --test 'tests/acceptance/*.test.mjs'`)
5. Build (`npm run build`)
6. Playwright install (`npx playwright install --with-deps chromium`) and e2e (`npm run --if-present test:e2e`), then uploads the playwright-report artifact
7. Gitleaks secret scan (config `.gitleaks.toml`)
8. `npm audit --audit-level=high`
9. Starts the site (`npm run start`), waits for localhost:3000, then runs the lychee link check (`--config lychee.toml http://localhost:3000`)

## Environment

Environment variables, the `.env.example` template and how to generate the admin password hash are documented in [docs/ENV.md](docs/ENV.md).

## Design placeholders

DESIGN.md and BRAND.md do not exist yet, so the copy and the colour tokens (in `app/globals.css` `@theme`) are neutral placeholders.
