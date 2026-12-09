"use client";

import Section from "@/components/Section";
import Button from "@/components/Button";
import { ERROR_COPY, formatDigest } from "@/src/lib/error-page";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const ref = formatDigest(error.digest);
  return (
    <Section className="py-24">
      <h1 className="text-3xl font-semibold">{ERROR_COPY.title}</h1>
      <p className="mt-4">{ERROR_COPY.body}</p>
      {ref && <p className="mt-2 text-sm text-muted">{ref}</p>}
      <div className="mt-8">
        <Button onClick={() => reset()}>{ERROR_COPY.retry}</Button>
      </div>
    </Section>
  );
}
