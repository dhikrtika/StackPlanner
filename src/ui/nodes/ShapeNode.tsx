"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { NodeResult } from "@/core/costEngine";
import { useCost } from "../cost";
import type { FlowNode } from "../flowMapping";
import { GlobeIcon } from "../icons";
import {
  BottleneckLabel,
  CostRow,
  STATUS_STYLE,
  Metric,
  TONE_RING,
  Title,
  toneFor,
  Unconfigured,
  type Tone,
} from "./parts";

const HANDLE_CLASS = "!h-[7px] !w-[7px] !min-h-0 !min-w-0 !border !border-control !bg-surface";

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
    <div className={`relative w-[208px] rounded border ${TONE_RING[tone]} bg-surface`}>
      {bottleneck && <BottleneckLabel className="-top-4" />}
      <div
        className={`flex h-[30px] items-center gap-2 rounded-t px-3 ${
          unconfigured ? "border-b border-dashed border-control" : "border-b border-control bg-tone"
        }`}
      >
        <span className="flex gap-1" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-1.5 w-1.5 rounded-full bg-control" />
          ))}
        </span>
        {!unconfigured && (
          <span className="flex h-[18px] min-w-0 flex-1 items-center gap-1 rounded bg-surface px-1.5">
            <GlobeIcon size={9} className="shrink-0 text-muted" />
            <span className="truncate tabular-nums text-xs text-muted">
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

function Led({ status }: { status: NodeResult["status"] }) {
  return (
    <span
      aria-hidden
      className={`absolute left-[10px] top-[15px] h-1.5 w-1.5 rounded-full ${STATUS_STYLE[status].bar}`}
    />
  );
}

function Bay({ children, led }: { children: ReactNode; led: ReactNode }) {
  return (
    <div className="relative border-b border-line bg-surface py-[11px] pl-6 pr-2.5 last:border-0">
      {led}
      {children}
    </div>
  );
}

function RackShape({ props, result, tone, bottleneck }: ShapeProps) {
  if (!result?.service) {
    return (
      <div className={`relative w-[200px] rounded border bg-surface p-1 ${TONE_RING[tone]}`}>
        <div className="p-[11px]">
          <Unconfigured nodeId={props.id} kind={props.data.kind} />
        </div>
        <Handles isConnectable={props.isConnectable} />
      </div>
    );
  }
  const status = result.status;
  return (
    <div className={`relative w-[200px] rounded border bg-surface p-1 ${TONE_RING[tone]}`}>
      {bottleneck && <BottleneckLabel className="-top-4" />}
      <div className="flex flex-col gap-[3px]">
        <Bay led={<Led status="none" />}>
          <span aria-hidden className="absolute right-[10px] top-[10px] flex gap-[3px]">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="h-2 w-px bg-control" />
            ))}
          </span>
          <Title kind={props.data.kind} label={props.data.label} result={result} />
        </Bay>
        <Bay led={<Led status={status} />}>
          <Metric result={result} />
        </Bay>
        <Bay led={<Led status="none" />}>
          <CostRow cost={result.cost} />
        </Bay>
      </div>
      <Handles isConnectable={props.isConnectable} />
    </div>
  );
}

const CYLINDER_STROKE: Record<Tone, { color: string; width: number; dash?: string }> = {
  calm: { color: "var(--color-control)", width: 1 },
  over: { color: "var(--color-status-over)", width: 1 },
  selected: { color: "var(--color-ink)", width: 2 },
  unconfigured: { color: "var(--color-control)", width: 1, dash: "4 3" },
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

  return (
    <div className="relative w-[200px]">
      <svg
        width={200}
        height={h}
        className="absolute inset-0 overflow-visible"
        aria-hidden
      >
        <path
          d={outline}
          fill="var(--color-surface)"
          stroke={stroke.color}
          strokeWidth={stroke.width}
          strokeDasharray={stroke.dash}
        />
        <ellipse
          cx={100}
          cy={12}
          rx={99.5}
          ry={12}
          fill="var(--color-surface)"
          stroke={stroke.color}
          strokeWidth={stroke.width}
          strokeDasharray={stroke.dash}
        />
        {!unconfigured && (
          <path d={`M0.5,${footerY} A99.5,8 0 0 0 199.5,${footerY}`} fill="none" stroke="var(--color-line)" strokeWidth={1} />
        )}
      </svg>
      {bottleneck && <BottleneckLabel className="top-[4px]" />}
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
  const pin = unconfigured ? "border border-dashed border-control" : "bg-control";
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
      <div className={`relative rounded border p-1 ${TONE_RING[tone]} bg-surface`}>
        {bottleneck && <BottleneckLabel className="-top-4" />}
        <div className="relative p-[13px]">
          <span aria-hidden className="absolute left-1 top-1 h-1 w-1 rounded-full bg-control" />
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
