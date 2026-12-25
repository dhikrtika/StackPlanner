"use client";

import { formatQuantity, monthlyDrivers, type NodeResult, type ProjectResult } from "@/core/costEngine";
import { formatCount, formatDauShort, formatUSD, roundAbout } from "@/core/format";
import type { Workload } from "@/shared/types";
import { Cost, planLine } from "../cost";
import type { FlowNode } from "../flowMapping";
import { CheckIcon, FlameIcon, InfoIcon } from "../icons";
import { StatusPercent } from "../nodes/parts";
import { useCanvas } from "../storeContext";
import { GlyphBox, Row, SectionLabel } from "./pieces";

const sum = (results: NodeResult[]) => results.reduce((total, r) => total + r.cost, 0);

export function ProjectSummary({ nodes, cost, workload }: { nodes: FlowNode[]; cost: ProjectResult; workload: Workload }) {
  const dau = workload.dau;
  const selectNode = useCanvas((s) => s.selectNode);
  const configured = cost.nodes.filter((n) => n.service);
  const ai = configured.filter((n) => n.cost > 0 && n.service?.kind === "llm");
  const infra = configured.filter((n) => n.cost > 0 && n.service?.kind !== "llm");
  const free = configured.filter((n) => n.cost === 0);
  const drivers = monthlyDrivers(workload);
  const b = cost.bottleneck;

  return (
    <div className="flex flex-col gap-3">
      <header className="flex items-start justify-between">
        <div>
          <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-zinc-500">Project summary</p>
          <h2 className="text-[15px] font-semibold text-zinc-900">Your stack</h2>
        </div>
        <span data-testid="summary-count" className="font-mono text-[11px] text-zinc-400">
          {configured.length === cost.nodes.length
            ? `${configured.length} ${configured.length === 1 ? "service" : "services"}`
            : `${configured.length} of ${cost.nodes.length} configured`}
        </span>
      </header>

      <section className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2.5">
        <div>
          <p className="text-xs text-zinc-500">Total per month</p>
          <p className="font-mono text-[11px] text-zinc-500">at {formatCount(dau)} DAU</p>
        </div>
        <p className="font-mono text-2xl font-bold text-zinc-900" data-testid="summary-total">
          <Cost amount={cost.total} />
        </p>
      </section>

      {nodes.length === 0 ? (
        <p className="text-[13px] text-zinc-500">Add building blocks to the canvas to see what your stack costs.</p>
      ) : configured.length === 0 ? (
        <p className="text-[13px] text-zinc-500">Select a block and pick its service to see usage and cost.</p>
      ) : cost.alert && b?.service && b.limitingMeter && b.breakingDau !== null ? (
        <p className="flex gap-2 text-[13px] text-zinc-900">
          <FlameIcon size={14} className="mt-0.5 shrink-0 text-red-600" />
          <span>
            {b.service.name} {b.plan === "free" ? b.service.freePlan : b.service.paidPlan.name} runs out of {b.limitingMeter.runsOutOf}{" "}
            first, at about {formatCount(roundAbout(b.breakingDau))} DAU.
          </span>
        </p>
      ) : (
        <p className="flex items-center gap-2 text-[13px] text-zinc-900">
          <CheckIcon size={14} className="shrink-0 text-zinc-600" />
          {configured.some((n) => n.percent !== null)
            ? cost.firstToBreak?.breakingDau
              ? `Every service is inside its limits. First to break: ~${formatDauShort(cost.firstToBreak.breakingDau)} DAU.`
              : "Every service is inside its limits."
            : "No free-tier limits to watch."}
        </p>
      )}

      {nodes.length > 0 && (
        <section className="flex flex-col">
          <SectionLabel>Cost by service</SectionLabel>
          <ul className="mt-1.5 divide-y divide-zinc-200 border-t border-zinc-200">
            {cost.nodes.map((r) => {
              const node = nodes.find((n) => n.id === r.nodeId);
              if (!node) return null;
              return (
                <li key={r.nodeId}>
                  <button
                    type="button"
                    onClick={() => selectNode(r.nodeId)}
                    className="flex w-full items-center gap-2.5 py-1.5 text-left hover:bg-zinc-50"
                  >
                    <GlyphBox kind={node.data.kind} size={24} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-zinc-900">{node.data.label}</span>
                      <span className="block truncate text-[11px] text-zinc-500">{r.service ? planLine(r, true) : "No service yet"}</span>
                    </span>
                    <span className="flex flex-col items-end">
                      <span className="font-mono text-xs font-medium text-zinc-900">{r.service ? <Cost amount={r.cost} /> : "—"}</span>
                      {r.percent !== null ? (
                        <StatusPercent status={r.status} percent={r.percent} />
                      ) : (
                        r.service && <span className="text-[10px] text-zinc-400">cost only</span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {configured.length > 0 && (
        <section className="flex flex-col gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5" aria-label="Where the total comes from">
          <h3 className="flex items-center gap-1.5 text-[13px] font-medium text-zinc-900">
            <InfoIcon size={13} className="text-zinc-500" /> Where the total comes from
          </h3>
          {ai.length > 0 && (
            <Row
              label={`AI: ${formatQuantity(drivers.aiCalls, "calls")} × ${formatQuantity(workload.tokensIn + workload.tokensOut, "tok")}`}
              value={<Cost amount={sum(ai)} />}
            />
          )}
          {infra.length > 0 && (
            <Row label={<span className="block truncate">{infra.map((r) => r.service?.name).join(" · ")}</span>} value={<Cost amount={sum(infra)} />} />
          )}
          {free.length > 0 && (
            <Row
              label={<span className="block truncate">{free.map((r) => r.service?.name).join(" · ")} (free)</span>}
              value={formatUSD(0)}
            />
          )}
          <div className="border-t border-zinc-200 pt-1.5">
            <Row label="Total" value={<Cost amount={cost.total} />} strong />
          </div>
        </section>
      )}

      {nodes.length > 0 && <p className="text-[11px] text-zinc-400">Select a node to see its own formula.</p>}
    </div>
  );
}
