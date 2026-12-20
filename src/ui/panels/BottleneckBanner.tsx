"use client";

import { formatCount, roundAbout } from "@/core/format";
import { useCost } from "../cost";
import { FlameIcon } from "../icons";

/** "Supabase Free runs out of database space first, at about 3,700 DAU." Shown only while something is at 70%+. */
export function BottleneckBanner() {
  const { alert, bottleneck } = useCost();
  if (!alert || !bottleneck?.service || !bottleneck.limitingMeter || bottleneck.breakingDau === null) return null;
  const s = bottleneck.service;
  const plan = bottleneck.plan === "free" ? (s.freePlan ?? "Free") : s.paidPlan.name;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-4">
      <p
        role="status"
        data-testid="bottleneck-banner"
        className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[13px] text-zinc-900 shadow-[0_1px_2px_rgba(24,24,27,.05)]"
      >
        <FlameIcon size={13} className="shrink-0 text-red-600" />
        <span>
          {s.name} {plan} runs out of {bottleneck.limitingMeter.runsOutOf} first, at about{" "}
          <span className="font-mono text-xs font-medium text-red-600">
            {formatCount(roundAbout(bottleneck.breakingDau))} DAU
          </span>
        </span>
      </p>
    </div>
  );
}
