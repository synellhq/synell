# Rules for agents in this repo
- Read DESIGN.md and BRAND.md before touching any UI. They override your defaults.
- Use only the BRAND.md palette tokens. No new colours.
- Business logic in src/lib/*.ts (no React) so tests can import it.
- No API keys, no real user data, no health data collected by any form. Forms: name, email, role, age range only.
- Never invent reviews, testimonials, figures, partners or clinical claims. Sample data is labelled sample.
- Synell never gives diagnosis or dosing advice in copy or features.
