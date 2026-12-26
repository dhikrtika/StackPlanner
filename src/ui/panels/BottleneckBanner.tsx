"use client";

import { useCallback } from "react";
import { formatCount, roundAbout } from "@/core/format";
import { kindName } from "../nodes/KindIcon";
import { useCanvas } from "../storeContext";
import { breakingPoint, planLine, useCost } from "../cost";
import { FlameIcon } from "../icons";

export function BottleneckBanner({ onResize }: { onResize: (bottom: number) => void }) {
  const measure = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const observer = new ResizeObserver(() => onResize(element.offsetTop + element.offsetHeight));
    observer.observe(element);
    return () => {
      observer.disconnect();
      onResize(0);
    };
  }, [onResize]);
  const { alert, bottleneck } = useCost();
  const data = useCanvas(s => s.nodes.find(n => n.id === bottleneck?.nodeId)?.data);
  if (!data || !alert || !bottleneck?.service || !bottleneck.limitingMeter || bottleneck.breakingDau === null) return null;
  const count = roundAbout(bottleneck.breakingDau);
  const chars = Array.from(data.label.trim() || kindName(data.componentKind));
  const name = chars.length > 30 ? chars.slice(0, 30).join("") + "…" : chars.join("");
  return (
    <div ref={measure} className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-4">
      <p
        role="status"
        data-testid="bottleneck-banner"
        className="flex min-w-0 items-center gap-2 rounded border border-line bg-surface px-3 py-1.5 text-body text-ink"
      >
        <FlameIcon size={13} className="shrink-0 text-ink" />
        <span className="wrap-anywhere">
          <bdi>{name}</bdi> ({planLine(bottleneck, false, " ")}) runs out of {bottleneck.limitingMeter.runsOutOf} first,{" "}
          {count > 1 && "at about "}
          <span className="tabular-nums text-xs font-medium text-ink">{count > 1 ? `${formatCount(count)} DAU` : breakingPoint(bottleneck.breakingDau)}.</span>
        </span>
      </p>
    </div>
  );
}
