type Point = { x: number; y: number };
type Card = Point & { id: string };
type Edge = { id: string; source: string; target: string };
type Route = { points: Point[]; constrained: boolean };
type Join = { from: Point; to: Point; ids: string[] };
type Layout = { routes: Map<string, Route>; joins: Join[] };
type Interval = { lo: number; hi: number };
type Wire = Interval & { edge: Edge; at: number; sign: number };
type Lane = { at: number; blocks: Interval[]; wires: Wire[] };
type Span = Interval & { lane: Lane; start: number; parent?: Span };
const eps = 1e-7;

function lanes(coords: number[]): Lane[] {
  return coords.sort((a, b) => a - b)
    .filter((v, i) => !i || v - coords[i - 1] > eps)
    .map(at => ({ at, blocks: [], wires: [] }));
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
    const share = Math.abs(lane.at - w.at) < eps && (edge.source === w.edge.source || edge.target === w.edge.target);
    const sign = reverse ? -w.sign : w.sign;
    if (share && !sign) continue;
    if (w.hi > start + eps && !(share && sign > 0)) hi = Math.min(hi, Math.max(start, w.lo));
    if (w.lo < start - eps && !(share && sign < 0)) lo = Math.max(lo, Math.min(start, w.hi));
  }
  return { lane, lo, hi, start, parent };
}

function findPath(xs: Lane[], ys: Lane[], a: Point, b: Point, edge: Edge, pad: number) {
  const first = reach(ys.find(l => Math.abs(l.at - a.y) < eps)!, a.x + pad, edge);
  const last = reach(ys.find(l => Math.abs(l.at - b.y) < eps)!, b.x - pad, edge, undefined, true);
  if (first.hi < first.start - eps || last.lo > last.start + eps) return;
  if (a.y === b.y && first.start <= last.start + eps && first.hi >= last.start - eps) return [a, b];

  // Expand whole clear stretches, one bend per round. Stop as soon as a
  // vertical stretch reaches the target's horizontal approach.
  const visited = new Map<Lane, Span[]>();
  const near = (list: Lane[], v: number) => [...list].sort((a, b) => Math.abs(a.at - v) - Math.abs(b.at - v));
  // Try the first and second departure lanes in order. Leaving a full lane
  // between turns lets another line cross the gap in the opposite direction.
  const departure = near(xs.filter(l => l.at >= first.start - eps && l.at <= first.hi + eps), a.x + 2 * pad);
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
  let wave = [first], vertical = true;
  while (wave.length) {
    const next: Span[] = [];
    for (const s of wave) {
      const choices = !s.parent ? departure : vertical ? arrival : rows;
      for (const lane of choices) {
        const v = lane.at, u = s.lane.at;
        if (v < s.lo - eps || v > s.hi + eps || (!s.parent && v < s.start - eps)) continue;
        if (s.parent && v === s.start) continue;
        const known = visited.get(lane);
        if (known?.some(r => u >= r.lo - eps && u <= r.hi + eps && (r.start === u ||
          (r.lo < u - eps && r.hi > u + eps)))) continue;
        const r = reach(lane, u, edge, s);
        if (vertical && v >= last.lo - eps && v <= last.start + eps && b.y >= r.lo - eps && b.y <= r.hi + eps && b.y !== u) {
          const path = [b, { x: v, y: b.y }];
          let upright = true;
          for (let part: Span | undefined = r; part?.parent; part = part.parent) {
            path.push(upright ? { x: part.lane.at, y: part.start } : { x: part.start, y: part.lane.at });
            upright = !upright;
          }
          return [...path, a].reverse();
        }
        if (known) known.push(r);
        else visited.set(lane, [r]);
        if (r.hi > r.lo) next.push(r);
      }
    }
    wave = next;
    vertical = !vertical;
  }
}

function grid(cards: readonly Card[], w: number, h: number, gap: number, reserve = true) {
  const offsets = [1, 2, 3, 4];
  const around = (v: number, size: number) => offsets.flatMap(k => [v - k * gap, v + size + k * gap]);
  const xs = lanes(cards.flatMap(p => around(p.x, w)));
  const ys = lanes(cards.flatMap(p => [p.y + h / 2, ...around(p.y, h)]));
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
    for (const l of ys) if (l.at > p.y - gap + eps && l.at < p.y + h + gap - eps)
      l.blocks.push({ lo: p.x - gap, hi: p.x + w + gap });
  }
  return { xs, ys };
}

