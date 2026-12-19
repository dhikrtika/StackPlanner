import type { Edge, Node } from "@xyflow/react";
import type { NodeKind, Project } from "@/shared/types";

/** The data each canvas card carries. Everything else on a React Flow node is runtime-only. */
export type CardData = { kind: NodeKind; label: string };
export type FlowNode = Node<CardData, "card">;
export type FlowEdge = Edge;

export function projectToFlow(project: Project): { nodes: FlowNode[]; edges: FlowEdge[] } {
  return {
    nodes: project.nodes.map((n) => ({
      id: n.id,
      type: "card",
      position: { x: n.x, y: n.y },
      data: { kind: n.kind, label: n.label },
    })),
    edges: project.edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
  };
}

/** Keeps only the domain fields; drops measured/selected/dragging and other React Flow state. */
export function flowToProject(nodes: FlowNode[], edges: FlowEdge[]): Project {
  return {
    version: 1,
    nodes: nodes.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      label: n.data.label,
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
    })),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
  };
}
