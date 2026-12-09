# DESIGN.md: how every screen in this repo is designed (read before any UI work)

Bar: a page a good company would ship. Plain about what is sold, shows the real thing on every
screen, looks made for this business, never like a template, never like an art piece.
(Distilled from the taste skill Eliam uses. If a ticket conflicts with this file, follow this file
and say so in `assumptions`.)

## 0. Decide the kind first
Write it as the first line of your plan and as `<html data-kind="...">`.
| Business | kind | What leads the page |
|---|---|---|
| People come to it: restaurant, cafe, salon, barber, gym, shop, tattoo, surf/dive shop | place | photographs, the visit info (address district, hours) on screen two, one booking/order action |
| People are hired: plumber, electrician, roofer, dentist, vet, chiro, cleaner, detailer, real estate, agency/studio | service | photographs of the work and people, the services and prices, one booking/quote action |
| Software (the studio's own back-office app, dashboards) | software | the product's own UI as live HTML in one app frame, at true size |

Place and service pages: photographs, flat colour, type, real icons, the hero's entrance and the
hover layer. NO shader effects, gradients-as-decoration, grain, glow, 3D scenes or looping animations.
Software pages may use one subtle effect and pulsing diagram cards.

## 1. House rules (these beat everything)
1. No caption or description under any image. Photo credits: one line in the footer.
2. Every visual renders at 1440, 1024, 768 and 390 wide. Never an empty box. A missing photo shows a
   designed fallback (flat brand colour + the business name or service set large), never a grey box.
3. One section per screen: the hero alone fills the first screen; every section is one or two
   screens tall at 1440x900; no next section's heading peeking in.
4. Equal left and right content edges: everything sits on one container (`.wrap`, max ~1200px, same
   side padding) and its grid columns. No element out to one side, no sideways scroll.
5. Hover micro-motion everywhere: linked card lifts 2px, photo zooms 1.02-1.03 inside its frame,
   buttons step on hover and press on click, underlines draw. The hero enters once on load. Nothing
   tilts, no carousels, no auto-rotating tabs, no fade-in on scroll, no parallax.
   Under `prefers-reduced-motion` everything rests and nothing stays hidden.
6. Real photographs where they fit; good fonts (two families max, loaded properly); strong heroes.
7. Real full-colour icons for real tools/apps (never a drawn look-alike of a logo).
8. Addresses: street name and district only, no house number, no postcode. No phone number in a real
   format in demos (use the profile's display value). Demo contact emails end in `.example`.

## 2. Copy rules
- The h1 names the category and the place or buyer in 2-8 words ("Plumbing repairs in Kapolei",
  "Hair salon on Fort Street, Downtown"). Never a riddle, a mood or a slogan.
- The first screen holds one hard fact: a number, a place, a price or a date.
- Every heading has a noun that names a thing ("Services and prices", "Opening hours",
  "Book a cleaning"). No bare commands ("Get started"), no questions (except FAQ), no colon headings.
- Buttons: a verb + what you get, 1-5 words: "Book a haircut", "Get a quote", "Order pickup".
  Never "Learn more", "Discover", "Explore", "Click here".
- At most 2 actions in the hero (1 on a place). The main action has one wording everywhere.
- Plain words a stranger gets in five seconds. No metaphors, no hype, no exclamation marks, no
  "seamless/elevate/unlock/empower/revolutionize/cutting-edge/game-changer".
- Never invent reviews, testimonials, customer names, awards or figures as if real. Demo numbers
  are sample data and the page says it is a demo (the concept banner).

## 3. One system
- Design tokens only (CSS variables / Tailwind theme): colours, type scale, spacing, radius.
  One button pair (primary + secondary), one card style, one radius scale, one link style.
- Palette dealt by the trade (warm and earthy for food, clean and calm for health, strong and
  practical for trades). Never violet or lavender as the brand/accent colour.
- Radius: square for places, soft for services, sharp for software tools.
- Boxes two deep at most. Body text 16px+ with real contrast (WCAG AA). Headings step one level.
- Layout widths to check: 1440, 1024, 820, 768, 390 and 320 (no overflow at 320).
  On phones: one column, full-width buttons, a full-screen menu, a sticky bottom action bar on places,
  every tap target 44px tall.

## 4. Accessibility and head
- Every control has a name; images have alt text; form fields have visible labels with errors under
  their own field; no tabindex above 0; a skip link reached first by Tab; visible focus rings.
- Every page: `lang`, title, meta description, Open Graph tags, theme-color.
- Demo pages: `<meta name="robots" content="noindex,nofollow">`.

## 5. Never
Cards or sections fading in on scroll; parallax on text; scroll-jacking; blinking; stock photos
passed off as the business's own work; a drawn copy of a real logo; invented reviews or figures;
violet/lavender; copying another site's code, copy, pictures or signature effect.

## 6. Done means
Before finishing UI work, check these yourself (lint/typecheck/tests run by the pipeline):
the first screen says what is sold + where + one hard fact; the hero fills the first screen alone;
equal edges; every visual draws (fallbacks designed); hover/press on every interactive thing;
reduced-motion respected; headings/buttons follow section 2; no overflow at 320px.
Write acceptance tests for the rules a test can see: h1 present and non-generic, one main action
label, `noindex` on demos, no forbidden words, alt on every img, no element wider than its container
class, tokens used instead of raw colours.
