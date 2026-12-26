import { expect, it } from "vitest";
import { CATALOG } from "@/core/catalog";
import { computeProject } from "@/core/costEngine";
import { emptyProject, kindForService } from "@/core/project";
import { computeTrafficProject } from "@/core/trafficProject";
import type { Project, ProjectEdge, ProjectNode, Workload } from "@/shared/types";

function part(id: string, kind: ProjectNode["kind"], options: Partial<ProjectNode> = {}): ProjectNode {
  return { id, kind, label: id, x: 0, y: 0, service: null, plan: "free", ...options };
}

function line(source: string, target: string, options: Partial<ProjectEdge> = {}): ProjectEdge {
  return { id: source + "-" + target, source, target, ...options };
}

function project(nodes: ProjectNode[], edges: ProjectEdge[], load: Partial<Workload> = {}): Project {
  const p = emptyProject();
  return { ...p, nodes, edges, workload: { ...p.workload, dau: 7_200, ...load },
    targets: { maxPercent: 90, maxCost: 600, noSinglePoint: true } };
}

function run(p: Project) {
  const { result, errors } = computeTrafficProject(p, CATALOG);
  if (!result) throw Error(errors.join(", "));
  return result;
}

const front = part("f", "frontend");
const server = part("s", "server");
const db = part("db", "sql", { service: "supabase" });
const lb = part("lb", "loadBalancer");
const cache = part("cache", "cache", { hitRate: 0.8 });
const chain = [line("f", "s"), line("s", "db")];

it.each([true, false])("prices the typed design with cache = %s", (cached) => {
  const servers = ["a", "b"].map((id) => part(id, "server", { capacity: 800, price: 70 }));
  const nodes = [
    { ...front, price: 20 }, part("gw", "apiGateway", { units: 2, capacity: 2000, price: 35 }),
    { ...lb, units: 2, capacity: 5000, price: 18 }, ...servers,
    part("db", "sql", { capacity: 500, price: 120 }), part("q", "queue", { capacity: 1000, price: 10 }),
    part("w", "worker", { units: 2, capacity: 50, price: 25 }),
  ];
  const edges = [line("f", "gw"), line("gw", "lb"), line("q", "w"), ...servers.flatMap(({ id }) => [
    line("lb", id), line(id, cached ? "cache" : "db"), line(id, "q", { calls: 0.05, carries: "writes" }),
  ])];
  if (cached) {
    nodes.push({ ...cache, capacity: 10_000, price: 50 });
    edges.push(line("cache", "db"));
  }
  const r = run(project(nodes, edges, { dau: 1_000_000 }));
  expect(r.nodes.db!.percent).toBeCloseTo(cached ? 83.33 : 231.48);
  expect(r.nodes.db!.status).toBe(cached ? "near" : "over");
  expect(r.nodes.db!.breaksAt).toBeCloseTo(cached ? 1_200_000 : 432_000);
  expect(r.firstToBreak).toEqual({ id: "db", breaksAt: r.nodes.db!.breaksAt });
  expect(r.totalCost).toBe(cached ? 496 : 446);
  expect(r.singlePoints).toEqual(cached ? ["cache", "db", "q"] : ["db", "q"]);
  expect(r.targets).toEqual({
    fullest: { pass: cached, id: "db" }, cost: { pass: true, id: "db" },
    singlePoint: { pass: false, id: cached ? "cache" : "db" },
  });
  expect(r.nodes.w!.peak.reads).toBe(0);
  expect(r.nodes.w!.peak.writes).toBeCloseTo(57.87);
  expect(r.nodes.w!.judgedPercent).toBeCloseTo(11.57);
});

it("compares peak speed and monthly plan use, pricing the free overage even when speed wins", () => {
  const check = (capacity: number) => run(project([front, server, { ...db, capacity }], chain));
  const r = check(500);
  expect(r.nodes.db).toMatchObject({ limit: { kind: "plan", meter: { id: "db-size" } }, status: "over", cost: 25 });
  expect(r.nodes.db!.percent).toBeCloseTo(172.8);
  expect(r.nodes.db!.breaksAt).toBeCloseTo(4166.66667);
  expect(r.targets.fullest).toEqual({ pass: false, id: "db" });
  const fast = check(1).nodes.db!;
  expect(fast.limit).toMatchObject({ kind: "speed", basis: "peak" });
  expect(fast.breaksAt).toBeCloseTo(864);
  expect(fast.cost).toBe(25);
});

