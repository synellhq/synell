# Rules for agents in this repo
- Read DESIGN.md and BRAND.md before touching any UI. They override your defaults.
- Use only the BRAND.md palette tokens. No new colours.
- Business logic in src/lib/*.ts (no React) so tests can import it.
- No API keys, no real user data.
- Public site forms collect no health data: name, email, role, age range only. Only /t tester pages may collect health data, and only after explicit consent.
- Never invent reviews, testimonials, figures, partners or clinical claims. Sample data is labelled sample.
- Synell never gives diagnosis or dosing advice in copy or features.
