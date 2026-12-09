"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Button from "@/components/Button";
import { postJson, PostJsonError } from "@/src/lib/client/post";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function WaitlistForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("submitted")) setDone(true);
    } catch {
      // storage unavailable
    }
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    const value = email.trim();
    if (!value || !EMAIL_RE.test(value)) {
      setError("Enter a valid email address.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await postJson("/api/waitlist", { email: value });
      setDone(true);
      try {
        localStorage.setItem("submitted", "1");
      } catch {
        // storage unavailable
      }
    } catch (err) {
      if (err instanceof PostJsonError) {
        if (err.status === 400) {
          const data = err.data as { fieldErrors?: Record<string, unknown> } | null;
          const msg = data?.fieldErrors?.email;
          setError(typeof msg === "string" ? msg : "Check your email address and try again.");
        } else if (err.status === 429) {
          setError("Too many tries. Please wait a minute and try again.");
        } else {
          setError("Something went wrong. Please try again.");
        }
      } else {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <p id="waitlist" className="text-lg font-medium break-words text-ink" role="status">
        Thanks, you&apos;re on the waitlist.
      </p>
    );
  }

  return (
    <form id="waitlist" noValidate onSubmit={onSubmit} className="flex flex-col gap-3">
      <label htmlFor="waitlist-email" className="text-sm font-medium text-ink">
        Email address
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          type="email"
          id="waitlist-email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? "waitlist-error" : undefined}
          className="min-h-11 w-full min-w-0 rounded-md border border-muted bg-card px-3"
        />
        <Button type="submit" disabled={submitting}>
          Join the waitlist
        </Button>
      </div>
      {error ? (
        <p id="waitlist-error" role="alert" className="text-sm break-words text-ink">
          {error}
        </p>
      ) : null}
    </form>
  );
}
