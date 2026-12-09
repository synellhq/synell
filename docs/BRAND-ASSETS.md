# Brand assets

Synell's logo files live in `public/brand/`. All are hand-written SVGs with a `viewBox` only (no fixed width or height), `role="img"` and `<title>Synell</title>`.

| File | What it is | Use on |
| --- | --- | --- |
| `synell-mark.svg` | The mark: a noisy trace that settles into a steady line (24 × 24 grid) | Light backgrounds |
| `synell-mark-inverse.svg` | The mark, light ink | Dark backgrounds |
| `synell-wordmark.svg` | Lowercase "synell" drawn as paths | Light backgrounds |
| `synell-wordmark-inverse.svg` | The wordmark, light ink | Dark backgrounds |
| `synell-lockup.svg` | Mark on the left, wordmark on the right | Light backgrounds |
| `synell-lockup-inverse.svg` | The lockup, light ink | Dark backgrounds |

## Normal vs inverse

- Use the **normal** files on surface (`#F7F7F5`), white (`#FFFFFF`) or brand-soft (`#D6EADF`) backgrounds.
- Use the **inverse** files on ink (`#16181D`) or other dark backgrounds. They swap ink `#16181D` for surface `#F7F7F5`; the steady line stays brand green `#1F7A5C`.

## Clear space

Keep clear space on every side of the logo that is at least the height of the mark. In the lockup that is the full height of the artwork (24 units). No text, image or edge may enter that area.

## Minimum sizes

- Mark: 16px tall.
- Lockup: 96px wide.

Below these sizes the trace stops reading. Use the mark alone if the space is smaller than the lockup minimum.

## Colours

Only these BRAND.md colours are used:

- `#16181D` ink: noisy trace and wordmark (normal)
- `#F7F7F5` surface: noisy trace and wordmark (inverse)
- `#1F7A5C` brand green: the steady line

## Don'ts

- Don't recolour the logo or use colours outside the list above.
- Don't add gradients, shadows or glows.
- Don't stretch, squash or rotate it. Scale it proportionally only.
- Don't rebuild the wordmark with a font or redraw the mark.

## React components

`src/components/brand/Logo.tsx` exports `Mark`, `Wordmark` and `Lockup`. Each renders the same geometry inline and accepts:

- `className?: string` for sizing (for example `h-6 w-auto`)
- `inverse?: boolean` to switch to the inverse colours
- `title?: string` to override the default `Synell` accessible title

They are server components with no hooks.
