"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { NodeResult } from "@/core/costEngine";
import { useCost } from "../cost";
import type { FlowNode } from "../flowMapping";
import { GlobeIcon } from "../icons";
import {
  BottleneckBadge,
  CostRow,
  LED_COLOR,
  Metric,
  NODE_SHADOW,
  TONE_RING,
  Title,
  toneFor,
  Unconfigured,
  type Tone,
} from "./parts";

const HANDLE_CLASS = "!h-[7px] !w-[7px] !min-h-0 !min-w-0 !border-[1.5px] !border-zinc-400 !bg-white";

function Handles({ isConnectable, inset = 0 }: { isConnectable: boolean; inset?: number }) {
  const left: CSSProperties | undefined = inset ? { left: inset } : undefined;
  const right: CSSProperties | undefined = inset ? { right: inset } : undefined;
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} className={HANDLE_CLASS} style={left} />
      <Handle type="source" position={Position.Right} isConnectable={isConnectable} className={HANDLE_CLASS} style={right} />
    </>
  );
}

interface ShapeProps {
  props: NodeProps<FlowNode>;
  result: NodeResult | null;
  tone: Tone;
  bottleneck: boolean;
}

/** Name, provider, usage and cost: the same stack inside every silhouette. */
function Content({ props, result, gap }: { props: NodeProps<FlowNode>; result: NodeResult | null; gap: string }) {
  if (!result?.service) return <Unconfigured nodeId={props.id} kind={props.data.kind} />;
  return (
    <div className={`flex flex-col ${gap}`}>
      <Title kind={props.data.kind} label={props.data.label} result={result} />
      <Metric result={result} />
      <CostRow cost={result.cost} />
    </div>
  );
}

const SITE: Record<string, string> = { vercel: "vercel.app", "cloudflare-pages": "pages.dev" };

function BrowserShape({ props, result, tone, bottleneck }: ShapeProps) {
  const unconfigured = !result?.service;
  return (
    <div
      className={`relative w-[208px] rounded-[10px] border ${TONE_RING[tone]} ${
        unconfigured ? "bg-[#FAFAF8]" : `bg-white ${tone === "calm" ? NODE_SHADOW : ""}`
      }`}
    >
      {bottleneck && <BottleneckBadge className="top-0 -translate-y-1/2" />}
      <div
        className={`flex h-[30px] items-center gap-2 rounded-t-[10px] px-3 ${
          unconfigured ? "border-b border-dashed border-zinc-300" : "border-b border-zinc-300 bg-zinc-100"
        }`}
      >
        <span className="flex gap-1" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-1.5 w-1.5 rounded-full bg-zinc-300" />
          ))}
        </span>
        {!unconfigured && (
          <span className="flex h-[18px] min-w-0 flex-1 items-center gap-1 rounded-[5px] bg-white px-1.5 shadow-[inset_0_1px_1.5px_rgba(24,24,27,.06)]">
            <GlobeIcon size={9} className="shrink-0 text-zinc-400" />
            <span className="truncate font-mono text-[9px] text-zinc-500">
              {SITE[result?.service?.id ?? ""] ?? "your-app.com"}
            </span>
          </span>
        )}
      </div>
      <div className="p-[14px]">
        <Content props={props} result={result} gap="gap-3" />
      </div>
      <Handles isConnectable={props.isConnectable} />
    </div>
  );
}

function Led({ color, ring = false }: { color: string; ring?: boolean }) {
  return (
    <span
      aria-hidden
      className="absolute left-[10px] top-[15px] h-1.5 w-1.5 rounded-full"
      style={{ backgroundColor: color, boxShadow: ring ? `0 0 0 3px ${color}33` : undefined }}
    />
  );
}

function Bay({ children, led }: { children: ReactNode; led: ReactNode }) {
  return (
    <div className="relative rounded-[6px] border border-zinc-200 bg-white py-[10px] pl-[24px] pr-[10px]">
      {led}
      {children}
    </div>
  );
}

