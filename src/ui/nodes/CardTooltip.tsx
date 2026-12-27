"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { capacityWords, rateWords, useTraffic, type CardTraffic } from "../traffic";
import { formatPercent } from "@/core/format";
import { breakingPoint, planLine } from "../cost";
import { statusLabels } from "./parts";

function Details({ card }: { card: CardTraffic }) {
  const { flow, message, status, service, first } = card;
  if (!card.configured) return <div>Usage and price are not known yet</div>;
  if (!flow) return <div>No result. It is in or behind a circle of lines.</div>;
  if (message) return <div>No traffic. Draw a line to it.</div>;
  const { limit, percent, speed, breaksAt } = flow;
  const resource = limit?.kind === "speed" ? capacityWords(limit.capacity) : limit?.meter.runsOutOf;
  const usage = percent !== null ? `${statusLabels[status]}: ${formatPercent(percent)} of ${resource}`
    : service?.kind === "llm" ? "No limit, you pay per token" : "No limit";
  return (
    <>
      <div>{usage}</div>
      <div>Receives {rateWords(flow.peak.total, speed.capacity)} at peak.</div>
      {breaksAt !== null && <div>{first ? "Runs out first," : "Runs out"} {breakingPoint(breaksAt)}</div>}
      {!!speed.backlog && speed.status !== "over" && <div>Falls behind at peak, the queue holds the rest.</div>}
    </>
  );
}

export function CardTooltip({ anchor, kind }: { anchor: HTMLElement; kind: string }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [name, setName] = useState("");
  const card = useTraffic().cards.get(anchor.dataset.id!);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const tip = ref.current;
    const canvas = anchor.closest(".react-flow")!;
    const label = anchor.querySelector<HTMLElement>('[data-row="name"]')!;
    const previous = anchor.getAttribute("aria-describedby");
    anchor.setAttribute("aria-describedby", [previous, id].filter(Boolean).join(" "));

    function place() {
      // Glyphs can extend slightly past the line box. A clipped name hides a whole line.
      const line = parseFloat(getComputedStyle(label).lineHeight);
      setName(label.scrollHeight - label.clientHeight > line / 2 ? label.innerText : "");
      const box = anchor.getBoundingClientRect();
      const area = canvas.getBoundingClientRect();
      tip.style.maxWidth = `min(20rem, ${area.width - 16}px)`;
      const { width, height } = tip.getBoundingClientRect();
      const x = width + 16 <= area.width ? { left: area.left + 8, right: area.right - 8 } : { left: 0, right: innerWidth };
      const y = height + 16 <= area.height ? { top: area.top + 8, bottom: area.bottom - 8 } : { top: 0, bottom: innerHeight };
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

  if (!card) return null;
  return createPortal(
    <div ref={ref} id={id} role="tooltip"
      className="pointer-events-none fixed z-50 max-h-dvh w-max max-w-[min(20rem,100vw)] overflow-hidden rounded bg-ink px-2 py-1 text-xs font-medium tabular-nums wrap-anywhere text-surface">
      {name && <div>{name}</div>}
      <div>{kind} · {planLine(card, false, ", ")}</div>
      <Details card={card} />
    </div>,
    document.body,
  );
}
