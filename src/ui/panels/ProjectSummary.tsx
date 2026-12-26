"use client";

import { DAYS_PER_MONTH, formatQuantity } from "@/core/costEngine";
import { formatCount, formatUSD } from "@/core/format";
import { cardName } from "../nodes/ShapeNode";
import { capacityWords, useTraffic } from "../traffic";
import { breakingPoint, Cost, planLine } from "../cost";
import type { FlowNode } from "../flowMapping";
import { CheckIcon, FlameIcon, InfoIcon } from "../icons";
import { StatusPercent } from "../nodes/parts";
import { useCanvas } from "../storeContext";
import { GlyphBox, Row, SectionLabel } from "./pieces";

export function ProjectSummary({ nodes }: { nodes: FlowNode[] }) {
  const { cards, result } = useTraffic();
  const workload = useCanvas(s => s.workload);
  const selectNode = useCanvas(s => s.selectNode);
  const rows = nodes.map(node => {
    const card = cards.get(node.id)!;
    const label = cardName(node.data, card.configured);
    return { node, card, label, name: card.service?.name ?? label, cost: card.cost?.value ?? 0 };
  });
  const configured = rows.filter(r => r.card.configured);
  const ai = configured.filter(r => r.node.data.kind === "llm");
  const infra = configured.filter(r => r.cost && r.node.data.kind !== "llm");
  const unknown = (r: typeof rows[number]) => !r.card.flow && r.card.cost?.source === "plan";
  const missing = configured.filter(r => !r.cost && unknown(r));
  const free = configured.filter(r => !r.cost && !unknown(r));
  const sum = (group: typeof rows) => group.reduce((total, r) => total + r.cost, 0);
  const calls = ai.reduce((total, r) => total + (r.card.flow?.average.total ?? 0), 0) * 86_400 * DAYS_PER_MONTH;
  const first = rows.find(r => r.card.first);
  const limit = first?.card.flow?.breakLimit;
  const at = result?.firstToBreak?.breaksAt;
  const total = result?.totalCost ?? 0;

  return (
    <div className="flex flex-col gap-2">
      <header className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-muted">Project summary</p>
          <h2 className="text-panel text-ink">Your stack</h2>
        </div>
        <span data-testid="summary-count" className="tabular-nums text-xs text-muted">
          {configured.length === nodes.length
            ? `${configured.length} ${configured.length === 1 ? "service" : "services"}`
            : `${configured.length} of ${nodes.length} configured`}
        </span>
      </header>

      <section className="flex items-center justify-between border-y border-line py-2">
        <div>
          <p className="text-xs text-muted">Total per month</p>
          <p className="tabular-nums text-xs text-muted">at {formatCount(workload.dau)} daily users</p>
        </div>
        <p className="tabular-nums text-total text-ink" data-testid="summary-total">
          <Cost amount={total} />
        </p>
      </section>

      {nodes.length === 0 ? (
        <p className="text-body text-muted">Add building blocks to the canvas to see what your stack costs.</p>
      ) : result?.problems.some(p => p.kind === "cycle") ? (
        <p className="text-body text-muted">Some parts are in or behind a circle of lines.</p>
      ) : configured.length === 0 ? (
        <p className="text-body text-muted">Select a block and pick its service to see usage and cost.</p>
      ) : first && limit && at != null ? (
        <p className="flex gap-2 text-body text-ink">
          <FlameIcon size={14} className="mt-0.5 shrink-0" />
          <span className="wrap-anywhere">
            {limit.kind === "plan" ? `${planLine(first.card, false, " ")} runs out of ${limit.meter.runsOutOf}`
              : <><bdi>{first.label}</bdi> reaches its limit of {capacityWords(limit.capacity)}</>} first,{" "}
            <span className="tabular-nums">{breakingPoint(at)}.</span>
          </span>
        </p>
      ) : (
        <p className="flex items-center gap-2 text-body text-ink">
          <CheckIcon size={14} className="shrink-0 text-muted" />
          {configured.some(r => r.card.message === "No result") ? "Some parts have no result." : "No limits reached."}
        </p>
      )}

      {nodes.length > 0 && (
        <section className="flex flex-col">
          <SectionLabel>Cost by service</SectionLabel>
          <ul className="mt-1.5 divide-y divide-line border-t border-line">
            {rows.map(({ node, card, label }) => (
              <li key={node.id}>
                <button
                  type="button"
                  onClick={() => selectNode(node.id)}
                  className="flex h-9 w-full items-center gap-1 rounded px-2 text-left hover:bg-canvas"
                >
                  <GlyphBox kind={node.data.kind} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-strong text-ink"><bdi>{label}</bdi></span>
                    <span className="block truncate text-xs text-muted">{planLine(card, true)}</span>
                  </span>
                  <span className="flex flex-col items-end">
                    <span className="tabular-nums text-xs font-medium text-ink">{card.configured && card.cost ? <Cost amount={card.cost.value} /> : "—"}</span>
                    {card.configured && (card.message ? (
                      <span className="text-xs text-ink">{card.message}</span>
                    ) : card.flow?.percent != null ? (
                      !card.idle && <StatusPercent status={card.status} percent={card.flow.percent} />
                    ) : <span className="text-xs text-muted">cost only</span>)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {configured.length > 0 && (
        <section className="flex flex-col gap-1.5 border-t border-line pt-2" aria-label="Where the total comes from">
          <h3 className="flex items-center gap-1.5 text-strong text-ink">
            <InfoIcon size={13} className="text-muted" /> Where the total comes from
          </h3>
          {sum(ai) > 0 && (
            <Row
              label={`AI: ${formatQuantity(calls, "calls")} × ${formatQuantity(workload.tokensIn + workload.tokensOut, "tok")}`}
              value={<Cost amount={sum(ai)} />}
            />
          )}
          {infra.length > 0 && (
            <Row label={<span className="block truncate">{infra.map((r) => r.name).join(" · ")}</span>} value={<Cost amount={sum(infra)} />} />
          )}
          {missing.length > 0 && (
            <Row label={<span className="wrap-anywhere">{missing.map(r => r.name).join(" · ")}</span>} value="No result" />
          )}
          {free.length > 0 && (
            <Row
              label={<span className="block truncate">{free.map((r) => r.name).join(" · ")} (free)</span>}
              value={formatUSD(0)}
            />
          )}
          <div className="border-t border-line pt-1.5">
            <Row label="Total" value={<Cost amount={total} />} strong />
          </div>
        </section>
      )}

      {nodes.length > 0 && <p className="text-xs text-muted">Select a node to see its own formula.</p>}
    </div>
  );
}
