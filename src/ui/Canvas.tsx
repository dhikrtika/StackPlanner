"use client";

import "@xyflow/react/dist/style.css";
import { useReactFlow } from "@xyflow/react";
import { useMemo, type DragEvent } from "react";
import { DRAG_MIME, NODE_KINDS } from "@/shared/constants";
import type { NodeKind } from "@/shared/types";
import { styleEdges } from "./edgeStyle";
import { CardFlow } from "./CardFlow";
import { useCanvas } from "./storeContext";
import { useAddNode } from "./useAddNode";

const DELETE_KEYS = ["Backspace", "Delete"];

function isNodeKind(value: string): value is NodeKind {
  return (NODE_KINDS as readonly string[]).includes(value);
}

export function Canvas({ bannerBottom }: { bannerBottom: number }) {
  const nodes = useCanvas((s) => s.nodes);
  const edges = useCanvas((s) => s.edges);
  const isHydrated = useCanvas((s) => s.isHydrated);
  const onNodesChange = useCanvas((s) => s.onNodesChange);
  const onEdgesChange = useCanvas((s) => s.onEdgesChange);
  const onConnect = useCanvas((s) => s.onConnect);
  const addNode = useAddNode(bannerBottom);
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
      <CardFlow
        bannerBottom={bannerBottom}
        nodes={nodes}
        edges={styledEdges}
        nodeDragThreshold={0}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDragOver={onDragOver}
        onDrop={onDrop}
        deleteKeyCode={DELETE_KEYS}
      />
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
