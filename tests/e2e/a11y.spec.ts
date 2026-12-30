import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { SITE_ROUTES } from "../../src/lib/site";

type AxePage = ConstructorParameters<typeof AxeBuilder>[0]["page"];

const ROUTES =[...SITE_ROUTES.map((r) => r.path), "/this-page-does-not-exist", "/admin/login"];

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: "synell_consent", value: "denied", url: baseURL! }]);
});

test.describe("accessibility", () => {
  for (const route of ROUTES) {
    test(`${route} has no serious or critical axe violations`, async ({ page }) => {
      await page.goto(route);
      await page.waitForLoadState("networkidle");

      // @axe-core/playwright types against a hoisted playwright-core that can differ in
      // version from @playwright/test's; the runtime Page API it uses is the same.
      const results = await new AxeBuilder({ page: page as unknown as AxePage }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      const summary = blocking
        .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)
        .join("\n");
      expect(blocking, `serious/critical axe violations on ${route}:\n${summary}`).toEqual([]);
    });

    test(`${route} has one h1 and a working skip link`, async ({ page }) => {
      await page.goto(route);
      await page.waitForLoadState("networkidle");

      await expect(page.locator("h1")).toHaveCount(1);

      await page.keyboard.press("Tab");
      const focusedText = await page.evaluate(() => {
        const el = document.activeElement;
        return el?.tagName === "A" ? (el.textContent ?? "").trim() : null;
      });
      expect(focusedText).toBe("Skip to content");

      await page.keyboard.press("Enter");
      const focused = await page.evaluate(() => ({
        id: document.activeElement?.id,
        tag: document.activeElement?.tagName,
      }));
      expect(focused.id).toBe("main");
      expect(focused.tag).toBe("MAIN");
    });
  }
});

test.describe("reduced motion", () => {
  // @playwright/test 1.49 takes reducedMotion through contextOptions.
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  for (const route of ROUTES) {
    test(`${route} has no running animations`, async ({ page }) => {
      await page.goto(route);
      await page.waitForLoadState("networkidle");

      const running = await page.evaluate(
        () => document.getAnimations().filter((a) => a.playState === "running").length,
      );
      expect(running).toBe(0);
    });
  }
});
