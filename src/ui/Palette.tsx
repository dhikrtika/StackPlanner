"use client";

import type { DragEvent } from "react";
import { DRAG_MIME, NODE_KINDS, NODE_KIND_META } from "@/shared/constants";
import type { NodeKind } from "@/shared/types";
import { KIND_ICONS } from "./icons";
import { useCanvas } from "./storeContext";

export function Palette() {
  const addNode = useCanvas((s) => s.addNode);

  const onDragStart = (event: DragEvent, kind: NodeKind) => {
    event.dataTransfer.setData(DRAG_MIME, kind);
    event.dataTransfer.effectAllowed = "move";
  };

  return (
    <aside className="flex w-52 shrink-0 flex-col gap-2 border-r border-zinc-200 bg-white p-3">
      <h2 className="text-[11px] font-medium uppercase tracking-[0.06em] text-zinc-500">Building blocks</h2>
      <p className="text-xs text-zinc-500">Click to add, or drag onto the canvas.</p>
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
                onClick={() => addNode(kind)}
                aria-label={`Add ${meta.label}`}
                className="flex w-full cursor-grab items-center gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-left hover:border-zinc-400 active:cursor-grabbing"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-zinc-200" aria-hidden>
                  <Glyph size={14} style={{ color: meta.color }} />
                </span>
                <span className="flex flex-col">
                  <span className="text-sm font-medium text-zinc-900">{meta.label}</span>
                  <span className="text-xs text-zinc-500">{meta.hint}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
