import { z } from "zod";

const amount = z.number().nonnegative();
const fraction = amount.max(1);
const id = z.string().min(1);
const design = z.strictObject({
  load: z.strictObject({
    users: amount, requestsPerUser: amount, peakFactor: amount.default(5), readShare: fraction.default(0.8),
  }),
  components: z.array(z.strictObject({
    id,
    kind: z.enum([
      "frontend", "cdn", "loadBalancer", "apiGateway", "auth", "server", "serverless", "worker",
      "sql", "nosql", "cache", "fileStorage", "search", "vectorDb", "queue", "llm",
    ]),
    units: z.number().int().positive(),
    capacity: z.number().positive().nullable(),
    price: amount,
    hitRate: fraction.default(0),
    share: fraction.optional(),
  })),
  lines: z.array(z.strictObject({
    from: id, to: id, calls: amount.default(1),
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
}

function shares(values: (number | undefined)[], ids: string[], problems: Problem[]) {
  const assigned = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const missing = values.filter((v) => v === undefined).length;
  const rest = missing ? Math.max(0, 1 - assigned) / missing : 0;
  const total = assigned + rest * missing;
  if (Math.abs(total - 1) > 1e-12) problems.push({ kind: "shares", ids });
  return values.map((value) => total ? (value ?? rest) / total : 1 / values.length);
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Parse into a private graph. Sorting here also fixes the order of floating-point sums and ties. */
function graph({ components, lines }: Parsed, problems: Problem[]) {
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
      outgoing.forEach((e, i) => { e.factor = split[i]; });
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

function cap(part: Part, mix: Mix) {
  return part.queueOnly && part.capacity !== null && total(mix) > part.capacity
    ? part.capacity / total(mix) : 1;
}

function transfer(edge: Edge, input: Mix, limited: boolean): Mix {
  const scale = edge.factor * (limited ? cap(edge.source, input) : 1);
  const reads = input.reads * (1 - hitRate(edge.source)) * scale;
  const writes = input.writes * scale;
  if (edge.line.carries === "reads") return { reads: reads + writes, writes: 0 };
  if (edge.line.carries === "writes") return { reads: 0, writes: reads + writes };
  return { reads, writes };
}

function propagate(order: Part[], rate: number, readShare: number, limited = true, removed?: Part) {
  const received = new Map<Part, Mix>();
  for (const part of order) {
    if (part === removed) {
      received.set(part, { reads: 0, writes: 0 });
      continue;
    }
    const input = rate * part.share;
    const mix = { reads: input * readShare, writes: input * (1 - readShare) };
    for (const edge of part.incoming) {
      const sent = transfer(edge, received.get(edge.source)!, limited);
      mix.reads += sent.reads;
      mix.writes += sent.writes;
    }
    received.set(part, mix);
  }
  return received;
}

// Express thresholds in frontend req/s first. The same curve applies to both average and peak.
interface Threshold {
  rate: number | null;
  formula: string;
}

function thresholds(order: Part[], readShare: number) {
  const linear = propagate(order, 1, readShare, false);
  const firstCap = new Map<Part, number>();
  const lastCap = new Map<Part, number>();
  const result = new Map<Part, Threshold>();
  const caps = new Set<number>();
  // Reuse each trial across the graph, especially when many parts have the same limit.
  const trials = new Map<number, Map<Part, Mix>>();
  function at(part: Part, rate: number) {
    let flows = trials.get(rate);
    if (!flows) {
      flows = propagate(order, rate, readShare);
      trials.set(rate, flows);
    }
    return total(flows.get(part)!);
  }
  for (const part of order) {
    const slope = total(linear.get(part)!);
    let first = Infinity;
    let last = part.share ? Infinity : 0;
    for (const edge of part.incoming) {
      if (!total(transfer(edge, linear.get(edge.source)!, false))) continue;
      first = Math.min(first, firstCap.get(edge.source)!);
      last = Math.max(last, lastCap.get(edge.source)!);
    }
    const estimate = part.capacity && slope ? part.capacity / slope : Infinity;
    let rate = estimate > 0 && Number.isFinite(estimate) ? estimate : null;
    let formula = `${part.capacity} / ${slope}`;
    if (rate !== null && rate > first) {
      rate = crossing(rate, last, caps, part.capacity!, (x) => at(part, x));
      formula = `${rate} frontend req/s delivers ${part.capacity} req/s after caps`;
    }
    result.set(part, { rate, formula });
    const capAt = part.queueOnly && rate !== null ? rate : Infinity;
    if (Number.isFinite(capAt)) caps.add(capAt);
    firstCap.set(part, Math.min(first, capAt));
    lastCap.set(part, Math.min(last, capAt));
  }
  return result;
}

// Uncapped flow bounds demand from above, so no earlier crossing than estimate is possible.
// Sample cap onsets and powers of two. Refine visible peaks before bisecting the first crossing.
// Several turns within one interval can still hide a peak from the samples.
function crossing(estimate: number, lastCap: number, caps: Set<number>, limit: number, at: (rate: number) => number) {
  let low = 2 ** Math.floor(Math.log2(estimate));
  let next = low * 2;
  const cuts = [...caps].filter((rate) => rate > low).sort((a, b) => a - b);
  let value = at(low);
  let high = low;
  let i = 0;
  while (exceeds(limit, value)) {
    const previous = low;
    low = high;
    high = Math.min(cuts[i] ?? Infinity, next);
    if (!Number.isFinite(high)) return null;
    if (high === cuts[i]) i++;
    if (high === next) next *= 2;
    const sample = at(high);
    if (exceeds(value, sample) && (previous === low || exceeds(value, at(previous)))) {
      const peak = findPeak(previous, high, at);
      if (!exceeds(limit, at(peak))) {
        low = previous;
        high = peak;
        break;
      }
    }
    // A flat stretch can end when a later upstream cap changes the mix.
    if (low >= lastCap && low >= (cuts.at(-1) ?? 0) && sample === value) return null;
    value = sample;
  }
  for (let j = 0; j < 55; j++) {
    const mid = low + (high - low) / 2;
    if (mid === low || mid === high) break;
    if (exceeds(limit, at(mid))) low = mid;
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
      const sent = transfer(edge, flows.get(edge.source)!, true);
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
  const mix = transfer(edge, input, true);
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
function exceeds(value: number, limit: number) {
  return value - limit > 8 * Number.EPSILON * Math.max(value, limit);
}

function measure(part: Part, average: ReturnType<typeof describeInput>, peak: ReturnType<typeof describeInput>,
  { rate, formula }: Threshold, { requestsPerUser, peakFactor }: Parsed["load"]) {
  const { capacity, queueOnly, component } = part;
  const percent = capacity ? peak.total / capacity * 100 : null;
  const judgedPercent = queueOnly && capacity ? average.total / capacity * 100 : percent;
  const status = judgedPercent === null ? "none" : exceeds(judgedPercent, 100) ? "over" : exceeds(70, judgedPercent) ? "ok" : "near";
  const backlog = queueOnly && capacity ? Math.max(0, peak.total - capacity) : null;
  const users = (factor: number) => rate !== null && factor && requestsPerUser
    ? rate * 86_400 / requestsPerUser / factor : null;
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
  return { average, peak, capacity, percent, judgedPercent, status, backlog, breaksAt, fallsBehindAt, steps };
}

type Measurement = ReturnType<typeof measure>;

// Positive caps preserve both channels, so a single replay per outage suffices for reachability.
function failurePoints(order: Part[], nodes: Record<string, Measurement | null>, readShare: number) {
  const active = order.filter(({ component: { id } }) => nodes[id]!.average.total || nodes[id]!.peak.total);
  return active.filter((part) => {
    if (part.component.units !== 1 || part.component.kind === "frontend") return false;
    if (!part.outgoing.length) return true;
    const remaining = propagate(order, 1, readShare, false, part);
    return active.some((p) => p !== part && !total(remaining.get(p)!));
  }).map((p) => p.component.id).sort();
}

function maximum(parts: Part[], limit: number | undefined, get: (id: string) => number | null, sum?: number) {
  if (limit === undefined) return null;
  let highest = -1;
  let result = null;
  for (const { component: { id } } of parts) {
    const value = get(id);
    if (value !== null && exceeds(value, highest)) {
      highest = value;
      result = { id, pass: !exceeds(sum ?? value, limit) };
    }
  }
  return result;
}

function evaluate(input: Parsed) {
  const { load, targets } = input;
  const problems: Problem[] = [];
  const { parts, order, blocked } = graph(input, problems);
  const rate = load.users * load.requestsPerUser / 86_400;
  const demand = `${load.users} × ${load.requestsPerUser} / 86400`;
  const average = propagate(order, rate, load.readShare);
  const peak = propagate(order, rate * load.peakFactor, load.readShare);
  const limits = thresholds(order, load.readShare);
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
        from: id, to: edge.line.to,
        average: describeLine(edge, avg), peak: describeLine(edge, high),
      });
    }
  }
  const singlePoints = failurePoints(order, nodes, load.readShare);
  const costSteps = parts.map(({ component: { id } }) => `${id} (${costs[id].value})`).join(" + ") || "0";
  const fullest = blocked.length ? null : maximum(parts, targets.maxPercent, (id) => nodes[id]!.judgedPercent);
  const cost = maximum(parts, targets.maxCost, (id) => costs[id].value, totalCost);
  const singlePoint = targets.noSinglePoint && parts.length && (!blocked.length || singlePoints.length)
    ? { pass: !singlePoints.length, id: singlePoints[0] ?? null } : null;
  return { nodes, lines, costs, totalCost, costSteps, problems, singlePoints, targets: { fullest, cost, singlePoint } };
}

function hasOverflow(value: unknown): boolean {
  if (typeof value === "number") return !Number.isFinite(value);
  return value !== null && typeof value === "object" && Object.values(value).some(hasOverflow);
}

export function computeTraffic(input: Design): { result: ReturnType<typeof evaluate> | null; errors: string[] } {
  const parsed = design.safeParse(input);
  if (!parsed.success) {
    return { result: null, errors: parsed.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`) };
  }
  const { components, lines } = parsed.data;
  components.sort((a, b) => compare(a.id, b.id));
  lines.sort((a, b) => compare(a.from, b.from) || compare(a.to, b.to) || compare(a.carries, b.carries)
    || a.calls - b.calls || (a.share ?? -1) - (b.share ?? -1));
  const duplicates = components.filter((c, i) => c.id === components[i - 1]?.id);
  if (duplicates.length) return { result: null, errors: duplicates.map((c) => `Duplicate id: ${c.id}`) };
  const result = evaluate(parsed.data);
  if (hasOverflow(result)) return { result: null, errors: ["Traffic or cost exceeds numeric range"] };
  return { result, errors: [] };
}
