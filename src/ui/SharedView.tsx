"use client";

import "@xyflow/react/dist/style.css";
import { ReactFlowProvider } from "@xyflow/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Project } from "@/shared/types";
import { CostContext, useProjectCost } from "./cost";
import { styleEdges } from "./edgeStyle";
import { CardFlow } from "./CardFlow";
import { cardTraffic, TrafficContext } from "./traffic";
import { projectToFlow } from "./flowMapping";
import { queueImport } from "./store";

export function SharedView({ project }: { project: Project }) {
  const router = useRouter();
  const [{ nodes, edges, workload }] = useState(() => projectToFlow(project));
  const [styledEdges] = useState(() => styleEdges(edges));
  const [traffic] = useState(() => cardTraffic(project));
  const cost = useProjectCost(nodes, workload);
  const [failed, setFailed] = useState(false);

  const duplicate = () => {
    if (queueImport(project)) {
      router.push("/app");
    } else {
      setFailed(true);
    }
  };

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-line bg-surface px-4">
        <div className="flex items-center gap-3">
          <Link href="/" className="text-brand text-ink">
            StackPlanner
          </Link>
          <span className="text-xs text-muted">Read-only</span>
        </div>
        <button
          type="button"
          onClick={duplicate}
          className="button-primary"
        >
          Duplicate &amp; edit
        </button>
      </header>
      {failed && (
        <p role="alert" className="border-b border-line bg-surface px-4 py-2 text-body text-ink">
          This browser blocked local storage, so we couldn&apos;t copy the canvas.
        </p>
      )}
      <main className="min-h-0 flex-1" data-testid="canvas">
        <CostContext.Provider value={cost}>
          <TrafficContext.Provider value={traffic}>
            <ReactFlowProvider initialNodes={nodes}>
              <CardFlow
                nodes={nodes}
                edges={styledEdges}
                ariaLabelConfig={{ "node.a11yDescription.default": "" }}
                nodesFocusable
                edgesFocusable={false}
                nodesDraggable={false}
                nodesConnectable={false}
                elementsSelectable={false}
                deleteKeyCode={null}
                fitView
              />
            </ReactFlowProvider>
          </TrafficContext.Provider>
        </CostContext.Provider>
      </main>
    </div>
  );
}