function RackShape({ props, result, tone, bottleneck }: ShapeProps) {
  if (!result?.service) {
    return (
      <div className={`relative w-[200px] rounded-[10px] border bg-[#FAFAF8] p-1 ${TONE_RING[tone]}`}>
        <div className="rounded-[6px] border border-dashed border-zinc-300 p-[10px]">
          <Unconfigured nodeId={props.id} kind={props.data.kind} />
        </div>
        <Handles isConnectable={props.isConnectable} />
      </div>
    );
  }
  const status = result.status;
  return (
    <div className={`relative w-[200px] rounded-[10px] border bg-zinc-100 p-1 ${TONE_RING[tone]} ${tone === "calm" ? NODE_SHADOW : ""}`}>
      {bottleneck && <BottleneckBadge className="top-0 -translate-y-1/2" />}
      <div className="flex flex-col gap-[3px]">
        <Bay led={<Led color={LED_COLOR.none} />}>
          <span aria-hidden className="absolute right-[10px] top-[10px] flex gap-[3px]">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="h-2 w-px bg-zinc-300" />
            ))}
          </span>
          <Title kind={props.data.kind} label={props.data.label} result={result} />
        </Bay>
        <Bay led={<Led color={LED_COLOR[status]} ring={status === "warn" || status === "over"} />}>
          <Metric result={result} />
        </Bay>
        <Bay led={<Led color={LED_COLOR.none} />}>
          <CostRow cost={result.cost} />
        </Bay>
      </div>
      <Handles isConnectable={props.isConnectable} />
    </div>
  );
}

const CYLINDER_STROKE: Record<Tone, { color: string; width: number; dash?: string }> = {
  calm: { color: "#D4D4D8", width: 1 },
  over: { color: "#DC2626", width: 1.5 },
  selected: { color: "#18181B", width: 2 },
  unconfigured: { color: "#D4D4D8", width: 1, dash: "4 3" },
};

/** Inline-SVG cylinder sized to its content; the outline follows the tube, never a rectangle. */
function CylinderShape({ props, result, tone, bottleneck }: ShapeProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ height: 190, footerY: 140 });

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () =>
      setSize({ height: el.offsetHeight, footerY: footerRef.current?.offsetTop ?? el.offsetHeight - 40 });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { height: h, footerY } = size;
  const stroke = CYLINDER_STROKE[tone];
  const unconfigured = !result?.service;
  const outline = `M0.5,12 A99.5,12 0 0 1 199.5,12 V${h - 12} A99.5,12 0 0 1 0.5,${h - 12} Z`;
  const gradientId = `wall-${props.id}`;

  return (
    <div className="relative w-[200px]">
      <svg
        width={200}
        height={h}
        className="absolute inset-0 overflow-visible"
        style={unconfigured ? undefined : { filter: "drop-shadow(0 1px 1px rgba(24,24,27,.06)) drop-shadow(0 5px 6px rgba(24,24,27,.06))" }}
        aria-hidden
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#F8F8F7" />
            <stop offset="0.38" stopColor="#FFFFFF" />
            <stop offset="0.66" stopColor="#FFFFFF" />
            <stop offset="1" stopColor="#F4F4F5" />
          </linearGradient>
        </defs>
        {tone === "selected" && <path d={outline} fill="none" stroke="rgba(24,24,27,.12)" strokeWidth={18} />}
        <path
          d={outline}
          fill={unconfigured ? "#FAFAF8" : `url(#${gradientId})`}
          stroke={stroke.color}
          strokeWidth={stroke.width}
          strokeDasharray={stroke.dash}
        />
        <ellipse
          cx={100}
          cy={12}
          rx={99.5}
          ry={12}
          fill={unconfigured ? "#FAFAF8" : result?.status === "over" ? "#FEF2F2" : "#F4F4F5"}
          stroke={stroke.color}
          strokeWidth={stroke.width}
          strokeDasharray={stroke.dash}
        />
        {!unconfigured && (
          <path d={`M0.5,${footerY} A99.5,8 0 0 0 199.5,${footerY}`} fill="none" stroke="#E4E4E7" strokeWidth={1} />
        )}
      </svg>
      {bottleneck && <BottleneckBadge className="top-[4px]" />}
      <div ref={contentRef} className="relative px-4 pb-[26px] pt-9">
        {result?.service ? (
          <div className="flex flex-col gap-[14px]">
            <Title kind={props.data.kind} label={props.data.label} result={result} />
            <Metric result={result} />
            <div ref={footerRef} className="pt-3">
              <CostRow cost={result.cost} />
            </div>
          </div>
        ) : (
          <Unconfigured nodeId={props.id} kind={props.data.kind} />
        )}
      </div>
      <Handles isConnectable={props.isConnectable} />
    </div>
  );
}

