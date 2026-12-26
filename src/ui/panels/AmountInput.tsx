"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { formatAmount, formatCount, parseAmount } from "@/core/format";

/** Show the latest refusal in the group's message row. Keep each draft's own description. */
export function useAmountErrors() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  function report(id: string, message?: string) {
    setErrors(previous => {
      const next = { ...previous };
      delete next[id];
      if (message) next[id] = message;
      return next;
    });
  }
  const entries = Object.entries(errors);
  const messages = entries.map(([id, message], index) => (
    <p key={id} id={id} role="alert" hidden={index !== entries.length - 1} className="col-span-full text-xs text-ink">
      {message}
    </p>
  ));
  return { report, messages };
}

export function AmountInput({
  value, min = 0, max, suffix = "", onCommit, report, label, className,
}: {
  value: number;
  min?: number;
  max: number;
  suffix?: "" | "x" | "%";
  onCommit: (value: number) => void;
  report: (id: string, message?: string) => void;
  label: string;
  className: string;
}) {
  const id = useId();
  const cancelled = useRef(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const reset = () => {
    if (invalid) report(id);
    setInvalid(false);
    setDraft(null);
  };
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      reset();
      return;
    }
    if (draft === null) return;
    const parsed = parseAmount(draft, suffix);
    if (parsed === null || parsed < min || parsed > max || (!suffix && !Number.isInteger(parsed))) {
      setInvalid(true);
      report(id, `${label}: ${min} to ${suffix === "%" ? "100%" : formatCount(max)}.`);
      return;
    }
    onCommit(parsed);
    reset();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") {
      e.stopPropagation();
      cancelled.current = true;
      e.currentTarget.blur();
    }
  };
  return (
    <input
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? id : undefined}
      inputMode={suffix ? "decimal" : "numeric"}
      value={draft ?? formatAmount(value, suffix)}
      onChange={e => setDraft(e.target.value)}
      onFocus={e => e.currentTarget.select()}
      onBlur={commit}
      onKeyDown={onKeyDown}
      className={className}
    />
  );
}
