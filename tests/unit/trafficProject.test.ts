import { fastest } from "../fastest";
import { formatPercent } from "@/core/format";
import { expect, it } from "vitest";
import { CATALOG } from "@/core/catalog";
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

it("identifies parallel AI calls and every line with a calculated source around a cycle", () => {
  const p = project([front, server, cache, db, part("__proto__", "llm"), part("end", "worker")], [
    line("f", "__proto__", { id: "__proto__", calls: 2 }),
    line("f", "__proto__", { id: "default" }),
    line("f", "s"), line("s", "cache"), line("cache", "s"), line("s", "db"), line("db", "end"),
  ], { dau: 86_400, requestsPerUser: 8, aiCallsPerUser: 3, peakFactor: 2 });
  const r = run(p);
  expect(r.problems).toContainEqual({ kind: "cycle", ids: ["cache", "db", "end", "s"] });
  expect(r.lines).toHaveLength(3);
  expect(r.lines).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "__proto__", from: "f", to: "__proto__", average: expect.objectContaining({ total: 16 }) }),
    expect.objectContaining({ id: "default", from: "f", to: "__proto__", average: expect.objectContaining({ total: 3 }) }),
    expect.objectContaining({ id: "f-s", from: "f", to: "s", average: expect.objectContaining({ total: 8 }) }),
  ]));
  expect(run({ ...p, edges: p.edges.toReversed() })).toEqual(r);
});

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