const SIDE_PINS = ["20%", "36%", "64%", "80%"];
const EDGE_PINS = ["12%", "27%", "42%", "58%", "73%", "88%"];

function ChipShape({ props, result, tone, bottleneck }: ShapeProps) {
  const unconfigured = !result?.service;
  const pin = unconfigured ? "border border-dashed border-zinc-300" : "bg-zinc-300";
  return (
    <div className="relative w-[212px] p-2">
      {EDGE_PINS.map((x) => (
        <span key={`t${x}`} aria-hidden className={`absolute top-[3px] h-[5px] w-[2px] rounded-[1px] ${pin}`} style={{ left: x }} />
      ))}
      {EDGE_PINS.map((x) => (
        <span key={`b${x}`} aria-hidden className={`absolute bottom-[3px] h-[5px] w-[2px] rounded-[1px] ${pin}`} style={{ left: x }} />
      ))}
      {SIDE_PINS.map((y) => (
        <span key={`l${y}`} aria-hidden className={`absolute left-[3px] h-[2px] w-[5px] rounded-[1px] ${pin}`} style={{ top: y }} />
      ))}
      {SIDE_PINS.map((y) => (
        <span key={`r${y}`} aria-hidden className={`absolute right-[3px] h-[2px] w-[5px] rounded-[1px] ${pin}`} style={{ top: y }} />
      ))}
      <div
        className={`relative rounded-[8px] border p-1 ${TONE_RING[tone]} ${
          unconfigured ? "bg-[#FAFAF8]" : `bg-zinc-100 ${tone === "calm" ? NODE_SHADOW : ""}`
        }`}
      >
        {bottleneck && <BottleneckBadge className="top-0 -translate-y-1/2" />}
        <div
          className={`relative rounded-[5px] border p-3 ${
            unconfigured ? "border-dashed border-zinc-300 bg-[#FAFAF8]" : "border-zinc-200 bg-white"
          }`}
        >
          <span aria-hidden className="absolute left-1 top-1 h-1 w-1 rounded-full bg-zinc-400" />
          <Content props={props} result={result} gap="gap-3" />
        </div>
      </div>
      <Handles isConnectable={props.isConnectable} inset={8} />
    </div>
  );
}

const SHAPES = { frontend: BrowserShape, backend: RackShape, database: CylinderShape, llm: ChipShape };

export function ShapeNode(props: NodeProps<FlowNode>) {
  const cost = useCost();
  const result = cost.nodes.find((n) => n.nodeId === props.id) ?? null;
  const isBottleneck = cost.alert && cost.bottleneck?.nodeId === props.id;
  const tone = toneFor(result, props.selected);
  const Shape = SHAPES[props.data.kind];
  return (
    <div
      data-testid="canvas-card"
      data-kind={props.data.kind}
      data-status={result?.service ? result.status : "unconfigured"}
      data-bottleneck={isBottleneck || undefined}
      aria-label={`${props.data.label} ${props.data.kind}`}
    >
      <Shape props={props} result={result} tone={tone} bottleneck={isBottleneck} />
    </div>
  );
}

export const nodeTypes = { card: ShapeNode };
