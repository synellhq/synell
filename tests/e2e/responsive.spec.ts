import { test, expect, type Page } from "@playwright/test";

const ROUTES = ["/", "/about", "/sources", "/privacy", "/terms", "/cookies", "/this-page-does-not-exist", "/admin/login"];
const WIDTHS = [320, 360, 390, 768, 1024, 1280, 1440];

const UNKNOWN_ROUTE = "/this-page-does-not-exist";
const MD = 768;
const TAP_WIDTH = 390;
const MIN_TAP = 44;
const TOGGLE = 'button[aria-controls="mobile-menu"]';

async function open(page: Page, route: string) {
  const res = await page.goto(route);
  expect(res, `no response for ${route}`).not.toBeNull();
  if (route === UNKNOWN_ROUTE) {
    expect(res!.status()).toBe(404);
  } else {
    expect(res!.ok(), `${route} returned ${res!.status()}`).toBe(true);
  }
}

/** Focus the toggle and press `key` until the menu reports open (retries until hydration). */
async function openMenuWith(page: Page, key: "Enter" | "Space") {
  const toggle = page.locator(TOGGLE);
  await expect(async () => {
    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
      await toggle.focus();
      await page.keyboard.press(key);
    }
    await expect(toggle).toHaveAttribute("aria-expanded", "true", { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await expect(page.locator("#mobile-menu")).toBeVisible();
}

async function focusInsideCycle(page: Page) {
  return page.evaluate((sel) => {
    const active = document.activeElement;
    if (!active) return false;
    if (active === document.querySelector(sel)) return true;
    const menu = document.getElementById("mobile-menu");
    return !!menu && menu.contains(active) && active !== menu;
  }, TOGGLE);
}

async function expectFocusTrapped(page: Page, key: "Tab" | "Shift+Tab") {
  const presses = await page.evaluate(
    () => document.querySelectorAll("#mobile-menu a[href], #mobile-menu button, #mobile-menu input").length + 4,
  );
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press(key);
    expect(await focusInsideCycle(page), `${key} #${i + 1} moved focus out of the menu`).toBe(true);
  }
}

for (const route of ROUTES) {
  for (const width of WIDTHS) {
    test(`${route} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await open(page, route);

      const noHScroll = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(noHScroll, `${route} scrolls horizontally at ${width}px`).toBe(true);

      // Any visible element wider than the viewport. Fixed elements (the consent
      // banner) are included: they only fail if they really are wider.
      const wide = await page.evaluate(() => {
        const vw = window.innerWidth;
        const out: string[] = [];
        const isScrollBox = (el: Element) => {
          const ox = getComputedStyle(el).overflowX;
          return ox === "auto" || ox === "scroll";
        };
        for (const el of Array.from(document.querySelectorAll("body *"))) {
          const cs = getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden") continue;
          if (el.closest(".sr-only") && !el.matches(":focus")) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.width <= 1 && r.height <= 1) continue;
          // Content inside its own horizontal scroll box is allowed to be wider.
          let p = el.parentElement;
          let scrolled = false;
          while (p && p !== document.body) {
            if (isScrollBox(p)) {
              scrolled = true;
              break;
            }
            p = p.parentElement;
          }
          if (scrolled) continue;
          if (r.width > vw + 1) {
            const id = el.id ? `#${el.id}` : "";
            const cls = typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 3).join(".")}` : "";
            out.push(`${el.tagName.toLowerCase()}${id}${cls} (${Math.round(r.width)}px)`);
          }
        }
        return out;
      });
      expect(wide, `elements wider than ${width}px on ${route}:\n${wide.join("\n")}`).toEqual([]);

      const toggle = page.locator(TOGGLE);
      if (width < MD) {
        // Enter opens, Tab/Shift+Tab stay inside, Escape closes and refocuses the toggle.
        await openMenuWith(page, "Enter");
        await expectFocusTrapped(page, "Tab");
        await expectFocusTrapped(page, "Shift+Tab");
        await page.keyboard.press("Escape");
        await expect(page.locator("#mobile-menu")).toHaveCount(0);
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect(toggle).toBeFocused();

        // Fresh state: Space opens too.
        await open(page, route);
        await openMenuWith(page, "Space");
        await page.keyboard.press("Escape");
        await expect(page.locator("#mobile-menu")).toHaveCount(0);
        await expect(toggle).toBeFocused();
      } else {
        await expect(toggle).toBeHidden();
        await expect(page.locator("#mobile-menu")).toHaveCount(0);
      }

      if (width === TAP_WIDTH) {
        const small: string[] = [];
        const targets = await page.locator("a, button, input").all();
        for (const el of targets) {
          if (!(await el.isVisible())) continue;
          const info = await el.evaluate((node) => {
            const cs = getComputedStyle(node);
            const r = node.getBoundingClientRect();
            const offscreen = r.right <= 0 || r.bottom <= 0 || r.left >= window.innerWidth;
            const srOnly = !!node.closest(".sr-only") && !node.matches(":focus");
            const hidden = cs.visibility === "hidden" || r.width <= 1 || r.height <= 1;
            // WCAG 2.5.8 inline exception: links inside running text.
            const inlineText = node.tagName === "A" && cs.display === "inline";
            const input = node as HTMLInputElement;
            const choice = node.tagName === "INPUT" && (input.type === "checkbox" || input.type === "radio");
            let height = r.height;
            if (choice && node.parentElement) {
              height = Math.max(height, node.parentElement.getBoundingClientRect().height);
            }
            const label = (node.getAttribute("aria-label") || node.textContent || node.getAttribute("name") || node.tagName).trim().slice(0, 40);
            return { skip: offscreen || srOnly || hidden || inlineText, height, label };
          });
          if (info.skip) continue;
          if (info.height < MIN_TAP) small.push(`"${info.label}" (${Math.round(info.height)}px)`);
        }
        expect(small, `tap targets under ${MIN_TAP}px on ${route}:\n${small.join("\n")}`).toEqual([]);
      }
    });
  }
}
