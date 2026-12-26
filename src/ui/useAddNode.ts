"use client";

import { useReactFlow, useViewportStore, type XYPosition } from "@xyflow/react";
import type { NodeKind } from "@/shared/types";
import { cardSize, CONTROLS_HEIGHT, minimumZoom } from "./cardZoom";
import { useCanvasStore } from "./storeContext";

export function useAddNode(bannerBottom: number) {
  const store = useCanvasStore();
  const { getViewport, setViewport } = useReactFlow();
  const width = useViewportStore(s => s.width);
  const height = useViewportStore(s => s.height);

  return (kind: NodeKind, drop?: XYPosition) => {
    store.getState().addNode(kind, drop);
    const { nodes } = store.getState();
    const node = nodes.at(-1);
    if (!node) return;

    const view = getViewport();
    const zoom = Math.max(view.zoom, minimumZoom(nodes.map(n => n.position)));
    // Keep the new top left fixed when the zoom floor rises. Only clicks can pan.
    let dx = node.position.x * (view.zoom - zoom);
    let dy = node.position.y * (view.zoom - zoom);
    if (!drop) {
      const size = cardSize(zoom);
      const handleRadius = 3.5;
      const left = view.x + node.position.x * view.zoom;
      const top = view.y + node.position.y * view.zoom;
      dx += Math.max(handleRadius, Math.min(left, width - size.width - handleRadius)) - left;
      dy += Math.max(bannerBottom, Math.min(top, height - CONTROLS_HEIGHT - size.height)) - top;
    }
    if (zoom !== view.zoom || dx || dy) void setViewport({ x: view.x + dx, y: view.y + dy, zoom });
  };
}
