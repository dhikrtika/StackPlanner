"use client";

import { CATALOG } from "@/core/catalog";
import { formatQuantity, statusFor, type ServiceDef } from "@/core/costEngine";
import { formatCount, formatPercent, formatUSD } from "@/core/format";
import { NODE_KIND_META, WORKLOAD_MAX } from "@/shared/constants";
import type { PlanChoice } from "@/shared/types";
import { breakingPoint, Cost, summaryLine } from "../cost";
import type { FlowNode } from "../flowMapping";
import { CheckIcon, ChevronDownIcon, CloseIcon, ExternalIcon, InfoIcon, TriangleIcon, OverIcon } from "../icons";
import { STATUS_STYLE, StatusPercent, UsageBar } from "../nodes/parts";
import { useCanvas } from "../storeContext";
import { AmountInput, useAmountErrors } from "./AmountInput";
import { capacityWords, rateWords, useTraffic, type CardTraffic } from "../traffic";
import { cardName } from "../nodes/ShapeNode";
import { GlyphBox, Row, SectionLabel } from "./pieces";

const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** Character budget for a single formula row. */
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
    <p className="text-xs text-muted">
      <a href={service.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ink hover:underline">
        {sourceHost(service.sourceUrl)} <ExternalIcon size={10} />
      </a>{" "}
      · checked {MONTH.format(new Date(service.checkedAt))}
    </p>
  );
}

function SummaryLine({ result }: { result: CardTraffic }) {
  const style = STATUS_STYLE[result.status];
  return (
    <span className="flex items-center gap-1.5 text-strong">
      {result.status === "over" && <OverIcon className={style.text} size={13} />}
      {result.status === "warn" && <TriangleIcon className={style.text} size={13} />}
      {result.status === "calm" && <CheckIcon size={13} />}
      {summaryLine(result, result.flow?.limit?.kind === "speed")}
      {!result.idle && result.flow?.percent != null && <span className={`tabular-nums ${style.text}`}>{formatPercent(result.flow.percent)}</span>}
    </span>
  );
}

function PlanToggle({ service, plan, onChange }: { service: ServiceDef; plan: PlanChoice; onChange: (plan: PlanChoice) => void }) {
  if (service.freePlan === undefined) {
    return <p className="text-xs text-muted">{service.paidPlan.name} · no free tier, pay per token</p>;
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
    <div role="radiogroup" aria-label="Plan" className="grid grid-cols-2 gap-2">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={plan === o.id}
          onClick={() => onChange(o.id)}
          className={`flex h-9 items-center justify-between gap-1 rounded border px-2 text-strong ${
            plan === o.id ? "border-ink bg-ink text-surface forced-colors:border-2" : "border-control bg-surface text-ink hover:border-ink"
          }`}
        >
          <span className="truncate">{o.name}</span>
          <span className="tabular-nums text-xs font-medium">{o.price}</span>
        </button>
      ))}
    </div>
  );
}

