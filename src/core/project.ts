import { z } from "zod";
import {
  COMPONENT_KINDS,
  DEFAULT_WORKLOAD,
  MAX_PROJECT_BYTES,
  NODE_KINDS,
  PROJECT_ID_ALPHABET,
  PROJECT_ID_LENGTH,
  WORKLOAD_MAX,
} from "@/shared/constants";
import type { ComponentKind, NodeKind, Project } from "@/shared/types";

const MAX_LABEL_LENGTH = 60;
const MAX_ELEMENT_ID_LENGTH = 64;
const MAX_SERVICE_ID_LENGTH = 40;

const elementId = z.string().min(1).max(MAX_ELEMENT_ID_LENGTH);

const nodeV1 = z.strictObject({
  id: elementId,
  kind: z.enum(NODE_KINDS),
  label: z.string().max(MAX_LABEL_LENGTH),
  x: z.number(),
  y: z.number(),
});

const nodeV2 = nodeV1.extend({
  service: z.string().min(1).max(MAX_SERVICE_ID_LENGTH).nullable(),
  plan: z.enum(["free", "paid"]),
});

const edgeSchema = z.strictObject({
  id: elementId,
  source: elementId,
  target: elementId,
});

const amount = (max: number) => z.number().finite().min(0).max(max);

const workloadSchema = z.strictObject({
  dau: amount(10_000_000),
  requestsPerUser: amount(WORKLOAD_MAX.requestsPerUser),
  aiCallsPerUser: amount(WORKLOAD_MAX.aiCallsPerUser),
  tokensIn: amount(WORKLOAD_MAX.tokensIn),
  tokensOut: amount(WORKLOAD_MAX.tokensOut),
});

const projectV1 = z.strictObject({
  version: z.literal(1),
  nodes: z.array(nodeV1),
  edges: z.array(edgeSchema),
});

const projectV2 = z.strictObject({
  version: z.literal(2),
  nodes: z.array(nodeV2),
  edges: z.array(edgeSchema),
  workload: workloadSchema,
});

const fraction = amount(1);
export const projectV3 = z.strictObject({
  version: z.literal(3),
  name: z.string().trim().min(1).max(80),
  nodes: z.array(nodeV2.extend({
    kind: z.enum(COMPONENT_KINDS),
    units: z.number().int().min(1).max(10_000).optional(),
    capacity: z.number().positive().max(1_000_000_000).optional(),
    price: amount(1_000_000).optional(),
    hitRate: fraction.optional(),
    share: fraction.optional(),
    notes: z.string().max(500).optional(),
  })),
  edges: z.array(edgeSchema.extend({
    calls: amount(1_000).optional(),
    carries: z.enum(["same", "reads", "writes"]).optional(),
    share: fraction.optional(),
    label: z.string().max(MAX_LABEL_LENGTH).optional(),
  })),
  workload: workloadSchema.extend({
    peakFactor: z.number().min(1).max(100),
    readShare: fraction,
  }),
  targets: z.strictObject({
    maxPercent: z.number().min(1).max(1_000).nullable(),
    maxCost: amount(1_000_000_000).nullable(),
    noSinglePoint: z.boolean(),
  }),
});

const projectSchema = z.discriminatedUnion("version", [projectV1, projectV2, projectV3]).refine((p) => {
  const ids = new Set(p.nodes.map((n) => n.id));
  return ids.size === p.nodes.length && p.edges.every((e) => ids.has(e.source) && ids.has(e.target));
}, "Node ids must be unique and every edge must connect two existing nodes");

/** Apply the same service choices to old cards and edits in the builder. */
export function kindForService(kind: NodeKind | ComponentKind, service: string | null): ComponentKind {
  switch (kind) {
    case "backend": case "server": case "serverless":
      return service === "vercel-functions" ? "serverless" : "server";
    case "database": case "sql": case "nosql":
      return service === "upstash-redis" ? "nosql" : "sql";
    default:
      return kind;
  }
}

