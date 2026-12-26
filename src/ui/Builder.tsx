"use client";

import { ReactFlowProvider } from "@xyflow/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ShareProject } from "@/shared/types";
import { TrafficContext, useCanvasTraffic } from "./traffic";
import { Canvas } from "./Canvas";
import { CostContext, useCanvasCost } from "./cost";
import { NoticeBanner } from "./NoticeBanner";
import { Palette } from "./Palette";
import { BottleneckBanner } from "./panels/BottleneckBanner";
import { Inspector } from "./panels/Inspector";
import { SimulationBar } from "./panels/SimulationBar";
import { ShareButton } from "./ShareButton";
import { createCanvasStore } from "./store";
import { CanvasStoreContext } from "./storeContext";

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
  const traffic = useCanvasTraffic();
  const cost = useCanvasCost();
  const [bannerBottom, setBannerBottom] = useState(0);

  return (
    <CostContext.Provider value={cost}>
      <div className="flex h-dvh flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-line bg-surface px-4">
          <Link href="/" className="text-brand text-ink">
            StackPlanner
          </Link>
          <ShareButton onShare={onShare} />
        </header>
        <NoticeBanner />
        <div className="flex min-h-0 flex-1">
          <Palette bannerBottom={bannerBottom} />
          <main className="relative min-h-0 min-w-0 flex-1">
            <TrafficContext.Provider value={traffic}>
              <Canvas bannerBottom={bannerBottom} />
            </TrafficContext.Provider>
            <BottleneckBanner onResize={setBannerBottom} />
          </main>
          <Inspector />
        </div>
        <SimulationBar />
      </div>
    </CostContext.Provider>
  );
}
