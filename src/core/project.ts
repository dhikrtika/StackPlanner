import { z } from "zod";
import {
  DEFAULT_WORKLOAD,
  MAX_PROJECT_BYTES,
  NODE_KINDS,
  PROJECT_ID_ALPHABET,
  PROJECT_ID_LENGTH,
  WORKLOAD_MAX,
} from "@/shared/constants";
import type { Project } from "@/shared/types";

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
  dau: amount(WORKLOAD_MAX.dau),
  requestsPerUser: amount(WORKLOAD_MAX.requestsPerUser),
  aiCallsPerUser: amount(WORKLOAD_MAX.aiCallsPerUser),
  tokensIn: amount(WORKLOAD_MAX.tokensIn),
  tokensOut: amount(WORKLOAD_MAX.tokensOut),
});

/** Version 1 (before the cost engine): no services or workload. Upgraded on read. */
const projectV1 = z
  .strictObject({ version: z.literal(1), nodes: z.array(nodeV1), edges: z.array(edgeSchema) })
  .transform(
    (p): Project => ({
      version: 2,
      nodes: p.nodes.map((n) => ({ ...n, service: null, plan: "free" })),
      edges: p.edges,
      workload: { ...DEFAULT_WORKLOAD },
    }),
  );

const projectV2 = z.strictObject({
  version: z.literal(2),
  nodes: z.array(nodeV2),
  edges: z.array(edgeSchema),
  workload: workloadSchema,
});

const projectSchema = z
  .union([projectV2, projectV1])
  .refine(
    (p) => new Set(p.nodes.map((n) => n.id)).size === p.nodes.length,
    "Node ids must be unique",
  )
  .refine((p) => {
    const ids = new Set(p.nodes.map((n) => n.id));
    return p.edges.every((e) => ids.has(e.source) && ids.has(e.target));
  }, "Every edge must connect two existing nodes");

export type ProjectCheck =
  | { ok: true; project: Project }
  | { ok: false; reason: "invalid" | "too_large" };

export function emptyProject(): Project {
  return { version: 2, nodes: [], edges: [], workload: { ...DEFAULT_WORKLOAD } };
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

/** Checks an unknown value (e.g. from a request or the database) is a valid, small enough project. */
export function validateProject(value: unknown): ProjectCheck {
  const parsed = projectSchema.safeParse(value);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  if (projectSizeBytes(parsed.data) > MAX_PROJECT_BYTES) return { ok: false, reason: "too_large" };
  return { ok: true, project: parsed.data };
}

/** Parses saved JSON text. Broken JSON counts as invalid. */
export function parseProject(text: string): ProjectCheck {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  return validateProject(value);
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
