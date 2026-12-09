"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import Button from "@/components/Button";
import { postJson, PostJsonError } from "@/src/lib/client/post";
import { firstInvalid, mapSubmitError } from "@/src/lib/form-submit";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function WaitlistForm({ source }: { source: "hero" | "final" }) {
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);

  function focusFirst(errors: Record<string, string>) {
    const key = firstInvalid(["email"], errors);
    if (key === "email") emailRef.current?.focus();
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current || submitting) return;
    const value = email.trim();
    if (!value || !EMAIL_RE.test(value)) {
      setError("Enter a valid email address.");
      setFormError("");
      emailRef.current?.focus();
      return;
    }
    setError("");
    setFormError("");
    inFlight.current = true;
    setSubmitting(true);
    try {
      await postJson("/api/waitlist", { email: value, company });
      setDone(true);
    } catch (err) {
      const failure =
        err instanceof PostJsonError
          ? mapSubmitError({ status: err.status, data: err.data })
          : mapSubmitError(null);
      setError(failure.fieldErrors.email ?? "");
      setFormError(failure.formError);
      focusFirst(failure.fieldErrors);
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <p
        id="waitlist"
        data-source={source}
        aria-live="polite"
        className="text-lg font-medium break-words text-ink"
      >
        You&apos;re on the list. We&apos;ll email you once when Synell opens.
      </p>
    );
  }

  return (
    <form
      id="waitlist"
      data-source={source}
      noValidate
      onSubmit={onSubmit}
      className="flex flex-col gap-3"
    >
      <label htmlFor="waitlist-email" className="text-sm font-medium text-ink">
        Email address
      </label>
      <p className="min-h-5 text-sm break-words text-ink" role="alert">
        {formError}
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          type="email"
          id="waitlist-email"
          ref={emailRef}
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? "waitlist-error" : undefined}
          className="min-h-11 w-full min-w-0 rounded-md border border-muted bg-card px-3"
        />
        <div className="sr-only">
          <input
            type="text"
            name="company"
            id="waitlist-company"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            aria-hidden="true"
            tabIndex={-1}
            autoComplete="off"
          />
        </div>
        <Button type="submit" disabled={submitting}>
          {submitting ? "Joining…" : "Join the waitlist"}
        </Button>
      </div>
      <p
        id="waitlist-error"
        role="alert"
        className="min-h-5 text-sm break-words text-ink"
      >
        {error}
      </p>
    </form>
  );
}
