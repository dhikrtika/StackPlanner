import { describe, expect, it } from "vitest";
import { CATALOG } from "@/core/catalog";
import {
  computeNode,
  formatQuantity,
  monthlyDrivers,
  statusFor,
  type Catalog,
  type NodeInput,
} from "@/core/costEngine";
import { emptyProject, kindForService } from "@/core/project";
import { computeTrafficProject } from "@/core/trafficProject";
import type { Workload } from "@/shared/types";

/**
 * A test-only catalog tuned so the "Study buddy" sample (design/content/sample-data.md)
 * comes out exactly: $66.40 at 5,000 DAU, $1.66 at 200 DAU, ≈ $1,240 at 100k DAU.
 * At 5,000 DAU: 3,000,000 requests, 450,000 AI calls, 360M input and 135M output tokens a month.
 */
const SAMPLE_CATALOG: Catalog = [
  {
    id: "web-host",
    name: "Web host",
    kind: "frontend",
    freePlan: "Hobby",
    paidPlan: { name: "Pro", basePrice: 20 },
    meters: [
      {
        id: "bandwidth",
        label: "Bandwidth",
        unit: "GB",
        driver: "requests",
        perDriver: 34 / 3_000_000,
        assumption: "test",
        freeLimit: 100,
        paid: { type: "metered", included: Infinity, price: 0, per: 1 },
      },
    ],
    sourceUrl: "https://example.com/web",
    checkedAt: "2026-12-20",
  },
  {
    id: "api-host",
    name: "API host",
    kind: "backend",
    freePlan: "Free",
    paidPlan: { name: "Paid", basePrice: 0 },
    meters: [
      {
        id: "hours",
        label: "Instance hours",
        unit: "hours",
        driver: "requests",
        perDriver: 615 / 3_000_000,
        assumption: "test",
        freeLimit: 750,
        paid: { type: "instances", price: 7, per: 243 },
      },
    ],
    sourceUrl: "https://example.com/api",
    checkedAt: "2026-12-20",
  },
  {
    id: "postgres",
    name: "Postgres host",
    kind: "database",
    freePlan: "Free",
    paidPlan: { name: "Pro", basePrice: 25 },
    meters: [
      {
        id: "db-size",
        label: "Database size",
        unit: "MB",
        driver: "requests",
        perDriver: 670 / 3_000_000,
        assumption: "test",
        freeLimit: 500,
        paid: { type: "metered", included: 8_000, price: 0.125, per: 1_000 },
      },
    ],
    sourceUrl: "https://example.com/db",
    checkedAt: "2026-12-20",
  },
  {
    id: "cache",
    name: "Cache",
    kind: "database",
    freePlan: "Free",
    paidPlan: { name: "Pay as you go", basePrice: 0 },
    meters: [
      {
        id: "commands",
        label: "Commands",
        unit: "commands",
        driver: "requests",
        perDriver: 205_000 / 3_000_000,
        assumption: "test",
        freeLimit: 500_000,
        paid: { type: "metered", included: 0, price: 0.2, per: 100_000 },
      },
    ],
    sourceUrl: "https://example.com/cache",
    checkedAt: "2026-12-20",
  },
  {
    id: "ai",
    name: "Flash AI",
    kind: "llm",
    paidPlan: { name: "Paid", basePrice: 0 },
    meters: [
      {
        id: "tokens-in",
        label: "Input tokens",
        unit: "tokens",
        driver: "tokensIn",
        perDriver: 1,
        assumption: "test",
        paid: { type: "metered", included: 0, price: 0.04, per: 1_000_000 },
      },
      {
        id: "tokens-out",
        label: "Output tokens",
        unit: "tokens",
        driver: "tokensOut",
        perDriver: 1,
        assumption: "test",
        paid: { type: "metered", included: 0, price: 0.2, per: 1_000_000 },
      },
    ],
    sourceUrl: "https://example.com/ai",
    checkedAt: "2026-12-20",
  },
];

