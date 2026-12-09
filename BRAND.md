# BRAND.md: Synell (read with DESIGN.md before any UI)

Synell is the measurement layer for the brain, starting with ADHD medication. A 60-second daily brain check,
watch data and a one-tap med log become a one-page Dose Report families bring to their prescriber.
It is a startup + data company. It must look like Oura, Function Health or a serious lab, never like a template.

## Palette: graphite + deep green (chosen by Eliam). These exact tokens, nothing else.
| Token | Hex | Use |
|---|---|---|
| --surface | #F7F7F5 | page background (warm off-white) |
| --ink | #16181D | text, headings, the main data line in charts |
| --brand | #1F7A5C | deep green: primary buttons, links, the "medication working" window in charts |
| --brand-soft | #D6EADF | pale mint: tinted panels, chart fill, selected states |
| --muted | #6B6F76 | secondary text, axes, captions |
Derive only: borders (ink at ~12%), a white card surface (#FFFFFF), and hover/pressed steps of --brand.
No blue, no violet/lavender, no coral, no gradients, no glow. Green means "it's working", so it marks the
dose window and positive actions. A dark theme is optional and must use the same hues.

## Type
Two families max, loaded with next/font: a precise grotesk for UI/headings (e.g. Inter Tight, Geist or
Manrope) and the same or a quiet serif only for the h1 if it reads premium. Tabular numbers in data.

## Kind
`software`: the product's own UI (the Dose Report, the 60-second check, the parent view) shown as live HTML
at true size, inside one app frame. Radius: sharp-to-soft (6-10px). At most one subtle effect.

## Copy facts (use these, invent nothing)
- One line: ADHD treatment is guesswork. Synell gives it data.
- How: 60-second check (reaction speed + consistency, working memory, impulse control), morning and
  afternoon; sleep + heart rate from Apple Watch or WHOOP (optional); one-tap dose log; after 2-3 weeks a
  one-page Dose Report (when meds kick in and wear off, dose vs dose, how sleep changes it).
- For: teens and young adults with ADHD on (or starting) medication, and their parents.
- Stage: pre-launch, interviewing families. Waitlist + 20-minute interview sign-up.
- Guardrails (must appear plainly): Synell reports data, the prescriber decides. No diagnosis, no dosing
  advice. Private, parent consent under 18. Not clinically validated yet.
- Never: testimonials, user counts, partner/clinic logos, "clinically proven", invented stats. All chart
  and report numbers are labelled sample data.
