Draft — counsel review before launch

The Privacy Policy at `/privacy` (copy in `src/content/privacy.tsx`, constants in `src/lib/legal.ts`) is written in plain English to match what the code does today. Before launch, confirm these facts and update the page and `LEGAL_LAST_UPDATED`:

- Processor names: the hosting, database and email providers are named only generically; list each one by name.
- Storage region: the page says data is stored in the United States (US); confirm the region of every provider.
- Retention periods: waitlist until launch + 12 months or until deletion is requested; interview requests 12 months; analytics 13 months. Confirm these and that deletion jobs enforce them.
- Legal entity: add the legal entity name and registered address of the data controller.
- Contact email and domain: set `CONTACT_EMAIL` (falls back to `privacy@synell.example`) on a real, monitored domain.
- COPPA handling: confirm the under-13 statement, the deletion process, and the "under 18 only with a parent's permission" wording.
- California / EEA / UK rights: confirm the CCPA/CPRA summary, the GDPR/UK GDPR rights list, the legal bases (consent, legitimate interest for security logs), the 30-day reply window and whether an EU/UK representative is needed.
- International transfers: confirm the transfer mechanism for EEA/UK visitors whose data goes to the US.
- Cookies: the page links `/cookies`; that page must exist before `/privacy` goes live in `SITE_ROUTES`.

## Terms and Cookies

Confirm before launch:

- `/terms`: governing law (State of Hawaii), the age rule (18+, or under 18 with a parent's permission), the disclaimer and limitation of liability wording, and the legal entity name.
- `/cookies`: the table is generated from `COOKIE_INVENTORY` in `src/lib/consent.ts`; update it whenever a cookie is added or changed.