// Frozen before removing the original calculator. Each row holds status, cost, percent and breaking DAU.
const baseline: Record<string, [string, number, number | null, number | null]> = {
  "vercel free 0": ["calm", 0, 0, 6666.666666666667],
  "vercel free 123": ["calm", 0, 1.8449999999999998, 6666.666666666667],
  "vercel free 7200": ["over", 20, 107.99999999999999, 6666.666666666667],
  "vercel free 43200": ["over", 20, 648, 6666.666666666667],
  "vercel free 1000000": ["over", 20, 14999.999999999996, 6666.666666666667],
  "vercel paid 0": ["none", 20, null, null],
  "vercel paid 123": ["none", 20, null, null],
  "vercel paid 7200": ["none", 20, null, null],
  "vercel paid 43200": ["none", 20, null, null],
  "vercel paid 1000000": ["none", 20, null, null],
  "cloudflare-pages free 0": ["none", 0, null, null],
  "cloudflare-pages free 123": ["none", 0, null, null],
  "cloudflare-pages free 7200": ["none", 0, null, null],
  "cloudflare-pages free 43200": ["none", 0, null, null],
  "cloudflare-pages free 1000000": ["none", 0, null, null],
  "cloudflare-pages paid 0": ["none", 5, null, null],
  "cloudflare-pages paid 123": ["none", 5, null, null],
  "cloudflare-pages paid 7200": ["none", 5, null, null],
  "cloudflare-pages paid 43200": ["none", 5, null, null],
  "cloudflare-pages paid 1000000": ["none", 5, null, null],
  "render free 0": ["calm", 0, 0, 8640],
  "render free 123": ["calm", 0, 1.4236111111111112, 8640],
  "render free 7200": ["warn", 0, 83.33333333333334, 8640],
  "render free 43200": ["over", 7, 500, 8640],
  "render free 1000000": ["over", 168, 11574.074074074075, 8640],
  "render paid 0": ["none", 7, null, null],
  "render paid 123": ["none", 7, null, null],
  "render paid 7200": ["none", 7, null, null],
  "render paid 43200": ["none", 7, null, null],
  "render paid 1000000": ["none", 168, null, null],
  "vercel-functions free 0": ["calm", 0, 0, 1666.6666666666667],
  "vercel-functions free 123": ["calm", 0, 7.380000000000001, 1666.6666666666667],
  "vercel-functions free 7200": ["over", 20, 432, 1666.6666666666667],
  "vercel-functions free 43200": ["over", 20, 2592, 1666.6666666666667],
  "vercel-functions free 1000000": ["over", 360, 60000, 1666.6666666666667],
  "vercel-functions paid 0": ["none", 20, null, null],
  "vercel-functions paid 123": ["none", 20, null, null],
  "vercel-functions paid 7200": ["none", 20, null, null],
  "vercel-functions paid 43200": ["none", 20, null, null],
  "vercel-functions paid 1000000": ["none", 360, null, null],
  "supabase free 0": ["calm", 0, 0, 4166.666666666666],
  "supabase free 123": ["calm", 0, 2.9520000000000004, 4166.666666666666],
  "supabase free 7200": ["over", 25, 172.8, 4166.666666666666],
  "supabase free 43200": ["over", 25, 1036.8, 4166.666666666666],
  "supabase free 1000000": ["over", 70.5, 24000, 4166.666666666666],
  "supabase paid 0": ["calm", 25, 0, 66666.66666666666],
  "supabase paid 123": ["calm", 25, 0.18450000000000003, 66666.66666666666],
  "supabase paid 7200": ["calm", 25, 10.8, 66666.66666666666],
  "supabase paid 43200": ["calm", 25, 64.8, 66666.66666666666],
  "supabase paid 1000000": ["over", 70.5, 1500, 66666.66666666666],
  "neon free 0": ["calm", 0, 0, 8333.333333333332],
  "neon free 123": ["calm", 0, 1.4760000000000002, 8333.333333333332],
  "neon free 7200": ["warn", 0, 86.4, 8333.333333333332],
  "neon free 43200": ["over", 39.974399999999996, 518.4, 8333.333333333332],
  "neon free 1000000": ["over", 925.3333333333334, 12000, 8333.333333333332],
  "neon paid 0": ["none", 0, null, null],
  "neon paid 123": ["none", 0.11381600000000001, null, null],
  "neon paid 7200": ["none", 6.6624, null, null],
  "neon paid 43200": ["none", 39.974399999999996, null, null],
  "neon paid 1000000": ["none", 925.3333333333334, null, null],
  "upstash-redis free 0": ["calm", 0, 0, 8333.333333333334],
  "upstash-redis free 123": ["calm", 0, 1.476, 8333.333333333334],
  "upstash-redis free 7200": ["warn", 0, 86.4, 8333.333333333334],
  "upstash-redis free 43200": ["over", 5.184000000000001, 518.4, 8333.333333333334],
  "upstash-redis free 1000000": ["over", 120, 12000, 8333.333333333334],
  "upstash-redis paid 0": ["none", 0, null, null],
  "upstash-redis paid 123": ["none", 0.014760000000000002, null, null],
  "upstash-redis paid 7200": ["none", 0.8640000000000001, null, null],
  "upstash-redis paid 43200": ["none", 5.184000000000001, null, null],
  "upstash-redis paid 1000000": ["none", 120, null, null],
  "gemini-flash free 0": ["none", 0, null, null],
  "gemini-flash free 123": ["none", 38.191500000000005, null, null],
  "gemini-flash free 7200": ["none", 2235.6, null, null],
  "gemini-flash free 43200": ["none", 13413.6, null, null],
  "gemini-flash free 1000000": ["none", 310500, null, null],
  "gemini-flash paid 0": ["none", 0, null, null],
  "gemini-flash paid 123": ["none", 38.191500000000005, null, null],
  "gemini-flash paid 7200": ["none", 2235.6, null, null],
  "gemini-flash paid 43200": ["none", 13413.6, null, null],
  "gemini-flash paid 1000000": ["none", 310500, null, null],
  "gemini-flash-lite free 0": ["none", 0, null, null],
  "gemini-flash-lite free 123": ["none", 10.9593, null, null],
  "gemini-flash-lite free 7200": ["none", 641.52, null, null],
  "gemini-flash-lite free 43200": ["none", 3849.12, null, null],
  "gemini-flash-lite free 1000000": ["none", 89100, null, null],
  "gemini-flash-lite paid 0": ["none", 0, null, null],
  "gemini-flash-lite paid 123": ["none", 10.9593, null, null],
  "gemini-flash-lite paid 7200": ["none", 641.52, null, null],
  "gemini-flash-lite paid 43200": ["none", 3849.12, null, null],
  "gemini-flash-lite paid 1000000": ["none", 89100, null, null],
  "openai-nano free 0": ["none", 0, null, null],
  "openai-nano free 123": ["none", 5.92245, null, null],
  "openai-nano free 7200": ["none", 346.68, null, null],
  "openai-nano free 43200": ["none", 2080.08, null, null],
  "openai-nano free 1000000": ["none", 48150, null, null],
  "openai-nano paid 0": ["none", 0, null, null],
  "openai-nano paid 123": ["none", 5.92245, null, null],
  "openai-nano paid 7200": ["none", 346.68, null, null],
  "openai-nano paid 43200": ["none", 2080.08, null, null],
  "openai-nano paid 1000000": ["none", 48150, null, null],
  "claude-haiku free 0": ["none", 0, null, null],
  "claude-haiku free 123": ["none", 2.5461, null, null],
  "claude-haiku free 7200": ["none", 149.04000000000002, null, null],
  "claude-haiku free 43200": ["none", 894.24, null, null],
  "claude-haiku free 1000000": ["none", 20700, null, null],
  "claude-haiku paid 0": ["none", 0, null, null],
  "claude-haiku paid 123": ["none", 2.5461, null, null],
  "claude-haiku paid 7200": ["none", 149.04000000000002, null, null],
  "claude-haiku paid 43200": ["none", 894.24, null, null],
  "claude-haiku paid 1000000": ["none", 20700, null, null],
};

