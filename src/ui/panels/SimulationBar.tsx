"use client";

import { useState, type ChangeEvent, type KeyboardEvent } from "react";
import {
  SLIDER_STEPS,
  dauToSlider,
  formatCount,
  formatDauShort,
  parseAmount,
  sliderToDau,
} from "@/core/format";
import { DAU_MAX, DAU_MIN, WORKLOAD_MAX } from "@/shared/constants";
import { Cost, useCost } from "../cost";
import { PencilIcon, UsersIcon } from "../icons";
import { useCanvas } from "../storeContext";

const TICKS = [100, 1_000, 10_000, 100_000, 1_000_000];
const LABEL_CLEARANCE = 0.4;
const THUMB = 16;

/** Horizontal position on the slider track for a DAU, matching where the native thumb's centre sits. */
function trackLeft(dau: number): string {
  const fraction = dauToSlider(dau, DAU_MIN, DAU_MAX) / SLIDER_STEPS;
  return `calc(${THUMB / 2}px + ${fraction} * (100% - ${THUMB}px))`;
}

function clamp(value: number, max: number): number {
  return Math.min(max, Math.max(0, Math.round(value)));
}

/** A number box that only commits a valid value, on Enter or focus loss; Escape restores the current value. */
function AmountInput({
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
  const commit = () => {
    if (draft === null) return;
    const parsed = parseAmount(draft);
    if (parsed !== null) onCommit(clamp(parsed, max));
    setDraft(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
    if (e.key === "Escape") {
      setDraft(null);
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

function DauSlider({ dau, breakingDau, onChange }: { dau: number; breakingDau: number | null; onChange: (dau: number) => void }) {
  const position = dauToSlider(dau, DAU_MIN, DAU_MAX);
  const fill = `calc(${THUMB / 2}px + ${position / SLIDER_STEPS} * (100% - ${THUMB}px))`;
  const showMarker = breakingDau !== null && breakingDau >= DAU_MIN && breakingDau <= DAU_MAX;
  return (
    <div className="relative w-[300px] min-[1440px]:w-[400px]">
      <div className="relative h-5">
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-xs bg-line" />
        <div className="absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-xs bg-ink" style={{ width: fill }} />
        {TICKS.map((t) => (
          <span
            key={t}
            aria-hidden
            className="absolute top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 bg-control"
            style={{ left: trackLeft(t) }}
          />
        ))}
        {showMarker && (
          <span
            data-testid="breaking-marker"
            aria-hidden
            className="absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-status-over"
            style={{ left: trackLeft(breakingDau) }}
          />
        )}
        <input
          type="range"
          aria-label="Daily active users (log scale)"
          aria-valuetext={`${formatCount(dau)} daily active users`}
          min={0}
          max={SLIDER_STEPS}
          step={1}
          value={position}
          onChange={(e) => onChange(sliderToDau(Number(e.target.value), DAU_MIN, DAU_MAX))}
          className="dau-slider absolute inset-0 h-5 w-full"
        />
      </div>
      <div className="relative mt-1 h-4 text-xs tabular-nums text-muted">
        {TICKS.filter((t) => !showMarker || Math.abs(Math.log10(t / breakingDau)) > LABEL_CLEARANCE).map((t) => (
          <span key={t} className="absolute -translate-x-1/2" style={{ left: trackLeft(t) }}>
            {formatDauShort(t)}
          </span>
        ))}
        {showMarker && (
          <span
            data-testid="breaking-label"
            className="absolute -translate-x-1/2 bg-surface font-medium text-status-over"
            style={{ left: trackLeft(breakingDau) }}
          >
            {formatDauShort(breakingDau)}
          </span>
        )}
      </div>
    </div>
  );
}

const ASSUMPTIONS: { key: Exclude<keyof typeof WORKLOAD_MAX, "dau">; label: string }[] = [
  { key: "requestsPerUser", label: "req/user/day" },
  { key: "aiCallsPerUser", label: "AI calls/user" },
  { key: "tokensIn", label: "tokens in" },
  { key: "tokensOut", label: "tokens out" },
];

export function SimulationBar() {
  const workload = useCanvas((s) => s.workload);
  const setWorkload = useCanvas((s) => s.setWorkload);
  const { total, breakingDau } = useCost();

  return (
    <footer className="flex h-20 shrink-0 items-center gap-4 border-t border-line bg-surface min-[1440px]:gap-6 px-5" aria-label="Simulation">
      <div className="flex flex-col gap-1">
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <UsersIcon size={12} /> Daily active users
        </span>
        <label className="dau-field flex h-9 w-[136px] items-center gap-0.5 rounded border border-control bg-surface pl-2 pr-2.5 focus-within:border-ink">
          <AmountInput
            label="Daily active users"
            value={workload.dau}
            max={WORKLOAD_MAX.dau}
            onCommit={(dau) => setWorkload({ dau })}
            className="w-full min-w-0 bg-surface text-field tabular-nums text-ink"
          />
          <PencilIcon size={11} className="shrink-0 text-muted" />
        </label>
      </div>

      <DauSlider dau={workload.dau} breakingDau={breakingDau} onChange={(dau) => setWorkload({ dau })} />

      <div className="h-10 w-px bg-line" aria-hidden />

      <div className="flex gap-2">
        {ASSUMPTIONS.map(({ key, label }) => (
          <label key={key} className="flex flex-col gap-1">
            <span className="text-xs text-muted">{label}</span>
            <AmountInput
              label={label}
              value={workload[key]}
              max={WORKLOAD_MAX[key]}
              onCommit={(value) => setWorkload({ [key]: value })}
              className="h-9 w-[92px] rounded border border-control bg-surface px-2 text-field tabular-nums text-ink focus:border-ink"
            />
          </label>
        ))}
      </div>

      <div className="ml-auto flex flex-col items-end">
        <span className="text-xs text-muted">Total per month</span>
        <span className="whitespace-nowrap text-total tabular-nums text-ink" data-testid="total-cost">
          <Cost amount={total} />
        </span>
      </div>
    </footer>
  );
}
