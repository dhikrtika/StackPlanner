"use client";

import { Handle, Position, useViewportStore, type NodeProps } from "@xyflow/react";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import type { Status } from "@/core/costEngine";
import { formatCount, formatPercent, formatShortCount, formatUSD } from "@/core/format";
import { NODE_KIND_META } from "@/shared/constants";
import { cardSize } from "../cardZoom";
import { rateLabel, rateWords, useTraffic, type CardTraffic } from "../traffic";
import { Cost } from "../cost";
import type { CardData, FlowNode } from "../flowMapping";
import { OverIcon, TriangleIcon } from "../icons";
import { KindIcon, kindName } from "./KindIcon";
import { statusLabels, STATUS_STYLE } from "./parts";

const HANDLE_CLASS = "!h-[7px] !w-[7px] !min-h-0 !min-w-0 !border !border-control !bg-surface";

function Gauge({ percent, status, border, size }: { percent: number; status: Status; border: number; size: ReturnType<typeof cardSize> }) {
  const { height: HEIGHT, limit: LIMIT, gauge } = size;
  const height = Math.min(HEIGHT, Math.max(border + 2, (HEIGHT - LIMIT) * percent / 100));
  return (
    <div data-testid="gauge" className="forced-color-adjust-none absolute inset-y-0 box-content border-l border-current" style={{
      right: border, width: gauge, clipPath: `inset(${border}px 0 round 0 ${4 - border}px ${4 - border}px 0)`,
    }}>
      <div className="bg-tone" style={{ height: LIMIT }} />
      {percent > 0 && <div data-testid="level" className={`absolute inset-x-0 bottom-0 ${STATUS_STYLE[status].bar}`} style={{ height }} />}
      <div data-testid="limit" className={`absolute inset-x-0 h-[2px] ${status === "over" ? "bg-surface" : "bg-ink"}`} style={{ top: LIMIT }} />
    </div>
  );
}

export function cardName(data: CardData, configured: boolean) {
  const group = NODE_KIND_META[data.kind].label;
  return !configured && data.label === group
    ? `New ${group === "LLM" ? group : group.toLowerCase()}`
    : data.label.trim() || kindName(data.componentKind);
}

export function cardDescription(data: CardData, card: CardTraffic | undefined) {
  const label = cardName(data, !!card?.configured);
  const kind = kindName(data.componentKind);
  const name = label === kind ? kind : `${label}, ${kind}`;
  if (!card?.configured) return `${name}, no service yet`;
  const { flow, message, status, cost, idle } = card;
  const words = [name];
  if (message) words.push(message.toLowerCase());
  else if (flow) {
    if (!idle) {
      words.push(status === "calm" ? "within limit" : statusLabels[status].toLowerCase());
      if (flow.percent !== null) words.push(formatPercent(flow.percent).replace("<", "less than ").replace("%", " percent") + " full");
    }
    words.push(rateWords(flow.peak.total) + " at peak");
  }
  if (cost) {
    const amount = Number.isInteger(cost.value) ? formatCount(cost.value) : formatUSD(cost.value).replace(/^\$/, "");
    words.push(amount === "<$0.01" ? "less than one cent a month" : `${amount} ${amount === "1" ? "dollar" : "dollars"} a month`);
    if (cost.units > 1) words.push(`${cost.units} units`);
  }
  return words.join(", ");
}

