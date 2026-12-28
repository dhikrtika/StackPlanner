type Point = { x: number; y: number };
type Card = Point & { id: string };
type Edge = { id: string; source: string; target: string };
type Route = { points: Point[]; constrained: boolean; clearance?: number };
type Join = { from: Point; to: Point; ids: string[] };
type Layout = { routes: Map<string, Route> };
type Interval = { lo: number; hi: number };
type Wire = Interval & { slack?: number; edge: Edge; at: number; sign: number };
type Lane = { visited?: Span[]; at: number; slack: number; blocks: Interval[]; wires: Wire[] };
type Span = Interval & { lane: Lane; start: number; parent?: Span };
const eps = 1e-7;

function lanes(coords: number[]): Lane[] {
  return coords.sort((a, b) => a - b)
    .filter((v, i) => !i || v - coords[i - 1] > eps)
    .map(at => ({ at, visited: undefined, slack: 0, blocks: [], wires: [] }));
}

// How far can we travel in either direction before meeting a card or a parallel line?
function reach(lane: Lane, start: number, edge: Edge, parent?: Span, reverse = false): Span {
  let lo = -Infinity, hi = Infinity;
  for (const b of lane.blocks) {
    if (b.hi <= start + eps) lo = Math.max(lo, b.hi);
    else if (b.lo >= start - eps) hi = Math.min(hi, b.lo);
    else return { lo: Infinity, hi: -Infinity, lane, start };
  }
  for (const w of lane.wires) {
    if (w.hi <= lo || w.lo >= hi) continue;
    const share = (w.slack ?? 0) === lane.slack && Math.abs(lane.at - w.at) < eps &&
      (edge.source === w.edge.source || edge.target === w.edge.target);
    const sign = reverse ? -w.sign : w.sign;
    if (share && !sign) continue;
    if (w.hi > start + eps && !(share && sign > 0)) hi = Math.min(hi, Math.max(start, w.lo));
    if (w.lo < start - eps && !(share && sign < 0)) lo = Math.max(lo, Math.min(start, w.hi));
  }
  return { lane, lo, hi, start, parent };
}

function findPath(xs: Lane[], ys: Lane[], a: Point, b: Point, edge: Edge, pad: number, ports: Lane[] = [], offset = 0) {
  const first = reach(ys.find(l => Math.abs(l.at - a.y) < eps)!, a.x + pad, edge);
  const last = reach(ys.find(l => Math.abs(l.at - b.y) < eps)!, b.x - pad, edge, undefined, true);
  if (last.lo > last.start + eps) return;
  if (first.start <= last.start + eps && last.lo <= first.start + eps &&
    (a.y === b.y || (ports.length && Math.abs(Math.abs(b.y - a.y) - offset) < eps))) return [{ x: a.x, y: b.y }, b];

  // Try the center first at each bend count. Clear the previous edge's search marks.
  for (const l of xs) l.visited = undefined;
  for (const l of ys) l.visited = undefined;
  const near = (list: Lane[], v: number) => [...list].sort((a, b) => Math.abs(a.at - v) - Math.abs(b.at - v));
  const starts = [first, ...ports.map(l => reach(l, first.start, edge))];
  const limit = Math.max(...starts.map(s => s.hi));
  // Leave a full lane between turns for lines going the other way.
  const departure = near(xs.filter(l => l.at >= first.start - eps && l.at <= limit + eps), a.x + 2 * pad);
  const closest = departure.findIndex(l => Math.abs(l.at - first.start) < eps);
  if (closest > 0) departure.unshift(...departure.splice(closest, 1));
  const arrival = near(xs, b.x - 2 * pad);
  const rows = near(ys, (a.y + b.y) / 2);
  if (b.x <= a.x) {
    // Reuse a backward stem before opening another lane across the canvas.
    const shared = rows.filter(l => l.wires.some(w => w.edge.source === edge.source &&
      w.sign < 0 && Math.abs(l.at - w.at) < eps && Math.abs(w.hi - first.start) < eps));
    rows.unshift(...shared);
  }
  let wave = starts, vertical = true;
  while (wave.length) {
    const next: Span[] = [];
    for (const s of wave) {
      const choices = !s.parent ? departure : vertical ? arrival : rows;
      const radius = s.parent?.lane.slack ?? -1;
      const low = s.parent ? s.lo : s.start;
      const u = s.lane.at;
      laneLoop: for (let i = 0; i < choices.length; i++) {
        const lane = choices[i], v = lane.at;
        if (v < low - eps || v > s.hi + eps) continue;
        if (Math.abs(v - s.start) <= radius) continue;
        const known = lane.visited;
        if (known) for (let j = known.length - 1; j >= 0; j--) {
          const r = known[j];
          if (r.start === u || (r.lo < u - eps && r.hi > u + eps)) continue laneLoop;
        }
        const r = reach(lane, u, edge, s);
        if (s.lane.slack && (r.lo > u - s.lane.slack || r.hi < u + s.lane.slack)) continue;
        if (vertical && v >= last.lo - eps && v <= last.start + eps &&
          b.y >= r.lo - eps && b.y <= r.hi + eps && Math.abs(b.y - u) > s.lane.slack) {
          const path = [b, { x: v, y: b.y }];
          let upright = true;
          for (let part: Span | undefined = r; part?.parent; part = part.parent) {
            path.push(upright ? { x: part.lane.at, y: part.start } : { x: part.start, y: part.lane.at });
            upright = !upright;
          }
          return [...path, { x: a.x, y: path[path.length - 1].y }].reverse();
        }
        if (known) known.push(r);
        else lane.visited = [r];
        if (r.hi > r.lo) next.push(r);
      }
    }
    wave = next;
    vertical = !vertical;
  }
}