function Meters({ result, dau }: { result: CardTraffic; dau: number }) {
  const { meters, limit } = result.flow!;
  const mainMeter = limit?.kind === "plan" ? limit.meter : null;
  const capped = meters.filter((m) => m.percent !== null || result.service?.kind !== "llm");
  if (capped.length === 0) return null;
  return (
    <section className="flex flex-col gap-2 max-[1360px]:gap-1">
      <SectionLabel right={`@ ${formatCount(dau)} daily users`}>
        {result.plan === "free" ? "Usage vs free tier" : "Usage vs plan"}
      </SectionLabel>
      {capped.map((m) => {
        const status = m.percent === null ? "none" : m === mainMeter ? result.status : statusFor(m.percent);
        const main = m === mainMeter || capped.length === 1;
        const usage = (
          <span className="font-medium text-ink">
            {formatQuantity(m.usage, m.unit)}
          </span>
        );
        const limit = m.limit !== null && (
          <span className="text-muted">
            {" "}
            / {formatQuantity(m.limit, m.unit)}
          </span>
        );
        return (
          <div key={m.id}>
            <div className="flex items-center justify-between gap-2 text-body text-ink">
              <span>{m.label}</span>
              {!main && (
                <span className="ml-auto tabular-nums text-xs">
                  {usage}
                  {limit}
                </span>
              )}
              {m.percent !== null && <StatusPercent status={status} percent={m.percent} />}
            </div>
            {main && (
              <p className="mt-0.5 tabular-nums text-xs">
                <span className="text-body">{usage}</span>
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

/** "Where this number comes from": usage chain, limit, and how the monthly cost is built. */
function Formula({ result }: { result: CardTraffic }) {
  const service = result.service;
  const { limit, meters: all } = result.flow!;
  const { units, unitPrice, value, source } = result.cost!;
  const meters = service?.kind === "llm" ? all : limit?.kind === "plan" ? [limit.meter] : all.slice(0, 1);
  const pricedAsPaid = result.plan === "paid" || all.some(m => statusFor(m.percent) === "over");
  const credit = service?.paidPlan.credit ?? 0;
  if (!service && source !== "fixed") return null;
  return (
    <section className="flex flex-col gap-1.5 border-t border-line pt-2 max-[1360px]:gap-1 max-[1360px]:pt-1" aria-label="Where this number comes from">
      <h3 className="flex items-center gap-1.5 text-strong text-ink">
        <InfoIcon size={13} className="text-muted" /> Where this number comes from
      </h3>
      {units > 1 && <p className="text-xs text-muted">Per unit</p>}
      {meters.map((m) => (
        <div key={m.id} className="flex flex-col gap-1">
          <p className="tabular-nums text-xs text-muted">{m.formula}</p>
          {m.limit !== null && (
            <LimitRow plan={result.plan} limit={formatQuantity(m.limit, m.unit)} gap={formatQuantity(m.usage - m.limit, m.unit)} over={m.usage > m.limit} />
          )}
        </div>
      ))}
      <div className="mt-1 flex flex-col gap-1 border-t border-line pt-1.5">
        {source === "fixed" && <Row label="Custom price" value={<Cost amount={unitPrice} />} />}
        {service && source === "plan" && !pricedAsPaid && <Row label={`${service.freePlan} plan`} value={formatUSD(0)} strong />}
        {service && source === "plan" && pricedAsPaid && (
          <>
            {service.paidPlan.basePrice > 0 && (
              <Row
                label={`${result.plan === "free" ? `Needs ${service.paidPlan.name}` : `${service.paidPlan.name} plan`}, flat`}
                value={formatUSD(service.paidPlan.basePrice)}
              />
            )}
            {all
              .filter((m) => m.paidCost > 0)
              .map((m) => (
                <Row key={m.id} label={`${m.label} usage`} value={<Cost amount={m.paidCost} />} />
              ))}
            {credit > 0 && <Row label="Included usage credit" value={`−${formatUSD(Math.min(credit, all.reduce((s, m) => s + m.paidCost, 0)))}`} />}
          </>
        )}
        <Row label={units > 1 ? `${units} units × ${formatUSD(unitPrice)}` : "Per month"} value={<Cost amount={value} />} strong />
      </div>
      {service && <>
        <p className="text-xs text-muted">
          {service.kind !== "llm" && <>Assumes {lowerFirst(meters.map((m) => m.assumption.replace(/^≈ /, "~")).join("; "))}. </>}
          {service.note}
        </p>
        <Source service={service} />
      </>}
    </section>
  );
}

function AiSettings() {
  const { report, messages } = useAmountErrors();
  const workload = useCanvas(s => s.workload);
  const setWorkload = useCanvas(s => s.setWorkload);
  const fields = [["aiCallsPerUser", "AI calls per user"], ["tokensIn", "Tokens in"], ["tokensOut", "Tokens out"]] as const;
  return (
    <section className="grid grid-cols-3 gap-1.5">
      {fields.map(([key, label]) => (
        <label key={key} className="flex flex-col gap-1 text-xs text-ink">
          <span>{label}</span>
          <AmountInput report={report} label={label} value={workload[key]} max={WORKLOAD_MAX[key]}
            onCommit={value => setWorkload({ [key]: value })}
            className="h-9 w-full rounded border border-control bg-surface px-1.5 text-field tabular-nums focus:border-ink" />
        </label>
      ))}
      {messages}
      <p className="col-span-3 text-xs text-muted">These numbers count for every AI part.</p>
    </section>
  );
}

export function NodeDetails({ node }: { node: FlowNode }) {
  const result = useTraffic().cards.get(node.id)!;
  const { flow, message, service, cost } = result;
  const setService = useCanvas((s) => s.setService);
  const setPlan = useCanvas((s) => s.setPlan);
  const selectNode = useCanvas((s) => s.selectNode);
  const dau = useCanvas((s) => s.workload.dau);
  const kind = node.data.kind;
  const options = CATALOG.filter((s) => s.kind === kind);

  return (
    <div className="flex flex-col gap-2 max-[1360px]:gap-1">
      <header className="flex items-start gap-3">
        <GlyphBox kind={kind} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-muted">{NODE_KIND_META[kind].label}</p>
          <h2 className="truncate text-panel text-ink">{cardName(node.data, result.configured)}</h2>
        </div>
        <button type="button" onClick={() => selectNode(null)} aria-label="Close" className="flex size-9 items-center justify-center rounded border border-control bg-surface text-ink hover:bg-tone">
          <CloseIcon size={14} />
        </button>
      </header>

      {result.configured && cost && (
        <section className="flex items-start justify-between gap-3 border-y border-line py-2 max-[1360px]:py-1" data-testid="node-summary">
          <div className="flex flex-col gap-1">
            {message ? <p className="text-body text-ink">{message === "No traffic" ? "No traffic. Draw a line to it." : "No result. It is in or behind a circle of lines."}</p> : <SummaryLine result={result} />}
            {!message && flow?.breaksAt != null && (
              <span className="tabular-nums text-xs text-muted">
                Breaks {breakingPoint(flow.breaksAt)}
              </span>
            )}
          </div>
          <div className="text-right">
            <p className="tabular-nums text-total text-ink"><Cost amount={cost.value} /></p>
            <p className="text-xs text-muted">per month</p>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-2 max-[1360px]:gap-1">
        {flow?.percent != null && flow.judgedPercent != null && formatPercent(flow.percent) !== formatPercent(flow.judgedPercent) && (
          <p className="tabular-nums text-xs text-ink">
            {formatPercent(flow.judgedPercent)} on average, which decides pass or fail. {formatPercent(flow.percent)} at peak:{" "}
            {flow.status === "over" ? "the queue keeps growing." : "the queue holds the jobs until the worker catches up."}
          </p>
        )}
        <SectionLabel>Service &amp; plan</SectionLabel>
        <div className="relative">
          <select
            aria-label="Service"
            value={service?.id ?? ""}
            onChange={(e) => setService(node.id, e.target.value === "" ? null : e.target.value)}
            className="h-9 w-full appearance-none rounded border border-control bg-surface pl-3 pr-8 text-field text-ink focus:border-ink"
          >
            <option value="">Pick a service…</option>
            {options.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <ChevronDownIcon size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted" />
        </div>
        {service && <PlanToggle service={service} plan={result.plan} onChange={(plan) => setPlan(node.id, plan)} />}
        {!result.configured && (
          <p className="text-xs text-muted">Pick the real service this block will run on to see its usage and monthly cost.</p>
        )}
      </section>

      {kind === "llm" && <AiSettings />}
      {!message && flow && <>
        <Row label="At peak" value={flow.speed.capacity === null ? rateWords(flow.peak.total)
          : `${flow.peak.total > 0 && flow.peak.total < 1 ? "<1" : formatCount(flow.peak.total)} of ${capacityWords(flow.speed.capacity)}`} />
        <Meters result={result} dau={dau} />
        <Formula result={result} />
      </>}
    </div>
  );
}
