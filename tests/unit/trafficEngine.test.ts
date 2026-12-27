import { fastest } from "../fastest";
import { expect, it } from "vitest";
import { computeTraffic, type Component, type Design, type Line } from "@/core/trafficEngine";

function part(id: string, kind: Component["kind"], capacity: number | null = null, units = 1, price = 0): Component {
  return { id, kind, capacity, units, price };
}

const front = part("f", "frontend", null, 1, 20);
const sql = part("db", "sql", 500, 1, 120);
const cache = { ...part("cache", "cache", 10_000, 1, 50), hitRate: 0.8 };
const queue = part("q", "queue", 1_000, 1, 10);
const worker = part("w", "worker", 50, 2, 25);
const balancer = part("lb", "loadBalancer", 5_000, 2, 18);
const load = { users: 1_000_000, requestsPerUser: 20 };
const targets = { maxPercent: 90, maxCost: 600, noSinglePoint: true };

function line(from: string, to: string, options: Partial<Line> = {}): Line {
  return { from, to, ...options };
}

function run(components: Component[], lines: Line[], overrides: Partial<Design["load"]> = {}) {
  const { result, errors } = computeTraffic({ components, lines, load: { ...load, ...overrides }, targets });
  if (!result) throw Error(errors.join(", "));
  return result;
}

it("splits daily demand and finds SQL saturation without a cache", () => {
  const { nodes, targets } = run([front, sql], [line("f", "db")]);
  expect(nodes.f!.average.total).toBeCloseTo(231.48);
  expect(nodes.f!.peak.total).toBeCloseTo(1157.41);
  expect(nodes.db!.percent).toBeCloseTo(231.48);
  expect(nodes.db!.status).toBe("over");
  expect(nodes.db!.breaksAt).toBeCloseTo(432_000);
  expect(nodes.db!.fallsBehindAt).toBeNull();
  expect(targets.fullest).toEqual({ pass: false, id: "db" });
});

it.each(["cache", "cdn"] as const)("filters only reads at a %s", (kind) => {
  function behind(hitRate: number, readShare = 0.8) {
    return run([front, { ...cache, kind, hitRate }, sql], [line("f", "cache"), line("cache", "db")], { readShare }).nodes.db!;
  }
  const db = behind(0.8);
  expect(db.peak.total).toBeCloseTo(416.67);
  expect(db.peak.reads).toBeCloseTo(185.19);
  expect(db.peak.writes).toBeCloseTo(231.48);
  expect(db.percent).toBeCloseTo(83.33);
  expect(db.status).toBe("near");
  expect(db.breaksAt).toBeCloseTo(1_200_000);
  expect(behind(0.8, 1).percent).toBeCloseTo(46.30);
  expect(behind(0).percent).toBeCloseTo(231.48);
  expect(behind(1).peak.reads).toBe(0);
  expect(behind(1).peak.writes).toBeCloseTo(231.48);
  expect(behind(1, 1).breaksAt).toBeNull();
});

const servers = ["a", "b"].map((id) => part(id, "server", 800, 1, 70));
const example = [front, part("gw", "apiGateway", 2_000, 2, 35), balancer, ...servers, cache, sql, queue, worker];
const connections = [
  line("f", "gw"), line("gw", "lb"), line("cache", "db"), line("q", "w"),
  ...servers.flatMap(({ id }) => [
    line("lb", id), line(id, "cache"), line(id, "q", { calls: 0.05, carries: "writes" }),
  ]),
];

it("matches the nine-component example including fan-in, cost, targets and failure points", () => {
  const { nodes, lines, totalCost, singlePoints, targets, problems } = run(example, connections);
  expect(problems).toEqual([]);
  for (const [id, percent] of Object.entries({
    gw: 28.94, lb: 11.57, a: 72.34, b: 72.34, cache: 11.57, db: 83.33, q: 5.79, w: 57.87,
  })) expect(nodes[id]!.percent).toBeCloseTo(percent);
  for (const id of ["a", "b"]) {
    expect(nodes[id]!.peak.total).toBeCloseTo(578.70);
    const job = lines.find((l) => l.from === id && l.to === "q")!;
    expect(job.peak.writes).toBeCloseTo(28.94);
    expect(job.peak.reads).toBe(0);
  }
  expect(nodes.w!.peak.total).toBeCloseTo(57.87);
  expect(nodes.w!.fallsBehindAt).toBeCloseTo(1_728_000);
  expect(nodes.w!.breaksAt).toBeCloseTo(8_640_000);
  expect(totalCost).toBe(496);
  expect(singlePoints).toEqual(["cache", "db", "q"]);
  expect(targets).toEqual({
    fullest: { pass: true, id: "db" }, cost: { pass: true, id: "db" }, singlePoint: { pass: false, id: "cache" },
  });
});

