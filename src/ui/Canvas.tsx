"use client";

import "@xyflow/react/dist/style.css";
import { Controls, ReactFlow, useReactFlow } from "@xyflow/react";
import { useMemo, type DragEvent } from "react";
import { DRAG_MIME, NODE_KINDS } from "@/shared/constants";
import type { NodeKind } from "@/shared/types";
import { styleEdges } from "./edgeStyle";
import { nodeTypes } from "./nodes/ShapeNode";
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
      <ReactFlow
        nodes={nodes}
        edges={styledEdges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDragOver={onDragOver}
        onDrop={onDrop}
        deleteKeyCode={DELETE_KEYS}
        forceColorMode="light"
        style={{ backgroundColor: "var(--color-canvas)" }}
      >
        <Controls showInteractive={false} />
      </ReactFlow>
      <BottleneckBanner />
      {isHydrated && nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="max-w-sm rounded border border-dashed border-control bg-surface p-6 text-center">
            <p className="font-medium text-ink">Your canvas is empty</p>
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