const STUDY_BUDDY: NodeInput[] = [
  { id: "web", service: "web-host", plan: "free" },
  { id: "api", service: "api-host", plan: "free" },
  { id: "db", service: "postgres", plan: "free" },
  { id: "cache", service: "cache", plan: "free" },
  { id: "ai", service: "ai", plan: "paid" },
];

const workload = (dau: number): Workload => ({
  dau,
  requestsPerUser: 20,
  aiCallsPerUser: 3,
  tokensIn: 800,
  tokensOut: 300,
  peakFactor: 5,
  readShare: 0.8,
});

function routed(inputs: NodeInput[], dau: number, catalog = SAMPLE_CATALOG) {
  const nodes = inputs.map(n => ({
    ...n, label: n.id, x: 0, y: 0, kind: kindForService(catalog.find(s => s.id === n.service)!.kind, n.service),
  }));
  const edges = nodes.slice(1).map(n => ({ id: n.id, source: nodes[0].id, target: n.id }));
  const { result, errors } = computeTrafficProject({ ...emptyProject(), nodes, edges, workload: workload(dau) }, catalog);
  if (!result) throw Error(errors.join(", "));
  return result;
}

const byId = (result: ReturnType<typeof routed>, id: string) => result.nodes[id]!;

describe("monthly traffic", () => {
  it("turns DAU and the four assumptions into monthly totals (30-day month)", () => {
    expect(monthlyDrivers(workload(5_000))).toEqual({
      requests: 3_000_000,
      aiCalls: 450_000,
      tokensIn: 360_000_000,
      tokensOut: 135_000_000,
    });
  });
});

describe("Study buddy at 5,000 DAU", () => {
  const result = routed(STUDY_BUDDY, 5_000);

  it("costs $66.40 a month", () => {
    expect(result.totalCost).toBeCloseTo(66.4, 6);
  });

  it("gives each node the sample's percent, status and cost", () => {
    const rows = ["web", "api", "db", "cache", "ai"].map((id) => {
      const n = byId(result, id);
      return [id, n.percent === null ? null : Math.round(n.percent), n.status, Number(n.cost.toFixed(2))];
    });
    expect(rows).toEqual([
      ["web", 34, "ok", 0],
      ["api", 82, "near", 0],
      ["db", 134, "over", 25],
      ["cache", 41, "ok", 0],
      ["ai", null, "none", 41.4],
    ]);
  });

  it("names the database as the bottleneck, breaking at about 3,700 DAU", () => {
    expect(result.targets.fullest?.id).toBe("db");
    expect(result.targets.fullest?.pass).toBe(false);
    expect(result.firstToBreak?.id).toBe("db");
    expect(result.firstToBreak?.breaksAt).toBeCloseTo(5_000 / 1.34, 6);
    expect(Math.round(result.firstToBreak!.breaksAt / 100) * 100).toBe(3_700);
  });
});

describe("Study buddy at 200 DAU", () => {
  const result = routed(STUDY_BUDDY, 200);

  it("costs $1.66, all of it AI", () => {
    expect(result.totalCost.toFixed(2)).toBe("1.66");
    expect(byId(result, "ai").cost).toBeCloseTo(result.totalCost, 9);
  });

  it("raises no alert, but still knows the database breaks first", () => {
    expect(result.targets.fullest?.pass).toBe(true);
    expect(result.firstToBreak?.id).toBe("db");
    expect(result.firstToBreak?.breaksAt).toBeCloseTo(5_000 / 1.34, 6);
  });

  it("keeps every capped node calm", () => {
    const statuses = Object.values(result.nodes).filter(n => n!.percent !== null).map(n => n!.status);
    expect(statuses).toEqual(["ok", "ok", "ok", "ok"]);
  });
});

