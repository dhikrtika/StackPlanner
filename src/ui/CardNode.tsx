"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { NODE_KIND_META } from "@/shared/constants";
import type { FlowNode } from "./flowMapping";

export function CardNode({ data, selected, isConnectable }: NodeProps<FlowNode>) {
  const meta = NODE_KIND_META[data.kind];
  return (
    <div
      data-testid="canvas-card"
      data-kind={data.kind}
      className={`flex w-44 items-stretch overflow-hidden rounded-lg border bg-white shadow-sm ${
        selected ? "border-zinc-900 ring-2 ring-zinc-900/10" : "border-zinc-200"
      }`}
    >
      <span className="w-1.5 shrink-0" style={{ backgroundColor: meta.color }} aria-hidden />
      <div className="flex flex-col px-3 py-2">
        <span className="text-[11px] font-medium uppercase tracking-wide" style={{ color: meta.color }}>
          {meta.label}
        </span>
        <span className="text-sm font-medium text-zinc-900">{data.label}</span>
      </div>
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} />
      <Handle type="source" position={Position.Right} isConnectable={isConnectable} />
    </div>
  );
}

export const nodeTypes = { card: CardNode };
