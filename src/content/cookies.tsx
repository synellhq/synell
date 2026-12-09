import type { ReactNode } from "react";
import { COOKIE_INVENTORY, formatDuration } from "@/src/lib/consent";
import { COOKIE_SECTIONS, LEGAL_LAST_UPDATED } from "@/src/lib/legal";

export type CookieSection = { id: string; title: string; body: ReactNode };

function Mail({ email }: { email: string }) {
  return (
    <a href={`mailto:${email}`} className="break-all text-ink underline underline-offset-4">
      {email}
    </a>
  );
}

function bodies(email: string): Record<string, ReactNode> {
  return {
    "cookies-we-set": (
      <>
        <p>These are all the cookies this site sets. Both are strictly necessary.</p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-base">
            <thead>
              <tr>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Name
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Purpose
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Duration
                </th>
                <th scope="col" className="py-2 font-semibold">
                  Category
                </th>
              </tr>
            </thead>
            <tbody>
              {COOKIE_INVENTORY.map((c) => (
                <tr key={c.name} className="align-top">
                  <td className="py-2 pr-4 break-all">{c.name}</td>
                  <td className="py-2 pr-4">{c.purpose}</td>
                  <td className="py-2 pr-4 tabular-nums">{formatDuration(c.durationSeconds)}</td>
                  <td className="py-2">{c.category}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>Outside production, the admin cookie is named synell_admin.</p>
      </>
    ),
    "analytics-without-cookies": (
      <p>
        Analytics use no cookie. They only run after you allow them, and they count visits without identifying you.
      </p>
    ),
    "how-to-change-your-choice": (
      <>
        <p>
          You can change your choice at any time:{" "}
          <button type="button" data-cookie-settings className="text-ink underline underline-offset-4">
            Cookie settings
          </button>
        </p>
        <p>You can also delete or block cookies in your browser settings.</p>
        <p>
          We honour Global Privacy Control (GPC) signals from your browser and treat them as a refusal of
          analytics.
        </p>
      </>
    ),
    changes: (
      <p>
        If we change which cookies we use, we will update this page and the date below.
      </p>
    ),
    contact: (
      <p>
        Questions about cookies go to <Mail email={email} />.
      </p>
    ),
    "last-updated": (
      <p>
        This policy was last updated on <time dateTime={LEGAL_LAST_UPDATED}>{LEGAL_LAST_UPDATED}</time>.
      </p>
    ),
  };
}

export function cookieSections(email: string): CookieSection[] {
  const map = bodies(email);
  return COOKIE_SECTIONS.map((s) => ({ id: s.id, title: s.title, body: map[s.id] ?? null }));
}
