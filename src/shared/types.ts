/** The four building blocks a user can place on the canvas. */
export type NodeKind = "frontend" | "backend" | "database" | "llm";

/** Which plan of the chosen service a node is on. */
export type PlanChoice = "free" | "paid";

/** One box on the canvas, stored without any React Flow runtime fields. */
export interface ProjectNode {
  id: string;
  kind: NodeKind;
  label: string;
  x: number;
  y: number;
  /** Catalog service id, or null while the user hasn't picked one. */
  service: string | null;
  plan: PlanChoice;
}

/** One connection between two boxes. */
export interface ProjectEdge {
  id: string;
  source: string;
  target: string;
}

/** The traffic the simulation assumes: daily active users plus four per-user assumptions. */
export interface Workload {
  dau: number;
  requestsPerUser: number;
  aiCallsPerUser: number;
  tokensIn: number;
  tokensOut: number;
}

/** Everything we save locally and in a share link. */
export interface Project {
  version: 2;
  nodes: ProjectNode[];
  edges: ProjectEdge[];
  workload: Workload;
}

/** What the share server action answers. "network" is added by the client when the call itself fails. */
export type ShareResult =
  | { ok: true; id: string }
  | { ok: false; reason: "invalid" | "too_large" | "server" };

export type ShareProject = (project: Project) => Promise<ShareResult>;
