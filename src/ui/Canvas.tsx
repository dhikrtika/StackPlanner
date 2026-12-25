"use client";

import "@xyflow/react/dist/style.css";
import { NodeChangeset, useReactFlow, type XYPosition } from "@xyflow/react";
import { useMemo, useRef, type DragEvent } from "react";
import { DRAG_MIME, NODE_KINDS } from "@/shared/constants";
import type { NodeKind } from "@/shared/types";
import { styleEdges } from "./edgeStyle";
import { CardFlow } from "./CardFlow";
import { BottleneckBanner } from "./panels/BottleneckBanner";
import { useCanvas } from "./storeContext";

const DELETE_KEYS = ["Backspace", "Delete"];

function isNodeKind(value: string): value is NodeKind {
  return (NODE_KINDS as readonly string[]).includes(value);
}

export function Canvas() {
  const nodes = useCanvas((s) => s.nodes);
  const edges = useCanvas((s) => s.edges);
  const isHydrated = useCanvas((s) => s.isHydrated);
  const onNodesChange = useCanvas((s) => s.onNodesChange);
  const onEdgesChange = useCanvas((s) => s.onEdgesChange);
  const onConnect = useCanvas((s) => s.onConnect);
  const addNode = useCanvas((s) => s.addNode);
  const { screenToFlowPosition } = useReactFlow();
  const press = useRef<XYPosition | null>(null);
  const styledEdges = useMemo(() => styleEdges(edges), [edges]);

  const onDragOver = (event: DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    const kind = event.dataTransfer.getData(DRAG_MIME);
    if (!isNodeKind(kind)) return;
    addNode(kind, screenToFlowPosition({ x: event.clientX, y: event.clientY }));
  };

  return (
    <div className="relative h-full w-full" data-testid="canvas">
      <CardFlow
        nodes={nodes}
        edges={styledEdges}
        nodeDragThreshold={2}
        onTouchStartCapture={event => {
          const touch = event.touches[0];
          press.current = screenToFlowPosition({ x: touch.clientX, y: touch.clientY });
        }}
        onMouseDownCapture={event => {
          press.current = screenToFlowPosition({ x: event.clientX, y: event.clientY });
        }}
        onNodeDragStart={event => {
          if (!press.current) return;
          // React Flow starts measuring movement at the threshold crossing.
          const pointer = "touches" in event ? event.touches[0] : event;
          const start = screenToFlowPosition({ x: pointer.clientX, y: pointer.clientY });
          press.current = { x: start.x - press.current.x, y: start.y - press.current.y };
        }}
        onNodeDragStop={(_, __, dragged) => {
          const offset = press.current;
          press.current = null;
          if (!offset) return;
          onNodesChange(new NodeChangeset(dragged.map(({ id, position }) => ({
            type: "position", id,
            position: { x: position.x + offset.x, y: position.y + offset.y },
          }))));
        }}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDragOver={onDragOver}
        onDrop={onDrop}
        deleteKeyCode={DELETE_KEYS}
      />
      <BottleneckBanner />
      {isHydrated && nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="max-w-sm rounded border border-dashed border-control bg-surface p-6 text-center">
            <p className="text-card text-ink">Your canvas is empty</p>
            <p className="mt-1 text-body text-muted">
              Add a building block from the left, then drag from one card&apos;s right dot to another
              card&apos;s left dot to connect them.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
