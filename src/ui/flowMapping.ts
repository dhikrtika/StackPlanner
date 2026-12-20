import type { Edge, Node } from "@xyflow/react";
import type { NodeKind, PlanChoice, Project, Workload } from "@/shared/types";

/** The data each canvas card carries. Everything else on a React Flow node is runtime-only. */
export type CardData = { kind: NodeKind; label: string; service: string | null; plan: PlanChoice };
export type FlowNode = Node<CardData, "card">;
export type FlowEdge = Edge;

export function projectToFlow(project: Project): { nodes: FlowNode[]; edges: FlowEdge[]; workload: Workload } {
  return {
    nodes: project.nodes.map((n) => ({
      id: n.id,
      type: "card",
      position: { x: n.x, y: n.y },
      data: { kind: n.kind, label: n.label, service: n.service, plan: n.plan },
    })),
    edges: project.edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
    workload: { ...project.workload },
  };
}

/** Keeps only the domain fields; drops measured/selected/dragging and other React Flow state. */
export function flowToProject(nodes: FlowNode[], edges: FlowEdge[], workload: Workload): Project {
  return {
    version: 2,
    nodes: nodes.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      label: n.data.label,
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
      service: n.data.service,
      plan: n.data.plan,
    })),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
    workload: { ...workload },
  };
}
