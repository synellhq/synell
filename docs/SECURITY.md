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

## CORS: same-origin only, no CORS headers

API routes run `guardRequest` from `src/lib/request-guard.ts` before doing anything else. A request gets 403 unless all of these hold:

- The `Origin` header equals the origin of `SITE_URL`. In development the request's own origin is also accepted, so the site works over a LAN address. A missing or unparsable `Origin` is rejected.
- `Sec-Fetch-Site`, when the browser sends it, is `same-origin`. `same-site` and `cross-site` are rejected.
- The custom header `X-Synell-Request: 1` is present. A plain HTML form can't set it, and a cross-origin script can't set it without a preflight.

No `Access-Control-*` header is ever sent. A method that isn't on a route's list gets 405 with an `Allow` header. That includes `OPTIONS`, so every CORS preflight gets 405 and the browser blocks the cross-origin request. The client helper `postJson` in `src/lib/client/post.ts` sends the JSON content type, the marker header and `credentials: 'same-origin'`.

## File uploads: none. All upload content types return 415.

The API accepts only `application/json` bodies. Parameters such as `; charset=utf-8` are fine. `multipart/form-data`, `application/octet-stream`, `text/plain` and a missing `Content-Type` all return 415. Bodies are capped at 8 KB (8192 bytes). A larger `Content-Length` returns 413 straight away. The body stream is read with a byte counter that cancels the read and returns 413 as soon as the cap is passed, so an oversized body is never buffered in full. An empty or invalid JSON body returns 400.
