"use client";

import {
  ControlButton, Controls, ReactFlow, BaseEdge, useReactFlow, useViewportStore,
  type EdgeProps, type ReactFlowProps,
} from "@xyflow/react";
import { useLayoutEffect, useMemo, useState } from "react";
import { cardSize, fitCards, minimumZoom } from "./cardZoom";
import { createRouting, roundedPath, strokePaths, type LineGeometry } from "./edgeStyle";
import type { FlowEdge, FlowNode } from "./flowMapping";
import { FitIcon } from "./icons";
import { kindName } from "./nodes/KindIcon";
import { CardTooltip } from "./nodes/CardTooltip";
import { useTraffic } from "./traffic";
import { cardDescription, nodeTypes } from "./nodes/ShapeNode";

type DisplayEdge = FlowEdge & { data: { line?: LineGeometry } };

function CardEdge({ id, data }: EdgeProps<DisplayEdge>) {
  if (!data?.line) return null;
  const { points, pieces, arrow, zoom, clearance } = data.line;
  const { x, y } = points[points.length - 1];
  const { length, strokes } = strokePaths(data.line);
  const half = 0.72 * length;
  return (
    <>
      <BaseEdge id={id} path={roundedPath(points, zoom, clearance)} style={{ strokeOpacity: 0 }} />
      {strokes.map(({ path, width }, i) => (
        <path key={i} className="traffic-line" d={path} strokeWidth={width / zoom}
          strokeLinecap={pieces[i].gaps ? "butt" : "round"} fill="none" pointerEvents="none" />
      ))}
      {arrow && <polygon points={`${x},${y} ${x - length},${y - half} ${x - length},${y + half}`}
        fill="var(--xy-edge-stroke)" />}
    </>
  );
}

// Keep the same React Flow edge for every line whose drawing hasn't changed.
export function createDisplayEdges() {
  const cache = new WeakMap<FlowEdge, DisplayEdge>();
  return (edges: FlowEdge[], lines: Map<string, LineGeometry>) => edges.map(edge => {
    const cached = cache.get(edge);
    const a = cached?.data.line, b = lines.get(edge.id);
    if (cached && a && b && a.arrow === b.arrow && a.zoom === b.zoom && a.clearance === b.clearance &&
      a.pieces.length === b.pieces.length && a.pieces.every((piece, i) => {
        const other = b.pieces[i];
        return piece.width === other.width && piece.gaps?.length === other.gaps?.length &&
          (!piece.gaps || piece.gaps.every((g, k) => {
            const gap = other.gaps![k];
            return g.segment === gap.segment && g.from === gap.from && g.to === gap.to;
          })) && piece.points.length === other.points.length &&
          piece.points.every((p, j) => p.x === other.points[j].x && p.y === other.points[j].y);
      }) &&
      (a.points === b.points || (a.points.length === b.points.length &&
        a.points.every((p, i) => p.x === b.points[i].x && p.y === b.points[i].y)))) return cached;
    const displayed = { ...edge, data: { ...edge.data, line: b } };
    cache.set(edge, displayed);
    return displayed;
  });
}

const edgeTypes = { default: CardEdge };

function GaugeHint() {
  // Controls end at 95px. Leave an 8px gap, 28rem for the text and 1.5rem on the right.
  return (
    <p className="pointer-events-none absolute right-6 bottom-[21px] z-5 hidden w-max bg-canvas whitespace-nowrap text-xs text-muted @min-[calc(103px+29.5rem)]:block">
      Each card shows how full a part is and the requests per second it receives at peak.
    </p>
  );
}

type Props = ReactFlowProps<FlowNode, FlowEdge> & { nodes: FlowNode[]; edges: FlowEdge[] };

export function createDisplayNodes(results: ReturnType<typeof useTraffic>["cards"]) {
  const labels = new WeakMap<FlowNode["data"], string>();
  const displayed = new WeakMap<FlowNode, FlowNode>();
  return (nodes: FlowNode[], zoom: number) => {
    const { width: w, height: h } = cardSize(zoom);
    const width = w / zoom, height = h / zoom;
    const measured = { width: Math.round(width), height: Math.round(height) };
    return nodes.map(node => {
      const cached = displayed.get(node);
      if (cached?.width === width && cached.height === height) return cached;
      let ariaLabel = labels.get(node.data);
      if (ariaLabel === undefined) {
        ariaLabel = cardDescription(node.data, results.get(node.id));
        labels.set(node.data, ariaLabel);
      }
      const card = { ...node, width, height, measured, ariaLabel };
      displayed.set(node, card);
      return card;
    });
  };
}

export function CardFlow({ nodes, fitView, ...props }: Props) {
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

  const { cards: results, result } = useTraffic();
  const peaks = useMemo(() => {
    const rates = new Map<string, number>();
    for (const line of result?.lines ?? []) if (line.id !== undefined) rates.set(line.id, line.peak.total);
    return rates;
  }, [result]);

  // Match the hit area and keyboard focus ring to the inverse-scaled card.
  const display = useMemo(() => createDisplayNodes(results), [results]);
  const displayed = useMemo(() => display(nodes, zoom), [display, nodes, zoom]);

  const route = useMemo(() => createRouting(), []);
  const fit = () => {
    const fitted = fitCards(points, width, height, minZoom, props.edges.length ? floor =>
      Array.from(route(settled, props.edges, floor).lines.values()).flatMap(line => line.points) : undefined);
    if (fitted) void setViewport(fitted);
  };
  const drawing = useMemo(() => route(nodes, props.edges, zoom, peaks), [route, nodes, props.edges, zoom, peaks]);
  // Every move during this gesture compares against the last committed layout.
  useLayoutEffect(() => {
    if (nodes === settled) drawing.commit();
  }, [nodes, settled, drawing]);

  const displayEdges = useMemo(() => createDisplayEdges(), []);
  const edges = useMemo(() => displayEdges(props.edges, drawing.lines), [displayEdges, props.edges, drawing]);

  return (
    <ReactFlow<FlowNode, FlowEdge>
      {...props}
      nodes={displayed}
      edges={edges}
      className="@container"
      onKeyDownCapture={event => {
        const node = event.target as HTMLElement;
        if (node.matches(".react-flow__nodesselection-rect") && event.key.startsWith("Arrow")) {
          setMovingByKey(nodes.find(n => n.selected)?.id ?? null);
        }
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
      {Array.from(results.values()).some(n => n.configured) && <GaugeHint />}
    </ReactFlow>
  );
}
