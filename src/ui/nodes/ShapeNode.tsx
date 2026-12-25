"use client";

import { Handle, Position, useViewportStore, type NodeProps } from "@xyflow/react";
import type { NodeResult, Status } from "@/core/costEngine";
import { formatPercent, formatUSD } from "@/core/format";
import { NODE_KIND_META } from "@/shared/constants";
import { BREAKPOINT, NORMAL, SMALL } from "../cardZoom";
import { Cost, useCost } from "../cost";
import type { CardData, FlowNode } from "../flowMapping";
import { OverIcon, TriangleIcon } from "../icons";
import { KindIcon, kindName } from "./KindIcon";
import { STATUS_STYLE } from "./parts";

const HANDLE_CLASS = "!h-[7px] !w-[7px] !min-h-0 !min-w-0 !border !border-control !bg-surface";

function Gauge({ percent, status, border, small }: { percent: number; status: Status; border: number; small: boolean }) {
  const { height: HEIGHT, limit: LIMIT } = small ? SMALL : NORMAL;
  const height = Math.min(HEIGHT, Math.max(2, (HEIGHT - LIMIT) * percent / 100));
  return (
    <div data-testid="gauge" className="forced-color-adjust-none absolute inset-y-0 box-content border-l border-current" style={{ right: border, width: small ? 10 : 12 }}>
      <div className="bg-tone" style={{ height: LIMIT }} />
      {percent > 0 && <div data-testid="level" className={`absolute inset-x-0 bottom-0 ${STATUS_STYLE[status].bar}`} style={{ height }} />}
      <div data-testid="limit" className={`absolute inset-x-0 h-[2px] ${status === "over" ? "bg-surface" : "bg-ink"}`} style={{ top: LIMIT }} />
    </div>
  );
}

const spoken = { calm: "within limit", warn: "near limit", over: "over limit", none: "no limit" };

function cardName(data: CardData, configured: boolean) {
  const group = NODE_KIND_META[data.kind].label;
  return !configured && data.label === group
    ? `New ${group === "LLM" ? group : group.toLowerCase()}`
    : data.label || kindName(data.componentKind);
}

export function cardDescription(data: CardData, result: NodeResult | undefined) {
  const name = `${cardName(data, !!result?.service)}, ${kindName(data.componentKind)}`;
  if (!result?.service) return `${name}, no service chosen`;
  const usage = result.percent === null ? "" : `, ${formatPercent(result.percent).replace("<", "less than ").replace("%", " percent")} full`;
  const amount = formatUSD(result.cost).slice(1).replace(/\.00$/, "");
  return `${name}, ${spoken[result.status]}${usage}, ${amount} ${amount === "1" ? "dollar" : "dollars"} a month`;
}

export function ShapeNode({ id, data, selected, isConnectable }: NodeProps<FlowNode>) {
  const zoom = useViewportStore(s => s.transform[2]);
  const small = zoom < BREAKPOINT;
  const { width, height } = small ? SMALL : NORMAL;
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
      <div className={`flex h-full items-center overflow-hidden rounded ${small ? "gap-[7px] pl-[8px]" : "gap-[9px] pl-[11px]"}`}>
        <KindIcon kind={data.componentKind} />
        <div className={`flex flex-col text-ink ${small ? "w-[91px]" : "w-[114px] gap-px"}`}>
          <p data-row="name" className={`line-clamp-2 wrap-anywhere ${small ? "text-strong" : "text-card"}`}>{name}</p>
          {!result?.service ? (
            <p data-row="status" className={`flex items-center gap-[5px] ${statusText}`}><TriangleIcon size={13} />No service</p>
          ) : result.percent !== null && (
            <p data-row="status" className={`flex items-center gap-[5px] ${statusText} tabular-nums ${result.status === "calm" ? "text-ink" : STATUS_STYLE[result.status].text}`}>
              {status === "warn" && <TriangleIcon size={13} />}
              {status === "over" && <OverIcon size={13} />}
              {formatPercent(result.percent)}
            </p>
          )}
          {!small && result?.service && (
            <p data-row="cost" data-testid="node-cost" className="text-xs tabular-nums text-muted"><Cost amount={result.cost} /></p>
          )}
        </div>
        {result?.service && result.percent !== null && <Gauge small={small} percent={result.percent} status={result.status} border={border} />}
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
