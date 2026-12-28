import { fallbackRouter, lineRoutes } from "@/core/lineRoutes";
import { arrowLength, cutCrossings, type Gap } from "./crossings";
import { cleanRate } from "./traffic";
import { cardSize } from "./cardZoom";
import type { FlowEdge, FlowNode } from "./flowMapping";

type Point = { x: number; y: number };
type Piece = { points: Point[]; width: number; gaps?: Gap[] };
export type LineGeometry = { pieces: Piece[]; points: Point[]; arrow: boolean; zoom: number; clearance?: number };
type Layout = ReturnType<typeof lineRoutes>;

const peakThresholds = [100, 500, 1000];

export function lineWidth(peak: number) {
  const rate = cleanRate(peak);
  return 1.5 * (1 + peakThresholds.filter(limit => rate >= limit).length);
}

type Join = Layout["joins"][number] & { width: number };

function splitLine(base: Point[], points: Point[], width: number, joins: Join[], dx: number, dy: number) {
  if (!joins.length) return [{ points, width }];
  const pieces: Piece[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = base[i - 1], b = base[i], start = points[i - 1], end = points[i];
    const axis = a.y === b.y ? "x" : "y", fixed = axis === "x" ? "y" : "x";
    const sign = Math.sign(b[axis] - a[axis]);
    const offset = axis === "x" ? dx : dy;
    // Ports move with the card boundary. Interior cuts move with the lane.
    const project = (p: Point) => p[axis] === a[axis] ? start[axis] :
      p[axis] === b[axis] ? end[axis] : p[axis] + offset;
    const spans = joins.filter(j => j.from[fixed] === a[fixed] && j.to[fixed] === a[fixed] &&
      sign * (j.from[axis] - a[axis]) >= 0 && sign * (b[axis] - j.to[axis]) >= 0 &&
      sign * (j.to[axis] - j.from[axis]) > 0);
    let cursor = start;
    function append(to: Point, w: number) {
      if (sign * (to[axis] - cursor[axis]) <= 0) return;
      const last = pieces.at(-1);
      if (last?.width === w) {
        if (cursor !== start) last.points.pop();
        last.points.push(to);
      } else pieces.push({ points: [cursor, to], width: w });
      cursor = to;
    }
    // A constrained segment can belong to both a source and a target group.
    spans.sort((l, r) => sign * (l.from[axis] - r.from[axis]) || r.width - l.width);
    for (const j of spans) {
      append({ ...start, [axis]: project(j.from) }, width);
      append({ ...start, [axis]: project(j.to) }, j.width);
    }
    append(end, width);
  }
  return pieces;
}

export function roundedPath(points: Point[], zoom: number, clearance = Infinity) {
  return paths([{ points, width: 0 }], zoom, clearance, 0)[0].path;
}

export function strokePaths({ pieces, zoom, clearance = Infinity }: LineGeometry) {
  const length = arrowLength(pieces.at(-1)!.width) / zoom;
  // End every incoming stroke inside the filled triangle, including non-arrow owners.
  return { length, strokes: paths(pieces, zoom, clearance, length * 0.55) };
}

function paths(pieces: Piece[], zoom: number, clearance: number, inset: number) {
  // A quarter-circle cuts inward by (1 - 1/√2) × radius on both axes.
  const radius = Math.min(8 / zoom, clearance / (1 - Math.SQRT1_2));
  const strokes: { width: number; path: string }[] = [];
  const first = pieces[0].points[0];
  let path = `M${first.x} ${first.y}`;
  for (const [index, { points, width, gaps }] of pieces.entries()) {
    const next = pieces[index + 1];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], c = points[i + 1] ?? next?.points[1];
      const dx = b.x - a.x, dy = b.y - a.y;
      const cuts = gaps?.filter(g => g.segment === i);
      if (cuts?.length) {
        const at = (d: number) => `${a.x + Math.sign(dx) * d} ${a.y + Math.sign(dy) * d}`;
        for (const gap of cuts) path += ` L${at(gap.from)} M${at(gap.to)}`;
      }
      if (!c) {
        path += ` L${inset ? Math.max(a.x, b.x - inset) : b.x} ${b.y}`;
        break;
      }
      const ex = c.x - b.x, ey = c.y - b.y;
      const turn = dx * ey - dy * ex;
      const upcoming = i + 1 < points.length ? gaps?.find(g => g.segment === i + 1) : next?.gaps?.find(g => g.segment === 1);
      const distance = Math.abs(dx || dy);
      const r = turn ? Math.min(radius, distance / 2, Math.abs(ex || ey) / 2,
        distance - (cuts?.at(-1)?.to ?? 0), upcoming?.from ?? Infinity) : 0;
      const before = `${b.x - Math.sign(dx) * r} ${b.y - Math.sign(dy) * r}`;
      const after = `${b.x + Math.sign(ex) * r} ${b.y + Math.sign(ey) * r}`;
      const arc = r ? ` A${r} ${r} 0 0 ${turn > 0 ? 1 : 0} ${after}` : "";
      path += ` L${before}`;
      if (i < points.length - 1) path += arc;
      else {
        // The narrower branch owns the bend. Round caps overlap at its tangent.
        const narrow = width < next.width;
        strokes.push({ path: narrow ? path + arc : path, width });
        path = narrow ? `M${after}` : `M${before}${arc}`;
      }
    }
  }
  strokes.push({ path, width: pieces.at(-1)!.width });
  return strokes;
}