export function lineRoutes(cards: readonly Card[], size: { width: number; height: number }, zoom: number,
  edges: readonly Edge[], previous?: Layout): Layout {
  const { width, height } = size;
  const valid = width > 0 && height > 0 && zoom > 0 && Number.isFinite((width + height) * zoom);
  cards = cards.filter(c => valid && Number.isFinite(c.x + c.y));
  const nodes = new Map(cards.map(c => [c.id, c]));
  const routes = new Map<string, Route>();
  const joins: Join[] = [];
  // Solve once in the geometry of the largest cards in this zoom tier.
  // At higher zoom only the port stubs extend into the space vacated by the card.
  const screenW = Math.round(width * zoom * 1e8) / 1e8;
  const screenH = Math.round(height * zoom * 1e8) / 1e8;
  let floor = zoom < 0.65 ? 0.56 : 0.65;
  // Closely spaced older designs can require a higher minimum zoom.
  for (let i = 0; i < cards.length && floor < zoom; i++) {
    for (let j = 0; j < i; j++) {
      const x = Math.abs(cards[i].x - cards[j].x), y = Math.abs(cards[i].y - cards[j].y);
      const required = Math.min((screenW + 16) / x, (screenH + 16) / y);
      floor = Math.min(zoom, Math.max(floor, required));
    }
  }
  const gap = 8 / floor, w = screenW / floor, h = screenH / floor;
  const dx = (width - w) / 2, dy = (height - h) / 2;
  const { xs, ys } = grid(cards, w, h, gap);
  const centers = new Map(cards.map(c => [c.y + h / 2, c.y + height / 2]));
  const horizontal = new Map<number, Wire[]>(), vertical = new Map<number, Wire[]>();
  const sorted = [...edges].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  function save(edge: Edge, route: Route) {
    routes.set(edge.id, route);
    const { points } = route;
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1], q = points[i], flat = p.y === q.y;
      const a = flat ? p.x : p.y, b = flat ? q.x : q.y;
      const at = flat ? p.y : p.x;
      const groups = flat ? horizontal : vertical;
      const wire = { edge, lo: Math.min(a, b), hi: Math.max(a, b), at, sign: Math.sign(b - a) };
      const group = groups.get(at);
      if (group) group.push(wire);
      else groups.set(at, [wire]);
      const shift = flat ? dx : dy;
      const occupied = { ...wire, lo: wire.lo - shift, hi: wire.hi - shift, at: at - (flat ? dy : dx) };
      for (const lane of flat ? ys : xs) if (Math.abs(lane.at - occupied.at) < gap - eps) lane.wires.push(occupied);
    }
  }
  for (const edge of sorted) {
    const old = previous?.routes.get(edge.id);
    if (!old?.points.length) continue;
    const a = nodes.get(edge.source), b = nodes.get(edge.target);
    const start = old.points[0], end = old.points[old.points.length - 1];
    if (!a || !b || start.x !== a.x + width || start.y !== a.y + height / 2 || end.x !== b.x || end.y !== b.y + height / 2) continue;
    if (old.points.slice(1).every((q, i) => {
      const p = old.points[i], d = 8 / zoom - eps;
      return cards.every(c => (i === 0 && c === a) || (i === old.points.length - 2 && c === b) ||
        Math.max(p.x, q.x) <= c.x - d || Math.min(p.x, q.x) >= c.x + width + d ||
        Math.max(p.y, q.y) <= c.y - d || Math.min(p.y, q.y) >= c.y + height + d);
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
    const search = (x: Lane[], y: Lane[]) => findPath(x, y,
      { x: a.x + w, y: a.y + h / 2 }, { x: b.x, y: b.y + h / 2 }, edge, gap);
    let path = search(xs, ys);
    const constrained = !path;
    if (!path) {
      const clear = (l: Lane) => ({ ...l, wires: [] });
      path = search(xs.map(clear), ys.map(clear));
    }
    if (path) {
      const points = path.map(p => ({ x: p.x + dx, y: centers.get(p.y) ?? p.y + dy }));
      points[0] = start;
      points[points.length - 1] = end;
      save(edge, { points, constrained });
    } else {
      let points;
      for (const pad of [8 / zoom, 1, 0.000001]) {
        const fallback = grid(cards, width, height, pad, false);
        points = findPath(fallback.xs, fallback.ys, start, end, edge, pad);
        if (points) break;
      }
      save(edge, { points: points ?? [], constrained: true });
    }
  }

  // Split overlapping runs at every membership change for summed stroke widths.
  for (const groups of [horizontal, vertical]) {
    for (const [at, wires] of groups) {
      if (wires.length < 2) continue;
      const cuts = [...new Set(wires.flatMap(w => [w.lo, w.hi]))].sort((a, b) => a - b);
      const point = (v: number) => groups === horizontal ? { x: v, y: at } : { x: at, y: v };
      for (let i = 1; i < cuts.length; i++) {
        const active = wires.filter(w => w.lo <= cuts[i - 1] && w.hi >= cuts[i]);
        if (active.length < 2) continue;
        // A constrained route may coincide with unrelated traffic. Only
        // combine lines that really do share an endpoint and direction.
        for (const [sign, sameWay] of Map.groupBy(active, w => w.sign)) {
          const [from, to] = sign > 0 ? [cuts[i - 1], cuts[i]] : [cuts[i], cuts[i - 1]];
          const emit = (group: Wire[]) => joins.push({ from: point(from), to: point(to), ids: group.map(w => w.edge.id) });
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
  return { routes, joins };
}
