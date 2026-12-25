"use client";

import "@xyflow/react/dist/style.css";
import { Controls, ReactFlow, ReactFlowProvider } from "@xyflow/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Project } from "@/shared/types";
import { CostContext, useProjectCost } from "./cost";
import { styleEdges } from "./edgeStyle";
import { nodeTypes } from "./nodes/ShapeNode";
import { projectToFlow } from "./flowMapping";
import { queueImport } from "./store";

export function SharedView({ project }: { project: Project }) {
  const router = useRouter();
  const [{ nodes, edges, workload }] = useState(() => projectToFlow(project));
  const [styledEdges] = useState(() => styleEdges(edges));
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
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-4">
        <div className="flex items-center gap-3">
          <Link href="/" className="font-semibold tracking-tight text-zinc-900">
            StackPlanner
          </Link>
          <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-xs text-zinc-600">Read-only</span>
        </div>
        <button
          type="button"
          onClick={duplicate}
          className="h-8 rounded-lg bg-zinc-900 px-3 text-[13px] font-medium text-white hover:bg-zinc-700"
        >
          Duplicate &amp; edit
        </button>
      </header>
      {failed && (
        <p role="alert" className="border-b border-zinc-200 bg-white px-4 py-2 text-[13px] text-red-600">
          This browser blocked local storage, so we couldn&apos;t copy the canvas.
        </p>
      )}
      <main className="min-h-0 flex-1" data-testid="canvas">
        <CostContext.Provider value={cost}>
        <ReactFlowProvider>
          <ReactFlow
            nodes={nodes}
            edges={styledEdges}
            nodeTypes={nodeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            deleteKeyCode={null}
            fitView
            forceColorMode="light"
            style={{ backgroundColor: "#FAFAF8" }}
          >
            <Controls showInteractive={false} />
          </ReactFlow>
        </ReactFlowProvider>
        </CostContext.Provider>
      </main>
    </div>
  );
}