it("explains numbers at sources, lines, merges, caps and totals", () => {
  const r = run(example, connections);
  expect(r.nodes.f!.average.steps.total).toContain("86400");
  expect(r.nodes.f!.peak.steps.total).toContain("5");
  expect(r.nodes.cache!.peak.steps.reads).toMatch(/a.*b/);
  expect(r.lines.find((l) => l.from === "cache")!.peak.steps.reads).toContain("0.8");
  expect(r.nodes.w!.steps.percent).toContain("100");
  expect(r.nodes.w!.steps.breaksAt).toContain("average");
  expect(r.nodes.w!.steps.fallsBehindAt).toContain("peak");
  expect(r.nodes.w!.steps.backlog).toContain("100");
  expect(r.costs.w.steps).toContain("2 × 25");
  expect(r.costSteps).toContain("w");
});

it.each([
  [undefined, undefined, 0.5, false], [0.7, 0.3, 0.7, false], [0.7, undefined, 0.7, false],
  [0.4, 0.1, 0.8, true], [0.8, 0.8, 0.5, true], [0, 0, 0.5, true],
] as const)("splits frontend and balancer shares %s and %s", (a, b, fraction, issue) => {
  const split = run([front, balancer, ...servers], [
    line("f", "lb"), line("lb", "a", { share: a, calls: 4 }), line("lb", "b", { share: b }),
  ]);
  const roots = run([{ ...front, id: "a", share: a }, { ...front, id: "b", share: b }], []);
  for (const [r, ids] of [[split, ["lb"]], [roots, ["a", "b"]]] as const) {
    expect(r.nodes.a!.peak.total).toBeCloseTo(fraction === 0.7 ? 810.19 : 1157.407407 * fraction);
    expect(r.nodes.b!.peak.total).toBeCloseTo(fraction === 0.7 ? 347.22 : 1157.407407 * (1 - fraction));
    expect(r.problems).toEqual(issue ? [{ kind: "shares", ids }] : []);
  }
});

const queued = [front, queue, worker];
const feed = [line("f", "q"), line("q", "w")];
const perSecond = { users: 86_400, requestsPerUser: 30 };

