"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { dollars, formatAmount, formatCount, parseAmount } from "@/core/format";

/** Show the latest refusal in the group's message row. Keep each draft's own description. */
export function useAmountErrors() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const report = useCallback((id: string, message?: string) => {
    setErrors(previous => {
      const next = { ...previous };
      delete next[id];
      if (message) next[id] = message;
      return next;
    });
  }, []);
  const entries = Object.entries(errors);
  const messages = entries.map(([id, message], index) => (
    <p key={id} id={id} role="alert" hidden={index !== entries.length - 1} className="col-span-full text-xs text-ink">
      {message}
    </p>
  ));
  return { report, messages };
}

type Props = {
  min?: number;
  max: number;
  report: (id: string, message?: string) => void;
  label: string;
  className: string;
} & (
  | { target?: never; suffix?: "" | "x" | "%"; value: number; onCommit: (value: number) => void }
  | { target: "$" | "%"; shown: string; suffix?: never; value: number | null; onCommit: (value: number | null) => void }
);

export function AmountInput(props: Props) {
  const { value, min = 0, max, suffix = "", target, report, label, className } = props;
  const [focused, setFocused] = useState(false);
  const exact = value === null ? "" : target === "$" ? dollars(value) : target === "%" ? value + "%" : formatAmount(value, suffix);
  const shown = target && !focused ? props.shown : exact;
  const id = useId();
  const cancelled = useRef(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [previous, setPrevious] = useState(value);
  if (value !== previous) {
    setPrevious(value);
    setDraft(null);
    setInvalid(false);
  }
  useEffect(() => {
    if (invalid) return () => report(id);
  }, [invalid, id, report]);
  const reset = () => {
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
    if (props.target && !draft.trim()) {
      props.onCommit(null);
      reset();
      return;
    }
    const raw = target === "$" ? draft.trim().replace(/^\$/, "") : target === "%" ? draft.trim().replace(/%$/, "") : draft;
    const parsed = parseAmount(raw, suffix);
    const fraction = !suffix && !target && (parsed === null ? /^[\d,]*\.\d+$/.test(draft.trim()) : !Number.isInteger(parsed));
    if (parsed === null || parsed < min || parsed > max || fraction) {
      setInvalid(true);
      const range = target === "$" ? "Monthly cost: $0 to $1,000,000,000, or empty for no target."
        : target === "%" ? "Fullest part: 1 to 1,000%, or empty for no target."
        : `${label}: ${fraction ? "whole numbers from " : ""}${min} to ${suffix === "%" ? "100%" : formatCount(max)}.`;
      report(id, range);
      return;
    }
    props.onCommit(parsed);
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
      placeholder={target ? "None" : undefined}
      title={target ? exact : undefined}
      inputMode={target || suffix ? "decimal" : "numeric"}
      value={draft ?? shown}
      onChange={e => setDraft(e.target.value)}
      onFocus={e => {
        // Expanding a compact value after select() would move the caret to the end.
        if (target) flushSync(() => setFocused(true));
        e.currentTarget.select();
      }}
      onBlur={() => { setFocused(false); commit(); }}
      onKeyDown={onKeyDown}
      className={className}
    />
  );
}