export function createRouting() {
  type Rest = { cards: (Point & { id: string })[]; edges: FlowEdge[] };
  let rest: Rest | undefined;
  const settled = new Map<boolean, { rest: Rest; layout: Layout }>();
  function route(nodes: FlowNode[], edges: FlowEdge[], zoom: number, peaks?: ReadonlyMap<string, number>) {
    const cards = nodes.map(n => ({ id: n.id, ...n.position }));
    const size = cardSize(zoom);
    const width = size.width / zoom, height = size.height / zoom;
    // Compare routes at the largest card size in this tier, independent of the viewport.
    const floor = size.small ? 0.56 : 0.65;
    const base = { width: size.width / floor, height: size.height / floor };
    // On a tier change, catch up on edits at rest before routing the moving cards.
    let previous = settled.get(size.small);
    if (rest && previous?.rest !== rest) {
      previous = { rest, layout: lineRoutes(rest.cards, base, floor, rest.edges, previous?.layout) };
      settled.set(size.small, previous);
    }
    const layout = lineRoutes(cards, base, floor, edges, previous?.layout);
    const dx = (width - base.width) / 2, dy = (height - base.height) / 2;
    const joined = new Map<string, Join[]>();
    if (peaks) for (const group of layout.joins) {
      const total = group.ids.reduce((sum, id) => sum + (peaks.get(id) ?? 0), 0);
      const join = { ...group, width: lineWidth(total) };
      for (const id of group.ids) {
        const list = joined.get(id);
        if (list) list.push(join);
        else joined.set(id, [join]);
      }
    }
    const fallback = fallbackRouter(cards, width, height, zoom);
    const positions = new Map(cards.map(c => [c.id, c]));
    const targets = new Set<string>();
    const lines = new Map<string, LineGeometry>();
    for (const edge of edges) {
      let { points, clearance } = layout.routes.get(edge.id)!;
      if (points.length && zoom !== floor) {
        const a = positions.get(edge.source)!, b = positions.get(edge.target)!;
        const offset = points[0].y - (a.y + base.height / 2);
        points = points.map(p => ({ x: p.x + dx, y: p.y + dy }));
        const last = points.length - 1;
        points[0] = { x: a.x + width, y: a.y + height / 2 + offset * floor / zoom };
        points[1].y = points[0].y;
        points[last] = { x: b.x, y: b.y + height / 2 };
        points[last - 1].y = points[last].y;
      }
      if (!points.length) {
        const a = positions.get(edge.source), b = positions.get(edge.target);
        if (!a || !b) continue;
        const start = { x: a.x + width, y: a.y + height / 2 };
        const end = { x: b.x, y: b.y + height / 2 };
        // If another card covers a port, draw from the visible edge of the overlap.
        for (const c of cards) {
          if (c.y < start.y && start.y < c.y + height && c.x <= start.x && start.x < c.x + width) start.x = c.x + width;
          if (c.y < end.y && end.y < c.y + height && c.x < end.x && end.x <= c.x + width) end.x = c.x;
        }
        ({ points, clearance } = fallback(start, end, edge));
        if (!points.length) {
          const gap = 20 / zoom, top = Math.min(a.y, b.y) - gap;
          points = [start, { x: start.x + gap, y: start.y }, { x: start.x + gap, y: top },
            { x: end.x - gap, y: top }, { x: end.x - gap, y: end.y }, end];
        }
      }
      const pieces = splitLine(layout.routes.get(edge.id)!.points, points, lineWidth(peaks?.get(edge.id) ?? 0),
        joined.get(edge.id) ?? [], dx, dy);
      lines.set(edge.id, { pieces, points, clearance, arrow: !targets.has(edge.target), zoom });
      targets.add(edge.target);
    }
    cutCrossings(lines.values());
    return { lines, commit() {
      rest = { cards, edges };
      settled.set(size.small, { rest, layout });
    } };
  }
  return route;
}