it("keeps parallel line IDs and rates for every ordering of calls, carries and shares", () => {
  // 8 requests/s (6 reads, 2 writes), doubled at peak.
  const demand = { ...perSecond, requestsPerUser: 8, readShare: 0.75, peakFactor: 2 };
  function check(lines: Line[], expected: Record<string, number[]>) {
    const orders = lines.length === 2 ? [[0, 1], [1, 0]]
      : [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const results = orders.map(order => run([front, balancer, sql],
      [line("f", "lb"), ...order.map(i => lines[i])], demand));
    for (const result of results) {
      const parallel = result.lines.filter(l => l.to === "db");
      expect(parallel).toHaveLength(lines.length);
      expect(Object.fromEntries(parallel.map(({ id, average: a, peak: p }) =>
        [id, [a.reads, a.writes, a.total, p.reads, p.writes, p.total]]))).toEqual(expected);
      expect(result).toEqual(results[0]);
    }
  }
  check([line("f", "db", { id: "double", calls: 2 }), line("f", "db", { id: "single" })], {
    double: [12, 4, 16, 24, 8, 32], single: [6, 2, 8, 12, 4, 16],
  });
  check([
    line("lb", "db", { id: "mixed", share: 0.5 }),
    line("lb", "db", { id: "writes", carries: "writes", share: 0.375 }),
    line("lb", "db", { id: "reads", carries: "reads", share: 0.125 }),
  ], { mixed: [3, 1, 4, 6, 2, 8], writes: [0, 3, 3, 0, 6, 6], reads: [1, 0, 1, 2, 0, 2] });
});

it("orders otherwise identical lines deterministically and keeps anonymous results unchanged", () => {
  const lines = [line("f", "db", { id: "z" }), line("f", "db"), line("f", "db", { id: "a" })];
  const result = run([front, sql], lines);
  expect(run([front, sql], lines.toReversed())).toEqual(result);
  expect(result.lines.find(l => l.id === undefined)).toStrictEqual(run([front, sql], [line("f", "db")]).lines[0]);
  expect(result.lines.find(l => l.id === undefined)).not.toHaveProperty("id");
});

it("reports a worker line's average and capped peak for reads and writes", () => {
  const r = run([...queued, sql], [...feed, line("w", "db", { calls: 2 })], { ...perSecond, readShare: 0.75 });
  const sent = r.lines.find((l) => l.from === "w" && l.to === "db")!;
  expect(sent.average).toMatchObject({ reads: 45, writes: 15, total: 60 });
  expect(sent.peak).toMatchObject({ reads: 150, writes: 50, total: 200 });
  const reads = "112.5 × (1 − 0) × (100 / 150) × 2";
  const writes = "37.5 × (100 / 150) × 2";
  expect(sent.peak.steps).toEqual({ reads, writes, total: `${reads} + ${writes}` });
});

it.each([[30, "ok", true], [70, "near", true], [100, "near", false], [120, "over", false]] as const)(
  "judges queue-only work by average %i but displays peak and caps both streams", (requestsPerUser, status, pass) => {
    const { nodes, targets } = run([...queued, sql], [...feed, line("w", "db")], { ...perSecond, requestsPerUser });
    expect(nodes.w!.percent).toBeCloseTo(requestsPerUser * 5);
    expect(nodes.w!.backlog).toBeCloseTo(requestsPerUser * 5 - 100);
    expect(nodes.w!.status).toBe(status);
    expect(targets.fullest).toEqual({ id: "w", pass });
    expect(nodes.db!.average.total).toBeCloseTo(Math.min(100, requestsPerUser));
    expect(nodes.db!.peak.reads).toBeCloseTo(80);
    expect(nodes.db!.peak.writes).toBeCloseTo(20);
    expect(nodes.db!.breaksAt).toBeNull();
  },
);

it("counts even a zero non-queue line, and solves thresholds after another path caps", () => {
  const lines = [...feed, line("w", "db"), line("f", "db")];
  const mixed = run([...queued, sql], lines, perSecond);
  expect(mixed.nodes.db!.breaksAt).toBeCloseTo(230_400); // 100 capped + 400 direct
  const direct = run([...queued, sql], [...lines, line("f", "w", { calls: 0 })], perSecond);
  expect(direct.nodes.w!.status).toBe("over");
  expect(direct.nodes.db!.peak.total).toBeCloseTo(300);
});

it("removing reads can raise downstream writes when a cap changes the mix", () => {
  const components = [...queued, cache, sql];
  const lines = [line("f", "q", { carries: "writes" }), line("q", "w"), line("w", "cache"), line("cache", "db")];
  const demand = { ...perSecond, requestsPerUser: 100, peakFactor: 1 };
  const both = run(components, [...lines, line("f", "q", { carries: "reads" })], demand);
  expect(both.nodes.cache!.peak).toMatchObject({ reads: 50, writes: 50 });
  expect(both.nodes.db!.peak.total).toBeCloseTo(60);
  expect(run(components, lines, demand).nodes.db!.peak.writes).toBe(100);
});

it("reports missing, self and unreached parts without discarding valid results", () => {
  const r = run([...queued, sql], [...feed, line("w", "w"), line("db", "db"), line("x", "w"), line("q", "y")], perSecond);
  expect(r.nodes.w!.status).toBe("ok");
  expect(r.nodes.db!.peak.total).toBe(0);
  expect(r.singlePoints).toEqual(["q"]);
  expect(r.problems.map((p) => p.kind).sort()).toEqual(["missing", "missing", "self", "self", "unreached"]);
  expect(r.problems).toContainEqual({ kind: "missing", ids: ["x", "w"] });
  expect(r.problems).toContainEqual({ kind: "missing", ids: ["q", "y"] });
  expect(r.problems).toContainEqual({ kind: "unreached", ids: ["db"] });
});

it("leaves the single-point target undecided when a cycle blocks every downstream part", () => {
  const r = run([front, cache, sql, queue], [
    line("f", "cache"), line("cache", "db"), line("db", "cache"), line("db", "q"),
  ]);
  expect(r.targets.singlePoint).toBeNull();
});

it("suppresses cycles and descendants, retaining all costs and independent traffic", () => {
  const r = run([front, cache, sql, queue, part("z", "auth", null, 1, 700)], [
    line("f", "cache"), line("cache", "db"), line("db", "cache"), line("db", "q"), line("f", "q"), line("f", "z"),
  ]);
  expect(r.problems).toEqual([{ kind: "cycle", ids: ["cache", "db", "q"] }]);
  expect(r.nodes).toMatchObject({ cache: null, db: null, q: null });
  expect(r.nodes.z!.peak.total).toBeCloseTo(1157.41);
  expect(r.targets.fullest).toBeNull();
  expect(r.targets.singlePoint).toEqual({ pass: false, id: "z" });
  expect(r.totalCost).toBe(900);
  expect(r.targets.cost).toEqual({ id: "z", pass: false });
});

it("handles empty, unlimited, zero demand and tied targets", () => {
  expect(run([], []).targets).toEqual({ fullest: null, cost: null, singlePoint: null });
  const lone = run([front], []);
  expect(lone.nodes.f!.percent).toBeNull();
  expect(lone.targets.fullest).toBeNull();
  expect(lone.targets.singlePoint?.pass).toBe(true);
  const lines = [line("f", "b"), line("f", "a")];
  const tied = run([front, ...servers], lines);
  expect(tied.targets.cost?.id).toBe("a");
  expect(tied.targets.fullest?.id).toBe("a");
  const zero = run([front, sql], [line("f", "db")], { users: 0 });
  expect(zero.singlePoints).toEqual([]);
  expect(zero.nodes.db!.breaksAt).toBeCloseTo(432_000);
});

it("rejects invalid numbers together without returning partial results", () => {
  const invalid = computeTraffic({
    components: [{ ...front, units: 0, share: 1.1 }, { ...cache, units: 1.5, capacity: 0, hitRate: -1, price: Infinity }],
    load: { ...load, users: NaN, readShare: 2, peakFactor: -1 },
    lines: [line("f", "cache", { calls: -1 })], targets: { ...targets, maxCost: -1 },
  });
  expect(invalid.result).toBeNull();
  expect(invalid.errors.length).toBeGreaterThanOrEqual(11);
});

function checkNumbers(value: unknown) {
  if (typeof value === "number" && (!Number.isFinite(value) || value < 0)) throw Error(String(value));
  if (value && typeof value === "object") Object.values(value).forEach(checkNumbers);
}

it("conserves traffic, scales, and is order independent across 300 seeded DAGs", () => {
  let seed = 20261225;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  for (let i = 0; i < 300; i++) {
    const capped = i % 2 === 0;
    const components = [front, balancer, ...servers, queue, { ...worker, capacity: capped ? 5 : null }, sql];
    const lines = [line("f", "lb"), line("lb", "a", { share: random() }), line("lb", "b"),
      line("a", "q", { calls: random() }), line("b", "q", { calls: random() }), line("q", "w"), line("w", "db")];
    // Vary both topology and fan-out, keeping the mix stable through the worker.
    const extra = Math.floor(random() * 5);
    for (let n = 0; n < extra; n++) {
      const id = String(n);
      components.push(part(id, "auth", 250));
      lines.push(line(random() < 0.5 ? "a" : "b", id, { calls: random() }));
      lines.push(line(id, random() < 0.5 ? "q" : "db", { calls: random() }));
    }
    const demand = { users: 1 + Math.floor(random() * 2_000_000), readShare: random() };
    const original = run(components, lines, demand);
    expect(run([...components].reverse(), [...lines].reverse(), demand)).toEqual(original);
    const twice = run(components, lines, { ...demand, users: demand.users * 2 });
    [original, twice].forEach(checkNumbers);
    const removable = lines.filter((l) => l.from !== "lb");
    const removed = removable[Math.floor(random() * removable.length)];
    const fewer = run(components, lines.filter((l) => l !== removed), demand);
    checkNumbers(fewer);
    for (const period of ["average", "peak"] as const) {
      for (const key of ["reads", "writes", "total"] as const) {
        const value = (id: string) => original.nodes[id]![period][key];
        expect(value("a") + value("b")).toBeCloseTo(value("lb"), 8);
        for (const { id } of components) {
          const before = value(id);
          expect(Number.isFinite(before) && before >= 0).toBe(true);
          expect(fewer.nodes[id]![period][key]).toBeLessThanOrEqual(before + 1e-9);
          const after = twice.nodes[id]![period][key];
          if (capped) expect(after).toBeLessThanOrEqual(before * 2 + 1e-9);
          else expect(after).toBeCloseTo(before * 2, 8);
        }
      }
    }
  }
}, 15_000);

it("handles 200 components in well under a second", () => {
  const kinds = ["auth", "serverless", "nosql", "fileStorage", "search", "vectorDb", "llm"] as const;
  const components = [front, ...Array.from({ length: 199 }, (_, i) => part(String(i), kinds[i % kinds.length], 500))];
  const lines = components.slice(1).map(({ id }, i) => line(components[i].id, id));
  const { result: r, elapsed } = fastest(() => run(components, lines));
  expect(elapsed).toBeLessThan(500);
  expect(r.nodes["198"]!.peak.total).toBeCloseTo(1157.41);
  expect(r.singlePoints).toHaveLength(199);
});

it("keeps exact threshold decisions after fractional filtering and billing", () => {
  const r = run([
    { ...front, price: 0 }, { ...cache, price: 0, hitRate: 1 }, part("db", "sql", 100),
  ], [line("f", "cache"), line("cache", "db")], { ...perSecond, requestsPerUser: 70 });
  expect(r.nodes.db!.status).toBe("near"); // 350 × (1 - 0.8) = 70
  const bill = computeTraffic({
    load, lines: [], components: [{ ...front, price: 0.1 }, { ...sql, price: 0.2 }], targets: { maxCost: 0.3 },
  });
  expect(bill.result!.targets.cost?.pass).toBe(true);
});

it("rejects arithmetic overflow and duplicate component IDs", () => {
  for (const components of [[front, front], [{ ...front, price: Number.MAX_VALUE, units: 2 }]]) {
    const r = computeTraffic({ components, lines: [], load });
    expect(r.result).toBeNull();
    expect(r.errors.length).toBeGreaterThan(0);
  }
});

it("counts only paths carrying traffic when identifying a single point of failure", () => {
  const r = run([front, { ...cache, hitRate: 1, units: 2 }, servers[0], sql], [
    line("f", "cache"), line("cache", "db"), line("f", "a"), line("a", "db"),
  ], { readShare: 1 });
  expect(r.singlePoints).toEqual(["a", "db"]);
});

it("splits the remainder among multiple omitted shares and ignores invalid endpoints", () => {
  const r = run([front, balancer, ...servers, sql], [
    line("f", "lb"), line("lb", "a", { share: 0.6 }), line("lb", "b"), line("lb", "db"),
    line("lb", "lb"), line("lb", "missing"),
  ], { ...perSecond, requestsPerUser: 20 });
  expect(r.nodes.a!.peak.total).toBeCloseTo(60);
  expect(r.lines.find((l) => l.from === "lb" && l.to === "a")!.peak.total).toBeCloseTo(60);
  expect(r.nodes.b!.peak.total).toBeCloseTo(20);
  expect(r.nodes.db!.peak.total).toBeCloseTo(20);
});

it("does not mistake a tiny parallel path for a permanent ceiling", () => {
  const r = run([...queued, sql], [...feed, line("w", "db"), line("f", "db", { calls: 1e-20 })], perSecond);
  // At the crossing, the capped worker supplies 100 and the parallel path supplies 400.
  expect(r.nodes.db!.breaksAt! / 1e20).toBeCloseTo(230_400);
});

it("explains the demand needed to saturate a part without dividing by null", () => {
  const r = run([front, sql], [line("f", "db")]);
  expect(r.nodes.f!.steps.percent).not.toContain("/ null");
  expect(r.nodes.db!.steps.breaksAt).toBe("peak (500 / 1) × 86400 / 20 / 5");
});

it("finds the first crossing before a second cap changes the mix and lowers demand", () => {
  const components = [
    part("f", "frontend"), part("q", "queue"), part("small", "worker", 50), part("p", "queue"),
    part("big", "worker", 200), { ...part("cache", "cache"), hitRate: 1 }, part("db", "sql", 98),
  ];
  const lines = [
    line("f", "q", { carries: "writes" }), line("q", "small"), line("small", "p"),
    line("f", "p", { calls: 0.5, carries: "writes" }), line("f", "p", { carries: "reads" }),
    line("p", "big"), line("big", "cache"), line("cache", "db"),
  ];
  const at = (users: number) => run(components, lines, { users, requestsPerUser: 86_400, peakFactor: 1 }).nodes.db!;
  expect(at(96).peak.total).toBeCloseTo(98);
  expect(at(100).peak.total).toBeCloseTo(100);
  expect(at(131).peak.total).toBeCloseTo(93.71);
  expect(at(131).breaksAt).toBeCloseTo(96);
  const queued = run([...components, part("out", "queue"), part("end", "worker", 98)],
    [...lines, line("db", "out"), line("out", "end")], { requestsPerUser: 86_400, peakFactor: 2 });
  expect(queued.nodes.end!.breaksAt).toBeCloseTo(96);
  expect(queued.nodes.end!.fallsBehindAt).toBeCloseTo(48);
});

it("detects loss of the only writes even when a cache still receives reads", () => {
  const components = [front, { ...cache, units: 2, hitRate: 1 }, servers[1], { ...sql, units: 2 }];
  const lines = [line("f", "cache", { carries: "reads" }), line("f", "b", { carries: "writes" }),
    line("b", "cache"), line("cache", "db")];
  const demand = { users: 86_400, requestsPerUser: 100, peakFactor: 1 };
  expect(run(components, lines, demand).singlePoints).toEqual(["b"]);
  expect(run(components, [...lines, line("f", "db")], demand).singlePoints).toEqual([]);
});

it("breaks cost and fullness ties by id despite rounding noise in either input order", () => {
  const components = [part("f", "frontend"), part("a", "server", 300, 1, 0.3), part("b", "server", 100, 3, 0.1)];
  const lines = [line("f", "a", { calls: 0.3 }), line("f", "b", { calls: 0.1 }), line("f", "b", { calls: 0.2 })];
  const demand = { users: 1, requestsPerUser: 86_400, peakFactor: 1, readShare: 1 };
  for (const r of [run(components, lines, demand), run([...components].reverse(), [...lines].reverse(), demand)]) {
    expect.soft(r.targets.cost?.id).toBe("a");
    expect.soft(r.targets.fullest?.id).toBe("a");
  }
});

it("handles 200 parts and 19,310 lines in under 500 ms", () => {
  const components = [part("f", "frontend"), part("q", "queue"), part("w", "worker", 100)];
  const lines = [...feed, line("w", "0"), line("f", "0", { calls: 1e-8 })];
  for (let i = 0; i <= 196; i++) {
    components.push(part(String(i), "server", 500));
    for (let j = 0; j < i; j++) lines.push(line(String(j), String(i), { calls: 1 / i }));
  }
  expect(lines).toHaveLength(19_310);
  const { result: r, elapsed } = fastest(() => run(components, lines, perSecond));
  expect(r.nodes["196"]!.peak.total).toBeCloseTo(100.0000015);
  expect(r.nodes["196"]!.breaksAt! / 1e8).toBeCloseTo(230_400);
  expect(r.singlePoints).toEqual(["0", "196", "q"]);
  expect(elapsed).toBeLessThan(500);
});

it("rejects an out-of-range balancer line share with no result", () => {
  const r = computeTraffic({ load, components: [front, balancer, sql],
    lines: [line("f", "lb"), line("lb", "db", { share: 1.1 })] });
  expect(r.result).toBeNull();
  expect(r.errors.length).toBeGreaterThan(0);
});

it("compares the $600 target to the sum of two $400 components", () => {
  const r = run([{ ...front, price: 400 }, { ...sql, price: 400 }], [line("f", "db")]);
  expect(r.targets.cost).toEqual({ id: "db", pass: false });
});

it("explains the worker capacity and the average used for judgment", () => {
  const w = run(queued, feed, perSecond).nodes.w!;
  expect(w.steps.capacity).toBe("2 × 50");
  expect(w.steps.judgedPercent).toContain("average 30 / 100");
  expect(w.steps.backlog).toBe("max(0, 150 − 100)");
  expect(w.steps.breaksAt).toBe("average (100 / 1) × 86400 / 30 / 1");
});

it("caps both periods when a queue itself is fed only by a queue", () => {
  const r = run([...queued, part("q2", "queue", 40)], [line("f", "q"), line("q", "q2"), line("q2", "w")],
    { ...perSecond, requestsPerUser: 60 });
  expect(r.nodes.w!.average.total).toBeCloseTo(40);
  expect(r.nodes.w!.peak.total).toBeCloseTo(40);
});

it("applies a nested balancer split to its own half of the traffic", () => {
  const r = run([front, balancer, part("inner", "loadBalancer"), sql, ...servers], [
    line("f", "lb"), line("lb", "db"), line("lb", "inner"),
    line("inner", "a", { share: 0.6 }), line("inner", "b", { share: 0.4 }),
  ], { ...perSecond, requestsPerUser: 20 });
  expect(r.nodes.a!.peak.total).toBeCloseTo(30);
  expect(r.nodes.b!.peak.total).toBeCloseTo(20);
});

it("ignores in-range shares outside frontend and balancer splits but checks their range", () => {
  const components = [front, { ...servers[0], share: 0, hitRate: 1 }, sql];
  const lines = [line("f", "a", { share: 0 }), line("a", "db")];
  expect(run(components, lines, perSecond).nodes.db!.peak.total).toBeCloseTo(150);
  expect(computeTraffic({ load, components, lines: [line("a", "db", { share: -1 })] }).result).toBeNull();
  expect(computeTraffic({ load, components: [{ ...sql, share: 2 }], lines }).result).toBeNull();
});

it("finds an interior peak when two capped branches change mix in opposite directions", () => {
  const components = [front, { ...cache, hitRate: 1 }, part("db", "sql", 79 / 52)];
  const lines = [line("cache", "db")];
  for (const n of [1, 10]) {
    components.push(part("q" + n, "queue"), part("w" + n, "worker", n),
      part("p" + n, "queue"), part("v" + n, "worker", 1));
    lines.push(line("f", "q" + n, { calls: n, carries: n === 1 ? "reads" : "writes" }),
      line("q" + n, "w" + n), line("w" + n, "p" + n),
      line("f", "p" + n, { carries: n === 1 ? "writes" : "reads" }),
      line("p" + n, "v" + n), line("v" + n, "cache"));
  }
  // For x >= 1, writes = x/(1+x) + 10/(10+x). At x = 3 this first reaches 3/4 + 10/13.
  const r = run(components, lines, { users: 4, requestsPerUser: 86_400, peakFactor: 1 });
  expect(r.nodes.db!.breaksAt).toBeCloseTo(3, 8);
});

function cappedBranch(id: string, carries: "reads" | "writes", calls: number, first: number, second: number) {
  const components = [
    part(id + "1", "queue"), part(id + "2", "worker", first),
    part(id + "3", "queue"), part(id + "4", "worker", second),
  ];
  const lines = [
    line("f", id + "1", { calls, carries }), line(id + "1", id + "2"), line(id + "2", id + "3"),
    line("f", id + "3", { carries: carries === "reads" ? "writes" : "reads" }),
    line(id + "3", id + "4"), line(id + "4", "cache"),
  ];
  return { components, lines };
}

const writeThrough = { ...part("cache", "cache"), hitRate: 1 };

it("stops at an unreachable limit when a changing mix never settles exactly", () => {
  const branch = cappedBranch("b", "writes", 4, 500, 200);
  const components = [front, ...branch.components, writeThrough, part("db", "sql", 190)];
  const lines = [...branch.lines, line("cache", "db")];
  const db = run(components, lines, { users: 86_400 }).nodes.db!;
  expect(db.peak.total).toBeCloseTo(160);
  expect(db.breaksAt).toBeNull();
});

it("recognizes a limit reached exactly at the last cap despite fractional writes", () => {
  const components = [...queued, part("other", "worker", 200), writeThrough];
  const lines = [...feed, line("q", "other"), line("w", "cache"), line("other", "cache"), line("cache", "db")];
  const db = (capacity: number) => run([...components, part("db", "sql", capacity)], lines,
    { requestsPerUser: 86_400, peakFactor: 1 }).nodes.db!;
  expect(db(60).breaksAt).toBeCloseTo(200, 8);
  expect(db(60.000001).breaksAt).toBeNull();
});

it.each([1, 100])("keeps a finite crossing for a tiny path beside %i calls per request", (calls) => {
  const lines = [line("f", "q", { calls }), line("q", "w"), line("w", "db"), line("f", "db", { calls: 1e-304 })];
  const r = run([...queued, sql], lines, { requestsPerUser: 86_400, peakFactor: 1 });
  expect(r.nodes.db!.breaksAt! / 1e306).toBeCloseTo(4, 8);
});

it.each([1e-20, 1e-306])("follows a late change of mix from %s writes per request", (calls) => {
  const branch = cappedBranch("a", "reads", 100, 100, 100);
  const components = [front, ...branch.components, writeThrough, part("db", "sql", 50)];
  const lines = branch.lines.map((l) => l.carries === "writes" ? { ...l, calls } : l);
  const r = run(components, [...lines, line("cache", "db")], { requestsPerUser: 86_400, peakFactor: 1 });
  // Half the second worker's capacity goes to writes when they equal the first worker's 100 reads.
  expect(r.nodes.db!.breaksAt! * calls).toBeCloseTo(100, 7);
});

it("finds the first crossing on a short rise before a later sustained overload", () => {
  const a = cappedBranch("a", "reads", 1, 100, 200);
  const b = cappedBranch("b", "writes", 5, 500, 200);
  const components = [front, ...a.components, ...b.components, writeThrough, part("db", "sql", 287),
    part("out", "queue"), part("end", "worker", 287)];
  const lines = [...a.lines, ...b.lines, line("cache", "db"), line("f", "db", { calls: 0.04 }),
    line("db", "out"), line("out", "end")];
  const { nodes } = run(components, lines, { requestsPerUser: 86_400, peakFactor: 2 });
  expect.soft(nodes.end!.breaksAt).toBeCloseTo(300, 7);
  expect.soft(nodes.end!.fallsBehindAt).toBeCloseTo(150, 7);
  expect.soft(nodes.db!.breaksAt).toBeCloseTo(150, 7);
});

it("finds the final worker's first overload between coarse demand samples", () => {
  const a = cappedBranch("a", "reads", 1, 80, 200);
  const b = cappedBranch("b", "writes", 5, 400, 200);
  const components = [front, ...a.components, ...b.components, writeThrough, part("db", "sql", 286),
    part("out", "queue"), part("end", "worker", 286)];
  const lines = [...a.lines, ...b.lines, line("cache", "db"), line("f", "db", { calls: 0.048 }),
    line("db", "out"), line("out", "end")];
  const end = run(components, lines, { requestsPerUser: 86_400, peakFactor: 2 }).nodes.end!;
  expect.soft(end.breaksAt).toBeCloseTo(207.69931, 5);
  expect.soft(end.fallsBehindAt).toBeCloseTo(103.84966, 5);
});

it("reroutes a balancer's entire share to the remaining server on failure", () => {
  const components = [front, balancer, servers[0], { ...servers[1], units: 2 }, { ...sql, units: 2 }];
  const lines = [line("f", "lb"), line("lb", "a", { share: 1 }), line("lb", "b"),
    line("a", "db"), line("b", "db")];
  const r = run(components, lines);
  expect(r.nodes.b!.peak.total).toBe(0);
  expect(r.singlePoints).toEqual([]);
  expect(run(components, lines.slice(0, -1)).singlePoints).toEqual(["a"]);
});

it("reroutes traffic through a nested balancer when its active server fails", () => {
  const components = [front, balancer, part("inner", "loadBalancer", null, 2),
    servers[0], { ...servers[1], units: 2 }, { ...sql, units: 2 }];
  const lines = [line("f", "lb"), line("lb", "inner"), line("inner", "a", { share: 1 }), line("inner", "b"),
    line("a", "db"), line("b", "db")];
  const r = run(components, lines);
  expect.soft(r.singlePoints).toEqual([]);
  expect.soft(r.targets.singlePoint).toEqual({ pass: true, id: null });
});

it("reroutes traffic when the only remaining server has an explicit zero share", () => {
  const components = [front, balancer, servers[0], { ...servers[1], units: 2 }, { ...sql, units: 2 }];
  const lines = [line("f", "lb"), line("lb", "a", { share: 1 }), line("lb", "b", { share: 0 }),
    line("a", "db"), line("b", "db")];
  const r = run(components, lines);
  expect.soft(r.singlePoints).toEqual([]);
  expect.soft(r.targets.singlePoint).toEqual({ pass: true, id: null });
});

it("breaks a tie after summing a hundred fractional lines in either order", () => {
  const parts = Array.from({ length: 100 }, (_, i) => part(String(i), "server"));
  const components = [front, ...parts, part("a", "sql", 100), part("b", "sql", 100)];
  const lines = [...parts.flatMap(({ id }) => [line("f", id, { calls: 0.1 }), line(id, "a")]),
    line("f", "b", { calls: 10 })];
  const demand = { users: 86_400, requestsPerUser: 1, peakFactor: 1, readShare: 1 };
  for (const r of [run(components, lines, demand), run([...components].reverse(), [...lines].reverse(), demand)]) {
    expect.soft(r.targets.fullest?.id).toBe("a");
  }
});

it("compares tied candidates to the actual maximum, including for the target limit", () => {
  const components = [front, ...["a", "b", "c"].map((id) => part(id, "server", 1))];
  const lines = ["a", "b", "c"].map((id, i) => line("f", id, { calls: 0.9 * (1 + i * 8e-10) }));
  const r = run(components, lines, { users: 1, requestsPerUser: 86_400, peakFactor: 1, readShare: 1 });
  expect(r.targets.fullest).toEqual({ id: "b", pass: false });
});

it.each([[5e-10, "a", "near"], [3e-9, "b", "over"]] as const)(
  "uses the same relative tolerance for limits and largest values at a difference of %s", (delta, id, status) => {
    const components = [part("f", "frontend"), part("a", "server", 1, 1, 1), part("b", "server", 1, 1, 1 + delta)];
    const lines = [line("f", "a"), line("f", "b", { calls: 1 + delta })];
    const load = { users: 1, requestsPerUser: 86_400, peakFactor: 1, readShare: 1 };
    const r = computeTraffic({ components, lines, load, targets: { maxPercent: 100, maxCost: 2 } }).result!;
    expect.soft(r.nodes.b!.status).toBe(status);
    expect.soft(r.targets.fullest).toEqual({ id, pass: id === "a" });
    expect.soft(r.targets.cost).toEqual({ id, pass: id === "a" });
  },
);

it("keeps SQL reachable by writes through a perfect cache after a server fails", () => {
  const r = run([front, { ...writeThrough, units: 2 }, servers[0], { ...sql, units: 2 }], [
    line("f", "cache"), line("cache", "db"), line("f", "a"), line("a", "db"),
  ]);
  expect(r.singlePoints).toEqual([]);
});

it("picks the half-percent higher price and fullness for both targets", () => {
  const r = run([front, part("a", "server", 100, 1, 100), part("b", "server", 100, 1, 100.50)],
    [line("f", "a"), line("f", "b", { calls: 1.005 })]);
  expect.soft(r.targets.cost?.id).toBe("b");
  expect.soft(r.targets.fullest?.id).toBe("b");
});

it("counts a one-unit CDN at the end of a path as a single point", () => {
  expect(run([front, part("cdn", "cdn")], [line("f", "cdn")]).singlePoints).toEqual(["cdn"]);
});
