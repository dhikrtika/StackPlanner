import { z } from "zod";
import type { Project, ProjectNode, Workload } from "@/shared/types";
import { chargesByUse, computeNode, type Catalog, type NodeResult } from "./costEngine";
import { projectV3 } from "./project";
import { computeTraffic, exceeds, hasOverflow, maximum, type Design } from "./trafficEngine";

const SECONDS_PER_DAY = 86_400;
type Traffic = NonNullable<ReturnType<typeof computeTraffic>["result"]>;
type Flow = NonNullable<Traffic["nodes"][string]>;

const amount = z.number().nonnegative();
const billing = { price: amount, per: z.number().positive() };
const allowance = z.union([amount, z.literal(Infinity)]);
const catalogSchema = z.array(z.object({
  id: z.string(), freePlan: z.string().optional(),
  paidPlan: z.object({ basePrice: amount, credit: amount.optional() }),
  meters: z.array(z.object({
    id: z.string(), label: z.string(), unit: z.string(), perDriver: amount,
    assumption: z.string(), runsOutOf: z.string().optional(),
    driver: z.enum(["requests", "aiCalls", "tokensIn", "tokensOut"]),
    freeLimit: allowance.optional(),
    paid: z.discriminatedUnion("type", [
      z.object({ type: z.literal("metered"), included: allowance, ...billing }),
      z.object({ type: z.literal("instances"), ...billing }),
    ]),
  })),
}));

function design({ nodes, edges, workload, targets }: Project): Design {
  const { dau, requestsPerUser, peakFactor, readShare, aiCallsPerUser } = workload;
  const models = new Set(nodes.filter((n) => n.kind === "llm").map((n) => n.id));
  const aiCalls = requestsPerUser ? aiCallsPerUser / requestsPerUser : 0;
  return {
    load: { users: dau, requestsPerUser, peakFactor, readShare },
    components: nodes.map(({ id, kind, units = 1, capacity = null, price = 0, hitRate, share }) =>
      ({ id, kind, units, capacity, price, hitRate, share })),
    lines: edges.map(({ id, source, target, calls, carries, share }) => ({
      id, from: source, to: target, carries, share, calls: calls ?? (models.has(target) ? aiCalls : 1),
    })),
    targets: { noSinglePoint: targets.noSinglePoint },
  };
}

// At one request per second per user, the cost engine's breaking DAU is a rate in req/s.
// Only speed caps can throttle propagation, even when a plan would run out earlier.
function planLimits({ nodes, workload }: Project, catalog: Catalog) {
  const unitRate = { ...workload, dau: 1, requestsPerUser: SECONDS_PER_DAY, aiCallsPerUser: SECONDS_PER_DAY };
  const limits = new Map<string, number>();
  for (const node of nodes) {
    if (!node.service) continue;
    const { breakingDau } = computeNode(node, unitRate, catalog);
    if (breakingDau !== null) limits.set(node.id, breakingDau * (node.units ?? 1));
  }
  return limits;
}

function price(node: ProjectNode, flow: Flow | null, workload: Workload, catalog: Catalog) {
  const units = node.units ?? 1;
  const daily = (flow?.average.total ?? 0) * SECONDS_PER_DAY / units;
  // Preserve whole daily calls so token bills in whole dollars stay exact for screen readers.
  const rounded = Math.round(daily);
  const calls = Math.abs(daily - rounded) <= Number.EPSILON * daily * 4 ? rounded : daily;
  const bill = computeNode(node, workload, catalog, calls);
  const unitPrice = node.price ?? bill.cost;
  const source = node.price !== undefined ? "fixed" : bill.service ? "plan" : "none";
  return { bill, cost: { value: units * unitPrice, unitPrice, units, source } as const };
}

function dependsOnUse({ service, plan, meters }: NodeResult) {
  if (!service) return false;
  const variable = service.meters.some((m) => chargesByUse(m.paid));
  if (plan === "paid") return variable;
  return meters.some((m) => m.limit !== null) && (variable || service.paidPlan.basePrice > 0);
}

const planStatus = { calm: "ok", warn: "near", over: "over", none: "none" } as const;

