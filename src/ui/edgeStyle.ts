import { lineRoutes } from "@/core/lineRoutes";
import { cardSize } from "./cardZoom";
import type { FlowEdge, FlowNode } from "./flowMapping";

type Point = { x: number; y: number };
export type LineGeometry = { points: Point[]; arrow: boolean; zoom: number };
type Layout = ReturnType<typeof lineRoutes>;

export function roundedPath(points: Point[], zoom: number) {
  let path = `M${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y, ex = c.x - b.x, ey = c.y - b.y;
    const r = Math.min(8 / zoom, Math.hypot(dx, dy) / 2, Math.hypot(ex, ey) / 2);
    path += ` L${b.x - Math.sign(dx) * r} ${b.y - Math.sign(dy) * r}`;
    path += ` A${r} ${r} 0 0 ${dx * ey > dy * ex ? 1 : 0} ${b.x + Math.sign(ex) * r} ${b.y + Math.sign(ey) * r}`;
  }
  const end = points[points.length - 1];
  return path + ` L${end.x} ${end.y}`;
}

export function createRouting() {
  let settled: Layout | undefined;
  function route(nodes: FlowNode[], edges: FlowEdge[], zoom: number) {
    const cards = nodes.map(n => ({ id: n.id, ...n.position }));
    const size = cardSize(zoom);
    const width = size.width / zoom, height = size.height / zoom;
    const layout = lineRoutes(cards, { width, height }, zoom, edges, settled);
    const positions = new Map(cards.map(c => [c.id, c]));
    const targets = new Set<string>();
    const lines = new Map<string, LineGeometry>();
    for (const edge of edges) {
      let points = layout.routes.get(edge.id)!.points;
      if (!points.length) {
        // Leave a selectable loop outside even completely coincident cards.
        const a = positions.get(edge.source), b = positions.get(edge.target);
        if (!a || !b) continue;
        const gap = 20 / zoom, top = Math.min(a.y, b.y) - gap;
        const start = { x: a.x + width, y: a.y + height / 2 };
        const end = { x: b.x, y: b.y + height / 2 };
        points = [start, { x: start.x + gap, y: start.y }, { x: start.x + gap, y: top },
          { x: end.x - gap, y: top }, { x: end.x - gap, y: end.y }, end];
      }
      lines.set(edge.id, { points, arrow: !targets.has(edge.target), zoom });
      targets.add(edge.target);
    }
    return { lines, commit: () => { settled = layout; } };
  }
  return route;
}