export function emptyProject(): Project {
  return {
    version: 3,
    name: "Untitled canvas",
    nodes: [],
    edges: [],
    workload: { ...DEFAULT_WORKLOAD },
    targets: { maxPercent: 90, maxCost: null, noSinglePoint: false },
  };
}

export function serializeProject(project: Project): string {
  return JSON.stringify(project);
}

/**
 * Size of the project as Postgres stores it in text form (`data::text`), in bytes.
 * jsonb output equals compact JSON plus one space after every `:` and `,`, so we
 * add those here to stay in step with the database's size check.
 */
export function projectSizeBytes(project: Project): number {
  const compact = new TextEncoder().encode(serializeProject(project)).length;
  return compact + countSeparators(project);
}

function countSeparators(value: unknown): number {
  if (Array.isArray(value)) {
    const commas = Math.max(value.length - 1, 0);
    return value.reduce<number>((sum, item) => sum + countSeparators(item), commas);
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.values(value);
    const colonsAndCommas = entries.length + Math.max(entries.length - 1, 0);
    return entries.reduce<number>((sum, item) => sum + countSeparators(item), colonsAndCommas);
  }
  return 0;
}

export type ProjectCheck =
  | { ok: true; project: Project; converted?: true }
  | { ok: false; reason: "invalid" | "newer" };

/** Local saves and shared rows can grow past the sharing limit during conversion. */
export function readProject(value: unknown): ProjectCheck {
  if (value && typeof value === "object" && !Array.isArray(value) && "version" in value &&
      typeof value.version === "number" && Number.isInteger(value.version) && value.version > 3) {
    return { ok: false, reason: "newer" };
  }
  const parsed = projectSchema.safeParse(value);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const p = parsed.data;
  if (p.version === 3) return { ok: true, project: p };

  const project = emptyProject();
  const nodes = p.version === 1
    ? p.nodes.map((n) => ({ ...n, service: null, plan: "free" as const }))
    : p.nodes;
  project.nodes = nodes.map((n) => ({ ...n, kind: kindForService(n.kind, n.service) }));
  project.edges = p.edges;
  if (p.version === 2) project.workload = { ...project.workload, ...p.workload };
  return { ok: true, project, converted: true };
}

/** Extra checks for new links only. Older saves allowed repeated edge ids. */
export function validateProject(value: unknown):
  | { ok: true; project: Project }
  | { ok: false; reason: "invalid" | "too_large" } {
  const result = readProject(value);
  if (!result.ok) return { ok: false, reason: "invalid" };
  const { project } = result;
  if (new Set(project.edges.map((e) => e.id)).size !== project.edges.length) return { ok: false, reason: "invalid" };
  if (projectSizeBytes(project) > MAX_PROJECT_BYTES) return { ok: false, reason: "too_large" };
  return { ok: true, project };
}

/** Parses saved JSON text. Broken JSON counts as invalid. */
export function parseProject(text: string): ProjectCheck {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  return readProject(value);
}

export type RandomBytes = (count: number) => Uint8Array;

const defaultRandomBytes: RandomBytes = (count) => crypto.getRandomValues(new Uint8Array(count));

/**
 * Makes an 8-character share id using crypto-grade randomness.
 * Bytes that would bias the result (>= 248, since 248 = 62 * 4) are skipped.
 */
export function generateProjectId(randomBytes: RandomBytes = defaultRandomBytes): string {
  const alphabetSize = PROJECT_ID_ALPHABET.length;
  const limit = 256 - (256 % alphabetSize);
  let id = "";
  while (id.length < PROJECT_ID_LENGTH) {
    for (const byte of randomBytes(PROJECT_ID_LENGTH * 2)) {
      if (byte >= limit) continue;
      id += PROJECT_ID_ALPHABET[byte % alphabetSize];
      if (id.length === PROJECT_ID_LENGTH) break;
    }
  }
  return id;
}

const PROJECT_ID_PATTERN = new RegExp(`^[A-Za-z0-9]{${PROJECT_ID_LENGTH}}$`);

export function isValidProjectId(id: string): boolean {
  return PROJECT_ID_PATTERN.test(id);
}
