"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Button from "@/components/Button";
import { AGE_RANGES, ageLabel, validateInterview } from "@/src/lib/interview-form";
import type { InterviewErrors } from "@/src/lib/interview-form";
import { postJson, PostJsonError } from "@/src/lib/client/post";

const CONTROL = "min-h-11 w-full min-w-0 rounded-md border border-muted bg-card px-3";
const LABEL = "text-sm font-medium text-ink";
const CONSENT_ERROR = "Tick the box so we can contact you";
const FIELD_KEYS = ["name", "email", "role", "ageRange"] as const;

export default function InterviewForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");
  const [ageRange, setAgeRange] = useState("");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<InterviewErrors>({});
  const [consentError, setConsentError] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    const errs = validateInterview({ name, email, role, ageRange });
    setErrors(errs);
    setConsentError(consent ? "" : CONSENT_ERROR);
    setFormError("");
    if (Object.keys(errs).length > 0 || !consent) return;

    setSubmitting(true);
    try {
      await postJson("/api/interview", {
        name,
        email,
        role,
        ageRange: ageRange.toLowerCase().replace(" ", "-"),
        consentToContact: true,
      });
      setDone(true);
    } catch (err) {
      if (err instanceof PostJsonError) {
        if (err.status === 400) {
          const data = err.data as { fieldErrors?: Record<string, unknown> } | null;
          const fe = data?.fieldErrors ?? {};
          const next: InterviewErrors = {};
          for (const k of FIELD_KEYS) {
            const msg = fe[k];
            if (typeof msg === "string") next[k] = msg;
          }
          setErrors(next);
          const c = fe.consentToContact;
          setConsentError(typeof c === "string" ? c : "");
          if (Object.keys(next).length === 0 && typeof c !== "string") {
            setFormError("Check your details and try again.");
          }
        } else if (err.status === 403) {
          setFormError("We couldn't accept this request. Reload the page and try again.");
        } else if (err.status === 429) {
          setFormError("Too many tries. Please wait a minute and try again.");
        } else {
          setFormError("Something went wrong. Please try again.");
        }
      } else {
        setFormError("Couldn't reach the server. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <p className="text-lg font-medium break-words text-ink" role="status">
        Thanks, we&apos;ll email you to set up a time.
      </p>
    );
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex max-w-xl flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor="interview-name" className={LABEL}>
          Name
        </label>
        <input
          type="text"
          id="interview-name"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? "interview-name-error" : undefined}
          className={CONTROL}
        />
        {errors.name ? (
          <p id="interview-name-error" role="alert" className="text-sm break-words text-ink">
            {errors.name}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="interview-email" className={LABEL}>
          Email address
        </label>
        <input
          type="email"
          id="interview-email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={!!errors.email}
          aria-describedby={errors.email ? "interview-email-error" : undefined}
          className={CONTROL}
        />
        {errors.email ? (
          <p id="interview-email-error" role="alert" className="text-sm break-words text-ink">
            {errors.email}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="interview-role" className={LABEL}>
          I am a
        </label>
        <select
          id="interview-role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          aria-invalid={!!errors.role}
          aria-describedby={errors.role ? "interview-role-error" : undefined}
          className={CONTROL}
        >
          <option value="">Choose one</option>
          <option value="parent">Parent of a teen with ADHD</option>
          <option value="teen">Teen</option>
          <option value="adult">Young adult</option>
        </select>
        {errors.role ? (
          <p id="interview-role-error" role="alert" className="text-sm break-words text-ink">
            {errors.role}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="interview-age" className={LABEL}>
          {ageLabel(role)}
        </label>
        <select
          id="interview-age"
          value={ageRange}
          onChange={(e) => setAgeRange(e.target.value)}
          aria-invalid={!!errors.ageRange}
          aria-describedby={errors.ageRange ? "interview-age-error" : undefined}
          className={CONTROL}
        >
          <option value="">Choose one</option>
          {AGE_RANGES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        {errors.ageRange ? (
          <p id="interview-age-error" role="alert" className="text-sm break-words text-ink">
            {errors.ageRange}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            id="interview-consent"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            aria-invalid={!!consentError}
            aria-describedby={consentError ? "interview-consent-error" : undefined}
            className="h-5 w-5 shrink-0 accent-brand"
          />
          <label htmlFor="interview-consent" className={LABEL}>
            You can email me about an interview
          </label>
        </div>
        {consentError ? (
          <p id="interview-consent-error" role="alert" className="text-sm break-words text-ink">
            {consentError}
          </p>
        ) : null}
      </div>

      {formError ? (
        <p role="alert" className="text-sm break-words text-ink">
          {formError}
        </p>
      ) : null}

      <div>
        <Button type="submit" disabled={submitting}>
          Book an interview
        </Button>
      </div>
    </form>
  );
}