function grid(cards: readonly Card[], w: number, h: number, gap: number, extra: Lane[] = [], reserve = true) {
  const offsets = [1, 2, 3, 4];
  const around = (v: number, size: number) => offsets.flatMap(k => [v - k * gap, v + size + k * gap]);
  // Aligned cards contribute identical lane candidates but separate obstacles.
  const xs = lanes([...new Set(cards.map(p => p.x))].flatMap(x => around(x, w)));
  const ys = lanes([...new Set(cards.map(p => p.y))].flatMap(y => [y + h / 2, ...around(y, h)]));
  const rows = ys.concat(extra);
  for (const p of cards) {
    // Keep a vertical exit and entry beside each port for later lines.
    if (reserve) for (const l of xs) {
      const left = Math.abs(l.at - p.x + gap) < eps;
      if (left || Math.abs(l.at - p.x - w - gap) < eps) {
        const edge = { id: "", source: left ? "" : p.id, target: left ? p.id : "" };
        l.wires.push({ at: l.at, lo: p.y, hi: p.y + h, edge, sign: 0 });
      }
    }
    for (const l of xs) if (l.at > p.x - gap + eps && l.at < p.x + w + gap - eps)
      l.blocks.push({ lo: p.y - gap, hi: p.y + h + gap });
    for (const l of rows) if (l.at > p.y - gap - l.slack + eps && l.at < p.y + h + gap + l.slack - eps)
      l.blocks.push({ lo: p.x - gap, hi: p.x + w + gap });
  }
  return { xs, ys, rows };
}

// Share obstacle grids between lines that cannot use the normal lanes.
export function fallbackRouter(cards: readonly Card[], width: number, height: number, zoom: number) {
  const grids = new Map<number, ReturnType<typeof grid>>();
  return (start: Point, end: Point, edge: Edge): Route => {
    for (const pad of [8 / zoom, 3 / zoom, 1, 0.000001]) {
      let lanes = grids.get(pad);
      if (!lanes) {
        lanes = grid(cards, width, height, pad, [], false);
        grids.set(pad, lanes);
      }
      const points = findPath(lanes.xs, lanes.ys, start, end, edge, pad);
      if (points) return { points, constrained: pad < 8 / zoom, clearance: pad };
    }
    return { points: [], constrained: true };
  };
}

