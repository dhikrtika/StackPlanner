"use client";

import "@xyflow/react/dist/style.css";
import { Background, BackgroundVariant, Controls, ReactFlow, ReactFlowProvider } from "@xyflow/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Project } from "@/shared/types";
import { nodeTypes } from "./CardNode";
import { projectToFlow } from "./flowMapping";
import { queueImport } from "./store";

export function SharedView({ project }: { project: Project }) {
  const router = useRouter();
  const [{ nodes, edges }] = useState(() => projectToFlow(project));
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
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-4">
        <div className="flex items-center gap-3">
          <Link href="/" className="font-semibold tracking-tight text-zinc-900">
            StackPlanner
          </Link>
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600">Read-only</span>
        </div>
        <button
          type="button"
          onClick={duplicate}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700"
        >
          Duplicate &amp; edit
        </button>
      </header>
      {failed && (
        <p role="alert" className="border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          This browser blocked local storage, so we couldn&apos;t copy the canvas.
        </p>
      )}
      <main className="min-h-0 flex-1" data-testid="canvas">
        <ReactFlowProvider>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            deleteKeyCode={null}
            fitView
            style={{ backgroundColor: "#FAFAF8" }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} color="#D4D4D0" />
            <Controls showInteractive={false} />
          </ReactFlow>
        </ReactFlowProvider>
      </main>
    </div>
  );
}
