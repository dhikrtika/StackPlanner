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
    line(3, [40, -30], [40, 0], [100, 0]), line(3, [20, 0], [20, 60], [60, 60])];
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
  test("sample and random crossings match exhaustive pairs at " + zoom, { timeout: 30000 }, () => {
    const flow = projectToFlow(nineParts);
    const rates = new Map(createTrafficSelector()(flow).result!.lines.map(l => [l.id!, l.peak.total]));
    const sample = createRouting()(flow.nodes, flow.edges, zoom, rates).lines;
    expect([...sample].flatMap(([id, l]) => gaps(l).map(() => id))).toEqual(["server1-queue"]);
    const [gap] = gaps(sample.get("server1-queue")!);
    expect((gap.to - gap.from) * zoom).toBeCloseTo(10);
    let checked = 0, shortened = 0, affected = 0;
    for (const { nodes, edges } of [busy, ...randomLayouts(576, Number(process.env.CROSS_COUNT ?? 20))]) {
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
              (b === l.points.at(-1) ? strokePaths(l).length : 0),
            cuts: p.gaps?.filter(g => g.segment === i + 1) ?? [] };
        })));
      const before = shortened;
      for (const h of runs.filter(s => s.flat)) for (const v of runs.filter(s => !s.flat)) {
        const x = v.at, y = h.at;
        if (x <= h.lo + 1e-7 || x >= h.hi - 1e-7 || y <= v.lo + 1e-7 || y >= v.hi - 1e-7) continue;
        const group = runs.filter(s => s.flat ? Math.abs(s.at - y) < 1e-7 && s.lo + 1e-7 < x && x < s.hi - 1e-7 :
          Math.abs(s.at - x) < 1e-7 && s.lo + 1e-7 < y && y < s.hi - 1e-7);
        const winner = group.sort((a, b) => b.width - a.width || a.order - b.order)[0];
        for (const s of [h, v]) {
          const d = Math.abs((s.flat ? x : y) - s.start);
          const cut = s.cuts.find(g => g.from < d && d < g.to);
          if (!!cut === (s.flat === winner.flat)) throw Error(JSON.stringify({ h, v, winner, d }));
          if (cut && Math.min(d - cut.from, cut.to - d) * zoom < 4.99999) shortened++;
        }
        checked++;
      }
      if (shortened > before) affected++;
    }
    console.log({ zoom, checked, shortened, affected });
    expect(checked).toBeGreaterThan(100);
  });
}
