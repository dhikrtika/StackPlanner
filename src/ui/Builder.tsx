"use client";

import { ReactFlowProvider } from "@xyflow/react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { ShareProject } from "@/shared/types";
import { Canvas } from "./Canvas";
import { CostContext, useCanvasCost } from "./cost";
import { NoticeBanner } from "./NoticeBanner";
import { NodeActionsContext } from "./nodes/parts";
import { Palette } from "./Palette";
import { Inspector } from "./panels/Inspector";
import { SERVICE_SELECT_ID } from "./panels/NodeDetails";
import { SimulationBar } from "./panels/SimulationBar";
import { ShareButton } from "./ShareButton";
import { createCanvasStore } from "./store";
import { CanvasStoreContext, useCanvasStore } from "./storeContext";

export function Builder({ onShare }: { onShare: ShareProject }) {
  const [store] = useState(() => createCanvasStore());

  // Read the saved canvas only after mount so server and client render the same first frame.
  useEffect(() => {
    store.getState().hydrate();
  }, [store]);

  return (
    <CanvasStoreContext.Provider value={store}>
      <ReactFlowProvider>
        <Workspace onShare={onShare} />
      </ReactFlowProvider>
    </CanvasStoreContext.Provider>
  );
}

function Workspace({ onShare }: { onShare: ShareProject }) {
  const store = useCanvasStore();
  const cost = useCanvasCost();
  const actions = useMemo(
    () => ({
      pickService: (nodeId: string) => {
        // Select the node; the inspector then shows the service picker, which we focus once it has rendered.
        store.getState().selectNode(nodeId);
        requestAnimationFrame(() => document.getElementById(SERVICE_SELECT_ID)?.focus());
      },
    }),
    [store],
  );

  return (
    <CostContext.Provider value={cost}>
      <NodeActionsContext.Provider value={actions}>
        <div className="flex h-dvh flex-col">
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-4">
            <Link href="/" className="text-[15px] font-semibold tracking-tight text-zinc-900">
              StackPlanner
            </Link>
            <ShareButton onShare={onShare} />
          </header>
          <NoticeBanner />
          <div className="flex min-h-0 flex-1">
            <Palette />
            <main className="min-h-0 min-w-0 flex-1">
              <Canvas />
            </main>
            <Inspector />
          </div>
          <SimulationBar />
        </div>
      </NodeActionsContext.Provider>
    </CostContext.Provider>
  );
}
