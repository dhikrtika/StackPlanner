import type { NodeKind, PlanChoice, Workload } from "@/shared/types";

/** We treat every month as 30 days. */
export const DAYS_PER_MONTH = 30;

/** Status thresholds, as fractions of the limit (<70% calm, 70–100% warn, >100% over). */
export const WARN_AT = 0.7;
export const OVER_AT = 1;

/** What a meter's usage grows with. Every meter is linear in one of these, so usage is linear in DAU. */
export type Driver = "requests" | "aiCalls" | "tokensIn" | "tokensOut";

/** How the paid plan bills a meter. */
export type PaidBilling =
  /** `price` per `per` units above `included`, charged pro rata. */
  | { type: "metered"; included: number; price: number; per: number }
  /** Whole instances of `per` units capacity each, at least one, `price` each. */
  | { type: "instances"; price: number; per: number };

export interface MeterDef {
  id: string;
  /** Plain-English name, e.g. "Bandwidth". */
  label: string;
  /** What runs out, for sentences like "runs out of database space". Defaults to the label in lower case. */
  runsOutOf?: string;
  unit: string;
  driver: Driver;
  /** Units of usage per driver item, e.g. 0.000015 GB per request. */
  perDriver: number;
  /** How we got perDriver, shown to the user, e.g. "≈ 15 KB per request". */
  assumption: string;
  /** Monthly allowance on the free plan. Infinity = unlimited. Omit when the free plan doesn't cap it. */
  freeLimit?: number;
  paid: PaidBilling;
}

export interface ServiceDef {
  id: string;
  name: string;
  kind: NodeKind;
  /** Name of the free plan, e.g. "Hobby". Omit when the service has no free plan we model. */
  freePlan?: string;
  paidPlan: {
    name: string;
    /** Fixed monthly price. */
    basePrice: number;
    /** Usage credit included in the base price, spent before usage charges. */
    credit?: number;
  };
  meters: MeterDef[];
  sourceUrl: string;
  /** ISO date the prices and limits were last checked against sourceUrl. */
  checkedAt: string;
  note?: string;
}

export type Catalog = readonly ServiceDef[];

export type Status = "calm" | "warn" | "over" | "none";

export interface MeterResult {
  id: string;
  label: string;
  unit: string;
  runsOutOf: string;
  usage: number;
  /** The allowance usage is compared with on the current plan, or null if uncapped. */
  limit: number | null;
  /** usage / limit × 100, or null if uncapped. */
  percent: number | null;
  /** This meter's share of the cost on the paid plan (before credit), in USD. */
  paidCost: number;
  /** e.g. "150,000 requests × 15 KB = 2.25 GB". */
  formula: string;
  assumption: string;
}

export interface NodeInput {
  id: string;
  service: string | null;
  plan: PlanChoice;
}

export interface NodeResult {
  nodeId: string;
  /** Null when no service is picked, or the id is no longer in the catalog. */
  service: ServiceDef | null;
  /** The plan we priced: "paid" when the service has no free plan. */
  plan: PlanChoice;
  meters: MeterResult[];
  /** Highest meter percent, or null if nothing is capped. */
  percent: number | null;
  /** The meter with the highest percent. */
  limitingMeter: MeterResult | null;
  status: Status;
  /** Monthly cost in USD. On a free plan over its limit, this is what the paid plan would cost. */
  cost: number;
  /** DAU at which the limiting meter reaches 100%, or null if nothing is capped. */
  breakingDau: number | null;
}

export interface ProjectResult {
  nodes: NodeResult[];
  total: number;
  /** The node with the single highest percent (first one wins a tie), or null. */
  bottleneck: NodeResult | null;
  /** True when the bottleneck is at 70% or more, so it deserves the badge and banner. */
  alert: boolean;
  /** The node that breaks first as DAU grows (lowest breaking DAU), even at today's low traffic. */
  firstToBreak: NodeResult | null;
  breakingDau: number | null;
}

