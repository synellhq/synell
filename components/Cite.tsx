"use client";

import { FACTS, getFact, type FactId } from "@/src/lib/facts";
import { track } from "@/src/lib/client/track";

export default function Cite({ id, block = false }: { id: FactId; block?: boolean }) {
  const fact = getFact(id);
  const n = FACTS.findIndex((f) => f.id === id) + 1;
  if (!fact || n === 0) return null;
  return (
    <>
      <sup>
        <a href={`/sources#${fact.id}`} className="text-brand underline" onClick={() => track("sources_opened")}>
          [{n}]
        </a>
      </sup>
      {block && (
        <p className="text-sm text-muted">
          Source: {fact.label}, {fact.year}{" "}
          <a href={fact.url} target="_blank" rel="noopener noreferrer" className="text-brand underline">
            View source
          </a>
        </p>
      )}
    </>
  );
}