export function lineRoutes(cards: readonly Card[], size: { width: number; height: number }, zoom: number,
  edges: readonly Edge[], previous?: Layout): Layout {
  const { width, height } = size;
  const valid = width > 0 && height > 0 && zoom > 0 && Number.isFinite((width + height) * zoom);
  cards = cards.filter(c => valid && Number.isFinite(c.x + c.y));
  const nodes = new Map(cards.map(c => [c.id, c]));
  const routes = new Map<string, Route>();
  const gap = 8 / zoom;
  // Only the departure and first bend move relative to the center as zoom
  // changes. Reserve the whole range swept by their fixed 20 px offset.
  const portOffset = 20 / zoom;
  const slack = (portOffset - 20) / 2, shift = 20 + slack;
  const ports = new Map<string, Lane[]>();
  for (const [id, outgoing] of Map.groupBy(edges, e => e.source)) {
    const card = nodes.get(id);
    if (!card || height * zoom < 56 || outgoing.length < 2 || outgoing.filter(e => nodes.has(e.target)).length < 2) continue;
    const center = card.y + height / 2;
    ports.set(id, lanes([center - shift, center + shift]).map(l => ({ ...l, slack })));
  }
  const { xs, ys, rows } = grid(cards, width, height, gap, [...ports.values()].flat());
  const fallback = fallbackRouter(cards, width, height, zoom);
  const sorted = [...edges].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  function save(edge: Edge, route: Route) {
    routes.set(edge.id, route);
    const { points } = route;
    const offset = points.length > 2 ? Math.sign(points[0].y - (nodes.get(edge.source)!.y + height / 2)) : 0;
    const portY = offset && points[0].y + offset * (shift - portOffset);
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1], q = points[i], flat = p.y === q.y;
      const a = flat ? p.x : p.y, b = flat ? q.x : q.y;
      const at = flat ? p.y : p.x;
      const wire = { edge, lo: Math.min(a, b), hi: Math.max(a, b), at, sign: Math.sign(b - a) };
      const margin = offset && i === 1 ? slack : 0;
      const occupied = offset && i <= 2 ? { ...wire, slack: margin } : wire;
      if (offset && i === 1) occupied.at = portY;
      if (offset && i === 2) {
        occupied.lo = Math.min(occupied.lo, portY - slack);
        occupied.hi = Math.max(occupied.hi, portY + slack);
      }
      for (const lane of flat ? rows : xs)
        if (Math.abs(lane.at - occupied.at) < gap + lane.slack + margin - eps) lane.wires.push(occupied);
    }
  }
  for (const edge of sorted) {
    const old = previous?.routes.get(edge.id);
    if (!old?.points.length) continue;
    const a = nodes.get(edge.source), b = nodes.get(edge.target);
    const start = old.points[0], end = old.points[old.points.length - 1];
    if (!a || !b || start.x !== a.x + width || end.x !== b.x || end.y !== b.y + height / 2) continue;
    const offset = Math.abs(start.y - (a.y + height / 2));
    if (offset && (!ports.has(a.id) || Math.abs(offset - portOffset) > eps)) continue;
    if (old.points.slice(1).every((q, i) => {
      const p = old.points[i], d = gap - eps;
      const left = Math.min(p.x, q.x) - width - d, right = Math.max(p.x, q.x) + d;
      const top = Math.min(p.y, q.y) - height - d, bottom = Math.max(p.y, q.y) + d;
      return cards.every(c => c.x <= left || c.x >= right || c.y <= top || c.y >= bottom ||
        (i === 0 && c === a) || (i === old.points.length - 2 && c === b));
    })) save(edge, old);
  }
  for (const edge of sorted) {
    if (routes.has(edge.id)) continue;
    const a = nodes.get(edge.source), b = nodes.get(edge.target);
    if (!a || !b) {
      save(edge, { points: [], constrained: true });
      continue;
    }
    const start = { x: a.x + width, y: a.y + height / 2 }, end = { x: b.x, y: b.y + height / 2 };
    const search = (x: Lane[], y: Lane[], exits?: Lane[]) => findPath(x, y, start, end, edge, gap, exits, portOffset);
    const exits = ports.get(a.id);
    let path = search(xs, ys, exits && b.y > a.y ? [...exits].reverse() : exits);
    const constrained = !path;
    if (!path) {
      const clear = (l: Lane) => ({ ...l, wires: [] });
      path = search(xs.map(clear), ys.map(clear));
    }
    if (path) {
      const delta = path[0].y - start.y;
      if (path.length > 2 && Math.abs(delta) > eps) {
        path[0].y = path[1].y = start.y + Math.sign(delta) * portOffset;
      }
      save(edge, { points: path, constrained });
    } else {
      // An exact-size route still has full clearance if no other wires were bypassed.
      const retry = fallback(start, end, edge);
      save(edge, { ...retry, constrained: retry.constrained || routes.size > 0 });
    }
  }

  return { routes };
}