it("matches the original prices and limits for every service, both plans and five loads", () => {
  for (const service of CATALOG) for (const plan of ["free", "paid"] as const) {
    const node = part("t", kindForService(service.kind, service.id), { service: service.id, plan });
    for (const dau of [0, 123, 7_200, 43_200, 1_000_000]) {
      const viaServer = service.kind === "database" || service.kind === "llm";
      const p = viaServer ? project([front, server, node], [line("f", "s"), line("s", "t")], { dau })
        : service.kind === "frontend" ? project([node], [], { dau }) : project([front, node], [line("f", "t")], { dau });
      const actual = run(p).nodes.t!;
      if (service.kind === "frontend") {
        const routed = run(project([{ ...front, share: 1 }, { ...node, share: 0 }], [line("f", "t")], { dau }));
        expect(routed.nodes.t).toMatchObject({ percent: actual.percent, status: actual.status, cost: actual.cost,
          breaksAt: actual.breaksAt });
      }
      const label = [service.id, plan, dau].join(" ");
      const [status, cost, percent, breakingDau] = baseline[label];
      expect(actual.status, label).toBe(({ calm: "ok", warn: "near", over: "over", none: "none" } as Record<string, string>)[status]);
      expect(actual.cost, label).toBeCloseTo(cost, 8);
      if (percent === null) expect(actual.percent, label).toBeNull();
      else expect(actual.percent, label).toBeCloseTo(percent, 8);
      if (breakingDau === null) expect(actual.breaksAt, label).toBeNull();
      else expect(actual.breaksAt, label).toBeCloseTo(breakingDau, 8);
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
  expect(r.uncertainCost).toBe(true);
  expect(r.targets).toEqual({ fullest: null, cost: null, singlePoint: null });
  p.nodes[3].price = 4;
  expect(run(p).uncertainCost).toBe(false);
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

it("handles 200 parts and 400 lines in under 50 ms", () => {
  const nodes = [front, ...Array.from({ length: 199 }, (_, i) => ({ ...db, id: String(i), capacity: i + 1 }))];
  const edges = nodes.slice(1).map(({ id }) => line("f", id));
  for (let i = 0; edges.length < 400; i++) edges.push(line(String(i % 99), String(99 + i % 100)));
  const p = project(nodes, edges);
  const { result: r, elapsed } = fastest(() => run(p));
  expect(elapsed).toBeLessThan(50);
  expect(Object.keys(r.nodes)).toHaveLength(200);
  expect(r.lines).toHaveLength(400);
});

it("still identifies the fullest part when no percentage is set", () => {
  const p = project([front, server, db], chain);
  p.targets.maxPercent = null;
  const result = run(p);
  expect(result.fullestId).toBe("db");
  expect(result.targets.fullest).toBeNull();
});

it.each([[3, 1], [1, 3], [6, 1], [7, 1], [9, 1]])(
  "keeps %i functions with %i units free at exactly one million calls each", (count, units) => {
    const functions = Array.from({ length: count }, (_, i) =>
      part(String(i), "serverless", { service: "vercel-functions", units }));
    const p = project([front, lb, ...functions], [line("f", "lb"), ...functions.map(n => line("lb", n.id))],
      { dau: count * units * 1_000_000 / 600 });
    p.targets = { ...p.targets, maxCost: 0, maxPercent: 100 };
    const r = run(p);
    for (const { id } of functions) {
      const node = r.nodes[id]!;
      expect(node.meters[0].usage).toBeCloseTo(1_000_000, 6);
      expect(formatPercent(node.percent!)).toBe("100%");
      expect(node.status).toBe("near");
    }
    expect(r.totalCost).toBe(0);
    expect(r.targets.cost?.pass).toBe(true);
    expect(r.targets.fullest?.pass).toBe(true);
  },
);

it("charges for one invocation beyond the free plan", () => {
  const p = project([front, { ...server, service: "vercel-functions" }], [line("f", "s")],
    { dau: 1_000_001 / 600 });
  p.targets.maxCost = 0;
  p.targets.maxPercent = 100;
  const r = run(p);
  expect(r.nodes.s).toMatchObject({ status: "over", cost: 20 });
  expect(formatPercent(r.nodes.s!.percent!)).toBe("101%");
  expect(r.targets.cost?.pass).toBe(false);
  expect(r.targets.fullest?.pass).toBe(false);
});

const queue = part("q", "queue");
const worker = part("w", "worker", { capacity: 3 });
const queued = [line("f", "q"), line("q", "w")];

it("keeps today's speed limit separate from the first plan crossing", () => {
  const r = run(project([front, queue, worker, { ...server, service: "render", capacity: 4 }],
    [...queued, line("w", "s")], { dau: 4320 }));
  expect(r.nodes.s).toMatchObject({ percent: 75, limit: { kind: "speed" },
    breakLimit: { kind: "plan", meter: { runsOutOf: "server capacity" } } });
  expect(r.firstToBreak?.id).toBe("s");
  expect(r.firstToBreak?.breaksAt).toBeCloseTo(8640);
});

it("judges a queue-fed worker against the 90% target by average", () => {
  const r = run(project([front, queue, worker], queued, { dau: 8640 }));
  expect(r.nodes.w!.judgedPercent).toBeCloseTo(66.67);
  expect(r.nodes.w!.percent).toBeCloseTo(333.33);
  expect(r.targets.fullest).toEqual({ id: "w", pass: true });
});

it("uses routed calls in formulas and resolves ties by id regardless of save order", () => {
  const pair = ["b", "a"].map(id => part(id, "server", { service: "render" }));
  const p = project([front, lb, ...pair], [line("f", "lb"), line("lb", "b"), line("lb", "a")]);
  for (const r of [run(p), run({ ...p, nodes: p.nodes.reverse(), edges: p.edges.reverse() })]) {
    expect(r.nodes.a!.meters[0].formula).toBe("72,000 requests/day × 30 days = 2.2M requests");
    expect(r.fullestId).toBe("a");
    expect(r.firstToBreak?.id).toBe("a");
  }
});

it("keeps the first id when split calls differ only by rounding noise", () => {
  const pair = ["b", "a"].map(id => part(id, "server", { service: "render" }));
  for (const calls of [[0.3], [0.1, 0.2]]) {
    const r = run(project([front, ...pair], [line("f", "a", { calls: 0.3 }),
      ...calls.map((calls, i) => line("f", "b", { id: String(i), calls }))]));
    for (const id of ["a", "b"]) expect(r.nodes[id]!.breaksAt).toBeCloseTo(28_800);
    expect(r.firstToBreak?.id).toBe("a");
  }
});

it("names speed when it ties a plan within rounding tolerance", () => {
  const r = run(project([front, { ...server, service: "render", capacity: 10.000000000000002 }], [line("f", "s")]));
  expect(r.nodes.s!.breaksAt).toBeCloseTo(8640);
  expect(r.nodes.s!.breakLimit?.kind).toBe("speed");
  expect(r.nodes.s!.limit?.kind).toBe("speed");
});