function measure(speed: Flow, bill: NodeResult, cost: number) {
  const usePlan = bill.percent !== null && (speed.judgedPercent === null || exceeds(bill.percent, speed.judgedPercent));
  const basis = speed.backlog === null ? "peak" : "average";
  const planLimit = bill.limitingMeter && { kind: "plan", meter: bill.limitingMeter } as const;
  const speedLimit = speed.capacity === null ? null : { kind: "speed", basis, capacity: speed.capacity } as const;
  const limit = usePlan ? planLimit : speedLimit;
  const planFirst = speed.averageBreaksAt != null && (speed.breaksAt === null || exceeds(speed.breaksAt, speed.averageBreaksAt));
  const breaksAt = planFirst ? speed.averageBreaksAt! : speed.breaksAt;
  const breakLimit = breaksAt === null ? null : planFirst ? planLimit : speedLimit;
  return {
    average: speed.average, peak: speed.peak, speed, limit, cost, plan: bill.plan, meters: bill.meters,
    pricedAsPaid: bill.pricedAsPaid, creditUsed: bill.creditUsed,
    percent: usePlan ? bill.percent : speed.percent,
    judgedPercent: usePlan ? bill.percent : speed.judgedPercent,
    status: usePlan ? planStatus[bill.status] : speed.status,
    breaksAt, breakLimit,
  };
}

function combine(project: Project, catalog: Catalog, traffic: Traffic) {
  const { targets } = project;
  const { problems, lines, singlePoints } = traffic;
  const nodes: Record<string, ReturnType<typeof measure> | null> = Object.create(null);
  const costs: Record<string, ReturnType<typeof price>["cost"]> = Object.create(null);
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const ids = [...byId.keys()].sort();
  let firstToBreak: { id: string; breaksAt: number } | null = null;
  let totalCost = 0;
  let uncertainCost = false;
  for (const id of ids) {
    const node = byId.get(id)!;
    const flow = traffic.nodes[id];
    const { bill, cost } = price(node, flow, project.workload, catalog);
    costs[id] = cost;
    totalCost += cost.value;
    if (!flow && node.price === undefined && dependsOnUse(bill)) uncertainCost = true;
    const result = flow && measure(flow, bill, cost.value);
    nodes[id] = result;
    const at = result?.breaksAt;
    if (at != null && (!firstToBreak || exceeds(firstToBreak.breaksAt, at))) firstToBreak = { id, breaksAt: at };
  }
  const fullest = problems.some((p) => p.kind === "cycle") ? null
    : maximum(ids, targets.maxPercent ?? Infinity, (id) => nodes[id]!.judgedPercent);
  const cost = uncertainCost ? null : maximum(ids, targets.maxCost ?? undefined, (id) => costs[id].value, totalCost);
  return { nodes, lines, costs, totalCost, firstToBreak, problems, singlePoints, uncertainCost, fullestId: fullest?.id,
    targets: { fullest: targets.maxPercent === null ? null : fullest, cost, singlePoint: traffic.targets.singlePoint } };
}

/** Combine saved traffic and pricing without editing the project or contacting services. */
export function computeTrafficProject(project: Project, catalog: Catalog): {
  result: ReturnType<typeof combine> | null; errors: string[];
} {
  const saved = projectV3.safeParse(project);
  const prices = catalogSchema.safeParse(catalog);
  if (!saved.success || !prices.success) {
    const errors = [
      ...(saved.error?.issues ?? []).map((e) => `${e.path.join(".")}: ${e.message}`),
      ...(prices.error?.issues ?? []).map((e) => `catalog.${e.path.join(".")}: ${e.message}`),
    ];
    return { result: null, errors };
  }
  const { result, errors } = computeTraffic(design(saved.data), {
    averageLimits: planLimits(saved.data, catalog), splitLlmCalls: true,
  });
  if (!result) return { result: null, errors };
  const combined = combine(saved.data, catalog, result);
  if (hasOverflow(combined)) return { result: null, errors: ["Plan usage or cost exceeds numeric range"] };
  return { result: combined, errors: [] };
}
