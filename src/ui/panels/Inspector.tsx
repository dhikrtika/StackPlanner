"use client";

import { memo } from "react";
import type { FlowNode } from "../flowMapping";
import { useCanvas } from "../storeContext";
import { NodeDetails } from "./NodeDetails";
import { ProjectSummary } from "./ProjectSummary";

export function Inspector() {
  return <Details nodes={useCanvas(s => s.nodes)} />;
}

const Details = memo(function Details({ nodes }: { nodes: FlowNode[] }) {
  const selected = nodes.filter((n) => n.selected);
  const node = selected.length === 1 ? selected[0] : null;

  return (
    <aside
      aria-label="Inspector"
      data-testid="inspector"
      className="w-80 shrink-0 overflow-y-auto border-l border-line bg-surface px-4 py-[14px] max-[1360px]:py-2"
    >
      {node ? (
        <NodeDetails node={node} />
      ) : (
        <ProjectSummary nodes={nodes} />
      )}
    </aside>
  );
}, ({ nodes: a }, { nodes: b }) => a.length === b.length &&
  a.every((n, i) => n.id === b[i].id && n.data === b[i].data && n.selected === b[i].selected));

