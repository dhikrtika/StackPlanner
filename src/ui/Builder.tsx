"use client";

import { ReactFlowProvider } from "@xyflow/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ShareProject } from "@/shared/types";
import { TrafficContext, useCanvasTraffic } from "./traffic";
import { Canvas } from "./Canvas";
import { NoticeBanner } from "./NoticeBanner";
import { Palette } from "./Palette";
import { Inspector } from "./panels/Inspector";
import { SimulationBar } from "./panels/SimulationBar";
import { ShareButton } from "./ShareButton";
import { createCanvasStore } from "./store";
import { CanvasStoreContext } from "./storeContext";

export function Builder({ onShare }: { onShare: ShareProject }) {
  const [store] = useState(() => createCanvasStore());

  // Read the saved canvas only after mount so server and client render the same first frame.
  useEffect(() => {
    const { hydrate, flushDrag } = store.getState();
    hydrate();
    const controller = new AbortController();
    const { signal } = controller;
    window.addEventListener("blur", flushDrag, { signal });
    for (const event of ["pagehide", "pointercancel", "touchcancel"]) window.addEventListener(event, flushDrag, { signal });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushDrag();
    }, { signal });
    window.addEventListener("keydown", e => { if (e.key === "Escape") flushDrag(); }, { signal, capture: true });
    return () => { controller.abort(); flushDrag(); };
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
  const traffic = useCanvasTraffic();

  return (
    <TrafficContext.Provider value={traffic}>
      <div className="flex h-dvh flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-line bg-surface px-4">
          <Link href="/" className="text-brand text-ink">
            StackPlanner
          </Link>
          <ShareButton onShare={onShare} />
        </header>
        <NoticeBanner />
        <div className="flex min-h-0 flex-1">
          <Palette />
          <main className="relative min-h-0 min-w-0 flex-1">
            <Canvas />
          </main>
          <Inspector />
        </div>
        <SimulationBar />
      </div>
    </TrafficContext.Provider>
  );
}
