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
