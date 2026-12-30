import { test, expect } from "@playwright/test";
import { CONSENT_COOKIE } from "../../src/lib/consent";

const IGNORED_PROTOCOLS = new Set(["data:", "blob:", "about:"]);

for (const consent of ["granted", "denied"] as const) {
  test(`no third-party requests with consent ${consent}`, async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const base = baseURL ?? "http://localhost:3000";
    const siteOrigin = new URL(base).origin;

    const res = await request.get("/sitemap.xml");
    expect(res.ok()).toBe(true);
    const xml = await res.text();
    const paths = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(
      (m) => new URL(m[1]).pathname,
    );
    expect(paths.length).toBeGreaterThan(0);

    await context.addCookies([
      { name: CONSENT_COOKIE, value: consent, url: base },
    ]);

    const seen: string[] = [];
    page.on("request", (req) => {
      seen.push(req.url());
    });

    for (const path of paths) {
      await test.step(path, async () => {
        seen.length = 0;
        await page.goto(path);
        await page.waitForLoadState("networkidle");

        const offenders = seen.filter((url) => {
          const u = new URL(url);
          if (IGNORED_PROTOCOLS.has(u.protocol)) return false;
          return u.origin !== siteOrigin;
        });
        expect(
          offenders,
          `third-party requests on ${path} (consent ${consent}): ${offenders.join(", ")}`,
        ).toEqual([]);
      });
    }
  });
}
