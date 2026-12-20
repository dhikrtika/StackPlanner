"use client";

import { createContext, useContext } from "react";
import { formatQuantity, type MeterResult, type NodeResult, type Status } from "@/core/costEngine";
import { formatDauShort, formatPercent, formatUSD } from "@/core/format";
import { NODE_KIND_META } from "@/shared/constants";
import type { NodeKind } from "@/shared/types";
import { planLine } from "../cost";
import { FlameIcon, KIND_ICONS, PlusIcon, TriangleIcon, XCircleIcon } from "../icons";

/** Status colours from tokens.md: calm is grey on purpose, never green. */
export const STATUS_STYLE: Record<Status, { bar: string; text: string }> = {
  calm: { bar: "bg-zinc-400", text: "text-zinc-600" },
  warn: { bar: "bg-amber-500", text: "text-amber-700" },
  over: { bar: "bg-red-600", text: "text-red-600" },
  none: { bar: "bg-zinc-300", text: "text-zinc-500" },
};

export const LED_COLOR: Record<Status, string> = {
  calm: "#A1A1AA",
  warn: "#F59E0B",
  over: "#DC2626",
  none: "#D4D4D8",
};

/** How the node's outline should look. Selection wins over the red over-limit outline. */
export type Tone = "calm" | "over" | "selected" | "unconfigured";

export function toneFor(result: NodeResult | null, selected: boolean): Tone {
  if (selected) return "selected";
  if (!result?.service) return "unconfigured";
  return result.status === "over" ? "over" : "calm";
}

export const NODE_SHADOW = "shadow-[0_1px_2px_rgba(24,24,27,.06),0_6px_16px_-4px_rgba(24,24,27,.06)]";

/** Box-shadow outlines for rounded-rect silhouettes (browser, rack, chip). */
export const TONE_RING: Record<Tone, string> = {
  calm: "border-zinc-300",
  over: "border-red-600 [box-shadow:0_0_0_0.5px_#DC2626,0_1px_2px_rgba(24,24,27,.06),0_6px_16px_-4px_rgba(24,24,27,.06)]",
  selected:
    "border-zinc-900 [box-shadow:0_0_0_1px_#18181B,0_0_0_9px_rgba(24,24,27,.12),0_1px_2px_rgba(24,24,27,.06),0_6px_16px_-4px_rgba(24,24,27,.06)]",
  unconfigured: "border-dashed border-zinc-300",
};

/** Lets canvas nodes ask the builder to open the service picker (absent in the read-only shared view). */
export const NodeActionsContext = createContext<{ pickService?: (nodeId: string) => void }>({});

export function KindRow({ kind, muted }: { kind: NodeKind; muted?: boolean }) {
  const Glyph = KIND_ICONS[kind];
  const meta = NODE_KIND_META[kind];
  return (
    <div className="flex items-center gap-1.5">
      <Glyph size={12} style={{ color: muted ? "#A1A1AA" : meta.color }} />
      <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-zinc-500">{meta.label}</span>
    </div>
  );
}

export function Title({ kind, label, result }: { kind: NodeKind; label: string; result: NodeResult | null }) {
  return (
    <div>
      <KindRow kind={kind} />
      <p className="mt-1 truncate text-sm font-semibold leading-5 text-zinc-900">{label}</p>
      {result?.service && <p className="truncate text-xs leading-4 text-zinc-600">{planLine(result)}</p>}
    </div>
  );
}

export function StatusPercent({ status, percent }: { status: Status; percent: number }) {
  return (
    <span className={`flex items-center gap-1 font-mono text-[11px] font-medium ${STATUS_STYLE[status].text}`}>
      {status === "warn" && <TriangleIcon size={11} />}
      {status === "over" && <XCircleIcon size={11} />}
      {formatPercent(percent)}
    </span>
  );
}

export function UsageBar({ status, percent, className = "h-1" }: { status: Status; percent: number; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-full bg-zinc-100 ${className}`}>
      <div className={`h-full rounded-full ${STATUS_STYLE[status].bar}`} style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

/** The limiting meter: label, % of the limit and a 4px bar, or a cost-only line. */
export function Metric({ result }: { result: NodeResult }) {
  const meter: MeterResult | null = result.limitingMeter ?? result.meters[0] ?? null;
  if (!result.service || !meter) return null;
  if (result.service.kind === "llm" || result.service.freePlan === undefined) {
    return <p className="text-xs text-zinc-500">No free tier · pay per token</p>;
  }
  if (result.percent === null) {
    return (
      <div className="flex items-center justify-between text-xs text-zinc-500">
        <span>{meter.label}</span>
        <span className="font-mono text-[11px] font-medium text-zinc-600">
          {formatQuantity(meter.usage, meter.unit)}
        </span>
      </div>
    );
  }
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-zinc-500">
        <span>{meter.label}</span>
        <StatusPercent status={result.status} percent={result.percent} />
      </div>
      <UsageBar status={result.status} percent={result.percent} className="mt-1.5 h-1" />
      {result.status === "over" && result.breakingDau !== null && (
        <p className="mt-1.5 text-[11px] text-red-600">Runs out at ~{formatDauShort(result.breakingDau)} DAU</p>
      )}
    </div>
  );
}

export function CostRow({ cost }: { cost: number }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className="text-xs text-zinc-500">per month</span>
      <span className="font-mono text-[13px] font-medium text-zinc-900" data-testid="node-cost">
        {formatUSD(cost)}
      </span>
    </div>
  );
}

/** "Database" → "database", but an acronym such as "LLM" keeps its capitals. */
function kindNoun(label: string): string {
  return label === label.toUpperCase() ? label : label.toLowerCase();
}

export function Unconfigured({ nodeId, kind }: { nodeId: string; kind: NodeKind }) {
  const { pickService } = useContext(NodeActionsContext);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <KindRow kind={kind} muted />
        <p className="mt-1 text-sm font-semibold text-zinc-400">New {kindNoun(NODE_KIND_META[kind].label)}</p>
      </div>
      {pickService && (
        <button
          type="button"
          onClick={() => pickService(nodeId)}
          className="nodrag flex h-8 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white text-[13px] font-medium text-zinc-900 hover:border-zinc-400"
        >
          <PlusIcon size={12} /> Pick a service
        </button>
      )}
    </div>
  );
}

export function BottleneckBadge({ className = "" }: { className?: string }) {
  return (
    <span
      data-testid="bottleneck-badge"
      className={`pointer-events-none absolute left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white ${className}`}
    >
      <FlameIcon size={10} /> Bottleneck
    </span>
  );
}
