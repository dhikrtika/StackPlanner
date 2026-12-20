"use client";

import type { ReactNode } from "react";

import { CATALOG } from "@/core/catalog";
import { formatQuantity, monthlyDrivers, type NodeResult, type ProjectResult, type ServiceDef } from "@/core/costEngine";
import { formatCount, formatDauShort, formatUSD, roundAbout } from "@/core/format";
import { NODE_KIND_META } from "@/shared/constants";
import type { NodeKind, PlanChoice, Workload } from "@/shared/types";
import { planLine, useCost } from "../cost";
import type { FlowNode } from "../flowMapping";
import { CheckIcon, ChevronDownIcon, CloseIcon, ExternalIcon, FlameIcon, InfoIcon, KIND_ICONS, TriangleIcon, XCircleIcon } from "../icons";
import { STATUS_STYLE, StatusPercent, UsageBar } from "../nodes/parts";
import { useCanvas } from "../storeContext";

export const SERVICE_SELECT_ID = "service-select";

const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

function GlyphBox({ kind, size = 32 }: { kind: NodeKind; size?: number }) {
  const Glyph = KIND_ICONS[kind];
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-white"
      style={{ width: size, height: size }}
    >
      <Glyph size={size > 28 ? 16 : 13} style={{ color: NODE_KIND_META[kind].color }} />
    </span>
  );
}

function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between">
      <h3 className="text-xs font-medium text-zinc-500">{children}</h3>
      {right && <span className="font-mono text-[10px] text-zinc-400">{right}</span>}
    </div>
  );
}

