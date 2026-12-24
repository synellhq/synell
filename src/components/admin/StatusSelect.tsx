"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const OPTIONS = ["new", "contacted", "done"];

export default function StatusSelect({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [value, setValue] = useState(status);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function onChange(next: string) {
    const prev = value;
    setValue(next);
    setPending(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/interviews/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Synell-Request": "1" },
        credentials: "same-origin",
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error("failed");
      router.refresh();
    } catch {
      setValue(prev);
      setError("Could not update status.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <select
        aria-label="Interview status"
        value={value}
        disabled={pending}
        onChange={(e) => void onChange(e.target.value)}
        className="rounded-sm border border-border bg-card px-2 py-1 text-sm"
      >
        {OPTIONS.includes(status) ? null : (
          <option value={status} disabled>
            {status}
          </option>
        )}
        {OPTIONS.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <span role="status" aria-live="polite" className="ml-2 text-sm text-red-800">
        {error}
      </span>
    </div>
  );
}
