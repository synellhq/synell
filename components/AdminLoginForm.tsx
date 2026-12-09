"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/Button";
import { postJson, PostJsonError } from "@/src/lib/client/post";
import { mapSubmitError } from "@/src/lib/form-submit";

const NOT_CONFIGURED =
  "Admin is not configured. Set ADMIN_PASSWORD_HASH and ADMIN_SESSION_SECRET to enable it.";

export default function AdminLoginForm({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!configured || inFlight.current || submitting) return;
    if (!password) {
      setError("Enter the admin password.");
      inputRef.current?.focus();
      return;
    }
    setError("");
    inFlight.current = true;
    setSubmitting(true);
    try {
      await postJson("/api/admin/login", { password });
      router.replace("/admin");
    } catch (err) {
      if (err instanceof PostJsonError && err.status === 401) {
        setError(err.message);
      } else {
        const failure =
          err instanceof PostJsonError
            ? mapSubmitError({ status: err.status, data: err.data })
            : mapSubmitError(null);
        setError(failure.formError);
      }
      setPassword("");
      inputRef.current?.focus();
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  const disabled = !configured || submitting;

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-3">
      {!configured && <p className="text-sm break-words text-ink">{NOT_CONFIGURED}</p>}
      <label htmlFor="admin-password" className="text-sm font-medium text-ink">
        Password
      </label>
      <input
        type="password"
        id="admin-password"
        ref={inputRef}
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        disabled={disabled}
        aria-invalid={!!error}
        aria-describedby={error ? "admin-password-error" : undefined}
        className="min-h-11 w-full min-w-0 rounded-md border border-muted bg-card px-3"
      />
      <p id="admin-password-error" role="alert" className="min-h-5 text-sm break-words text-ink">
        {error}
      </p>
      <div>
        <Button type="submit" disabled={disabled}>
          {submitting ? "Signing in…" : "Sign in"}
        </Button>
      </div>
    </form>
  );
}
