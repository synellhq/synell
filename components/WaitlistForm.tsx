"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Button from "@/components/Button";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function WaitlistForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("submitted")) setDone(true);
    } catch {
      // storage unavailable
    }
  }, []);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = email.trim();
    if (!value || !EMAIL_RE.test(value)) {
      setError("Enter a valid email address.");
      return;
    }
    setError("");
    setDone(true);
    try {
      localStorage.setItem("submitted", "1");
    } catch {
      // storage unavailable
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
        <Button type="submit">Join the waitlist</Button>
      </div>
      {error ? (
        <p id="waitlist-error" role="alert" className="text-sm break-words text-ink">
          {error}
        </p>
      ) : null}
    </form>
  );
}
