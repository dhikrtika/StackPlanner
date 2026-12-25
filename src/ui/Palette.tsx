"use client";

import { useReactFlow, useViewportStore } from "@xyflow/react";
import type { DragEvent } from "react";
import { DRAG_MIME, NODE_KINDS, NODE_KIND_META } from "@/shared/constants";
import type { NodeKind } from "@/shared/types";
import { KIND_ICONS } from "./icons";
import { BREAKPOINT, NORMAL, SMALL } from "./cardZoom";
import { useCanvasStore } from "./storeContext";

export function Palette({ bannerBottom }: { bannerBottom: number }) {
  const store = useCanvasStore();
  const { getViewport, setViewport } = useReactFlow();
  const width = useViewportStore(s => s.width);
  const height = useViewportStore(s => s.height);

  const addVisibleNode = (kind: NodeKind) => {
    store.getState().addNode(kind);
    const node = store.getState().nodes.at(-1);
    if (!node) return;
    const { x, y, zoom } = getViewport();
    const size = zoom < BREAKPOINT ? SMALL : NORMAL;
    const left = x + node.position.x * zoom;
    const top = y + node.position.y * zoom;
    const handleRadius = 3.5;
    const dx = Math.max(handleRadius, Math.min(left, width - size.width - handleRadius)) - left;
    const dy = Math.max(bannerBottom, Math.min(top, height - size.height)) - top;
    if (dx || dy) void setViewport({ x: x + dx, y: y + dy, zoom });
  };

  const onDragStart = (event: DragEvent, kind: NodeKind) => {
    event.dataTransfer.setData(DRAG_MIME, kind);
    event.dataTransfer.effectAllowed = "move";
  };

  return (
    <aside className="flex w-52 shrink-0 flex-col gap-2 border-r border-line bg-surface p-3">
      <h2 className="text-xs font-medium text-muted">Building blocks</h2>
      <p className="text-xs text-muted">Click to add, or drag onto the canvas.</p>
      <ul className="flex flex-col gap-2">
        {NODE_KINDS.map((kind) => {
          const meta = NODE_KIND_META[kind];
          const Glyph = KIND_ICONS[kind];
          return (
            <li key={kind}>
              <button
                type="button"
                draggable
                onDragStart={(e) => onDragStart(e, kind)}
                onClick={() => addVisibleNode(kind)}
                aria-label={`Add ${meta.label}`}
                className="flex h-11 w-full cursor-grab items-center gap-2 rounded border border-control bg-surface px-4 text-left hover:border-ink active:cursor-grabbing"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center" aria-hidden>
                  <Glyph size={14} className="text-ink" />
                </span>
                <span className="flex flex-col">
                  <span className="text-strong text-ink">{meta.label}</span>
                  <span className="text-xs text-muted">{meta.hint}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
