"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { NodeResult, Status } from "@/core/costEngine";
import { formatPercent, formatUSD } from "@/core/format";
import { NODE_KIND_META } from "@/shared/constants";
import { Cost, useCost } from "../cost";
import type { FlowNode } from "../flowMapping";
import { OverIcon, TriangleIcon } from "../icons";
import { KindIcon, kindName } from "./KindIcon";
import { STATUS_STYLE } from "./parts";

const HANDLE_CLASS = "!h-[7px] !w-[7px] !min-h-0 !min-w-0 !border !border-control !bg-surface";
const HEIGHT = 77;
const LIMIT = 23;

function Gauge({ percent, status, border }: { percent: number; status: Status; border: number }) {
  const height = Math.min(HEIGHT, Math.max(2, (HEIGHT - LIMIT) * percent / 100));
  return (
    <div data-testid="gauge" className="absolute inset-y-0 box-content w-[12px] border-l border-current" style={{ right: border }}>
      <div className="bg-tone" style={{ height: LIMIT }} />
      {percent > 0 && <div data-testid="level" className={`absolute inset-x-0 bottom-0 ${STATUS_STYLE[status].bar}`} style={{ height }} />}
      <div data-testid="limit" className={`absolute inset-x-0 h-[2px] ${status === "over" ? "bg-surface" : "bg-ink"}`} style={{ top: LIMIT }} />
    </div>
  );
}

const spoken = { calm: "within limit", warn: "near limit", over: "over limit", none: "no limit" };

function description(name: string, result: NodeResult | undefined) {
  if (!result?.service) return `${name}, no service chosen`;
  const usage = result.percent === null ? "" : `, ${formatPercent(result.percent).replace("<", "less than ").replace("%", " percent")} full`;
  const amount = formatUSD(result.cost).slice(1).replace(/\.00$/, "");
  return `${name}, ${spoken[result.status]}${usage}, ${amount} ${amount === "1" ? "dollar" : "dollars"} a month`;
}

export function ShapeNode({ id, data, selected, isConnectable }: NodeProps<FlowNode>) {
  const cost = useCost();
  const result = cost.nodes.find(n => n.nodeId === id);
  const status = result?.service ? result.status : "unconfigured";
  const border = selected ? 2.5 : status === "over" ? 2 : 1.5;
  const color = selected ? "text-ink" : status === "over" ? "text-status-over" : "text-control";
  const group = NODE_KIND_META[data.kind].label;
  const name = !result?.service && data.label === group
    ? `New ${group === "LLM" ? group : group.toLowerCase()}`
    : data.label || kindName(data.componentKind);
  return (
    <div
      data-testid="canvas-card"
      data-kind={data.kind}
      data-status={status}
      data-bottleneck={(cost.alert && cost.bottleneck?.nodeId === id) || undefined}
      role="img"
      aria-label={description(`${name}, ${kindName(data.componentKind)}`, result)}
      className={`relative w-[188px] rounded bg-surface ${color}`}
      style={{ height: HEIGHT }}
    >
      <div aria-hidden className="flex h-full items-center gap-[9px] overflow-hidden rounded pl-[11px]">
        <KindIcon kind={data.componentKind} />
        <div className="flex w-[114px] flex-col gap-px text-ink">
          <p data-row="name" className="line-clamp-2 text-card wrap-anywhere">{name}</p>
          {!result?.service ? (
            <p data-row="status" className="flex items-center gap-[5px] text-strong"><TriangleIcon size={13} />No service</p>
          ) : result.percent !== null && (
            <p data-row="status" className={`flex items-center gap-[5px] text-strong tabular-nums ${result.status === "calm" ? "text-ink" : STATUS_STYLE[result.status].text}`}>
              {status === "warn" && <TriangleIcon size={13} />}
              {status === "over" && <OverIcon size={13} />}
              {formatPercent(result.percent)}
            </p>
          )}
          {result?.service && (
            <p data-row="cost" data-testid="node-cost" className="text-xs tabular-nums text-muted"><Cost amount={result.cost} /></p>
          )}
        </div>
        {result?.service && result.percent !== null && <Gauge percent={result.percent} status={result.status} border={border} />}
        <svg className="pointer-events-none absolute inset-0" width="188" height={HEIGHT} fill="none">
          <rect x={border / 2} y={border / 2} width={188 - border} height={HEIGHT - border} rx={4 - border / 2} stroke="currentColor" strokeWidth={border} />
        </svg>
      </div>
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} className={HANDLE_CLASS} />
      <Handle type="source" position={Position.Right} isConnectable={isConnectable} className={HANDLE_CLASS} />
    </div>
  );
}

export const nodeTypes = { card: ShapeNode };
