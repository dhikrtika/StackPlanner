import { cardSize } from "@/ui/cardZoom";
import { expect, test } from "vitest";
import { createDisplayEdges } from "@/ui/CardFlow";
import { createRouting, strokePaths, type LineGeometry } from "@/ui/edgeStyle";
import { cutCrossings } from "@/ui/crossings";
import { projectToFlow } from "@/ui/flowMapping";
import { createTrafficSelector } from "@/ui/traffic";
import { busy, nineParts, source } from "../canvases";
import { randomLayouts } from "../routeLayouts";

function line(width: number, ...coords: number[][]): LineGeometry {
  const points = coords.map(([x, y]) => ({ x, y }));
  return { points, pieces: [{ width, points }], arrow: true, zoom: 1 };
}
const across = (width = 3) => line(width, [0, 0], [100, 0]);
const down = (x: number, width = 6) => line(width, [x, -30], [x, 30], [100, 30]);
const gaps = (l: LineGeometry) => l.pieces.flatMap(p => p.gaps ?? []);

test("ties use the first member and all copies of a thinner run open together", () => {
  const a = across(), b = down(30, 3), c = across(), d = down(70);
  cutCrossings([a, b, c, d]);
  expect(gaps(a)).toEqual([{ segment: 1, from: 65, to: 75 }]);
  expect(gaps(c)).toEqual(gaps(a));
  expect(gaps(b)).toEqual([{ segment: 1, from: 25, to: 35 }]);
  expect(gaps(d)).toEqual([]);
});

test("corners, joins, coincident lanes, ports and arrowheads stay intact", () => {
  const lines = [across(), across(), down(0), down(100), down(97),
    line(3, [40, -30], [40, 0], [100, 0]), line(3, [20, 0], [20, 15], [60, 15])];
  cutCrossings(lines);
  expect(lines.flatMap(gaps)).toEqual([]);
});

test("nearby cuts consume crumbs, but preserve a stronger crossing and the arrow", () => {
  const l = across(), thin = down(54, 1.5);
  cutCrossings([l, down(20), down(24), down(35), down(50), thin, down(88)]);
  expect(gaps(l)[0]).toEqual({ segment: 1, from: 15, to: 40 });
  expect(gaps(l)[1].to).toBeLessThan(54);
  expect(gaps(l)[2].to).toBeLessThanOrEqual(100 - strokePaths(l).length);
  expect(gaps(thin)).toHaveLength(1);
});

test("a cluster of cuts cannot reach across an unbroken crossing", () => {
  const l = across();
  cutCrossings([l, down(38), down(39), down(40, 1.5), down(41), down(42)]);
  expect(gaps(l)).toHaveLength(2);
  expect(gaps(l)[0].to).toBeLessThan(40);
  expect(gaps(l)[1].from).toBeGreaterThan(40);
});

test("an unchanged width at a fork still protects the join on both copies", () => {
  const main = across(), fork = line(3, [0, 0], [40, 0], [40, 40], [100, 40]);
  cutCrossings([main, fork, line(6, [37, -30], [37, 60], [100, 60])]);
  expect(gaps(main)).toEqual(gaps(fork));
  expect(gaps(main)[0].to).toBeLessThan(40);
});

test("a cut fits beside a bend or a change in width", () => {
  const a = line(3, [0, 0], [40, 0], [40, 40], [100, 40]);
  const b = across();
  b.pieces = [across().pieces[0], line(6, [100, 0], [160, 0]).pieces[0]];
  b.points = [{ x: 0, y: 0 }, { x: 160, y: 0 }];
  cutCrossings([a, down(37), b, down(97)]);
  expect(gaps(a)[0].to).toBeLessThanOrEqual(40);
  expect(gaps(b).at(-1)!.to).toBeLessThanOrEqual(100);
  expect(strokePaths(a).strokes[0].path).toContain("L32 0 M");
});

test("movement, deletion and traffic refresh only affected drawings", () => {
  const display = createDisplayEdges(), edge = { id: "x", source: "a", target: "b" };
  const draw = (...others: LineGeometry[]) => {
    const l = across();
    cutCrossings([l, ...others]);
    return display([edge], new Map([["x", l]]))[0];
  };
  const initial = draw(down(20));
  expect(draw(down(20))).toBe(initial);
  const moved = draw(down(30));
  expect(moved).not.toBe(initial);
  expect(moved.data.line!.points).toEqual(initial.data.line!.points);
  expect(draw(down(30, 1.5))).not.toBe(moved);
  expect(draw(down(30))).not.toBe(draw());
});

