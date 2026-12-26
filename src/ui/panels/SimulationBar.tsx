"use client";

import { AmountInput, useAmountErrors } from "./AmountInput";
import { useTraffic } from "../traffic";
import { SLIDER_STEPS, dauToSlider, formatCount, formatShortCount, sliderToDau, stepDau } from "@/core/format";
import { DAU_MAX, DAU_MIN, WORKLOAD_MAX } from "@/shared/constants";
import { Cost } from "../cost";
import { useCanvas } from "../storeContext";

function DailyUsersSlider({ dau, onChange }: { dau: number; onChange: (dau: number) => void }) {
  const position = dauToSlider(dau, DAU_MIN, DAU_MAX);
  const fill = `calc(9px + ${position / SLIDER_STEPS} * (100% - 18px))`;
  return (
    <div className="relative mt-[15px] h-1">
      <div className="absolute inset-0 rounded-xs bg-line" />
      <div className="absolute inset-y-0 rounded-xs bg-ink" style={{ width: fill }} />
      <svg aria-hidden width="18" height="18" className="absolute top-1/2 -translate-1/2 fill-surface stroke-ink" style={{ left: fill }}>
        <circle cx="9" cy="9" r="7.75" strokeWidth="2.5" />
      </svg>
      <input
        type="range"
        aria-label="Daily users (log scale)"
        aria-valuetext={`${formatCount(dau)} daily users`}
        min={0}
        max={SLIDER_STEPS}
        value={position}
        onChange={e => onChange(sliderToDau(Number(e.target.value), DAU_MIN, DAU_MAX))}
        onKeyDown={e => {
          let next;
          switch (e.key) {
            case "Home": next = DAU_MIN; break;
            case "End": next = DAU_MAX; break;
            case "ArrowLeft":
            case "ArrowDown": next = stepDau(dau, -1); break;
            case "ArrowRight":
            case "ArrowUp": next = stepDau(dau, 1); break;
            default: return;
          }
          e.preventDefault();
          onChange(next);
        }}
        className="dau-slider absolute -left-[13px] -bottom-[18px] h-11 w-[calc(100%+26px)]"
      />
    </div>
  );
}

const fields = [
  ["dau", "Daily users", 0, WORKLOAD_MAX.dau, ""],
  ["requestsPerUser", "Requests each", 0, WORKLOAD_MAX.requestsPerUser, ""],
  ["peakFactor", "Peak", 1, 100, "x"],
  ["readShare", "Reads", 0, 1, "%"],
] as const;

export function SimulationBar() {
  const workload = useCanvas(s => s.workload);
  const setWorkload = useCanvas(s => s.setWorkload);
  const { result } = useTraffic();
  const { messages, report } = useAmountErrors();
  const peak = workload.dau * workload.requestsPerUser / 86_400 * workload.peakFactor;
  const exact = formatCount(peak);
  const shown = peak > 0 && peak < 1 ? "<1" : peak >= 10_000 ? formatShortCount(peak) : exact;

  return (
    <footer className="flex h-[108px] shrink-0 gap-5 border-t border-line bg-surface px-6 pt-[13px] tabular-nums" aria-label="Simulation">
      <div className="w-[356px] shrink-0">
        <div className="grid grid-cols-[106px_92px_58px_64px] gap-3">
          {fields.map(([key, label, min, max, suffix]) => (
            <label key={key} className="relative z-10 flex flex-col gap-[5px] text-xs font-medium text-muted">
              <span>{label}</span>
              <AmountInput label={label} value={workload[key]} min={min} max={max} suffix={suffix}
                report={report} onCommit={value => setWorkload({ [key]: value })}
                className="h-9 w-full rounded border border-control bg-surface px-1.5 text-field text-ink focus:border-ink" />
            </label>
          ))}
        </div>
        {messages.length ? <div className="mt-2">{messages}</div> :
          <DailyUsersSlider dau={workload.dau} onChange={dau => setWorkload({ dau })} />}
      </div>
      <div className="w-[104px] shrink-0 whitespace-nowrap">
        <p className="text-xs font-medium text-muted">At peak</p>
        <p className="mt-3 text-panel text-ink" title={peak >= 10_000 ? `${exact} req/s` : undefined}>{shown} req/s</p>
      </div>
      <div className="mt-0.5 h-[76px] w-px bg-line" aria-hidden />
      <div className="ml-auto flex flex-col items-end">
        <span className="text-xs text-muted">Total per month</span>
        <span className="whitespace-nowrap text-total text-ink" data-testid="total-cost">
          <Cost amount={result?.totalCost ?? 0} />
        </span>
      </div>
    </footer>
  );
}
