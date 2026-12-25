"use client";

import { createContext, useContext } from "react";
import { formatQuantity, type MeterResult, type NodeResult, type Status } from "@/core/costEngine";
import { formatDauShort, formatPercent } from "@/core/format";
import { NODE_KIND_META } from "@/shared/constants";
import type { NodeKind } from "@/shared/types";
import { Cost, planLine } from "../cost";
import { FlameIcon, KIND_ICONS, PlusIcon, TriangleIcon, XCircleIcon } from "../icons";

/** Status colours from tokens.md: calm is grey on purpose, never green. */
export const STATUS_STYLE: Record<Status, { bar: string; text: string }> = {
  calm: { bar: "bg-control", text: "text-muted" },
  warn: { bar: "bg-status-near", text: "text-status-near" },
  over: { bar: "bg-status-over", text: "text-status-over" },
  none: { bar: "bg-control", text: "text-muted" },
};

/** How the node's outline should look. Selection wins over the red over-limit outline. */
export type Tone = "calm" | "over" | "selected" | "unconfigured";

export function toneFor(result: NodeResult | null, selected: boolean): Tone {
  if (selected) return "selected";
  if (!result?.service) return "unconfigured";
  return result.status === "over" ? "over" : "calm";
}

export const TONE_RING: Record<Tone, string> = {
  calm: "border-control",
  over: "border-status-over",
  selected: "border-ink outline outline-ink",
  unconfigured: "border-dashed border-control",
};

/** Lets canvas nodes ask the builder to open the service picker (absent in the read-only shared view). */
export const NodeActionsContext = createContext<{ pickService?: (nodeId: string) => void }>({});

export function KindRow({ kind }: { kind: NodeKind }) {
  const Glyph = KIND_ICONS[kind];
  const meta = NODE_KIND_META[kind];
  return (
    <div className="flex items-center gap-1.5">
      <Glyph size={12} className="text-ink" />
      <span className="text-xs font-medium text-muted">{meta.label}</span>
    </div>
  );
}

export function Title({ kind, label, result }: { kind: NodeKind; label: string; result: NodeResult | null }) {
  return (
    <div>
      <KindRow kind={kind} />
      <p className="mt-1 truncate text-card text-ink">{label}</p>
      {result?.service && <p className="truncate text-xs leading-4 text-muted">{planLine(result)}</p>}
    </div>
  );
}

export function StatusPercent({ status, percent }: { status: Status; percent: number }) {
  return (
    <span className={`flex items-center gap-1 tabular-nums text-xs font-medium ${STATUS_STYLE[status].text}`}>
      {status === "warn" && <TriangleIcon size={11} />}
      {status === "over" && <XCircleIcon size={11} />}
      {formatPercent(percent)}
    </span>
  );
}

export function UsageBar({ status, percent, className = "h-1" }: { status: Status; percent: number; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-xs bg-tone ${className}`}>
      <div className={`h-full rounded-xs ${STATUS_STYLE[status].bar}`} style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

/** The limiting meter: label, % of the limit and a 4px bar, or a cost-only line. */
export function Metric({ result }: { result: NodeResult }) {
  const meter: MeterResult | null = result.limitingMeter ?? result.meters[0] ?? null;
  if (!result.service || !meter) return null;
  if (result.service.kind === "llm" || result.service.freePlan === undefined) {
    return <p className="text-xs text-muted">No free tier · pay per token</p>;
  }
  if (result.percent === null) {
    return (
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{meter.label}</span>
        <span className="tabular-nums text-xs font-medium text-muted">
          {formatQuantity(meter.usage, meter.unit)}
        </span>
      </div>
    );
  }
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{meter.label}</span>
        <StatusPercent status={result.status} percent={result.percent} />
      </div>
      <UsageBar status={result.status} percent={result.percent} className="mt-1.5 h-1" />
      {result.status === "over" && result.breakingDau !== null && (
        <p className="mt-1.5 text-xs text-muted">Runs out at ~{formatDauShort(result.breakingDau)} DAU</p>
      )}
    </div>
  );
}

export function CostRow({ cost }: { cost: number }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className="text-xs text-muted">per month</span>
      <span className="tabular-nums text-strong text-ink" data-testid="node-cost">
        <Cost amount={cost} />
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
    <div className="flex flex-col gap-2">
      <div>
        <KindRow kind={kind} />
        <p className="mt-1 text-card text-muted">New {kindNoun(NODE_KIND_META[kind].label)}</p>
      </div>
      {pickService && (
        <button
          type="button"
          onClick={() => pickService(nodeId)}
          className="nodrag flex h-9 items-center justify-center gap-1.5 rounded border border-control px-4 bg-surface text-strong text-ink hover:border-ink"
        >
          <PlusIcon size={12} /> Pick a service
        </button>
      )}
    </div>
  );
}

export function BottleneckLabel({ className = "" }: { className?: string }) {
  return (
    <span
      data-testid="bottleneck-badge"
      className={`pointer-events-none absolute left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap bg-surface px-1 text-xs font-medium text-ink ${className}`}
    >
      <FlameIcon size={10} /> Bottleneck
    </span>
  );
}