for (const zoom of [0.56, 0.65, 1, 1.5]) {
  test("sample and random crossings match exhaustive pairs at " + zoom, { timeout: 180000 }, () => {
    const flow = projectToFlow(nineParts);
    const rates = new Map(createTrafficSelector()(flow).result!.lines.map(l => [l.id!, l.peak.total]));
    const sample = createRouting()(flow.nodes, flow.edges, zoom, rates).lines;
    expect([...sample].flatMap(([id, l]) => gaps(l).map(() => id))).toEqual(["server1-queue"]);
    const [gap] = gaps(sample.get("server1-queue")!);
    expect((gap.to - gap.from) * zoom).toBeCloseTo(10);
    let checked = 0, blocked = 0, shortened = 0, affected = 0;
    for (const { nodes, edges } of randomLayouts(576, Number(process.env.CROSS_COUNT ?? 20))) {
      const cards = nodes.map(({ id, x, y }) => ({ id, type: "card" as const,
        position: { x, y }, data: { ...source, componentKind: source.kind } }));
      const peaks = new Map(edges.map((e, i) => [e.id, [20, 100, 550, 1200][i % 4]]));
      const { lines } = createRouting()(cards, edges, zoom, peaks);
      const runs = [...lines.values()].flatMap((l, order) => l.pieces.flatMap(p =>
        p.points.slice(1).map((b, i) => {
          const a = p.points[i], flat = a.y === b.y;
          const start = flat ? a.x : a.y, end = flat ? b.x : b.y;
          return { order, flat, start, at: flat ? a.y : a.x, width: p.width,
            lo: Math.min(start, end), hi: Math.max(start, end) -
              (p === l.pieces.at(-1) && i === p.points.length - 2 ? strokePaths(l).length : 0),
            cuts: p.gaps?.filter(g => g.segment === i + 1) ?? [] };
        })));
      const before = shortened;
      const pairs = [];
      for (const h of runs.filter(s => s.flat)) for (const v of runs.filter(s => !s.flat)) {
        const x = v.at, y = h.at;
        if (x <= h.lo + 1e-7 || x >= h.hi - 1e-7 || y <= v.lo + 1e-7 || y >= v.hi - 1e-7) continue;
        pairs.push({ h, v, x, y });
      }
      for (const { h, v, x, y } of pairs) {
        const group = runs.filter(s => s.flat ? Math.abs(s.at - y) < 1e-7 && s.lo + 1e-7 < x && x < s.hi - 1e-7 :
          Math.abs(s.at - x) < 1e-7 && s.lo + 1e-7 < y && y < s.hi - 1e-7);
        const winner = group.sort((a, b) => b.width - a.width || a.order - b.order)[0];
        const under = winner.flat ? v : h;
        const position = under.flat ? x : y;
        const lane = runs.filter(s => s.flat === under.flat && Math.abs(s.at - under.at) < 1e-7);
        const ends = lane.flatMap(s => [s.lo, s.hi]);
        let closed = false;
        if (ends.some(n => Math.abs(n - position) < 1e-7)) {
          // Coincident runs share the lowest coordinate. Even a rounding sliver leaves no room.
          const at = Math.min(...runs.filter(s => s.flat !== under.flat &&
            Math.abs(s.at - position) < 1e-7).map(s => s.at));
          const touching = lane.filter(s => s.lo <= at && at <= s.hi);
          // Allow a 10 px opening plus 2 px of stroke before the next join or crossing.
          const nearby = (n: number) => n !== at && Math.abs(n - at) < 12 / zoom;
          const crowded = ends.some(nearby) || pairs.some(p =>
            under.flat ? p.y === y && nearby(p.x) : p.x === x && nearby(p.y));
          closed = crowded || touching.some(s => s.width !== winner.width);
          if (closed) blocked++;
        }
        for (const s of [h, v]) {
          const d = Math.abs((s.flat ? x : y) - s.start);
          const cut = s.cuts.find(g => g.from < d && d < g.to);
          const shouldOpen = s === under && !closed;
          if (!!cut !== shouldOpen) throw Error(JSON.stringify({ h, v, winner, d, closed, shouldOpen }));
          if (cut && Math.min(d - cut.from, cut.to - d) * zoom < 4.99999) shortened++;
        }
        checked++;
      }
      if (shortened > before) affected++;
    }
    console.log({ zoom, checked, blocked, shortened, affected });
    expect(blocked).toBeGreaterThan(0);
    expect(checked - blocked).toBeGreaterThan(100);
  });
}

