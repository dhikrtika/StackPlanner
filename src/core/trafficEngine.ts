import { z } from "zod";
import { COMPONENT_KINDS } from "@/shared/constants";

const amount = z.number().nonnegative();
const fraction = amount.max(1);
const id = z.string().min(1);
const design = z.strictObject({
  load: z.strictObject({
    users: amount, requestsPerUser: amount, peakFactor: amount.default(5), readShare: fraction.default(0.8),
  }),
  components: z.array(z.strictObject({
    id,
    kind: z.enum(COMPONENT_KINDS),
    units: z.number().int().positive(),
    capacity: z.number().positive().nullable(),
    price: amount,
    hitRate: fraction.default(0),
    share: fraction.optional(),
  })),
  lines: z.array(z.strictObject({
    id: id.optional(), from: id, to: id, calls: amount.default(1),
    carries: z.enum(["same", "reads", "writes"]).default("same"),
    share: fraction.optional(),
  })),
  targets: z.strictObject({
    maxPercent: amount.optional(), maxCost: amount.optional(), noSinglePoint: z.boolean().optional(),
  }).default({}),
});

export type Design = z.input<typeof design>;
export type Component = Design["components"][number];
export type Line = Design["lines"][number];
type Parsed = z.output<typeof design>;
type Problem = { kind: "missing" | "self" | "shares" | "cycle" | "unreached"; ids: string[] };

interface TrafficOptions {
  /** Additional thresholds in average req/s. These never throttle outgoing traffic. */
  averageLimits?: ReadonlyMap<string, number>;
  splitLlmCalls?: boolean;
}

interface Part {
  component: Parsed["components"][number];
  capacity: number | null;
  share: number;
  incoming: Edge[];
  outgoing: Edge[];
  queueOnly: boolean;
}

interface Edge {
  line: Parsed["lines"][number];
  source: Part;
  target: Part;
  factor: number;
  callsPerShare?: number;
}

