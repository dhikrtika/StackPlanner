import type { Edge, Node } from "@xyflow/react";
import { spreadCards, tooClose } from "@/core/cardPositions";
import type { ComponentKind, NodeKind, Project, ProjectEdge, ProjectNode } from "@/shared/types";

const look: Record<ComponentKind, NodeKind> = {
  frontend: "frontend", cdn: "frontend", llm: "llm",
  sql: "database", nosql: "database", cache: "database", fileStorage: "database",
  search: "database", vectorDb: "database",
  loadBalancer: "backend", apiGateway: "backend", auth: "backend", server: "backend",
  serverless: "backend", worker: "backend", queue: "backend",
};

/** The palette group filters services. The saved component kind determines the icon. */
export type CardData = Omit<ProjectNode, "id" | "x" | "y" | "kind"> & { kind: NodeKind; componentKind: ComponentKind };
export type FlowNode = Node<CardData, "card">;
export type FlowEdge = Edge<Omit<ProjectEdge, "id" | "source" | "target">> & { savedId?: string };
export interface FlowProject extends Pick<Project, "name" | "targets" | "workload"> {
  nodes: FlowNode[];
  edges: FlowEdge[];
  savedPositions?: Map<string, FlowNode["position"]>;
}

// Ignore React Flow's selection, measurements and positions, including on multi-drag.
export function sameInputs(a: FlowProject, b: FlowProject) {
  return a.workload === b.workload && a.targets === b.targets && a.name === b.name
    && a.nodes.length === b.nodes.length && a.nodes.every((n, i) => n.id === b.nodes[i].id && n.data === b.nodes[i].data)
    && a.edges.length === b.edges.length && (a.edges === b.edges || a.edges.every((e, i) => {
      const other = b.edges[i];
      return e.id === other.id && e.savedId === other.savedId && e.data === other.data
        && e.source === other.source && e.target === other.target;
    }));
}

// A drop can occupy a hidden original position. Identify additions made
// against the spread layout without changing the file format or any old ID.
export const PLACED_PREFIX = "n_placed_";

function displayPositions(cards: { id: string; x: number; y: number }[]) {
  const original = cards.filter(c => !c.id.startsWith(PLACED_PREFIX));
  const displayed = spreadCards(original);
  if (original.length === cards.length) return displayed;
  for (const { id, x, y } of cards) {
    if (displayed.has(id)) continue;
    // A later move or import may have invalidated the placement.
    for (const p of displayed.values()) if (tooClose(p, { x, y })) return spreadCards(cards);
    displayed.set(id, { x, y });
  }
  return displayed;
}

export function projectToFlow(project: Project, converted = false): FlowProject {
  // The v1/v2 upgrade has always rounded positions. Preserve v3 exactly.
  const cards = project.nodes.map(({ id, x, y }) =>
    converted ? { id, x: Math.round(x), y: Math.round(y) } : { id, x, y });
  const displayed = displayPositions(cards);
  // Reserve even later IDs before assigning replacements for repeated IDs in old saves.
  const reserved = new Set(project.edges.map(edge => edge.id));
  const seen = new Set<string>();
  let next = 1;
  return {
    name: project.name,
    targets: { ...project.targets },
    savedPositions: new Map(cards.map(({ id, x, y }) => [id, { x, y }])),
    nodes: project.nodes.map(({ id, x: _x, y: _y, kind, ...settings }) => ({
      id,
      type: "card",
      position: displayed.get(id)!,
      data: { kind: look[kind], componentKind: kind, ...settings },
    })),
    // Keep labels in data so React Flow doesn't display them.
    edges: project.edges.map(({ id, source, target, ...data }) => {
      if (!seen.has(id)) {
        seen.add(id);
        return { id, source, target, data };
      }
      let replacement;
      do { replacement = `edge-${next++}`; } while (reserved.has(replacement));
      return { id: replacement, savedId: id, source, target, data };
    }),
    workload: { ...project.workload },
  };
}

/** Keeps only the domain fields; drops measured/selected/dragging and other React Flow state. */
export function flowToProject({ name, targets, nodes, edges, workload, savedPositions }: FlowProject, mode: "save" | "traffic" = "save"): Project {
  return {
    version: 3,
    name,
    targets: { ...targets },
    nodes: nodes.map(({ id, position, data: { componentKind, ...settings } }) => ({
      id,
      ...settings,
      kind: componentKind,
      x: savedPositions?.get(id)?.x ?? Math.round(position.x),
      y: savedPositions?.get(id)?.y ?? Math.round(position.y),
    })),
    edges: edges.map(({ id, savedId, source, target, data }) => ({
      id: mode === "traffic" ? id : savedId ?? id, source, target, ...data,
    })),
    workload: { ...workload },
  };
}