it("matches computeProject for every service, both plans and five loads", () => {
  for (const service of CATALOG) for (const plan of ["free", "paid"] as const) {
    const node = part("t", kindForService(service.kind, service.id), { service: service.id, plan });
    for (const dau of [0, 123, 7_200, 43_200, 1_000_000]) {
      const viaServer = service.kind === "database" || service.kind === "llm";
      const p = viaServer ? project([front, server, node], [line("f", "s"), line("s", "t")], { dau })
        : service.kind === "frontend" ? project([node], [], { dau }) : project([front, node], [line("f", "t")], { dau });
      const expected = computeProject([node], p.workload, CATALOG).nodes[0];
      const actual = run(p).nodes.t!;
      if (service.kind === "frontend") {
        const routed = run(project([{ ...front, share: 1 }, { ...node, share: 0 }], [line("f", "t")], { dau }));
        expect(routed.nodes.t).toMatchObject({ percent: actual.percent, status: actual.status, cost: actual.cost,
          breaksAt: actual.breaksAt });
      }
      const label = [service.id, plan, dau].join(" ");
      expect(actual.status, label).toBe(({ calm: "ok", warn: "near", over: "over", none: "none" })[expected.status]);
      expect(actual.cost, label).toBeCloseTo(expected.cost, 8);
      if (expected.percent === null) expect(actual.percent, label).toBeNull();
      else expect(actual.percent, label).toBeCloseTo(expected.percent, 8);
      if (expected.breakingDau === null) expect(actual.breaksAt, label).toBeNull();
      else expect(actual.breaksAt, label).toBeCloseTo(expected.breakingDau, 8);
    }
  }
});

it("splits monthly usage across branches and units, filters reads and honors a zero price", () => {
  const p = project([front, lb, db, { ...db, id: "b" }], [line("f", "lb"), line("lb", "db"), line("lb", "b")]);
  expect(run(p).nodes.db!.percent).toBeCloseTo(86.4);
  p.edges[1].share = 0.75;
  expect(run(p).nodes.db!.percent).toBeCloseTo(129.6);
  const filtered = run(project([front, cache, db], [line("f", "cache"), line("cache", "db")]));
  expect(filtered.nodes.db!.percent).toBeCloseTo(172.8 * 0.36);
  const pair = project([front, server, { ...db, units: 2 }], chain);
  expect(run(pair).nodes.db!.percent).toBeCloseTo(86.4);
  pair.workload.dau *= 2;
  expect(run(pair).totalCost).toBe(50);
  pair.nodes[2].price = 0;
  expect(run(pair).nodes.db).toMatchObject({ cost: 0, status: "over" });
});

it("meters actual AI calls after a split, with explicit calls including zero taking precedence", () => {
  const llm = part("ai", "llm", { service: "gemini-flash" });
  const p = project([front, lb, server, part("b", "server"), llm], [
    line("f", "lb"), line("lb", "s"), line("lb", "b"), line("s", "ai"), line("b", "ai"),
  ], { tokensIn: 72, tokensOut: 51 });
  expect(run(p).nodes.ai!.meters[0].usage).toBeCloseTo(7200 * 3 * 30 * 72);
  p.edges[3].calls = 0;
  p.edges[4].calls = 2;
  expect(run(p).nodes.ai!.meters[1].usage).toBeCloseTo(7200 * 20 * 30 * 51);
  p.edges = [line("f", "lb"), line("lb", "ai"), line("lb", "s")];
  expect(run(p).nodes.ai!.average.total).toBeCloseTo(7200 * 1.5 / 86400);
  p.edges[1].calls = 4;
  expect(run(p).nodes.ai!.average.total).toBeCloseTo(7200 * 40 / 86400);
  p.workload.requestsPerUser = 0;
  expect(run(p).nodes.ai!.cost).toBe(0);
});

