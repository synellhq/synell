# synell
Synell: the measurement layer for the brain, starting with ADHD medication (60-second daily brain check + watch data + one-tap med log -> one-page Dose Report for the prescriber). Pre-launch marketing site with waitlist and interview sign-up. Next.js 15 App Router, TypeScript strict, Tailwind v4, no component libraries, server build.

## Commands

```sh
npm install        # install dependencies
npm run dev        # start the dev server
npm run build      # production server build
npm run lint       # ESLint (flat config: next/core-web-vitals + next/typescript)
npm run typecheck  # tsc --noEmit
npm test           # runs the unit tests, then the acceptance tests
npm run test:unit  # node:test unit tests in tests/unit (no extra dependencies)
```

`npm run build` produces a server build in `.next`; run it with `next start`.

## Environment

Environment variables, the `.env.example` template and how to generate the admin password hash are documented in [docs/ENV.md](docs/ENV.md).

## Design placeholders

DESIGN.md and BRAND.md do not exist yet, so the copy and the colour tokens (in `app/globals.css` `@theme`) are neutral placeholders.
