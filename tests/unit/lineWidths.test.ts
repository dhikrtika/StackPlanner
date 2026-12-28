import { expect, test } from "vitest";
import { createDisplayEdges } from "@/ui/CardFlow";
import { createRouting, lineWidth, strokePaths } from "@/ui/edgeStyle";
import { projectToFlow } from "@/ui/flowMapping";
import { createTrafficSelector } from "@/ui/traffic";
import { nineParts, source } from "../canvases";
import { randomLayouts } from "../routeLayouts";

test("peak limits tolerate floating point noise", () => {
  expect([0, 99, 100, 499, 500, 999, 1000, 100 - 1e-14].map(lineWidth))
    .toEqual([1.5, 1.5, 3, 3, 4.5, 4.5, 6, 3]);
});

test("only a changed drawing invalidates a cached edge, including its shared section", () => {
  const { nodes, edges } = projectToFlow(nineParts);
  const route = createRouting(), display = createDisplayEdges();
  const draw = (peak: number, list = edges) => {
    const rates = new Map([["server1-cache", 60], ["server2-cache", peak]]);
    return display(list, route(nodes, list, 1, rates).lines).find(e => e.id === "server1-cache")!;
  };
  const first = draw(40 - 1e-14);
  expect(first.data.line?.pieces.map(p => p.width)).toEqual([1.5, 3]);
  expect(draw(41)).toBe(first);
  expect(draw(0)).not.toBe(first);
  draw(41);
  expect(draw(41, edges.filter(e => e.id !== "server2-cache")).data.line?.pieces.map(p => p.width)).toEqual([1.5]);
  expect(createRouting()(nodes, edges, 1).lines.get(edges[0].id)?.pieces[0].width).toBe(1.5);
});

test("moving a branch off a shared run updates its width without recalculating traffic", () => {
  const flow = projectToFlow({
    ...nineParts, workload: { ...nineParts.workload, dau: 51840 },
    nodes: nineParts.nodes.slice(0, 3),
    edges: [nineParts.edges[0], { id: "direct", source: "frontend", target: "balancer" }],
  });
  const route = createRouting(), traffic = createTrafficSelector();
  const home = flow.nodes[2].position;
  flow.nodes[2].position = flow.nodes[1].position;
  const initial = traffic(flow);
  const rates = new Map(initial.result!.lines.map(line => [line.id!, line.peak.total]));
  const draw = () => route(flow.nodes, flow.edges, 1, rates);
  const together = draw();
  together.commit();
  const widths = (drawing: ReturnType<typeof draw>) =>
    drawing.lines.get("frontend-gateway")!.pieces.map(p => p.width);
  expect(widths(together)).toEqual([3]);
  const nodes = flow.nodes.map(node => node.id === "balancer" ? { ...node, position: home } : node);
  expect(traffic({ ...flow, nodes })).toBe(initial);
  expect(widths(route(nodes, flow.edges, 1, rates))).toEqual([3, 1.5]);
});

