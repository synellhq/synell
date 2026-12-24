"use client";

import SegmentedControl from "@/src/components/urgency/SegmentedControl";
import {
  AGE_BANDS,
  AGE_LABELS,
  CADENCES,
  CADENCE_LABELS,
  STAGES,
  STAGE_LABELS,
  withWho,
  type UrgencyInput,
  type Who,
} from "@/src/lib/urgency";

const WHO_OPTIONS: { value: Who; label: string }[] = [
  { value: "child", label: "My child" },
  { value: "me", label: "Me" },
];

export default function Controls({
  value,
  onChange,
}: {
  value: UrgencyInput;
  onChange: (next: UrgencyInput) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <SegmentedControl
        label="Who it's for"
        options={WHO_OPTIONS}
        value={value.who}
        onChange={(who) => onChange(withWho(value, who))}
      />
      <SegmentedControl
        label="Age"
        options={AGE_BANDS[value.who].map((a) => ({ value: a, label: AGE_LABELS[a] }))}
        value={value.age}
        onChange={(age) => onChange({ ...value, age })}
      />
      <SegmentedControl
        label="Where things are"
        options={STAGES.map((s) => ({ value: s, label: STAGE_LABELS[s] }))}
        value={value.stage}
        onChange={(stage) => onChange({ ...value, stage })}
      />
      <SegmentedControl
        label="How often they see the prescriber"
        options={CADENCES.map((c) => ({ value: c, label: CADENCE_LABELS[c] }))}
        value={value.cadence}
        onChange={(cadence) => onChange({ ...value, cadence })}
      />
    </div>
  );
}