it("keeps fixed prices on disconnected, unknown, and unconfigured parts", () => {
  const p = project([front, server, { ...db, plan: "paid" }, part("__proto__", "worker", { service: "gone", price: 3 })],
    [line("f", "s")]);
  const r = run(p);
  expect(r.totalCost).toBe(28);
  expect(r.nodes.db).toMatchObject({ average: { total: 0 }, status: "ok", breaksAt: null, cost: 25 });
  expect(r.nodes.__proto__!.cost).toBe(3);
  expect(r.problems).toContainEqual({ kind: "unreached", ids: ["db"] });
  expect(r.nodes.s!.limit).toBeNull();
  expect(run(project([], [])).targets).toEqual({ fullest: null, cost: null, singlePoint: null });
  expect(run(project([front], [])).firstToBreak).toBeNull();
});

it("does not reroute an outage through a zero-call AI line", () => {
  const r = run(project([front, lb, server, part("ai", "llm")], [
    line("f", "lb"), line("lb", "s"), line("lb", "ai", { calls: 0 }), line("s", "ai"),
  ]));
  expect(r.singlePoints).toContain("s");
});

it("keeps inclusive plan boundaries and compares the budget with the sum", () => {
  const node = { ...server, service: "render" };
  const p = project([{ ...front, price: 400 }, node], [line("f", "s")], { dau: 6048 });
  expect(run(p).nodes.s!.status).toBe("near");
  p.workload.dau = 8640;
  expect(run(p).nodes.s).toMatchObject({ status: "near", cost: 0 });
  p.nodes[1].price = 401;
  expect(run(p).targets.cost).toEqual({ id: "s", pass: false });
  p.workload.requestsPerUser = 0;
  expect(run(p).nodes.s).toMatchObject({ status: "ok", breaksAt: null, cost: 401 });
});

it("bills one exact instance per unit even when requests per user per unit repeat", () => {
  const node = { ...server, plan: "paid" as const, service: "render", units: 3 };
  const p = project([front, node], [line("f", "s")], { dau: 103_680, requestsPerUser: 25 });
  const r = run(p);
  expect(r.nodes.s!.meters[0].usage).toBe(25_920_000);
  expect(r.totalCost).toBe(21);
  p.workload.dau++;
  expect(run(p).totalCost).toBe(42);
});

it("reports the bad saved field and rejects invalid billing inputs", () => {
  const p = project([front, server, db], chain);
  expect(computeTrafficProject({ ...p, workload: { ...p.workload, tokensIn: -1 } }, CATALOG)
    .errors.join(" ")).toContain("tokensIn");
  const service = CATALOG.find((s) => s.id === "supabase")!;
  const invalid = [{ ...service, paidPlan: { name: "Bad", basePrice: -1 } }];
  expect(computeTrafficProject(p, invalid).result).toBeNull();
});

it("keeps fixed costs in and behind cycles and withholds only uncertain targets", () => {
  const p = project([front, server, cache, { ...db, plan: "paid" }],
    [...chain, line("s", "cache"), line("cache", "s")]);
  const r = run(p);
  expect(r.problems).toContainEqual({ kind: "cycle", ids: ["cache", "db", "s"] });
  expect(r.nodes.db).toBeNull();
  expect(r.totalCost).toBe(25);
  expect(r.targets).toEqual({ fullest: null, cost: null, singlePoint: null });
  p.nodes[3].price = 4;
  expect(run(p).targets.cost).toEqual({ pass: true, id: "db" });
  p.nodes[3] = { ...db, service: "vercel", plan: "paid" };
  expect(run(p).targets.cost).toEqual({ pass: true, id: "db" });
  p.nodes[3].plan = "free";
  expect(run(p).targets.cost).toBeNull();
});

it("returns errors for invalid inputs and numeric overflow", () => {
  for (const bad of [null, {}, { ...emptyProject(), version: 2 }, project([front, front], []),
    project([{ ...front, price: -1 }], []), project([front], [], { tokensIn: NaN }),
    project([front, part("ai", "llm")], [line("f", "ai")], { requestsPerUser: Number.MIN_VALUE })]) {
    const r = computeTrafficProject(bad as Project, CATALOG);
    expect(r.result).toBeNull();
    expect(r.errors.length).toBeGreaterThan(0);
  }
});

