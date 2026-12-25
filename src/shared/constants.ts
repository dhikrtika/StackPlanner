import type { NodeKind } from "./types";

export const NODE_KINDS = ["frontend", "backend", "database", "llm"] as const satisfies readonly NodeKind[];

export const COMPONENT_KINDS = [
  "frontend", "cdn", "loadBalancer", "apiGateway", "auth", "server", "serverless", "worker",
  "sql", "nosql", "cache", "fileStorage", "search", "vectorDb", "queue", "llm",
] as const;

/** Display name, accent color and short hint for each node kind. */
export const NODE_KIND_META: Record<NodeKind, { label: string; color: string; hint: string }> = {
  frontend: { label: "Frontend", color: "#2563EB", hint: "Web or mobile app" },
  backend: { label: "Backend", color: "#7C3AED", hint: "API or server" },
  database: { label: "Database", color: "#16A34A", hint: "Postgres, KV…" },
  llm: { label: "LLM", color: "#EA580C", hint: "AI model API" },
};

/** Largest project (as JSON text, in bytes) we accept for sharing. Matches the DB check. */
export const MAX_PROJECT_BYTES = 102_400;

/** Share-link IDs: 8 characters from this alphabet. Matches the DB check. */
export const PROJECT_ID_LENGTH = 8;
export const PROJECT_ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** localStorage keys. */
export const STORAGE_KEYS = {
  project: "stackplanner:project",
  beforeV3: "stackplanner:project-before-v3",
  backup: "stackplanner:project-backup",
  pendingImport: "stackplanner:pending-import",
  corruptRecovery: "stackplanner:corrupt-recovery",
} as const;

/** MIME type used when dragging a palette item onto the canvas. */
export const DRAG_MIME = "application/x-stackplanner-node";

/** Starting traffic for a new canvas: the four assumptions match the "Study buddy" sample. */
export const DEFAULT_WORKLOAD = {
  dau: 1_000,
  requestsPerUser: 20,
  aiCallsPerUser: 3,
  tokensIn: 800,
  tokensOut: 300,
  peakFactor: 5,
  readShare: 0.8,
} as const;

/** The DAU slider's log range. */
export const DAU_MIN = 100;
export const DAU_MAX = 1_000_000;

/** Editing limits. Saved projects can have more DAU than the slider permits. */
export const WORKLOAD_MAX = {
  dau: DAU_MAX,
  requestsPerUser: 100_000,
  aiCallsPerUser: 10_000,
  tokensIn: 2_000_000,
  tokensOut: 2_000_000,
} as const;
