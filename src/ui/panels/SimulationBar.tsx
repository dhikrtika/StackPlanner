"use client";

import { AmountInput } from "./AmountInput";
import { useTraffic } from "../traffic";
import {
  SLIDER_STEPS,
  dauToSlider,
  formatCount,
  formatDauShort,
  sliderToDau,
} from "@/core/format";
import { DAU_MAX, DAU_MIN, WORKLOAD_MAX } from "@/shared/constants";
import { Cost } from "../cost";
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

export function SimulationBar() {
  const workload = useCanvas((s) => s.workload);
  const setWorkload = useCanvas((s) => s.setWorkload);
  const { result } = useTraffic();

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

      <DauSlider dau={workload.dau} breakingDau={result?.firstToBreak?.breaksAt ?? null} onChange={(dau) => setWorkload({ dau })} />

      <div className="h-10 w-px bg-line" aria-hidden />

      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted">req/user/day</span>
        <AmountInput label="req/user/day" value={workload.requestsPerUser} max={WORKLOAD_MAX.requestsPerUser}
          onCommit={(requestsPerUser) => setWorkload({ requestsPerUser })}
          className="h-9 w-[92px] rounded border border-control bg-surface px-2 text-field tabular-nums text-ink focus:border-ink" />
      </label>

      <div className="ml-auto flex flex-col items-end">
        <span className="text-xs text-muted">Total per month</span>
        <span className="whitespace-nowrap text-total tabular-nums text-ink" data-testid="total-cost">
          <Cost amount={result?.totalCost ?? 0} />
        </span>
      </div>
    </footer>
  );
}