function shares(values: (number | undefined)[], ids: string[], problems?: Problem[]) {
  const assigned = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const missing = values.filter((v) => v === undefined).length;
  const rest = missing ? Math.max(0, 1 - assigned) / missing : 0;
  const total = assigned + rest * missing;
  if (Math.abs(total - 1) > 1e-12) problems?.push({ kind: "shares", ids });
  return values.map((value) => total ? (value ?? rest) / total : 1 / values.length);
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Parse into a private graph. Sorting here also fixes the order of floating-point sums and ties. */
function graph({ components, lines }: Parsed, problems: Problem[], splitLlmCalls?: boolean) {
  const parts: Part[] = components.map((component) => ({
    component, capacity: component.capacity === null ? null : component.capacity * component.units,
    share: 0, incoming: [], outgoing: [], queueOnly: false,
  }));
  const byId = new Map(parts.map((part) => [part.component.id, part]));
  for (const line of lines) {
    const { from, to } = line;
    const source = byId.get(from);
    const target = byId.get(to);
    if (!source || !target) problems.push({ kind: "missing", ids: [from, to] });
    else if (source === target) problems.push({ kind: "self", ids: [from] });
    else {
      const edge = { source, target, line, factor: line.calls };
      source.outgoing.push(edge);
      target.incoming.push(edge);
    }
  }

  const roots = parts.filter((p) => p.component.kind === "frontend");
  if (roots.length) {
    const split = shares(roots.map((p) => p.component.share), roots.map((p) => p.component.id), problems);
    roots.forEach((p, i) => { p.share = split[i]; });
  }
  for (const part of parts) {
    const { component, incoming, outgoing } = part;
    part.queueOnly = incoming.length > 0 && incoming.every((e) => e.source.component.kind === "queue");
    if (component.kind === "loadBalancer" && outgoing.length) {
      const split = shares(outgoing.map((e) => e.line.share), [component.id], problems);
      outgoing.forEach((e, i) => {
        e.callsPerShare = splitLlmCalls && e.target.component.kind === "llm" ? e.line.calls : 1;
        e.factor = split[i] * e.callsPerShare;
      });
    }
  }

  // Kahn's algorithm leaves exactly the cycles and everything downstream unprocessed.
  const pending = new Map(parts.map((p) => [p, p.incoming.length]));
  const order = parts.filter((p) => !p.incoming.length);
  for (const p of order) {
    for (const { target } of p.outgoing) {
      const left = pending.get(target)! - 1;
      pending.set(target, left);
      if (!left) order.push(target);
    }
  }
  const blocked = parts.filter((p) => pending.get(p)).map((p) => p.component.id);
  if (blocked.length) problems.push({ kind: "cycle", ids: blocked });
  return { parts, order, blocked };
}

interface Mix {
  reads: number;
  writes: number;
}

function total(mix: Mix) {
  return mix.reads + mix.writes;
}

function hitRate({ component }: Part) {
  return component.kind === "cache" || component.kind === "cdn" ? component.hitRate : 0;
}

function cap(part: Part, mix: Mix, rate = 1) {
  if (!part.queueOnly || part.capacity === null) return 1;
  const capacity = part.capacity / rate;
  return total(mix) > capacity ? capacity / total(mix) : 1;
}

function transfer(edge: Edge, input: Mix, scale = edge.factor * cap(edge.source, input)): Mix {
  const reads = input.reads * (1 - hitRate(edge.source)) * scale;
  const writes = input.writes * scale;
  if (edge.line.carries === "reads") return { reads: reads + writes, writes: 0 };
  if (edge.line.carries === "writes") return { reads: 0, writes: reads + writes };
  return { reads, writes };
}

function propagate(order: Part[], rate: number, readShare: number, scale = cap, removed?: Part) {
  const received = new Map<Part, Mix>();
  for (const part of order) {
    const input = rate * part.share;
    received.set(part, { reads: input * readShare, writes: input * (1 - readShare) });
  }
  for (const part of order) {
    if (part === removed) continue;
    const input = received.get(part)!;
    const fraction = scale(part, input);
    const reroute = removed && part.component.kind === "loadBalancer" && part.outgoing.some((e) => e.target === removed);
    const edges = reroute ? part.outgoing.filter((e) => e.target !== removed) : part.outgoing;
    const split = reroute ? shares(edges.map((e) => e.line.share), [part.component.id]) : null;
    for (let i = 0; i < edges.length; i++) {
      const edge = edges[i];
      const mix = received.get(edge.target);
      if (!mix) continue; // Blocked by a cycle.
      const factor = split ? split[i] * (edge.callsPerShare ?? 1) : edge.factor;
      const sent = transfer(edge, input, fraction * factor);
      mix.reads += sent.reads;
      mix.writes += sent.writes;
    }
  }
  return received;
}

// Express thresholds in frontend req/s first. The same curve applies to both average and peak.
interface Threshold {
  rate: number | null;
  formula: string;
  averageRate?: number | null;
}

function thresholds(order: Part[], readShare: number, averageLimits?: ReadonlyMap<string, number>) {
  // Ignoring caps gives the initial slope. Excluding their outputs leaves only paths that grow forever.
  const linear = propagate(order, 1, readShare, () => 1);
  const growth = propagate(order, 1, readShare, (p) => p.queueOnly && p.capacity !== null ? 0 : 1);
  const firstCap = new Map<Part, number>();
  const result = new Map<Part, Threshold>();
  const caps = new Set<number>();
  let nested = false;
  // Reuse each trial across the graph, especially when many parts have the same limit.
  const trials = new Map<number, Map<Part, Mix>>();
  function at(part: Part, rate: number) {
    let flows = trials.get(rate);
    if (!flows) {
      // Work per frontend request so even huge trial rates cannot overflow upstream of a cap.
      flows = propagate(order, 1, readShare, (p, mix) => cap(p, mix, rate));
      trials.set(rate, flows);
    }
    return total(flows.get(part)!) * rate;
  }
  for (const part of order) {
    const slope = total(linear.get(part)!);
    let first = Infinity;
    for (const edge of part.incoming) {
      if (!total(transfer(edge, linear.get(edge.source)!, edge.factor))) continue;
      first = Math.min(first, firstCap.get(edge.source)!);
    }
    const direct = total(growth.get(part)!);
    function threshold(limit: number | null): Threshold {
      const estimate = limit && slope ? limit / slope : Infinity;
      if (limit && estimate > first && Number.isFinite(estimate)) {
        const rate = crossing(estimate, direct, caps, nested, limit, (x) => at(part, x));
        return { rate, formula: `${rate} frontend req/s delivers ${limit} req/s after caps` };
      }
      const rate = estimate > 0 && Number.isFinite(estimate) ? estimate : null;
      return { rate, formula: `${limit} / ${slope}` };
    }
    const speed = threshold(part.capacity);
    const averageLimit = averageLimits?.get(part.component.id);
    if (averageLimit !== undefined) speed.averageRate = threshold(averageLimit).rate;
    result.set(part, speed);
    const capAt = part.queueOnly && speed.rate !== null ? speed.rate : Infinity;
    if (Number.isFinite(capAt)) {
      caps.add(capAt);
      if (first < Infinity) {
        nested = true;
        // A small uncapped input can still change the mix long after the worker fills.
        if (direct) caps.add(Math.min(Number.MAX_VALUE, part.capacity! / direct));
      }
    }
    firstCap.set(part, Math.min(first, capAt));
  }
  return result;
}

// A shallow peak (less than 0.1% over the limit) can hide between samples if the curve turns twice.
function crossing(estimate: number, growth: number, caps: Set<number>, nested: boolean,
  limit: number, at: (rate: number) => number) {
  const cuts = [...caps].sort((a, b) => a - b);
  const last = cuts.at(-1)!;
  const end = Math.min(Number.MAX_VALUE, growth ? limit / growth * 2 : last * 1e12);
  let low = Math.min(estimate, 2 ** Math.floor(Math.log2(estimate)));
  let value = at(low);
  let high = low;
  let i = 0;
  while (value < limit) {
    if (caps.has(high) && !exceeds(limit, value)) break;
    const previous = low;
    low = high;
    // With no cap feeding another cap, only the uncapped paths change after the last cut.
    if (!nested && low >= last) return growth ? low + (limit - value) / growth : null;
    while (cuts[i] <= low) i++;
    const next = cuts[i] ?? Infinity;
    const nearCap = low < (cuts[i - 1] ?? 0) * 128 || low > next / 128;
    high = Math.min(next, low * (nearCap ? 1.025 : 2), end);
    if (high <= low) return null;
    const sample = at(high);
    if (!Number.isFinite(sample)) return null;
    if (exceeds(value, sample) && (previous === low || exceeds(value, at(previous)))) {
      const peak = findPeak(previous, high, at);
      if (!exceeds(limit, at(peak))) {
        low = previous;
        high = peak;
        break;
      }
    }
    value = sample;
  }
  for (let j = 0; j < 55; j++) {
    const mid = low + (high - low) / 2;
    if (mid === low || mid === high) break;
    if (at(mid) < limit) low = mid;
    else high = mid;
  }
  return high;
}

// Narrow a rise followed by a fall, assuming one maximum between the outer samples.
function findPeak(left: number, right: number, at: (rate: number) => number) {
  for (let i = 0; i < 50; i++) {
    const third = (right - left) / 3;
    if (at(left + third) < at(right - third)) left += third;
    else right -= third;
  }
  return left + (right - left) / 2;
}

function describeInput(part: Part, flows: Map<Part, Mix>, demand: string, readShare: number) {
  const mix = flows.get(part)!;
  function sum(key: keyof Mix | "total") {
    const terms = part.incoming.map((edge) => {
      const sent = transfer(edge, flows.get(edge.source)!);
      return `${edge.line.from} (${key === "total" ? total(sent) : sent[key]})`;
    });
    if (part.component.kind === "frontend") {
      const fraction = key === "total" ? 1 : key === "reads" ? readShare : 1 - readShare;
      terms.unshift(`(${demand}) × ${part.share} × ${fraction}`);
    }
    return terms.join(" + ") || "0";
  }
  return { ...mix, total: total(mix), steps: { reads: sum("reads"), writes: sum("writes"), total: sum("total") } };
}

function describeLine(edge: Edge, input: Mix) {
  const mix = transfer(edge, input);
  const scale = cap(edge.source, input) < 1 ? `× (${edge.source.capacity} / ${total(input)}) ` : "";
  const factor = `${scale}× ${edge.factor}`;
  const reads = `${input.reads} × (1 − ${hitRate(edge.source)}) ${factor}`;
  const writes = `${input.writes} ${factor}`;
  const sum = `${reads} + ${writes}`;
  const { carries } = edge.line;
  return {
    ...mix, total: total(mix),
    steps: {
      reads: carries === "reads" ? sum : carries === "writes" ? "0" : reads,
      writes: carries === "writes" ? sum : carries === "reads" ? "0" : writes,
      total: sum,
    },
  };
}

// Ignore rounding noise at inclusive thresholds, e.g. 350 × (1 − 0.8).
export function exceeds(value: number, limit: number) {
  return value - limit > 1e-9 * Math.max(value, limit);
}

function measure(part: Part, average: ReturnType<typeof describeInput>, peak: ReturnType<typeof describeInput>,
  { rate, formula, averageRate }: Threshold, { requestsPerUser, peakFactor }: Parsed["load"]) {
  const { capacity, queueOnly, component } = part;
  const percent = capacity ? peak.total / capacity * 100 : null;
  const judgedPercent = queueOnly && capacity ? average.total / capacity * 100 : percent;
  const status = judgedPercent === null ? "none" : exceeds(judgedPercent, 100) ? "over" : exceeds(70, judgedPercent) ? "ok" : "near";
  const backlog = queueOnly && capacity ? Math.max(0, peak.total - capacity) : null;
  function users(factor: number, inputRate = rate) {
    if (inputRate === null || !factor || !requestsPerUser) return null;
    const count = inputRate / factor * (86_400 / requestsPerUser);
    return Number.isFinite(count) ? count : null;
  }
  const basis = queueOnly ? "average" : "peak";
  const breaksAt = users(queueOnly ? 1 : peakFactor);
  const fallsBehindAt = queueOnly ? users(peakFactor) : null;
  const steps = {
    capacity: capacity ? `${component.units} × ${component.capacity}` : "Unlimited",
    percent: capacity ? `${peak.total} / ${capacity} × 100` : "Unlimited",
    judgedPercent: capacity ? `${basis} ${queueOnly ? average.total : peak.total} / ${capacity} × 100` : "Unlimited",
    backlog: backlog === null ? "No queue limit" : `max(0, ${peak.total} − ${capacity})`,
    breaksAt: breaksAt === null ? "Capacity never reached"
      : `${basis} (${formula}) × 86400 / ${requestsPerUser} / ${queueOnly ? 1 : peakFactor}`,
    fallsBehindAt: fallsBehindAt === null ? "No backlog expected"
      : `peak (${formula}) × 86400 / ${requestsPerUser} / ${peakFactor}`,
  };
  const extra = averageRate === undefined ? {} : { averageBreaksAt: users(1, averageRate) };
  return { average, peak, capacity, percent, judgedPercent, status, backlog, breaksAt, fallsBehindAt, steps, ...extra };
}

type Measurement = ReturnType<typeof measure>;

// Positive caps preserve both channels, so a single replay per outage suffices for reachability.
function failurePoints(order: Part[], nodes: Record<string, Measurement | null>, readShare: number) {
  const active = order.filter(({ component: { id } }) => nodes[id]!.average.total || nodes[id]!.peak.total);
  return active.filter((part) => {
    if (part.component.units !== 1 || part.component.kind === "frontend") return false;
    if (!part.outgoing.length) return true;
    const remaining = propagate(order, 1, readShare, () => 1, part);
    return active.some((p) => p !== part && !total(remaining.get(p)!));
  }).map((p) => p.component.id).sort();
}

export function maximum(ids: string[], limit: number | undefined, get: (id: string) => number | null, sum?: number) {
  if (limit === undefined) return null;
  const highest = ids.reduce((max, id) => Math.max(max, get(id) ?? -1), -1);
  for (const id of ids) {
    const value = get(id);
    if (value !== null && !exceeds(highest, value)) return { id, pass: !exceeds(sum ?? highest, limit) };
  }
  return null;
}

function evaluate(input: Parsed, options?: TrafficOptions) {
  const { load, targets } = input;
  const problems: Problem[] = [];
  const { parts, order, blocked } = graph(input, problems, options?.splitLlmCalls);
  const rate = load.users * load.requestsPerUser / 86_400;
  const demand = `${load.users} × ${load.requestsPerUser} / 86400`;
  const average = propagate(order, rate, load.readShare);
  const peak = propagate(order, rate * load.peakFactor, load.readShare);
  const limits = thresholds(order, load.readShare, options?.averageLimits);
  const nodes: Record<string, Measurement | null> = Object.create(null);
  const costs: Record<string, { value: number; steps: string }> = Object.create(null);
  let totalCost = 0;
  const lines = [];
  for (const part of parts) {
    const { id, units, price } = part.component;
    costs[id] = { value: units * price, steps: `${units} × ${price}` };
    totalCost += costs[id].value;
    nodes[id] = null;
    if (!average.has(part)) continue;
    const avg = describeInput(part, average, demand, load.readShare);
    const high = describeInput(part, peak, `${demand} × ${load.peakFactor}`, load.readShare);
    nodes[id] = measure(part, avg, high, limits.get(part)!, load);
    if (!avg.total && !high.total) problems.push({ kind: "unreached", ids: [id] });
    for (const edge of part.outgoing) {
      lines.push({
        ...(edge.line.id === undefined ? {} : { id: edge.line.id }),
        from: id, to: edge.line.to,
        average: describeLine(edge, avg), peak: describeLine(edge, high),
      });
    }
  }
  const singlePoints = failurePoints(order, nodes, load.readShare);
  const costSteps = parts.map(({ component: { id } }) => `${id} (${costs[id].value})`).join(" + ") || "0";
  const ids = parts.map((p) => p.component.id);
  const fullest = blocked.length ? null : maximum(ids, targets.maxPercent, (id) => nodes[id]!.judgedPercent);
  const cost = maximum(ids, targets.maxCost, (id) => costs[id].value, totalCost);
  const singlePoint = targets.noSinglePoint && parts.length && (!blocked.length || singlePoints.length)
    ? { pass: !singlePoints.length, id: singlePoints[0] ?? null } : null;
  return { nodes, lines, costs, totalCost, costSteps, problems, singlePoints, targets: { fullest, cost, singlePoint } };
}

export function hasOverflow(value: unknown): boolean {
  if (typeof value === "number") return !Number.isFinite(value);
  return value !== null && typeof value === "object" && Object.values(value).some(hasOverflow);
}

export function computeTraffic(input: Design, options?: TrafficOptions): { result: ReturnType<typeof evaluate> | null; errors: string[] } {
  const parsed = design.safeParse(input);
  if (!parsed.success) {
    return { result: null, errors: parsed.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`) };
  }
  const { components, lines } = parsed.data;
  components.sort((a, b) => compare(a.id, b.id));
  lines.sort((a, b) => compare(a.from, b.from) || compare(a.to, b.to) || compare(a.carries, b.carries)
    || a.calls - b.calls || (a.share ?? -1) - (b.share ?? -1) || compare(a.id ?? "", b.id ?? ""));
  const duplicates = components.filter((c, i) => c.id === components[i - 1]?.id);
  if (duplicates.length) return { result: null, errors: duplicates.map((c) => `Duplicate id: ${c.id}`) };
  const result = evaluate(parsed.data, options);
  if (hasOverflow(result)) return { result: null, errors: ["Traffic or cost exceeds numeric range"] };
  return { result, errors: [] };
}
