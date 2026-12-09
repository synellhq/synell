# Security

How Synell handles what visitors send it.

## Input validation

All visitor input (waitlist sign-ups, interview sign-ups and analytics events) is cleaned and validated in `src/lib/validation.ts` before anything else touches it. Cleaning normalises text to NFC, strips control, zero-width and bidi characters, and collapses whitespace. Validation uses strict objects: unknown fields are rejected, every field has an allowed format or a fixed list of values, and over-length values are rejected rather than truncated. Names that contain `<`, `>`, URLs or domains are rejected.

The forms have no free-text fields. They ask only for name, email, role and age range, which is how they avoid collecting health data.

## Storage

The app never builds SQL strings. Storage goes only through the Supabase client or parameterized calls, and the storage adapter ticket enforces this. Values such as `Robert'); DROP TABLE students;--` are stored verbatim, because they are never concatenated into a query.

## Output

- `escapeHtml` is used for any visitor value placed in an email template.
- `toCsvCell` escapes CSV formula injection in exports: cells starting with `=`, `+`, `-`, `@`, a tab or a carriage return get a leading single quote, and every cell is quoted.
