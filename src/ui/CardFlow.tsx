"use client";

import {
  ControlButton, Controls, ReactFlow, SmoothStepEdge, useInternalNode, useReactFlow, useViewportStore,
  type BuiltInEdge, type EdgeProps, type ReactFlowProps,
} from "@xyflow/react";
import { useLayoutEffect, useMemo, useState } from "react";
import { BREAKPOINT, fitCards, minimumZoom, NORMAL, SMALL } from "./cardZoom";
import type { FlowNode } from "./flowMapping";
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
  const size = zoom < BREAKPOINT ? SMALL : NORMAL;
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
    document.addEventListener("keydown", dismiss, true);
    return () => document.removeEventListener("keydown", dismiss, true);
  }, [anchor]);

  const [settled, setSettled] = useState(nodes);
  if (nodes !== settled && !nodes.some(n => n.dragging)) setSettled(nodes);
  const points = useMemo(() => settled.map(n => n.position), [settled]);
  const minZoom = useMemo(() => minimumZoom(points), [points]);

  useLayoutEffect(() => {
    if (zoom < minZoom) void zoomTo(minZoom);
  }, [minZoom, zoom, zoomTo]);

  const fitted = useMemo(() => fitCards(points, width, height, minZoom, bannerBottom),
    [points, width, height, bannerBottom, minZoom]);
  const fit = () => {
    if (fitted) void setViewport(fitted.viewport);
  };

  const cost = useCost();
  const results = useMemo(() => new Map(cost.nodes.map(n => [n.nodeId, n])), [cost]);

  // Match the hit area and keyboard focus ring to the inverse-scaled card.
  const displayed = useMemo(() => {
    const size = zoom < BREAKPOINT ? SMALL : NORMAL;
    const width = size.width / zoom;
    const height = size.height / zoom;
    const measured = { width: Math.round(width), height: Math.round(height) };
    return nodes.map(node => ({
      ...node, width, height, measured, ariaLabel: cardDescription(node.data, results.get(node.id)),
    }));
  }, [nodes, results, zoom]);

  return (
    <ReactFlow<FlowNode, BuiltInEdge>
      {...props}
      nodes={displayed}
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
      onBlurCapture={() => setFocus(null)}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      minZoom={minZoom}
      onInit={fitView ? fit : undefined}
      forceColorMode="light"
      style={{ backgroundColor: "var(--color-canvas)" }}
    >
      {anchor && active && <CardTooltip anchor={anchor} kind={kindName(active.data.componentKind)} />}
      <Controls showInteractive={false} showFitView={false} orientation={fitted?.horizontal ? "horizontal" : "vertical"}>
        <ControlButton className="react-flow__controls-fitview" title="Fit View" aria-label="Fit View" onClick={fit}>
          <svg viewBox="0 0 16 16" aria-hidden>
            <path d="M1 6V1h5v1.5H2.5V6zm9-5h5v5h-1.5V2.5H10zM1 10h1.5v3.5H6V15H1zm12.5 0H15v5h-5v-1.5h3.5z" />
          </svg>
        </ControlButton>
      </Controls>
    </ReactFlow>
  );
}