it("finds the plan crossing after a worker caps one branch, or no crossing at all", () => {
  const p = project([front, part("q", "queue"), part("w", "worker", { capacity: 0.6 }), db],
    [line("f", "q"), line("q", "w"), line("w", "db"), line("f", "db", { calls: 0.25 })],
    { dau: 100, requestsPerUser: 864 });
  const r = run(p);
  let users = 0;
  while (users < 500 && run({ ...p, workload: { ...p.workload, dau: users } }).nodes.db!.percent! < 100) users++;
  expect(users).toBe(146);
  expect(Math.ceil(r.nodes.db!.breaksAt!)).toBe(users);
  p.edges = p.edges.slice(0, 3);
  expect(run(p).nodes.db!.breaksAt).toBeNull();
  p.nodes[2].service = "supabase";
  const worker = run(p).nodes.w!;
  expect(worker.limit).toMatchObject({ kind: "speed", basis: "average" });
  expect(worker.percent).toBeCloseTo(500 / 0.6);
  expect(worker.judgedPercent).toBeCloseTo(100 / 0.6);
  p.nodes[2].capacity = 2;
  expect(run(p).nodes.w!.limit?.kind).toBe("plan");
});

it("is order independent, finite and monotone, with accurate first crossings on 300 seeded designs", () => {
  let seed = 7365;
  function random(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
  }
  for (let trial = 0; trial < 300; trial++) {
    const nodes = [front, lb];
    const edges = [line("f", "lb")];
    for (let i = 0; i < 2 + random(6); i++) {
      const service = CATALOG[random(CATALOG.length)];
      const id = String(i);
      nodes.push(part(id, service.kind === "frontend" ? "cdn" : kindForService(service.kind, service.id), {
        units: random(3) + 1, capacity: random(100) + 1, hitRate: random(100) / 100,
        service: service.id, plan: random(2) ? "free" : "paid",
      }));
      edges.push(line(nodes[random(nodes.length - 2) + 1].id, id));
      // Keep each crossing inside the saved project's 10M-user range even after nested AI calls.
      edges.push(line("f", id, { calls: 0.25 }));
      if (i && random(2)) edges.push(line("0", id, { calls: 0.5 }));
    }
    const p = project(nodes, edges, { dau: random(500_000) + 1, requestsPerUser: 100 + random(200) });
    const a = run(p);
    expect(a.totalCost).toBe(Object.values(a.nodes).reduce((sum, n) => sum + n!.cost, 0));
    expect(run({ ...p, nodes: [...nodes].reverse(), edges: [...edges].reverse() })).toEqual(a);
    const more = run({ ...p, workload: { ...p.workload, dau: p.workload.dau * 2 } });
    for (const { id } of nodes) {
      const n = a.nodes[id]!;
      for (const v of [n.percent, n.judgedPercent, n.cost, n.breaksAt, n.average.total, n.peak.total]) {
        if (v !== null) expect(Number.isFinite(v) && v >= 0).toBe(true);
      }
      expect(more.nodes[id]!.cost).toBeGreaterThanOrEqual(n.cost);
      expect(more.nodes[id]!.percent ?? 0).toBeGreaterThanOrEqual(n.percent ?? 0);
      if (n.breaksAt !== null) {
        const at = run({ ...p, workload: { ...p.workload, dau: n.breaksAt } });
        expect(Math.abs(at.nodes[id]!.judgedPercent! - 100)).toBeLessThan(0.1);
      }
    }
  }
});

it("handles 200 parts and 400 lines in under 100 ms", () => {
  const nodes = [front, ...Array.from({ length: 199 }, (_, i) => ({ ...db, id: String(i), capacity: i + 1 }))];
  const edges = nodes.slice(1).map(({ id }) => line("f", id));
  for (let i = 0; edges.length < 400; i++) edges.push(line(String(i % 99), String(99 + i % 100)));
  const p = project(nodes, edges);
  const start = performance.now();
  const r = run(p);
  expect(performance.now() - start).toBeLessThan(100);
  expect(Object.keys(r.nodes)).toHaveLength(200);
  expect(r.lines).toHaveLength(400);
});
