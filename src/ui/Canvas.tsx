"use client";

import "@xyflow/react/dist/style.css";
import { useReactFlow } from "@xyflow/react";
import { useRef, type DragEvent } from "react";
import { DRAG_MIME, NODE_KINDS } from "@/shared/constants";
import type { NodeKind } from "@/shared/types";
import { CardFlow } from "./CardFlow";
import { useCanvas } from "./storeContext";
import { useAddNode } from "./useAddNode";

const DELETE_KEYS = ["Backspace", "Delete"];

function isNodeKind(value: string): value is NodeKind {
  return (NODE_KINDS as readonly string[]).includes(value);
}

export function Canvas() {
  const nodes = useCanvas((s) => s.nodes);
  const edges = useCanvas((s) => s.edges);
  const isHydrated = useCanvas((s) => s.isHydrated);
  const onNodesChange = useCanvas((s) => s.onNodesChange);
  const grabbed = useRef<string | undefined>(undefined);
  const onEdgesChange = useCanvas((s) => s.onEdgesChange);
  const onConnect = useCanvas((s) => s.onConnect);
  const addNode = useAddNode();
  const { screenToFlowPosition, getZoom } = useReactFlow();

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

  if (!isHydrated) return null;
  return (
    <div className="relative h-full w-full" data-testid="canvas">
      <CardFlow
        fitView
        nodes={nodes}
        edges={edges}
        nodeDragThreshold={0}
        onNodeDragStart={(_, node) => { grabbed.current = node.id; }}
        onNodeDragStop={() => { grabbed.current = undefined; }}
        onNodesChange={changes => {
          // Deleting a held card can skip onNodeDragStop.
          if (grabbed.current !== undefined && changes.getByType("remove").some(n => n.id === grabbed.current)) {
            grabbed.current = undefined;
          }
          // React Flow drops the first movement with a nonzero threshold.
          // Keep its press origin and ignore jitter until a real drag starts.
          const move = changes.getByType("position")[0];
          if (grabbed.current !== undefined && move?.position) {
            const node = nodes.find(n => n.id === move.id);
            if (node && !node.dragging && Math.hypot(move.position.x - node.position.x,
              move.position.y - node.position.y) * getZoom() < 4) return;
          }
          onNodesChange(changes, grabbed.current);
        }}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDragOver={onDragOver}
        onDrop={onDrop}
        deleteKeyCode={DELETE_KEYS}
      />
      {nodes.length === 0 && (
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
