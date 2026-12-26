"use client";

import {
  ControlButton, Controls, ReactFlow, SmoothStepEdge, useInternalNode, useReactFlow, useViewportStore,
  type BuiltInEdge, type EdgeProps, type ReactFlowProps,
} from "@xyflow/react";
import { useLayoutEffect, useMemo, useState } from "react";
import { cardSize, fitCards, minimumZoom } from "./cardZoom";
import type { FlowNode } from "./flowMapping";
import { FitIcon } from "./icons";
import { kindName } from "./nodes/KindIcon";
import { CardTooltip } from "./nodes/CardTooltip";
import { useCost } from "./cost";
import { cardDescription, nodeTypes } from "./nodes/ShapeNode";

// React Flow measures handles at their outer rims. Draw to the centers instead,
// using the same zoom as the cards even before the next resize observation.
function CardEdge(props: EdgeProps) {
  const zoom = useViewportStore(s => s.transform[2]);
  const source = useInternalNode(props.source)?.internals.positionAbsolute;
  const target = useInternalNode(props.target)?.internals.positionAbsolute;
  if (!source || !target) return null;
  const size = cardSize(zoom);
  return (
    <SmoothStepEdge
      {...props}
      sourceX={source.x + size.width / zoom}
      sourceY={source.y + size.height / (2 * zoom)}
      targetX={target.x}
      targetY={target.y + size.height / (2 * zoom)}
    />
  );
}

const edgeTypes = { smoothstep: CardEdge };

function GaugeHint() {
  // Controls end at 95px. Leave an 8px gap, 23.5rem for the text and 1.5rem on the right.
  return (
    <p className="pointer-events-none absolute right-6 bottom-[21px] z-5 hidden w-max bg-canvas whitespace-nowrap text-xs text-muted @min-[calc(103px+25rem)]:block">
      The bar on each card shows how full it is. The line across it is the limit.
    </p>
  );
}

type Props = ReactFlowProps<FlowNode, BuiltInEdge> & { nodes: FlowNode[]; bannerBottom?: number };

export function CardFlow({ nodes, fitView, bannerBottom = 0, ...props }: Props) {
  const zoom = useViewportStore(s => s.transform[2]);
  const width = useViewportStore(s => s.width);
  const height = useViewportStore(s => s.height);
  const { setViewport, zoomTo } = useReactFlow();
  const [hover, setHover] = useState<HTMLElement | null>(null);
  const [focus, setFocus] = useState<HTMLElement | null>(null);
  const anchor = hover ?? focus;
  const active = anchor && nodes.find(n => n.id === anchor.dataset.id);
  useLayoutEffect(() => {
    if (!anchor) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (event.target instanceof Element && event.target.matches(".react-flow__node")) {
          event.stopPropagation();
        }
        setHover(null);
        setFocus(null);
      }
    }
    function outside(event: PointerEvent) {
      if (event.pointerType === "touch" && event.target instanceof Element && !event.target.closest(".react-flow__node")) {
        setHover(null);
        setFocus(null);
      }
    }
    document.addEventListener("keydown", dismiss, true);
    if (props.elementsSelectable === false) document.addEventListener("pointerdown", outside, true);
    return () => {
      document.removeEventListener("keydown", dismiss, true);
      document.removeEventListener("pointerdown", outside, true);
    };
  }, [anchor, props.elementsSelectable]);

  // Treat repeated arrow presses like a drag until the card loses focus.
  const [movingByKey, setMovingByKey] = useState<string | null>(null);
  const [settled, setSettled] = useState(nodes);
  if (nodes !== settled && !nodes.some(n => n.dragging || n.id === movingByKey)) setSettled(nodes);
  const points = useMemo(() => settled.map(n => n.position), [settled]);
  const minZoom = useMemo(() => minimumZoom(points), [points]);

  useLayoutEffect(() => {
    if (zoom < minZoom) void zoomTo(minZoom);
  }, [minZoom, zoom, zoomTo]);

  const fitted = useMemo(() => fitCards(points, width, height, minZoom, bannerBottom),
    [points, width, height, bannerBottom, minZoom]);
  const fit = () => fitted && void setViewport(fitted);

  const cost = useCost();
  const results = useMemo(() => new Map(cost.nodes.map(n => [n.nodeId, n])), [cost]);

  // Match the hit area and keyboard focus ring to the inverse-scaled card.
  const displayed = useMemo(() => {
    const { width: w, height: h } = cardSize(zoom);
    const width = w / zoom, height = h / zoom;
    const measured = { width: Math.round(width), height: Math.round(height) };
    return nodes.map(node => ({
      ...node, width, height, measured, ariaLabel: cardDescription(node.data, results.get(node.id)),
    }));
  }, [nodes, results, zoom]);

  return (
    <ReactFlow<FlowNode, BuiltInEdge>
      {...props}
      nodes={displayed}
      className="@container"
      onKeyDownCapture={event => {
        const node = event.target as HTMLElement;
        if (!node.matches(".react-flow__node")) return;
        if (!node.classList.contains("selected")) {
          // React Flow treats Escape on an unselected node as a selection request.
          if (event.key === "Escape") event.stopPropagation();
        } else if (event.key.startsWith("Arrow")) {
          setMovingByKey(node.dataset.id!);
        }
      }}
      onPointerDownCapture={() => setMovingByKey(null)}
      onPointerOver={event => {
        const node = (event.target as Element).closest<HTMLElement>(".react-flow__node");
        if (event.relatedTarget instanceof Node && node?.contains(event.relatedTarget)) return;
        setHover(node);
      }}
      onPointerLeave={event => {
        // Touch pointers leave immediately after a tap. Keep read-only details until the next tap.
        if (event.pointerType !== "touch" || props.elementsSelectable !== false) setHover(null);
      }}
      onFocusCapture={event => {
        const node = event.target.closest<HTMLElement>(".react-flow__node:focus-visible");
        if (node) setHover(null);
        setFocus(node);
      }}
      onBlurCapture={() => {
        setFocus(null);
        setMovingByKey(null);
      }}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      minZoom={minZoom}
      onInit={fitView ? fit : undefined}
      forceColorMode="light"
      style={{ backgroundColor: "var(--color-canvas)" }}
    >
      {anchor && active && <CardTooltip anchor={anchor} kind={kindName(active.data.componentKind)} />}
      <Controls showInteractive={false} showFitView={false} orientation="horizontal">
        <ControlButton className="react-flow__controls-fitview" title="Fit View" aria-label="Fit View" onClick={fit}>
          <FitIcon />
        </ControlButton>
      </Controls>
      {cost.nodes.some(n => n.service && n.percent !== null) && <GaugeHint />}
    </ReactFlow>
  );
}