test("busy traffic leaves daylight between parallel strokes and unrelated cards", () => {
  const flow = projectToFlow(busy);
  const rates = new Map(createTrafficSelector()(flow).result!.lines.map(l => [l.id!, l.peak.total]));
  for (const zoom of [0.56, 0.65, 1]) {
    const { lines } = createRouting()(flow.nodes, flow.edges, zoom, rates);
    const runs = flow.edges.flatMap(edge => lines.get(edge.id)!.pieces.flatMap(p =>
      p.points.slice(1).map((b, i) => {
        const a = p.points[i], flat = a.y === b.y;
        const x = flat ? a.x : a.y, y = flat ? b.x : b.y;
        return { edge, flat, width: p.width, at: (flat ? a.y : a.x) * zoom,
          lo: Math.min(x, y) * zoom, hi: Math.max(x, y) * zoom };
      })));
    expect(new Set(runs.filter(s => s.width >= 4.5).map(s => s.edge.id)).size).toBeGreaterThan(15);
    for (const s of runs) {
      for (const t of runs) {
        if (s.flat !== t.flat || Math.abs(s.at - t.at) < 1e-6 || s.lo >= t.hi || t.lo >= s.hi) continue;
        expect(Math.abs(s.at - t.at), JSON.stringify({ s, t, zoom })).toBeGreaterThan((s.width + t.width) / 2);
      }
      for (const card of busy.nodes) {
        if (card.id === s.edge.source || card.id === s.edge.target) continue;
        const size = cardSize(zoom);
        const lo = (s.flat ? card.x : card.y) * zoom, at = (s.flat ? card.y : card.x) * zoom;
        const along = Math.max(0, lo - s.hi, s.lo - lo - (s.flat ? size.width : size.height));
        const across = Math.max(0, at - s.at, s.at - at - (s.flat ? size.height : size.width));
        expect(Math.hypot(along, across), JSON.stringify({ s, card, zoom })).toBeGreaterThan(s.width / 2);
      }
    }
  }
});

test("nearly coincident runs share the strongest crossing even across a rounding boundary", () => {
  const a = line(1.5, [0, 0.00049], [100, 0.00049]);
  const b = line(6, [0, 0.00051], [100, 0.00051]);
  const vertical = down(50, 3);
  cutCrossings([a, vertical, b]);
  expect(gaps(a)).toEqual([]);
  expect(gaps(b)).toEqual([]);
  expect(gaps(vertical)).toHaveLength(1);
});

test("a fork at the crossing blocks a cut that would be filled on one side", () => {
  const main = across(), fork = line(3, [0, 0], [40, 0], [40, 40], [100, 40]);
  cutCrossings([main, fork, down(40), down(39.9996)]);
  expect(gaps(main)).toEqual([]);
  expect(gaps(fork)).toEqual([]);
});

test("the bend stops where the adjacent opening starts", () => {
  const bend = line(3, [0, 0], [40, 0], [40, 40], [100, 40]);
  cutCrossings([bend, down(37)]);
  expect(strokePaths(bend).strokes[0].path).toContain("M38.5 0 L38.5 0 A1.5 1.5");
});

test("copies with different starts leave the same openings on either side of a blocked fork", () => {
  const a = across(), b = line(3, [10, 0], [100, 0]);
  const fork = line(3, [10, 0], [40, 0], [40, 40], [100, 40]);
  cutCrossings([a, b, fork, down(37), down(40), down(43)]);
  const openings = (l: LineGeometry) => gaps(l).map(g => {
    const start = l.pieces[0].points[g.segment - 1].x;
    return [start + g.from, start + g.to];
  });
  expect(openings(a)).toEqual([[32, 38.5], [41.5, 48]]);
  expect(openings(b)).toEqual(openings(a));
  expect(openings(fork)).toEqual([[32, 38.5]]);
});

test("a wide stroke ending at a tie keeps the join closed", () => {
  const through = across(), thick = line(6, [0, 0], [40, 0], [40, 30], [100, 30]);
  cutCrossings([down(40, 3), through, thick]);
  expect(gaps(through)).toEqual([]);
});

test("an empty piece list cannot hide a changed route in the display cache", () => {
  const display = createDisplayEdges(), edge = { id: "x", source: "a", target: "b" };
  const draw = (y: number) => {
    const route = line(3, [0, y], [100, y]);
    route.pieces = [];
    return display([edge], new Map([[edge.id, route]]))[0];
  };
  expect(draw(0)).not.toBe(draw(10));
});
