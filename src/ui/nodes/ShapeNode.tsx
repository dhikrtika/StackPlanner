"use client";

import { Handle, Position, useViewportStore, type NodeProps } from "@xyflow/react";
import type { NodeResult, Status } from "@/core/costEngine";
import { formatCount, formatPercent, formatUSD } from "@/core/format";
import { NODE_KIND_META } from "@/shared/constants";
import { cardSize } from "../cardZoom";
import { Cost, useCost } from "../cost";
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

function cardName(data: CardData, configured: boolean) {
  const group = NODE_KIND_META[data.kind].label;
  return !configured && data.label === group
    ? `New ${group === "LLM" ? group : group.toLowerCase()}`
    : data.label.trim() || kindName(data.componentKind);
}

export function cardDescription(data: CardData, result: NodeResult | undefined) {
  const label = cardName(data, !!result?.service);
  const kind = kindName(data.componentKind);
  const name = label === kind ? kind : `${label}, ${kind}`;
  if (!result?.service) return `${name}, no service yet`;
  const usage = result.percent === null ? "" : `, ${formatPercent(result.percent).replace("<", "less than ").replace("%", " percent")} full`;
  const amount = result.cost < 10 && !Number.isInteger(result.cost) ? formatUSD(result.cost).slice(1) : formatCount(result.cost);
  return `${name}, ${result.status === "calm" ? "within limit" : statusLabels[result.status].toLowerCase()}${usage}, ${amount} ${amount === "1" ? "dollar" : "dollars"} a month`;
}

export function ShapeNode({ id, data, selected, isConnectable }: NodeProps<FlowNode>) {
  const zoom = useViewportStore(s => s.transform[2]);
  const size = cardSize(zoom);
  const { width, height, gap, padding, text, small } = size;
  const statusText = small ? "text-xs font-semibold" : "text-strong";
  const cost = useCost();
  const result = cost.nodes.find(n => n.nodeId === id);
  const status = result?.service ? result.status : "unconfigured";
  const border = selected ? 2.5 : status === "over" ? 2 : 1.5;
  const color = selected ? "text-ink" : status === "over" ? "text-status-over" : "text-control";
  const name = cardName(data, !!result?.service);
  return (
    <div
      data-testid="canvas-card"
      data-kind={data.kind}
      data-status={status}
      data-bottleneck={(cost.alert && cost.bottleneck?.nodeId === id) || undefined}
      aria-hidden
      className={`pointer-events-auto relative origin-top-left rounded bg-surface ${color}`}
      style={{ width, height, transform: `scale(${1 / zoom})` }}
    >
      <div className="flex h-full items-center overflow-hidden rounded" style={{ gap, paddingLeft: padding }}>
        <KindIcon kind={data.componentKind} />
        <div className={`flex flex-col text-ink ${small ? "" : "gap-px"}`} style={{ width: text }}>
          <p data-row="name" className={`line-clamp-2 wrap-anywhere ${small ? "text-strong" : "text-card leading-[1.125rem]"}`}>{name}</p>
          {!result?.service ? (
            <p data-row="status" className="text-xs text-muted">No service yet</p>
          ) : result.percent !== null && (
            <p data-row="status" className={`flex items-center gap-[5px] ${statusText} tabular-nums ${result.status === "calm" ? "text-ink" : STATUS_STYLE[result.status].text}`}>
              {status === "warn" && <TriangleIcon size={13} />}
              {status === "over" && <OverIcon size={13} />}
              {formatPercent(result.percent)}
            </p>
          )}
          {!small && result?.service && (
            <p data-row="cost" data-testid="node-cost" className="text-xs tabular-nums text-muted"><Cost amount={result.cost} card /></p>
          )}
        </div>
        {result?.service && result.percent !== null && <Gauge size={size} percent={result.percent} status={result.status} border={border} />}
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
