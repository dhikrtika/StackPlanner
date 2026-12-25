"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { NodeResult } from "@/core/costEngine";
import { formatPercent } from "@/core/format";
import { breakingPoint, planLine, useCost } from "../cost";
import { statusLabels } from "./parts";

function usage(result: NodeResult | undefined) {
  if (!result?.service) return "No service chosen.";
  if (result.percent === null) return result.service.freePlan === undefined ? "No limit. No free tier, pay per token." : "No limit.";
  return `${statusLabels[result.status]}. ${formatPercent(result.percent)} of its limit.`;
}

export function CardTooltip({ anchor, kind }: { anchor: HTMLElement; kind: string }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [name, setName] = useState("");
  const cost = useCost();
  const result = cost.nodes.find(n => n.nodeId === anchor.dataset.id);
  const first = result === cost.firstToBreak;
  const meter = result?.limitingMeter?.runsOutOf;
  const resource = meter && meter[0].toUpperCase() + meter.slice(1);
  useLayoutEffect(() => {
    const tip = ref.current!;
    const canvas = anchor.closest(".react-flow")!;
    const label = anchor.querySelector<HTMLElement>('[data-row="name"]')!;
    const previous = anchor.getAttribute("aria-describedby");
    anchor.setAttribute("aria-describedby", [previous, id].filter(Boolean).join(" "));

    function place() {
      setName(label.scrollHeight > label.clientHeight ? label.innerText : "");
      const box = anchor.getBoundingClientRect();
      const { width, height } = tip.getBoundingClientRect();
      const area = canvas.getBoundingClientRect();
      const x = width <= area.width ? area : { left: 0, right: innerWidth };
      const y = height <= area.height && box.top < area.bottom && box.bottom > area.top
        ? area : { top: 0, bottom: innerHeight };
      const center = box.left + (box.width - width) / 2;
      const top = box.bottom + 8 + height <= y.bottom ? box.bottom + 8 : box.top - 6 - height;
      tip.style.left = Math.max(x.left, Math.min(x.right - width, center)) + "px";
      tip.style.top = Math.max(y.top, Math.min(y.bottom - height, top)) + "px";
    }
    // Panning and dragging change transforms without resizing the card.
    const moves = new MutationObserver(place);
    moves.observe(anchor.closest(".react-flow__viewport")!, { attributeFilter: ["style"] });
    moves.observe(anchor, { attributeFilter: ["style"], childList: true, characterData: true, subtree: true });
    const sizes = new ResizeObserver(place);
    for (const el of [canvas, tip, label]) sizes.observe(el);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      moves.disconnect();
      sizes.disconnect();
      if (previous) anchor.setAttribute("aria-describedby", previous);
      else anchor.removeAttribute("aria-describedby");
    };
  }, [anchor, id]);

  return createPortal(
    <div ref={ref} id={id} role="tooltip"
      className="pointer-events-none fixed z-50 max-h-dvh w-max max-w-[min(20rem,100vw)] overflow-hidden rounded bg-ink px-2 py-1 text-xs font-medium wrap-anywhere text-surface">
      {name && <div>{name}</div>}
      <div>{kind} · {usage(result)}</div>
      {result?.service && <div>{planLine(result, false, ", ")}{first && ` · ${resource}`}</div>}
      {resource && result && result.breakingDau !== null && (
        <div>
          {first ? "Breaks first," : `${resource} runs out`}{" "}
          {breakingPoint(result.breakingDau)}.
        </div>
      )}
    </div>,
    document.body,
  );
}
