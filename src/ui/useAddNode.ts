"use client";

import { useReactFlow, useViewportStore, type XYPosition } from "@xyflow/react";
import type { NodeKind } from "@/shared/types";
import { cardSize, CONTROLS_HEIGHT } from "./cardZoom";
import { useCanvasStore } from "./storeContext";

export function useAddNode() {
  const store = useCanvasStore();
  const { getViewport, setViewport } = useReactFlow();
  const width = useViewportStore(s => s.width);
  const height = useViewportStore(s => s.height);

  return (kind: NodeKind, drop?: XYPosition) => {
    store.getState().addNode(kind, drop);
    if (drop) return;
    const node = store.getState().nodes.at(-1);
    if (!node) return;

    const view = getViewport();
    const size = cardSize(view.zoom);
    const handleRadius = 3.5;
    const left = view.x + node.position.x * view.zoom;
    const top = view.y + node.position.y * view.zoom;
    const dx = Math.max(handleRadius, Math.min(left, width - size.width - handleRadius)) - left;
    const dy = Math.max(0, Math.min(top, height - CONTROLS_HEIGHT - size.height)) - top;
    if (dx || dy) void setViewport({ ...view, x: view.x + dx, y: view.y + dy });
  };
}
