"use client";

import { useCost } from "../cost";
import { useCanvas } from "../storeContext";
import { NodeDetails } from "./NodeDetails";
import { ProjectSummary } from "./ProjectSummary";

export function Inspector() {
  const nodes = useCanvas((s) => s.nodes);
  const workload = useCanvas((s) => s.workload);
  const cost = useCost();
  const selected = nodes.filter((n) => n.selected);
  const node = selected.length === 1 ? selected[0] : null;

  return (
    <aside
      aria-label="Inspector"
      data-testid="inspector"
      className="w-80 shrink-0 overflow-y-auto border-l border-zinc-200 bg-white px-4 py-[14px]"
    >
      {node ? (
        <NodeDetails node={node} result={cost.nodes.find((r) => r.nodeId === node.id) ?? null} />
      ) : (
        <ProjectSummary nodes={nodes} cost={cost} workload={workload} />
      )}
    </aside>
  );
}