describe("Study buddy at 100,000 DAU", () => {
  const result = routed(STUDY_BUDDY, 100_000);

  it("costs about $1,240 a month", () => {
    expect(Math.abs(result.totalCost - 1_240)).toBeLessThan(1_240 * 0.01);
  });

  it("puts the API, database and cache over their free tier, with the database still the bottleneck", () => {
    for (const id of ["api", "db", "cache"]) expect(byId(result, id).status).toBe("over");
    expect(result.targets.fullest?.id).toBe("db");
  });

  it("prices over-limit free nodes at what their paid plan would cost", () => {
    // 13,400 MB on Pro: $25 + 5.4 GB over 8 GB × $0.125
    expect(byId(result, "db").cost).toBeCloseTo(25.675, 6);
    // 12,300 instance hours / 243 per instance → 51 instances × $7
    expect(byId(result, "api").cost).toBe(357);
    // 4.1M commands × $0.20 / 100K
    expect(byId(result, "cache").cost).toBeCloseTo(8.2, 6);
  });
});

describe("edge cases", () => {
  it("an unconfigured node costs nothing and has no status", () => {
    const n = computeNode({ id: "x", service: null, plan: "free" }, workload(5_000), SAMPLE_CATALOG);
    expect(n).toMatchObject({ service: null, status: "none", cost: 0, percent: null, breakingDau: null });
  });

  it("a service id that's no longer in the catalog counts as unconfigured", () => {
    const n = computeNode({ id: "x", service: "gone", plan: "free" }, workload(5_000), SAMPLE_CATALOG);
    expect(n.service).toBeNull();
  });

  it("the paid plan charges its base price even under the free limit", () => {
    const n = computeNode({ id: "db", service: "postgres", plan: "paid" }, workload(200), SAMPLE_CATALOG);
    expect(n.cost).toBe(25);
    expect(n.percent).toBeCloseTo((26.8 / 8_000) * 100, 6);
  });

  it("a service without a free plan is always priced as paid", () => {
    const n = computeNode({ id: "ai", service: "ai", plan: "free" }, workload(5_000), SAMPLE_CATALOG);
    expect(n.plan).toBe("paid");
    expect(n.cost).toBeCloseTo(41.4, 6);
  });

  it("works at 0 DAU: no cost, but the breaking point is still known", () => {
    const result = routed(STUDY_BUDDY, 0);
    expect(result.totalCost).toBe(0);
    expect(Object.values(result.nodes).every(n => !n!.percent)).toBe(true);
    expect(result.firstToBreak?.id).toBe("db");
    expect(result.firstToBreak?.breaksAt).toBeCloseTo(5_000 / 1.34, 6);
  });

  it("the first node wins a tie for bottleneck", () => {
    const twins: NodeInput[] = [
      { id: "a", service: "postgres", plan: "free" },
      { id: "b", service: "postgres", plan: "free" },
    ];
    expect(routed([STUDY_BUDDY[0], ...twins], 5_000).firstToBreak?.id).toBe("a");
  });

  it("explains a meter as a chain from DAU to usage", () => {
    const n = computeNode({ id: "db", service: "postgres", plan: "free" }, workload(5_000), SAMPLE_CATALOG);
    expect(n.meters[0].formula).toBe("5,000 daily users × 20 requests × 30 days × 0.000223 MB = 670 MB");
  });

  it.each([
    [null, "none"],
    [0, "calm"],
    [69.9, "calm"],
    [70 - 1e-10, "warn"],
    [70, "warn"],
    [100, "warn"],
    [100.1, "over"],
  ] as const)("status for %s%% is %s", (percent, status) => {
    expect(statusFor(percent)).toBe(status);
  });
});

