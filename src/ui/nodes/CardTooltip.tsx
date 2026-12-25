"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { NodeResult } from "@/core/costEngine";
import { formatCount, formatPercent, roundAbout } from "@/core/format";
import { planLine, useCost } from "../cost";

const labels = { calm: "OK", warn: "Near limit", over: "Over limit", none: "No limit" };

function usage(result: NodeResult | undefined) {
  if (!result?.service) return "No service chosen.";
  if (result.percent === null) return result.service.freePlan === undefined ? "No limit. No free tier, pay per token." : "No limit.";
  return `${labels[result.status]}. ${formatPercent(result.percent)} of its limit.`;
}

export function CardTooltip({ anchor, kind }: { anchor: HTMLElement; kind: string }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const name = useRef<HTMLDivElement>(null);
  const cost = useCost();
  const result = cost.nodes.find(n => n.nodeId === anchor.dataset.id);
  const meter = result?.limitingMeter?.runsOutOf;
  const resource = meter && meter[0].toUpperCase() + meter.slice(1);
  useLayoutEffect(() => {
    const tip = ref.current!;
    const label = anchor.querySelector<HTMLElement>('[data-row="name"]')!;
    const previous = anchor.getAttribute("aria-describedby");
    anchor.setAttribute("aria-describedby", [previous, id].filter(Boolean).join(" "));

    // React Flow moves nodes with transforms, including during drag and keyboard pan.
    let frame: number;
    function place() {
      const full = label.scrollHeight > label.clientHeight ? label.textContent : "";
      if (name.current && name.current.textContent !== full) name.current.textContent = full;
      const box = anchor.getBoundingClientRect();
      const { width, height } = tip.getBoundingClientRect();
      const left = Math.min(innerWidth - width, box.left + (box.width - width) / 2);
      const top = box.bottom + 8 + height <= innerHeight ? box.bottom + 8 : box.top - 6 - height;
      tip.style.left = Math.max(0, left) + "px";
      tip.style.top = Math.max(0, Math.min(innerHeight - height, top)) + "px";
      frame = requestAnimationFrame(place);
    }
    place();
    return () => {
      cancelAnimationFrame(frame);
      if (previous) anchor.setAttribute("aria-describedby", previous);
      else anchor.removeAttribute("aria-describedby");
    };
  }, [anchor, id]);

  return createPortal(
    <div ref={ref} id={id} role="tooltip"
      className="pointer-events-none fixed z-50 max-h-dvh w-max max-w-[min(20rem,100vw)] overflow-hidden rounded bg-ink px-2 py-1 text-xs font-medium wrap-anywhere text-surface">
      <div ref={name} />
      <div>{kind} · {usage(result)}</div>
      {result?.service && <div>{planLine(result, false, ", ")}</div>}
      {resource && result && result.breakingDau !== null && (
        <div>
          {resource} {result === cost.firstToBreak ? "· Breaks first," : "runs out"} at about{" "}
          {formatCount(roundAbout(result.breakingDau))} daily users.
        </div>
      )}
    </div>,
    document.body,
  );
}
