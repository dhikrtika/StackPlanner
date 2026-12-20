import type { BuiltInEdge, Edge } from "@xyflow/react";

const EDGE_STYLE = { stroke: "#C4C4CC", strokeWidth: 1.5 };

/** Draws edges per tokens.md: 1.5px #C4C4CC, orthogonal with 12px corners. Only the look; ids and selection stay. */
export function styleEdges(edges: Edge[]): BuiltInEdge[] {
  return edges.map((e) => ({ ...e, type: "smoothstep", pathOptions: { borderRadius: 12 }, style: EDGE_STYLE }));
}
