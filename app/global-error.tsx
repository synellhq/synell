"use client";

import "./globals.css";
import { ERROR_COPY, formatDigest } from "@/src/lib/error-page";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const ref = formatDigest(error.digest);
  return (
    <html lang="en">
      <body className="bg-surface text-ink font-sans antialiased">
        <section className="py-24">
          <div className="wrap">
            <h1 className="text-3xl font-semibold">{ERROR_COPY.title}</h1>
            <p className="mt-4">{ERROR_COPY.body}</p>
            {ref && <p className="mt-2 text-sm text-muted">{ref}</p>}
            <div className="mt-8">
              <button
                type="button"
                onClick={() => reset()}
                className="inline-flex items-center justify-center min-h-11 px-5 rounded-md font-medium bg-brand text-white hover:bg-brand-hover"
              >
                {ERROR_COPY.retry}
              </button>
            </div>
          </div>
        </section>
      </body>
    </html>
  );
}