/** Monthly totals of each driver for a workload. */
export function monthlyDrivers(w: Workload): Record<Driver, number> {
  const requests = w.dau * w.requestsPerUser * DAYS_PER_MONTH;
  const aiCalls = w.dau * w.aiCallsPerUser * DAYS_PER_MONTH;
  return { requests, aiCalls, tokensIn: aiCalls * w.tokensIn, tokensOut: aiCalls * w.tokensOut };
}

export function statusFor(percent: number | null): Status {
  if (percent === null) return "none";
  if (percent > OVER_AT * 100) return "over";
  if (percent >= WARN_AT * 100) return "warn";
  return "calm";
}

function paidMeterCost(billing: PaidBilling, usage: number): number {
  if (billing.type === "metered") {
    return (Math.max(0, usage - billing.included) / billing.per) * billing.price;
  }
  return Math.max(1, Math.ceil(usage / billing.per)) * billing.price;
}

/** True when using more of the meter can raise the bill; false when the base price covers any amount. */
export function chargesByUse(billing: PaidBilling): boolean {
  if (billing.price === 0) return false;
  return billing.type === "instances" || Number.isFinite(billing.included);
}

function paidLimit(billing: PaidBilling): number | null {
  if (billing.type === "metered") return billing.included > 0 && Number.isFinite(billing.included) ? billing.included : null;
  return null;
}

const DRIVER_NAMES: Record<Driver, string> = {
  requests: "requests",
  aiCalls: "AI calls",
  tokensIn: "input tokens",
  tokensOut: "output tokens",
};

const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const amount = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 });

/** The usage chain in words, e.g. "5,000 DAU × 20 requests × 30 days × 0.000025 GB = 75 GB". */
export function meterFormula(m: MeterDef, w: Workload, usage: number, dailyUse?: number): string {
  const steps = dailyUse === undefined ? [`${count.format(w.dau)} DAU`] : [];
  if (dailyUse !== undefined) steps.push(`${formatAmount(dailyUse)} ${m.driver === "requests" ? "requests" : "AI calls"}/day`);
  else if (m.driver === "requests") steps.push(`${count.format(w.requestsPerUser)} requests`);
  else steps.push(`${count.format(w.aiCallsPerUser)} AI calls`);
  steps.push(`${DAYS_PER_MONTH} days`);
  if (m.driver === "tokensIn") steps.push(`${count.format(w.tokensIn)} ${DRIVER_NAMES.tokensIn}`);
  if (m.driver === "tokensOut") steps.push(`${count.format(w.tokensOut)} ${DRIVER_NAMES.tokensOut}`);
  if (m.perDriver !== 1) steps.push(`${amount.format(m.perDriver)} ${m.unit}`);
  return `${steps.join(" × ")} = ${formatQuantity(usage, m.unit)}`;
}

const BIGGER_UNIT: Record<string, string> = { MB: "GB", GB: "TB" };

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/**
 * Amount plus unit, short enough for a 320px panel: bytes step MB→GB→TB past 1,000
 * ("12 GB"), and other counts of 100,000 or more go compact ("60M requests").
 */
export function formatQuantity(value: number, unit: string): string {
  let v = value;
  let u = unit;
  while (BIGGER_UNIT[u] && Math.abs(v) >= 1_000) {
    v /= 1_000;
    u = BIGGER_UNIT[u];
  }
  const shown = !BIGGER_UNIT[unit] && Math.abs(v) >= 100_000 ? compact.format(v) : formatAmount(v);
  return `${shown} ${u}`;
}

/** A readable amount: whole numbers with separators, small numbers with 3 significant digits. */
export function formatAmount(value: number): string {
  return Math.abs(value) >= 100 ? count.format(value) : amount.format(value);
}

/** Paid plan's monthly cost for a set of meter costs. */
function paidTotal(service: ServiceDef, meterCosts: number[]): number {
  const usage = meterCosts.reduce((sum, c) => sum + c, 0);
  return service.paidPlan.basePrice + Math.max(0, usage - (service.paidPlan.credit ?? 0));
}

