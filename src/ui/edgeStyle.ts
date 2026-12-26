import type { BuiltInEdge, Edge } from "@xyflow/react";

const EDGE_STYLE = { strokeWidth: 1 };

/** Orthogonal connections with 12px corners. */
export function styleEdges(edges: Edge[]): BuiltInEdge[] {
  return edges.map((e) => ({ ...e, type: "smoothstep", pathOptions: { borderRadius: 12 }, style: EDGE_STYLE }));
}
