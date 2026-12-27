"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AmountInput, useAmountErrors } from "./AmountInput";
import { TargetFields, TargetResults } from "./TargetResults";
import { SLIDER_STEPS, dauToSlider, formatCount, formatShortCount, sliderToDau, stepDau } from "@/core/format";
import { DAU_MAX, DAU_MIN, WORKLOAD_MAX } from "@/shared/constants";
import { useCanvas } from "../storeContext";

function revealKnob(knob: SVGSVGElement) {
  const bar = knob.closest("footer")!;
  if (bar.scrollWidth <= bar.clientWidth) return;
  const style = getComputedStyle(knob);
  const ring = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
  const { left, right } = knob.getBoundingClientRect();
  const bounds = bar.getBoundingClientRect();
  if (left - ring < bounds.left) bar.scrollLeft += Math.floor(left - ring - bounds.left);
  else if (right + ring > bounds.right) bar.scrollLeft += Math.ceil(right + ring - bounds.right);
}

function DailyUsersSlider({ dau, onChange, raised }: { dau: number; onChange: (dau: number) => void; raised: boolean }) {
  const knob = useRef<SVGSVGElement>(null);
  const keyboardChange = useRef(false);
  useLayoutEffect(() => {
    if (!keyboardChange.current) return;
    keyboardChange.current = false;
    revealKnob(knob.current!);
  }, [dau]);
  const position = dauToSlider(dau, DAU_MIN, DAU_MAX);
  const fill = `calc(9px + ${position / SLIDER_STEPS} * (100% - 18px))`;
  return (
    <div className={`relative h-1 ${raised ? "mt-2.5" : "mt-[0.9375rem]"}`}>
      <div className="absolute inset-0 rounded-xs bg-line" />
      <div className="absolute inset-y-0 rounded-xs bg-ink" style={{ width: fill }} />
      <svg ref={knob} aria-hidden width="18" height="18" className={`absolute top-1/2 -translate-1/2 rounded-full fill-surface stroke-ink ${raised ? "outline-offset-1" : "outline-offset-2"}`} style={{ left: fill }}>
        <circle cx="9" cy="9" r="7.75" strokeWidth="2.5" />
      </svg>
      <input
        type="range"
        aria-label="Daily users (log scale)"
        aria-valuetext={`${formatCount(dau)} daily users`}
        min={0}
        max={SLIDER_STEPS}
        value={position}
        onFocus={e => {
          if (e.currentTarget.matches(":focus-visible")) revealKnob(knob.current!);
        }}
        onChange={e => onChange(sliderToDau(Number(e.target.value), DAU_MIN, DAU_MAX))}
        onKeyDown={e => {
          let next;
          switch (e.key) {
            case "PageDown":
            case "PageUp":
              keyboardChange.current = e.key === "PageDown" ? position > 0 : position < SLIDER_STEPS;
              if (!keyboardChange.current) revealKnob(knob.current!);
              return;
            case "Home": next = DAU_MIN; break;
            case "End": next = DAU_MAX; break;
            case "ArrowLeft":
            case "ArrowDown": next = stepDau(dau, -1); break;
            case "ArrowRight":
            case "ArrowUp": next = stepDau(dau, 1); break;
            default: return;
          }
          e.preventDefault();
          keyboardChange.current = next !== dau;
          if (!keyboardChange.current) revealKnob(knob.current!);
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
  const bar = useRef<HTMLElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const el = bar.current!;
    const observer = new ResizeObserver(() => setOverflow(el.scrollWidth > el.clientWidth));
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    return () => observer.disconnect();
  }, []);
  const workload = useCanvas(s => s.workload);
  const setWorkload = useCanvas(s => s.setWorkload);
  const { messages, report } = useAmountErrors();
  const peak = workload.dau * workload.requestsPerUser / 86_400 * workload.peakFactor;
  const exact = formatCount(peak);
  const shown = peak > 0 && peak < 1 ? "<1" : peak >= 10_000 ? formatShortCount(peak) : exact;

  return (
    <footer ref={bar} tabIndex={overflow ? 0 : undefined} className="outline-offset-[-3px]! grid min-h-[11.5rem] shrink-0 grid-rows-[minmax(5.0625rem,auto)_1fr] overflow-x-auto min-[1360px]:min-h-[6.75rem] min-[1360px]:grid-cols-[minmax(54rem,max-content)_1fr] min-[1360px]:grid-rows-1 border-t border-line bg-surface px-6 pt-[0.8125rem] tabular-nums" aria-label="Simulation">
      <div className="flex w-max gap-5">
        <div className="w-[22.25rem] shrink-0">
          <div className="grid grid-cols-[6.625rem_5.75rem_3.625rem_4rem] gap-3">
            {fields.map(([key, label, min, max, suffix]) => (
              <label key={key} className="relative z-10 flex flex-col gap-[0.3125rem] text-xs font-medium text-muted">
                <span>{label}</span>
                <AmountInput label={label} value={workload[key]} min={min} max={max} suffix={suffix}
                  report={report} onCommit={value => setWorkload({ [key]: value })}
                  className="h-9 w-full rounded border border-control bg-surface px-1.5 text-field text-ink focus:border-ink" />
              </label>
            ))}
          </div>
          <DailyUsersSlider dau={workload.dau} onChange={dau => setWorkload({ dau })} raised={messages.length > 0} />
          {messages.length > 0 && <div className="mt-[0.4375rem]">{messages}</div>}
        </div>
        <div className="w-[6.5rem] shrink-0 whitespace-nowrap">
          <p className="text-xs font-medium text-muted">At peak</p>
          <p className="mt-3 text-panel text-ink" title={peak >= 10_000 ? `${exact} req/s` : undefined}>{shown} req/s</p>
        </div>
        <div className="mt-0.5 h-[4.75rem] w-px bg-line" aria-hidden />
        <TargetFields />
      </div>
      <TargetResults />
    </footer>
  );
}