function Row({ label, value, strong }: { label: ReactNode; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 font-mono text-[11px] ${strong ? "font-medium text-zinc-900" : "text-zinc-600"}`}>
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 text-zinc-900">{value}</span>
    </div>
  );
}

/** Characters of 11px mono that fit on one line of the formula box. */
const ROW_CHARS = 38;

/** "Free tier: 500 MB · 460 MB over". When that is too long for one line, the right side drops the unit it shares with the limit. */
function LimitRow({ plan, limit, gap, over }: { plan: PlanChoice; limit: string; gap: string; over: boolean }) {
  const label = `${plan === "free" ? "Free tier" : "Plan"}: ${limit}`;
  const amount = gap.replace(/^-/, "");
  const full = `${amount} ${over ? "over" : "left"}`;
  const unit = limit.slice(limit.lastIndexOf(" "));
  const short = label.length + full.length + 2 > ROW_CHARS && amount.endsWith(unit) ? `${amount.slice(0, -unit.length)} ${over ? "over" : "left"}` : full;
  return (
    <div data-testid="limit-row">
      <Row label={label} value={short} />
    </div>
  );
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function sourceHost(url: string): string {
  const u = new URL(url);
  return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}`;
}

function Source({ service }: { service: ServiceDef }) {
  return (
    <p className="text-[11px] text-zinc-400">
      <a href={service.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-zinc-900 hover:underline">
        {sourceHost(service.sourceUrl)} <ExternalIcon size={10} />
      </a>{" "}
      · checked {MONTH.format(new Date(service.checkedAt))}
    </p>
  );
}

function SummaryLine({ result }: { result: NodeResult }) {
  const style = STATUS_STYLE[result.status];
  const text =
    result.status === "over"
      ? result.plan === "free" ? "Over free tier" : "Over plan allowance"
      : result.status === "warn"
        ? "Close to the limit"
        : result.status === "calm"
          ? result.plan === "free" ? "Inside free tier" : "Inside plan allowance"
          : "Pay for what you use";
  return (
    <span className={`flex items-center gap-1.5 text-[13px] font-medium ${style.text}`}>
      {result.status === "over" && <XCircleIcon size={13} />}
      {result.status === "warn" && <TriangleIcon size={13} />}
      {result.status === "calm" && <CheckIcon size={13} />}
      {text}
    </span>
  );
}

function PlanToggle({ service, plan, onChange }: { service: ServiceDef; plan: PlanChoice; onChange: (plan: PlanChoice) => void }) {
  if (service.freePlan === undefined) {
    return <p className="text-xs text-zinc-500">{service.paidPlan.name} · no free tier, pay per token</p>;
  }
  const options: { id: PlanChoice; name: string; price: string }[] = [
    { id: "free", name: service.freePlan, price: "$0" },
    {
      id: "paid",
      name: service.paidPlan.name,
      price: service.paidPlan.basePrice > 0 ? `$${service.paidPlan.basePrice}/mo` : "usage",
    },
  ];
  return (
    <div role="radiogroup" aria-label="Plan" className="grid grid-cols-2 gap-0.5 rounded-lg bg-zinc-100 p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={plan === o.id}
          onClick={() => onChange(o.id)}
          className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-[13px] ${
            plan === o.id ? "bg-white font-medium text-zinc-900 shadow-[0_1px_2px_rgba(24,24,27,.05)]" : "text-zinc-500 hover:text-zinc-900"
          }`}
        >
          <span className="truncate">{o.name}</span>
          <span className="font-mono text-[11px] text-zinc-400">{o.price}</span>
        </button>
      ))}
    </div>
  );
}

function Meters({ result, dau }: { result: NodeResult; dau: number }) {
  const capped = result.meters.filter((m) => m.percent !== null || result.service?.kind !== "llm");
  if (capped.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <SectionLabel right={`@ ${formatCount(dau)} DAU`}>
        {result.plan === "free" ? "Usage vs free tier" : "Usage vs plan"}
      </SectionLabel>
      {capped.map((m) => {
        const status = m.percent === null ? "none" : m === result.limitingMeter ? result.status : statusOf(m.percent);
        const main = m === result.limitingMeter || capped.length === 1;
        const usage = (
          <span className={`font-medium ${status === "none" ? "text-zinc-900" : STATUS_STYLE[status].text}`}>
            {formatQuantity(m.usage, m.unit)}
          </span>
        );
        const limit = m.limit !== null && (
          <span className="text-zinc-400">
            {" "}
            / {formatQuantity(m.limit, m.unit)}
          </span>
        );
        return (
          <div key={m.id}>
            <div className="flex items-center justify-between gap-2 text-[13px] text-zinc-900">
              <span>{m.label}</span>
              {!main && (
                <span className="ml-auto font-mono text-[11px]">
                  {usage}
                  {limit}
                </span>
              )}
              {m.percent !== null && <StatusPercent status={status} percent={m.percent} />}
            </div>
            {main && (
              <p className="mt-0.5 font-mono text-[11px]">
                <span className="text-[13px]">{usage}</span>
                {limit}
              </p>
            )}
            {m.percent !== null && <UsageBar status={status} percent={m.percent} className="mt-1 h-1" />}
          </div>
        );
      })}
    </section>
  );
}

function statusOf(percent: number) {
  return percent > 100 ? "over" : percent >= 70 ? "warn" : "calm";
}

/** "Where this number comes from": usage chain, limit, and how the monthly cost is built. */
function Formula({ result }: { result: NodeResult }) {
  const service = result.service;
  if (!service) return null;
  const meters = service.kind === "llm" ? result.meters : result.limitingMeter ? [result.limitingMeter] : result.meters.slice(0, 1);
  const pricedAsPaid = result.plan === "paid" || result.status === "over";
  const credit = service.paidPlan.credit ?? 0;
  return (
    <section className="flex flex-col gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5" aria-label="Where this number comes from">
      <h3 className="flex items-center gap-1.5 text-[13px] font-medium text-zinc-900">
        <InfoIcon size={13} className="text-zinc-500" /> Where this number comes from
      </h3>
      {meters.map((m) => (
        <div key={m.id} className="flex flex-col gap-1">
          <p className="font-mono text-[11px] leading-4 text-zinc-600">{m.formula}</p>
          {m.limit !== null && (
            <LimitRow plan={result.plan} limit={formatQuantity(m.limit, m.unit)} gap={formatQuantity(m.usage - m.limit, m.unit)} over={m.usage > m.limit} />
          )}
        </div>
      ))}
      <div className="mt-1 flex flex-col gap-1 border-t border-zinc-200 pt-1.5">
        {!pricedAsPaid && <Row label={`${service.freePlan} plan`} value={formatUSD(0)} strong />}
        {pricedAsPaid && (
          <>
            {service.paidPlan.basePrice > 0 && (
              <Row
                label={`${result.plan === "free" ? `Needs ${service.paidPlan.name}` : `${service.paidPlan.name} plan`}, flat`}
                value={formatUSD(service.paidPlan.basePrice)}
              />
            )}
            {result.meters
              .filter((m) => m.paidCost > 0)
              .map((m) => (
                <Row key={m.id} label={`${m.label} usage`} value={formatUSD(m.paidCost)} />
              ))}
            {credit > 0 && <Row label="Included usage credit" value={`−${formatUSD(Math.min(credit, result.meters.reduce((s, m) => s + m.paidCost, 0)))}`} />}
            <Row label="Per month" value={formatUSD(result.cost)} strong />
          </>
        )}
      </div>
      <p className="text-[11px] leading-4 text-zinc-500">
        Assumes {lowerFirst(meters.map((m) => m.assumption.replace(/^≈ /, "~")).join("; "))}. {service.note}
      </p>
      <Source service={service} />
    </section>
  );
}

function NodeInspector({ node, result }: { node: FlowNode; result: NodeResult | null }) {
  const setService = useCanvas((s) => s.setService);
  const setPlan = useCanvas((s) => s.setPlan);
  const selectNode = useCanvas((s) => s.selectNode);
  const dau = useCanvas((s) => s.workload.dau);
  const kind = node.data.kind;
  const options = CATALOG.filter((s) => s.kind === kind);
  const service = result?.service ?? null;

  return (
    <div className="flex flex-col gap-3">
      <header className="flex items-start gap-3">
        <GlyphBox kind={kind} />
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-zinc-500">{NODE_KIND_META[kind].label}</p>
          <h2 className="truncate text-[15px] font-semibold text-zinc-900">{node.data.label}</h2>
        </div>
        <button type="button" onClick={() => selectNode(null)} aria-label="Close" className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900">
          <CloseIcon size={14} />
        </button>
      </header>

      {result && service && (
        <section className="flex items-start justify-between gap-3 rounded-lg border border-zinc-200 px-3 py-2.5" data-testid="node-summary">
          <div className="flex flex-col gap-1">
            <SummaryLine result={result} />
            {result.breakingDau !== null && (
              <span className="font-mono text-[11px] text-zinc-500">Breaks at ~{formatCount(roundAbout(result.breakingDau))} DAU</span>
            )}
          </div>
          <div className="text-right">
            <p className="font-mono text-xl font-bold text-zinc-900">{formatUSD(result.cost)}</p>
            <p className="text-[11px] text-zinc-500">per month</p>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <SectionLabel>Service &amp; plan</SectionLabel>
        <div className="relative">
          <select
            id={SERVICE_SELECT_ID}
            aria-label="Service"
            value={service?.id ?? ""}
            onChange={(e) => setService(node.id, e.target.value === "" ? null : e.target.value)}
            className="h-9 w-full appearance-none rounded-lg border border-zinc-200 bg-white pl-2.5 pr-8 text-[13px] font-medium text-zinc-900 outline-none focus:border-zinc-900"
          >
            <option value="">Pick a service…</option>
            {options.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <ChevronDownIcon size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
        </div>
        {service && result && <PlanToggle service={service} plan={result.plan} onChange={(plan) => setPlan(node.id, plan)} />}
        {!service && (
          <p className="text-xs text-zinc-500">Pick the real service this block will run on to see its usage and monthly cost.</p>
        )}
      </section>

      {result && service && <Meters result={result} dau={dau} />}
      {result && service && <Formula result={result} />}
    </div>
  );
}

const sum = (results: NodeResult[]) => results.reduce((total, r) => total + r.cost, 0);

function ProjectSummary({ nodes, cost, workload }: { nodes: FlowNode[]; cost: ProjectResult; workload: Workload }) {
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
          {formatUSD(cost.total)}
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
                      <span className="font-mono text-xs font-medium text-zinc-900">{r.service ? formatUSD(r.cost) : "—"}</span>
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
              value={formatUSD(sum(ai))}
            />
          )}
          {infra.length > 0 && (
            <Row label={<span className="block truncate">{infra.map((r) => r.service?.name).join(" · ")}</span>} value={formatUSD(sum(infra))} />
          )}
          {free.length > 0 && (
            <Row
              label={<span className="block truncate">{free.map((r) => r.service?.name).join(" · ")} (free)</span>}
              value={formatUSD(0)}
            />
          )}
          <div className="border-t border-zinc-200 pt-1.5">
            <Row label="Total" value={formatUSD(cost.total)} strong />
          </div>
        </section>
      )}

      {nodes.length > 0 && <p className="text-[11px] text-zinc-400">Select a node to see its own formula.</p>}
    </div>
  );
}

export function Inspector() {
  const nodes = useCanvas((s) => s.nodes);
  const workload = useCanvas((s) => s.workload);
  const cost = useCost();
  const selected = nodes.filter((n) => n.selected);
  const node = selected.length === 1 ? selected[0] : null;

  return (
    <aside
      aria-label="Inspector"
      data-testid="inspector"
      className="w-80 shrink-0 overflow-y-auto border-l border-zinc-200 bg-white px-4 py-[14px]"
    >
      {node ? (
        <NodeInspector node={node} result={cost.nodes.find((r) => r.nodeId === node.id) ?? null} />
      ) : (
        <ProjectSummary nodes={nodes} cost={cost} workload={workload} />
      )}
    </aside>
  );
}
