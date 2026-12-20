/** The four building blocks a user can place on the canvas. */
export type NodeKind = "frontend" | "backend" | "database" | "llm";

/** Which plan of the chosen service a node is on. */
export type PlanChoice = "free" | "paid";

/** The traffic the simulation assumes: daily active users plus four per-user assumptions. */
export interface Workload {
  dau: number;
  requestsPerUser: number;
  aiCallsPerUser: number;
  tokensIn: number;
  tokensOut: number;
}

/** One box on the canvas, stored without any React Flow runtime fields. */
export interface ProjectNode {
  id: string;
  kind: NodeKind;
  label: string;
  x: number;
  y: number;
}

/** One connection between two boxes. */
export interface ProjectEdge {
  id: string;
  source: string;
  target: string;
}

/** Everything we save locally and in a share link. */
export interface Project {
  version: 1;
  nodes: ProjectNode[];
  edges: ProjectEdge[];
}

/** What the share server action answers. "network" is added by the client when the call itself fails. */
export type ShareResult =
  | { ok: true; id: string }
  | { ok: false; reason: "invalid" | "too_large" | "server" };

export type ShareProject = (project: Project) => Promise<ShareResult>;