export function findService(catalog: Catalog, id: string | null): ServiceDef | null {
  if (id === null) return null;
  return catalog.find((s) => s.id === id) ?? null;
}

/** Routed daily use replaces the per-user estimate. The traffic graph owns its breaking point. */
export function computeNode(node: NodeInput, workload: Workload, catalog: Catalog, dailyUse?: number): NodeResult {
  const service = findService(catalog, node.service);
  if (!service) {
    return {
      nodeId: node.id,
      service: null,
      plan: node.plan,
      meters: [],
      percent: null,
      limitingMeter: null,
      status: "none",
      cost: 0,
      breakingDau: null,
    };
  }

  const plan: PlanChoice = service.freePlan === undefined ? "paid" : node.plan;
  const drivers = monthlyDrivers(dailyUse === undefined ? workload
    : { ...workload, dau: 1, requestsPerUser: dailyUse, aiCallsPerUser: dailyUse });

  const meters: MeterResult[] = service.meters.map((m) => {
    const driverTotal = drivers[m.driver];
    const usage = driverTotal * m.perDriver;
    const rawLimit = plan === "free" ? (m.freeLimit ?? null) : paidLimit(m.paid);
    const limit = rawLimit !== null && Number.isFinite(rawLimit) ? rawLimit : null;
    return {
      id: m.id,
      label: m.label,
      unit: m.unit,
      runsOutOf: m.runsOutOf ?? m.label.toLowerCase(),
      usage,
      limit,
      percent: limit === null ? null : (usage / limit) * 100,
      paidCost: paidMeterCost(m.paid, usage),
      formula: meterFormula(m, workload, usage, dailyUse),
      assumption: m.assumption,
    };
  });

  let limitingMeter: MeterResult | null = null;
  for (const m of meters) {
    if (m.percent === null) continue;
    if (!limitingMeter || m.percent > (limitingMeter.percent ?? -1)) limitingMeter = m;
  }
  const percent = limitingMeter?.percent ?? null;
  const status = statusFor(percent);

  const paidCost = paidTotal(service, meters.map((m) => m.paidCost));
  const cost = plan === "paid" ? paidCost : status === "over" ? paidCost : 0;

  // Usage is linear in DAU, so the breaking point is the limit divided by usage per single user.
  const perUser = monthlyDrivers({ ...workload, dau: 1 });
  const limitingDef = service.meters.find((m) => m.id === limitingMeter?.id);
  const usagePerUser = limitingDef ? perUser[limitingDef.driver] * limitingDef.perDriver : 0;
  const breakingDau =
    dailyUse === undefined && limitingMeter?.limit != null && usagePerUser > 0 ? limitingMeter.limit / usagePerUser : null;

  return { nodeId: node.id, service, plan, meters, percent, limitingMeter, status, cost, breakingDau };
}

export function computeProject(nodes: readonly NodeInput[], workload: Workload, catalog: Catalog): ProjectResult {
  const results = nodes.map((n) => computeNode(n, workload, catalog));
  let bottleneck: NodeResult | null = null;
  for (const r of results) {
    if (r.percent === null || r.percent <= 0) continue;
    if (!bottleneck || r.percent > (bottleneck.percent ?? -1)) bottleneck = r;
  }
  let firstToBreak: NodeResult | null = null;
  for (const r of results) {
    if (r.breakingDau === null) continue;
    if (!firstToBreak || r.breakingDau < (firstToBreak.breakingDau ?? Infinity)) firstToBreak = r;
  }
  return {
    nodes: results,
    total: results.reduce((sum, r) => sum + r.cost, 0),
    bottleneck,
    alert: bottleneck !== null && bottleneck.status !== "calm",
    firstToBreak,
    breakingDau: firstToBreak?.breakingDau ?? null,
  };
}
