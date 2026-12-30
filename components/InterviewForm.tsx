"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import Button from "@/components/Button";
import { AGE_RANGES, ageLabel, validateInterview } from "@/src/lib/interview-form";
import type { InterviewErrors } from "@/src/lib/interview-form";
import { postJson, PostJsonError } from "@/src/lib/client/post";
import { firstInvalid, mapSubmitError } from "@/src/lib/form-submit";

const CONTROL = "min-h-11 w-full min-w-0 rounded-md border border-muted bg-card px-3";
const LABEL = "text-sm font-medium text-ink";
const CONSENT_ERROR = "Tick the box so we can contact you";
const FIELD_ORDER = ["name", "email", "role", "ageRange", "consentToContact"] as const;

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
  const [company, setCompany] = useState("");
  const inFlight = useRef(false);
  const fieldRefs = useRef<Record<string, HTMLElement | null>>({});

  function focusFirst(all: Record<string, string | undefined>) {
    const key = firstInvalid(FIELD_ORDER, all);
    if (key) fieldRefs.current[key]?.focus();
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current || submitting) return;
    const errs = validateInterview({ name, email, role, ageRange });
    setErrors(errs);
    setConsentError(consent ? "" : CONSENT_ERROR);
    setFormError("");
    if (Object.keys(errs).length > 0 || !consent) {
      focusFirst({ ...errs, consentToContact: consent ? "" : CONSENT_ERROR });
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    try {
      await postJson("/api/interview", {
        name,
        email,
        role,
        ageRange: ageRange.toLowerCase().replace(" ", "-"),
        consentToContact: true,
        company,
      });
      setDone(true);
    } catch (err) {
      const failure =
        err instanceof PostJsonError
          ? mapSubmitError({ status: err.status, data: err.data })
          : mapSubmitError(null);
      const fe = failure.fieldErrors;
      const next: InterviewErrors = {};
      if (fe.name) next.name = fe.name;
      if (fe.email) next.email = fe.email;
      if (fe.role) next.role = fe.role;
      if (fe.ageRange) next.ageRange = fe.ageRange;
      setErrors(next);
      setConsentError(fe.consentToContact ?? "");
      setFormError(failure.formError);
      focusFirst(fe);
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <p className="text-lg font-medium break-words text-ink" role="status" aria-live="polite">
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
          ref={(el) => {
            fieldRefs.current.name = el;
          }}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? "interview-name-error" : undefined}
          className={CONTROL}
        />
        <p id="interview-name-error" role="alert" className="min-h-5 text-sm break-words text-ink">
          {errors.name}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="interview-email" className={LABEL}>
          Email address
        </label>
        <input
          type="email"
          id="interview-email"
          ref={(el) => {
            fieldRefs.current.email = el;
          }}
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={!!errors.email}
          aria-describedby={errors.email ? "interview-email-error" : undefined}
          className={CONTROL}
        />
        <p id="interview-email-error" role="alert" className="min-h-5 text-sm break-words text-ink">
          {errors.email}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="interview-role" className={LABEL}>
          I am a
        </label>
        <select
          id="interview-role"
          ref={(el) => {
            fieldRefs.current.role = el;
          }}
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
        <p id="interview-role-error" role="alert" className="min-h-5 text-sm break-words text-ink">
          {errors.role}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="interview-age" className={LABEL}>
          {ageLabel(role)}
        </label>
        <select
          id="interview-age"
          ref={(el) => {
            fieldRefs.current.ageRange = el;
          }}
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
        <p id="interview-age-error" role="alert" className="min-h-5 text-sm break-words text-ink">
          {errors.ageRange}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            id="interview-consent"
            ref={(el) => {
              fieldRefs.current.consentToContact = el;
            }}
            required
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            aria-invalid={!!consentError}
            aria-describedby={consentError ? "interview-consent-error" : undefined}
            className="h-5 w-5 shrink-0 accent-brand"
          />
          <label htmlFor="interview-consent" className={LABEL}>
            You can email me to set up a call
          </label>
        </div>
        <p
          id="interview-consent-error"
          role="alert"
          className="min-h-5 text-sm break-words text-ink"
        >
          {consentError}
        </p>
      </div>

      <div className="sr-only">
        <input
          type="text"
          name="company"
          id="interview-company"
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          aria-hidden="true"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      <p role="alert" className="min-h-5 text-sm break-words text-ink">
        {formError}
      </p>

      <div>
        <Button type="submit" disabled={submitting}>
          {submitting ? "Sending…" : "Book an interview"}
        </Button>
        <p className="mt-3 text-sm break-words text-muted">For parents, caregivers and adults 18+. Please don&apos;t enter your child&apos;s name or details.</p>
      </div>
    </form>
  );
}