export const lineTolerance = (zoom: number) => 0.001 / zoom;

// Group nearby coordinates without a rounding boundary between them.
export function groupLanes<T extends { at: number }>(runs: T[], tolerance: number) {
  const lanes = new Map<number, T[]>();
  let at = -Infinity;
  for (const run of runs.sort((a, b) => a.at - b.at)) {
    if (run.at - at >= tolerance) {
      at = run.at;
      lanes.set(at, []);
    }
    lanes.get(at)!.push(run);
  }
  return lanes;
}

export function lineJoins(edges: readonly Edge[], lines: ReadonlyMap<string, { points: Point[] }>, zoom: number) {
  const joins: Join[] = [];
  const horizontal: Wire[] = [], vertical: Wire[] = [];
  const tolerance = lineTolerance(zoom);
  for (const edge of edges) {
    const points = lines.get(edge.id)?.points;
    if (!points) continue;
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1], q = points[i], flat = p.y === q.y;
      const a = flat ? p.x : p.y, b = flat ? q.x : q.y;
      (flat ? horizontal : vertical).push({ edge, at: flat ? p.y : p.x,
        lo: Math.min(a, b), hi: Math.max(a, b), sign: Math.sign(b - a) });
    }
  }
  // Split overlapping runs at every membership change for summed stroke widths.
  for (const groups of [horizontal, vertical]) {
    for (const [at, wires] of groupLanes(groups, tolerance)) {
      if (wires.length < 2) continue;
      const cuts = [...new Set(wires.flatMap(w => [w.lo, w.hi]))].sort((a, b) => a - b);
      const point = (v: number) => groups === horizontal ? { x: v, y: at } : { x: at, y: v };
      for (let i = 1; i < cuts.length; i++) {
        if (cuts[i] - cuts[i - 1] < tolerance) continue;
        const active = wires.filter(w => w.lo <= cuts[i - 1] && w.hi >= cuts[i]);
        if (active.length < 2) continue;
        // A constrained route may coincide with unrelated traffic. Only
        // combine lines that really do share an endpoint and direction.
        for (const [sign, sameWay] of Map.groupBy(active, w => w.sign)) {
          const [from, to] = sign > 0 ? [cuts[i - 1], cuts[i]] : [cuts[i], cuts[i - 1]];
          const emit = (group: Wire[]) => joins.push({ from: point(from), to: point(to), ids: group.map(w => w.edge.id).sort() });
          const stems = Map.groupBy(sameWay, w => w.edge.source);
          for (const tail of Map.groupBy(sameWay, w => w.edge.target).values()) {
            if (tail.some(w => w.edge.source !== tail[0].edge.source)) emit(tail);
          }
          for (const stem of stems.values()) {
            if (stem.length < 2) continue;
            const { target, source } = stem[0].edge;
            const inTail = sameWay.some(w => w.edge.target === target && w.edge.source !== source);
            if (!inTail || stem.some(w => w.edge.target !== target)) emit(stem);
          }
        }
      }
    }
  }
  return joins;
}