describe("real catalog", () => {
  it("has 8–12 services covering all four node kinds, with unique ids", () => {
    expect(CATALOG.length).toBeGreaterThanOrEqual(8);
    expect(CATALOG.length).toBeLessThanOrEqual(12);
    expect(new Set(CATALOG.map((s) => s.id)).size).toBe(CATALOG.length);
    expect(new Set(CATALOG.map((s) => s.kind))).toEqual(new Set(["frontend", "backend", "database", "llm"]));
  });

  it.each(CATALOG.map((s) => [s.id, s] as const))("%s has an https source and a checked date", (_id, s) => {
    expect(new URL(s.sourceUrl).protocol).toBe("https:");
    expect(s.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(s.meters.length).toBeGreaterThan(0);
  });

  it("gives every node of the sample stack a finite, non-negative cost from 100 to 1M DAU", () => {
    const stack: NodeInput[] = CATALOG.map((s) => ({ id: s.id, service: s.id, plan: "free" }));
    for (const dau of [100, 5_000, 1_000_000]) {
      for (const n of Object.values(routed(stack, dau, CATALOG).nodes)) {
        expect(Number.isFinite(n!.cost) && n!.cost >= 0).toBe(true);
      }
    }
  });
  it("prices Gemini 3.8 Flash at $310.50 a month for 1,000 DAU (72M in, 27M out)", () => {
    const n = computeNode({ id: "ai", service: "gemini-flash", plan: "paid" }, workload(1_000), CATALOG);
    expect(n.cost).toBeCloseTo(310.5, 6);
    const note = CATALOG.find((s) => s.id === "gemini-flash")?.note ?? "";
    for (const part of ["$1.50", "$7.50", "$0.75", "$3.75", "1 Jan 2027", "31 Dec 2026"]) {
      expect(note).toContain(part);
    }
  });
});

describe("quantities", () => {
  it.each([
    [670, "MB", "670 MB"],
    [12_000, "MB", "12 GB"],
    [2_500_000, "MB", "2.5 TB"],
    [3_000_000, "requests", "3M requests"],
    [5_184_000, "requests", "5.2M requests"],
    [99_000, "commands", "99,000 commands"],
    [0.5, "GB", "0.5 GB"],
  ])("formatQuantity(%s, %s) = %s", (value, unit, expected) => {
    expect(formatQuantity(value, unit)).toBe(expected);
  });
});

it("keeps unlimited Pages usage uncapped even on Free", () => {
  const result = computeNode({ id: "web", service: "cloudflare-pages", plan: "free" }, workload(5000), CATALOG);
  expect(result).toMatchObject({ percent: null, status: "none", limitingMeter: null, breakingDau: null, cost: 0 });
  expect(result.meters[0]).toMatchObject({ limit: null, percent: null });
  expect(result.meters[0].usage).toBeGreaterThan(0);
});

it.each([
  ["api-host", 486, 14],
  ["postgres", 8000, 0],
] as const)("ignores rounding noise but charges real excess for %s", (service, limit, expected) => {
  const meter = SAMPLE_CATALOG.find(s => s.id === service)!.meters[0];
  const cost = (usage: number) => computeNode({ id: "s", service, plan: "paid" }, workload(1),
    SAMPLE_CATALOG, usage / meter.perDriver / 30).meters[0].paidCost;
  expect(cost(limit * (1 + 1e-10))).toBe(expected);
  expect(cost(limit + 1)).toBeGreaterThan(expected);
});

it("uses the same boundary for a paid usage credit", () => {
  const cost = (usage: number) => computeNode({ id: "s", service: "vercel-functions", plan: "paid" },
    workload(1), CATALOG, usage / 30).cost;
  const included = 20 / 0.6 * 1_000_000;
  expect(cost(included * (1 + 1e-10))).toBe(20);
  expect(cost(included + 1)).toBeGreaterThan(20);
});

it("returns the billed plan, signed gap and credit actually used", () => {
  const bill = (usage: number) => computeNode({ id: "s", service: "vercel-functions", plan: "free" },
    workload(1), CATALOG, usage / 30);
  for (const [usage, gap, credit] of [[999990, -10, 0], [1000000 + 1e-10, 0, 0], [7500000, 6500000, 4.5], [40000000, 39000000, 20]]) {
    const result = bill(usage);
    expect(result.meters[0].gap).toBeCloseTo(gap, 9);
    expect(result.pricedAsPaid).toBe(gap > 0);
    expect(result.creditUsed).toBe(credit);
    const gross = result.service!.paidPlan.basePrice + result.meters[0].paidCost;
    expect(result.cost).toBeCloseTo(result.pricedAsPaid ? gross - result.creditUsed : 0);
  }
});