// Compare both widths in the same viewport, keeping fractional glyph widths.
function Rate({ rate, percent, status, small }: { rate: number; percent: string; status: Status; small: boolean }) {
  const slot = useRef<HTMLSpanElement>(null);
  const text = rateLabel(rate);
  const fit = useEffectEvent(() => {
    const el = slot.current!;
    const range = document.createRange();
    const overflows = () => range.getBoundingClientRect().width > el.getBoundingClientRect().width;
    // Restore a hidden rate for measurement without rewriting visible text.
    if (!el.textContent) el.textContent = text;
    range.selectNodeContents(el);
    // Try beside the component icon, then use the space below it.
    el.removeAttribute("data-wide");
    if (!overflows()) return;
    el.setAttribute("data-wide", "");
    if (overflows()) el.textContent = "";
  });

  // Tabular digits can change without changing the fit. Keep punctuation and units.
  const shape = (percent + text).replace(/\d/g, "0");
  useLayoutEffect(() => {
    const el = slot.current!;
    if (el.textContent) el.textContent = text;
  }, [text]);
  useLayoutEffect(() => { fit(); }, [shape, status, small]);

  useLayoutEffect(() => {
    // Widening the row also resizes the slot. Fit outside the observer callback.
    let frame: number;
    const observer = new ResizeObserver(() => { frame = requestAnimationFrame(() => fit()); });
    observer.observe(slot.current!);
    // The available width can stay fixed while letter spacing changes, even with the rate hidden.
    observer.observe(slot.current!.nextElementSibling!);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <span className="relative h-4 min-w-0 flex-1 overflow-hidden text-xs font-normal text-muted">
      <span ref={slot} className="block" />
      <span aria-hidden className="invisible absolute top-0 left-0 w-max before:content-['0']" />
    </span>
  );
}

export function ShapeNode({ id, data, selected, isConnectable }: NodeProps<FlowNode>) {
  const zoom = useViewportStore(s => s.transform[2]);
  const size = cardSize(zoom);
  const { width, height, gap, padding, text, small } = size;
  const statusText = small ? "text-xs font-semibold" : "text-strong";
  const card = useTraffic().cards.get(id);
  const status = card?.configured ? card.status : "unconfigured";
  const flow = card?.flow;
  const percent = !card?.idle && flow?.percent != null ? formatPercent(flow.percent) : "";
  const cost = card?.cost;
  const border = selected ? 2.5 : status === "over" ? 2 : 1.5;
  const color = selected ? "text-ink" : status === "over" ? "text-status-over" : "text-control";
  const name = cardName(data, !!card?.configured);
  return (
    <div
      data-testid="canvas-card"
      data-kind={data.kind}
      data-status={status}
      data-bottleneck={(card?.first && status === "over") || undefined}
      aria-hidden
      className={`pointer-events-auto relative origin-top-left rounded bg-surface ${color}`}
      style={{ width, height, transform: `scale(${1 / zoom})` }}
    >
      <div className="card-content flex h-full items-center overflow-hidden rounded" style={{ gap, paddingLeft: padding }}>
        <KindIcon kind={data.componentKind} />
        <div className={`flex flex-col text-ink ${small ? "" : "gap-px"}`} style={{ width: text }}>
          <p data-row="name" className={`line-clamp-2 wrap-anywhere ${small ? "text-strong" : "text-card leading-[1.125rem]"}`}>{name}</p>
          {!card?.configured ? (
            <p data-row="status" className="text-xs text-muted">No service yet</p>
          ) : card.message ? (
            <p data-row="status" className="flex items-center gap-[5px] text-xs font-semibold">
              <TriangleIcon size={13} />{card.message}
            </p>
          ) : flow && (
            <p data-row="status" className={`flex items-center gap-[5px] overflow-hidden whitespace-nowrap ${statusText} tabular-nums ${card.status === "calm" ? "text-ink" : STATUS_STYLE[card.status].text}`}>
              {percent && (
                <span className="flex shrink-0 items-center gap-[5px]">
                  {status === "warn" && <TriangleIcon size={13} />}
                  {status === "over" && <OverIcon size={13} />}
                  {percent}
                </span>
              )}{" "}
              <Rate rate={flow.peak.total} percent={percent} status={card.status} small={small} />
            </p>
          )}
          {!small && card?.configured && cost && (
            <p data-row="cost" data-testid="node-cost" className="overflow-hidden whitespace-nowrap text-xs tabular-nums text-muted"
              title={cost.units > 1 ? `${formatUSD(cost.value)} · ${formatCount(cost.units)} units` : undefined}>
              <Cost amount={cost.units > 1 && cost.value >= 10_000 ? Math.round(cost.value) : cost.value} card />{cost.units > 1 && ` · ${cost.units >= 1000 ? formatShortCount(cost.units) : cost.units} units`}
            </p>
          )}
        </div>
        {card?.configured && (card.message || flow?.limit) && (
          <Gauge size={size} percent={card.message ? 0 : flow?.percent ?? 0} status={card.status} border={border} />
        )}
        <svg className="pointer-events-none absolute inset-0" width={width} height={height} fill="none">
          <rect x={border / 2} y={border / 2} width={width - border} height={height - border} rx={4 - border / 2} stroke="currentColor" strokeWidth={border} />
        </svg>
      </div>
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} className={HANDLE_CLASS} />
      <Handle type="source" position={Position.Right} isConnectable={isConnectable} className={HANDLE_CLASS} />
    </div>
  );
}

export const nodeTypes = { card: ShapeNode };
