import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function expandHex(h) {
  let s = h.replace(/^#/, "").toLowerCase();
  if (s.length === 3 || s.length === 4) s = s.split("").map((c) => c + c).join("");
  return "#" + s.slice(0, 6);
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function brandHexes() {
  const md = read("BRAND.md");
  const out = [];
  for (const line of md.split(/\r?\n/)) {
    const m = line.match(/^\s*\|\s*`?--[\w-]+`?\s*\|\s*`?(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})`?\s*\|/);
    if (m) out.push(expandHex(m[1]));
  }
  return out;
}

function hexToRgb(hex) {
  const s = expandHex(hex).slice(1);
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
}

function rgbHue([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

// Allowed: grey (low chroma) or a green hue (130-175 deg).
function rgbAllowed(rgb, allowedSet) {
  const key = "#" + rgb.map((n) => n.toString(16).padStart(2, "0")).join("");
  if (allowedSet.has(key)) return true;
  const chroma = (Math.max(...rgb) - Math.min(...rgb)) / 255;
  if (chroma < 0.08) return true;
  const h = rgbHue(rgb);
  return h >= 130 && h <= 175;
}

function colourLiterals(css) {
  const src = stripComments(css);
  const found = [];
  for (const m of src.matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g)) {
    found.push({ raw: m[0], rgb: hexToRgb(m[0]) });
  }
  for (const m of src.matchAll(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/gi)) {
    found.push({ raw: m[0], rgb: [m[1], m[2], m[3]].map((n) => Math.round(Number(n))) });
  }
  for (const m of src.matchAll(/hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%/gi)) {
    found.push({ raw: m[0], hsl: { h: Number(m[1]), s: Number(m[2]) } });
  }
  for (const m of src.matchAll(/oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)/gi)) {
    found.push({ raw: m[0], oklch: { c: Number(m[2]), h: Number(m[3]) } });
  }
  return found;
}

function literalAllowed(lit, allowedSet) {
  if (lit.rgb) return rgbAllowed(lit.rgb, allowedSet);
  if (lit.hsl) return lit.hsl.s < 10 || (lit.hsl.h >= 130 && lit.hsl.h <= 175);
  if (lit.oklch) return lit.oklch.c < 0.03 || (lit.oklch.h >= 130 && lit.oklch.h <= 180);
  return false;
}

function allowedSet() {
  return new Set([...brandHexes(), "#ffffff"]);
}

function themeBlock(css) {
  const m = stripComments(css).match(/@theme[^{]*\{([\s\S]*?)\}/);
  assert.ok(m, "globals.css has an @theme block");
  return m[1];
}

function appFiles(dir = "app") {
  const out = [];
  for (const name of readdirSync(join(root, dir))) {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) out.push(...appFiles(rel));
    else if (/\.(tsx?|jsx?|css)$/.test(name)) out.push(rel);
  }
  return out;
}

test("BRAND.md palette table parses to exactly 5 hexes", () => {
  const hexes = brandHexes();
  assert.equal(hexes.length, 5, `expected 5 palette rows, got ${hexes.length}`);
});

test("every BRAND.md palette hex appears in app/globals.css", () => {
  const hexes = brandHexes();
  assert.ok(hexes.length > 0, "palette parse found zero rows");
  const cssHexes = new Set(colourLiterals(read("app/globals.css")).filter((l) => l.raw.startsWith("#")).map((l) => expandHex(l.raw)));
  for (const h of hexes) assert.ok(cssHexes.has(h), `globals.css should define ${h}`);
});

test("@theme defines the brand, derived colour, radius and font tokens", () => {
  const theme = themeBlock(read("app/globals.css"));
  const expect = {
    "--color-surface": "#f7f7f5",
    "--color-ink": "#16181d",
    "--color-brand": "#1f7a5c",
    "--color-brand-soft": "#d6eadf",
    "--color-muted": "#6b6f76",
  };
  for (const [name, hex] of Object.entries(expect)) {
    const m = theme.match(new RegExp(name.replace(/-/g, "\\-") + "\\s*:\\s*(#[0-9a-fA-F]{3,8})"));
    assert.ok(m, `${name} defined in @theme`);
    assert.equal(expandHex(m[1]), hex, `${name} value`);
  }
  const card = theme.match(/--color-card\s*:\s*(#[0-9a-fA-F]{3,6})/);
  assert.ok(card && expandHex(card[1]) === "#ffffff", "--color-card is #FFFFFF");
  for (const name of ["--color-border", "--color-brand-hover", "--color-brand-pressed"]) {
    assert.match(theme, new RegExp(name.replace(/-/g, "\\-") + "\\s*:"), `${name} defined`);
  }
  assert.match(theme, /--radius-[\w-]+\s*:\s*6px/, "radius 6px step");
  assert.match(theme, /--radius-[\w-]+\s*:\s*10px/, "radius 10px step");
  assert.match(theme, /--font-sans\s*:\s*var\(--font-[\w-]+\)\s*,\s*[^;]+/, "--font-sans uses the next/font variable with a fallback stack");
  assert.doesNotMatch(theme, /--color-(accent|bg|fg)\s*:/, "old placeholder tokens removed");
});

test("no colour literal in globals.css is blue, violet or coral", () => {
  const allowed = allowedSet();
  assert.equal(allowed.size, 6);
  const lits = colourLiterals(read("app/globals.css"));
  assert.ok(lits.length >= 5, "globals.css should define the palette colours");
  const bad = lits.filter((l) => !literalAllowed(l, allowed)).map((l) => l.raw);
  assert.deepEqual(bad, [], `disallowed hues: ${bad.join(", ")}`);
});

test("hue classifier rejects blue, violet and coral and accepts the derived values", () => {
  const allowed = allowedSet();
  for (const bad of ["#2563EB", "#3B82F6", "#8B5CF6", "#C4B5FD", "#FF7F50", "#F87171", "#00f"]) {
    assert.equal(rgbAllowed(hexToRgb(bad), allowed), false, `${bad} must be rejected`);
  }
  for (const ok of ["#196A4F", "#145841", "#FFFFFF", "#16181D"]) {
    assert.equal(rgbAllowed(hexToRgb(ok), allowed), true, `${ok} must be accepted`);
  }
  assert.equal(rgbAllowed([22, 24, 29], allowed), true, "ink-at-12% border accepted");
});

test(".wrap container is about 1200px wide with equal side padding", () => {
  const css = stripComments(read("app/globals.css"));
  const m = css.match(/\.wrap\s*\{([^}]*)\}/);
  assert.ok(m, ".wrap rule exists");
  const body = m[1];
  const mw = body.match(/max-width\s*:\s*([\d.]+)(px|rem)/);
  assert.ok(mw, ".wrap has a max-width");
  const px = mw[2] === "rem" ? Number(mw[1]) * 16 : Number(mw[1]);
  assert.ok(px >= 1100 && px <= 1300, `max-width about 1200px, got ${px}px`);
  assert.match(body, /margin(-inline)?\s*:\s*[^;]*auto|margin-left\s*:\s*auto/, ".wrap is centred");
  const pi = body.match(/padding-inline\s*:\s*([^;]+)/);
  if (pi) {
    const parts = pi[1].trim().split(/\s+/);
    assert.ok(parts.length === 1 || parts[0] === parts[1], "padding-inline is equal on both sides");
  } else {
    const l = body.match(/padding-left\s*:\s*([^;]+)/);
    const r = body.match(/padding-right\s*:\s*([^;]+)/);
    assert.ok(l && r && l[1].trim() === r[1].trim(), ".wrap has equal left/right padding");
  }
});

test("layout loads Inter Tight via next/font and sets html/body attributes", () => {
  const src = read("app/layout.tsx");
  assert.match(src, /import\s*\{[^}]*\bInter_Tight\b[^}]*\}\s*from\s*["']next\/font\/google["']/);
  assert.match(src, /Inter_Tight\(\s*\{[\s\S]*?variable\s*:\s*["']--font-[\w-]+["']/);
  const html = src.match(/<html\b[^>]*>/);
  assert.ok(html, "<html> element");
  assert.match(html[0], /lang="en"/);
  assert.match(html[0], /data-kind="software"/);
  const body = src.match(/<body\b[^>]*>/);
  assert.ok(body, "<body> element");
  assert.match(body[0], /\bbg-surface\b/);
  assert.match(body[0], /\btext-ink\b/);
  assert.ok(/\.variable\b/.test(html[0]) || /\.variable\b/.test(body[0]), "font variable class is on <html> or <body>");
});

test("old placeholder token classes are gone and page uses the new tokens", () => {
  const old = /\b(bg-accent|text-bg|border-accent|text-accent|bg-bg|text-fg)\b/;
  for (const f of appFiles()) {
    if (!/\.(tsx?|jsx?)$/.test(f)) continue;
    assert.doesNotMatch(read(f), old, `${f} still uses an old token class`);
  }
  const page = read("app/page.tsx");
  assert.match(page, /\bbg-brand\b/);
  assert.match(page, /\bborder-brand\b/);
  assert.match(page, /className="[^"]*\bwrap\b[^"]*"/, "content is inside the .wrap container");
});
