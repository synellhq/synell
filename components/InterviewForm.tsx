"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Button from "@/components/Button";
import { AGE_RANGES, ageLabel, validateInterview } from "@/src/lib/interview-form";
import type { InterviewErrors } from "@/src/lib/interview-form";

const CONTROL = "min-h-11 w-full min-w-0 rounded-md border border-muted bg-card px-3";
const LABEL = "text-sm font-medium text-ink";

export default function InterviewForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");
  const [ageRange, setAgeRange] = useState("");
  const [errors, setErrors] = useState<InterviewErrors>({});
  const [done, setDone] = useState(false);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const errs = validateInterview({ name, email, role, ageRange });
    setErrors(errs);
    if (Object.keys(errs).length === 0) setDone(true);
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

      <div>
        <Button type="submit">Book an interview</Button>
      </div>
    </form>
  );
}
