"use client";

import { useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { formatCount, parseAmount } from "@/core/format";

function clamp(value: number, max: number): number {
  return Math.min(max, Math.max(0, Math.round(value)));
}

/** A number box that only commits a valid value, on Enter or focus loss; Escape restores the current value. */
export function AmountInput({
  value,
  max,
  onCommit,
  label,
  className,
}: {
  value: number;
  max: number;
  onCommit: (value: number) => void;
  label: string;
  className: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(null);
      return;
    }
    if (draft === null) return;
    const parsed = parseAmount(draft);
    if (parsed !== null) onCommit(clamp(parsed, max));
    setDraft(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
    if (e.key === "Escape") {
      e.stopPropagation();
      cancelled.current = true;
      e.currentTarget.blur();
    }
  };
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      value={draft ?? formatCount(value)}
      onChange={(e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={commit}
      onKeyDown={onKeyDown}
      className={className}
    />
  );
}