test("every interval matches a slow sweep of coincident, related, same-direction segments", () => {
  let unrelated = 0, changes = 0;
  const tight = {
    nodes: [0, 500, 0, 500].map((x, i) => ({ id: String(i), x, y: 0 })),
    edges: [{ id: "a", source: "0", target: "1" }, { id: "b", source: "2", target: "3" }],
  };
  for (const { nodes, edges } of [tight, ...randomLayouts(734, 40)]) {
    const cards = nodes.map(({ id, x, y }) => ({ id, type: "card" as const, position: { x, y }, data: { ...source, componentKind: source.kind } }));
    const rates = new Map(edges.map((e, i) => [e.id, [60, 250, 480, 540][i % 4]]));
    for (const zoom of [0.56, 0.65, 1, 1.5]) {
      const { lines } = createRouting()(cards, edges, zoom, rates);
      const segments = edges.flatMap(edge => {
        const line = lines.get(edge.id)!;
        const { pieces } = line;
        const chain = pieces.flatMap((piece, i) => {
          const prev = pieces[i - 1]?.points.at(-1);
          if (prev && (piece.points[0].x !== prev.x || piece.points[0].y !== prev.y)) throw Error("Disconnected pieces");
          return piece.points.slice(i ? 1 : 0);
        });
        const bends = chain.filter((p, i) => !i || i === chain.length - 1 ||
          (chain[i - 1].x === p.x) !== (chain[i + 1].x === p.x));
        if (JSON.stringify(bends) !== JSON.stringify(line.points)) throw Error("Route changed");
        if (pieces.length >= 3) changes++;
        return pieces.flatMap(({ points, width }) => points.slice(1).map((b, i) => {
          const a = points[i], flat = a.y === b.y;
          const start = flat ? a.x : a.y, end = flat ? b.x : b.y;
          return { edge, width, flat, at: flat ? a.y : a.x, forward: end > start,
            lo: Math.min(start, end), hi: Math.max(start, end) };
        }));
      });
      for (const s of segments) {
        const same = segments.filter(t => s.flat === t.flat && Math.abs(s.at - t.at) < 1e-7 &&
          s.forward === t.forward && s.hi > t.lo && s.lo < t.hi);
        const cuts = same.flatMap(t => [t.lo, t.hi]).sort((a, b) => a - b);
        for (let i = 1; i < cuts.length; i++) {
          const mid = (cuts[i - 1] + cuts[i]) / 2;
          if (mid <= s.lo || mid >= s.hi || cuts[i] - cuts[i - 1] < 1e-7) continue;
          const group = same.filter(t => t.lo < mid && mid < t.hi);
          const sums = (["source", "target"] as const).map(key => group.reduce((n, t) =>
            n + (s.edge[key] === t.edge[key] ? rates.get(t.edge.id)! : 0), 0));
          if (group.some(t => t.edge.source !== s.edge.source && t.edge.target !== s.edge.target)) unrelated++;
          const peak = Math.max(...sums);
          const expected = peak >= 1000 ? 6 : peak >= 500 ? 4.5 : peak >= 100 ? 3 : 1.5;
          if (s.width !== expected) throw Error(JSON.stringify({ zoom, s, group, expected }));
        }
      }
    }
  }
  expect(changes).toBeGreaterThan(0);
  expect(unrelated).toBeGreaterThan(0);
});

const zooms = [0.56, 0.6, 0.64, 0.65, 0.8, 1, 1.5, 2];

function example(coords: number[][], links: number[][], zoom: number) {
  const nodes = coords.map(([x, y], i) => ({ id: String(i), type: "card" as const,
    position: { x, y }, data: { ...source, componentKind: source.kind } }));
  const edges = links.map(([a, b], i) => ({ id: String(i), source: String(a), target: String(b) }));
  return [...createRouting()(nodes, edges, zoom, new Map(links.map((l, i) => [String(i), l[2]]))).lines.values()];
}

test("a short step can reverse or collapse without losing either corner", () => {
  const cases = [{ coords: [[40, 130], [740, 580], [1090, 150], [1090, 540], [740, 70]],
    links: [[0, 3, 600], [0, 2, 600]] }, ...randomLayouts(981, 20).map(({ nodes, edges }) => ({
    coords: nodes.map(n => [n.x, n.y]), links: edges.map((e, i) => [+e.source, +e.target, i % 2 ? 60 : 600]),
  }))];
  for (const { coords, links } of cases) for (const zoom of zooms) {
    for (const { points, pieces } of example(coords, links, zoom)) {
      let index = 0, last = points[0];
      for (const piece of pieces) {
        if (piece.points[0].x !== last.x || piece.points[0].y !== last.y) throw Error("Disconnected pieces");
        for (let i = 1; i < piece.points.length; i++) {
          const a = piece.points[i - 1], b = piece.points[i], end = points[index + 1];
          if (a.x !== b.x && a.y !== b.y) throw Error("Slanted stroke");
          if (b.x < Math.min(a.x, end.x) || b.x > Math.max(a.x, end.x) ||
            b.y < Math.min(a.y, end.y) || b.y > Math.max(a.y, end.y)) throw Error("Piece outside route");
          if (b.x === end.x && b.y === end.y) index++;
          last = b;
        }
      }
      if (index !== points.length - 1) throw Error("Incomplete route");
    }
  }
});

test("the width changes at the displayed offset port lane", () => {
  for (const zoom of zooms) {
    const [main, branch] = example([[40, 370], [390, 440], [390, 170], [1090, 390]],
      [[0, 3, 1200], [2, 3, 50], [0, 2, 50]], zoom);
    expect(branch.pieces[1].points[0]).toEqual(main.points[1]);
  }
});

test("a card held four pixels from the target preserves the summed arrow", () => {
  const lines = example([[0, 0], [0, 300], [800, 150], [608, 150]], [[0, 2, 290], [1, 2, 290]], 1);
  for (const line of lines) {
    expect(line.pieces.at(-1)?.width).toBe(4.5);
    expect(strokePaths(line).length).toBeCloseTo(10.15);
  }
});
