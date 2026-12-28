// Literal saves from each old format, independent of the current project schema.
export const v1 = `{
  "version":1, "nodes":[
    {"id":"web","kind":"frontend","label":"","x":-11.25,"y":30},
    {"id":"api","kind":"backend","label":"012345678901234567890123456789012345678901234567890123456789","x":240,"y":-9.5},
    {"id":"db","kind":"database","label":"DB","x":480,"y":35.8},
    {"id":"ai","kind":"llm","label":"Model","x":240,"y":320}
  ], "edges":[{"id":"z","source":"web","target":"api"},{"id":"a","source":"api","target":"db"}]
}`;

export const v2 = `{
  "version":2, "nodes":[
    {"id":"web","kind":"frontend","label":"","x":-11.25,"y":30,"service":"vercel","plan":"paid"},
    {"id":"api","kind":"backend","label":"012345678901234567890123456789012345678901234567890123456789","x":240,"y":-9.5,"service":"vercel-functions","plan":"free"},
    {"id":"db","kind":"database","label":"DB","x":480,"y":35.8,"service":"upstash-redis","plan":"paid"},
    {"id":"ai","kind":"llm","label":"Model","x":240,"y":320,"service":"gemini-flash","plan":"paid"},
    {"id":"other","kind":"backend","label":"Other","x":480,"y":320,"service":"render","plan":"free"},
    {"id":"pg","kind":"database","label":"SQL","x":0,"y":320,"service":"supabase","plan":"free"}
  ], "edges":[{"id":"z","source":"web","target":"api"},{"id":"a","source":"api","target":"db"}],
  "workload":{"dau":1000000,"requestsPerUser":100000,"aiCallsPerUser":10000,"tokensIn":2000000,"tokensOut":2000000}
}`;

export const emptyV1 = '{"version":1,"nodes":[],"edges":[]}';
export const emptyV2 = '{"version":2,"nodes":[],"edges":[],"workload":{"dau":0,"requestsPerUser":0,"aiCallsPerUser":0,"tokensIn":0,"tokensOut":0}}';

export const defaults = {
  version: 3 as const,
  name: "Untitled canvas",
  targets: { maxPercent: 90, maxCost: null, noSinglePoint: false },
  workload: { dau: 1000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300, peakFactor: 5, readShare: 0.8 },
};

export const kinds = [
  "frontend", "cdn", "loadBalancer", "apiGateway", "auth", "server", "serverless", "worker",
  "sql", "nosql", "cache", "fileStorage", "search", "vectorDb", "queue", "llm",
] as const;

export const looks = [
  "frontend", "frontend", "backend", "backend", "backend", "backend", "backend", "backend",
  "database", "database", "database", "database", "database", "database", "backend", "llm",
];

export const full = {
  version: 3 as const,
  name: "Read replicas",
  workload: { ...defaults.workload, dau: 10_000_000, peakFactor: 1.5, readShare: 0 },
  targets: { maxPercent: null, maxCost: 0, noSinglePoint: true },
  nodes: kinds.map((kind, i) => ({
    id: kind, kind, label: kind, x: i * 250, y: 0, service: null, plan: "free" as const,
    units: 2, capacity: 0.5, price: 0, hitRate: 1, share: 0, notes: "  Keep this  ",
  })),
  edges: [{ id: "e", source: "frontend", target: "cdn", calls: 0, carries: "reads" as const, share: 0.25, label: "GET" }],
};

// ASCII-only strings without punctuation, so these spaces match jsonb's text representation.
export function oldAtSize(bytes: number) {
  const project = {
    ...JSON.parse(emptyV2),
    nodes: Array.from({ length: 700 }, (_, i) => ({
      id: String(i), kind: "frontend", label: "", x: 0, y: 0, service: null, plan: "free",
    })),
  };
  const size = () => JSON.stringify(project).replace(/[:,]/g, "$& ").length;
  let left = bytes - size();
  for (const node of project.nodes) {
    node.label = "x".repeat(Math.min(60, left));
    left -= node.label.length;
  }
  if (size() !== bytes) throw new Error("Invalid boundary fixture");
  return project;
}

export const source = { id: "input", kind: "frontend" as const, label: "Input", service: null, plan: "free" as const, x: 420, y: 350 };
export const feed = (target: string) => ({ id: "to-" + target, source: source.id, target });

export const nineParts = {
  ...defaults,
  workload: { ...defaults.workload, dau: 1_000_000 },
  nodes: ([
    ["frontend", "frontend", "Frontend", 0, 0, 1, undefined, 20],
    ["gateway", "apiGateway", "API gateway", 1, 0, 2, 2000, 35],
    ["balancer", "loadBalancer", "Load balancer", 2, 0, 2, 5000, 18],
    ["server1", "server", "Server 1", 0, 1, 1, 800, 70],
    ["server2", "server", "Server 2", 0, 2, 1, 800, 70],
    ["cache", "cache", "Cache", 1, 1, 1, 10000, 50],
    ["sql", "sql", "SQL database", 2, 1, 1, 500, 120],
    ["queue", "queue", "Queue", 1, 2, 1, 1000, 10],
    ["worker", "worker", "Worker", 2, 2, 2, 50, 25],
  ] as const).map(([id, kind, label, col, row, units, capacity, price]) => ({
    id, kind, label, x: 12 + col * 350, y: 100 + row * 190, units, capacity, price,
    plan: "free" as const, service: null, ...(kind === "cache" && { hitRate: 0.8 }),
  })),
  edges: [
    ["frontend", "gateway"], ["gateway", "balancer"], ["balancer", "server1"], ["balancer", "server2"],
    ["server1", "cache"], ["server2", "cache"], ["cache", "sql"],
    ["server1", "queue"], ["server2", "queue"], ["queue", "worker"],
  ].map(([source, target]) => ({ id: source + "-" + target, source, target,
    ...(target === "queue" && { calls: 0.05, carries: "writes" as const }) })),
};

export const twentyParts = {
  nodes: [
    ["web", "mobile", "admin"], ["cdn", "gateway", "auth"], ["images", "api", "billing", "events"],
    ["files", "cache", "orders", "queue"], ["search", "sql", "worker", "mailer"], ["index", "replica"],
  ].flatMap((column, x) => column.map((id, y) => ({ id, x: x * 350, y: y * 190 }))),
  edges: [
    ["web", "cdn"], ["web", "gateway"], ["mobile", "gateway"], ["admin", "auth"], ["admin", "gateway"],
    ["cdn", "images"], ["gateway", "api"], ["gateway", "billing"], ["auth", "api"], ["auth", "events"],
    ["images", "files"], ["api", "cache"], ["api", "orders"], ["api", "search"], ["billing", "orders"],
    ["billing", "queue"], ["events", "queue"], ["files", "index"], ["cache", "sql"], ["orders", "sql"],
    ["orders", "worker"], ["queue", "worker"], ["queue", "mailer"], ["search", "index"], ["sql", "replica"],
    ["worker", "index"], ["worker", "replica"], ["api", "queue"], ["worker", "cache"], ["mailer", "events"],
  ].map(([source, target]) => ({ id: source + "-" + target, source, target })),
};

export const busy = {
  ...defaults,
  workload: { ...defaults.workload, dau: 1_000_000 },
  nodes: twentyParts.nodes.map(n => ({ ...source, ...n, label: n.id,
    kind: n.x ? "server" as const : "frontend" as const })),
  edges: [...twentyParts.edges.slice(0, 28),
    { id: "cache-worker", source: "cache", target: "worker" },
    { id: "events-mailer", source: "events", target: "mailer" }],
};
