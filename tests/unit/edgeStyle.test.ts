import { expect, test } from "vitest";
import { cardSize } from "@/ui/cardZoom";
import { createRouting, roundedPath, type LineGeometry } from "@/ui/edgeStyle";
import { nineParts, source, twentyParts } from "../canvases";
import { randomLayouts } from "../routeLayouts";

test("circular corners use eight screen pixels capped by both half segments", () => {
  const points = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 40 }, { x: 72, y: 40 }];
  expect(roundedPath(points, 0.64)).toBe("M0 0 L47.5 0 A12.5 12.5 0 0 1 60 12.5 L60 34 A6 6 0 0 0 66 40 L72 40");
});

function lanes({ points, zoom }: LineGeometry, sourceY: number) {
  const { width, height } = cardSize(zoom);
  return JSON.stringify(points.slice(1, -1).map((p, i) => [
    Math.round((p.x - width / (2 * zoom)) * 1e5),
    Math.round((i ? p.y - height / (2 * zoom) : (p.y - sourceY) * zoom - height / 2) * 1e5),
  ]));
}

for (const [start, ...steps] of [[1, 0.9, 0.7, 0.65], [0.56, 0.64]]) {
  test("zoom preserves lanes during and after successive drags from " + start, { timeout: 30000 }, () => {
    const changes = { during: 0, released: 0, unrelated: 0, roundTrip: 0 };
    let checked = 0, hits = 0;
    for (const [i, layout] of randomLayouts(258, 100).entries()) {
      const route = createRouting();
      const nodes = layout.nodes.map(({ id, x, y }) => ({
        id, type: "card" as const, position: { x, y }, data: { ...source, componentKind: source.kind },
      }));
      const draw = (zoom: number) => route(nodes, layout.edges, zoom);
      draw(start).commit();
      for (let j = 0; j < 3; j++) {
        const moved = nodes[(i + j) % nodes.length];
        moved.position = { x: moved.position.x + 22, y: moved.position.y - 25 };
        const before = draw(start);
        for (const phase of ["during", "released", "roundTrip"] as const) {
          if (phase === "released") before.commit();
          if (phase === "roundTrip") draw(start === 1 ? 0.64 : 0.65).commit();
          for (const z of phase === "roundTrip" ? [start] : steps) {
            const after = draw(z);
            const width = cardSize(z).width / z, height = cardSize(z).height / z;
            for (const { id, source, target } of layout.edges) {
              const y = nodes[Number(source)].position.y;
              checked++;
              const { points } = after.lines.get(id)!;
              for (let k = 1; k < points.length; k++) {
                const p = points[k - 1], q = points[k];
                if (nodes.some(({ position: c }) => Math.max(p.x, q.x) > c.x + 1e-7 &&
                  Math.min(p.x, q.x) < c.x + width - 1e-7 && Math.max(p.y, q.y) > c.y + 1e-7 &&
                  Math.min(p.y, q.y) < c.y + height - 1e-7)) hits++;
              }
              if (lanes(before.lines.get(id)!, y) === lanes(after.lines.get(id)!, y)) continue;
              changes[phase]++;
              if (phase !== "roundTrip" && source !== moved.id && target !== moved.id) changes.unrelated++;
            }
            if (phase !== "during") after.commit();
          }
        }
      }
    }
    console.log({ start, checked, hits, ...changes });
    expect(hits).toBe(0);
    expect(changes).toEqual({ during: 0, released: 0, unrelated: 0, roundTrip: 0 });
  });
}

function intersects(line: LineGeometry, card: { x: number; y: number }, margin = 0) {
  const { points, zoom } = line;
  const { width, height } = cardSize(zoom);
  return points.slice(1).some((p, i) => {
    const q = points[i], d = margin - 1e-7;
    return Math.max(p.x, q.x) > card.x - d && Math.min(p.x, q.x) < card.x + width / zoom + d &&
      Math.max(p.y, q.y) > card.y - d && Math.min(p.y, q.y) < card.y + height / zoom + d;
  });
}

for (const sample of [nineParts, twentyParts]) {
  for (const zoom of [0.6, 0.8, 1]) {
    test(`dragging across ${sample.nodes.length} parts at ${zoom} keeps unblocked lines still`, () => {
      const nodes = sample.nodes.map(({ id, x, y }) => ({
        id, type: "card" as const, position: { x, y }, data: { ...source, componentKind: source.kind },
      }));
      const moved = nodes[0], home = moved.position, end = nodes[nodes.length - 1].position;
      const floor = zoom < 0.65 ? 0.56 : 0.65;
      const base = createRouting()(nodes, sample.edges, floor);
      const route = createRouting();
      const draw = () => route(nodes, sample.edges, zoom);
      const first = draw();
      first.commit();
      let jumps = 0, hits = 0;
      for (let frame = 1; frame <= 61; frame++) {
        const t = Math.min(frame, 60) / 60;
        moved.position = { x: home.x + (end.x - home.x) * t, y: home.y + (end.y - home.y) * t };
        const current = draw();
        if (frame === 60) current.commit();
        for (const { id, source, target } of sample.edges) {
          const line = current.lines.get(id)!;
          if (line.points.length < 2) throw Error("Missing " + id);
          if (nodes.some(n => intersects(line, n.position))) hits++;
          if (source === moved.id || target === moved.id ||
            intersects(base.lines.get(id)!, moved.position, 8 / floor)) continue;
          if (JSON.stringify(line.points) !== JSON.stringify(first.lines.get(id)!.points)) jumps++;
        }
      }
      expect({ jumps, hits }).toEqual({ jumps: 0, hits: 0 });
    });
  }
}

test("tight turns stay outside a card even when a full-sized arc would clip its corner", () => {
  const zoom = 0.6;
  const nodes = nineParts.nodes.map(({ id, x, y }) => ({
    id, type: "card" as const, position: { x, y }, data: { ...source, componentKind: source.kind },
  }));
  nodes[0].position = { x: 117, y: 156 + 2 / 3 };
  const line = createRouting()(nodes, nineParts.edges, zoom).lines.get("frontend-gateway")!;
  const path = roundedPath(line.points, zoom, line.clearance);
  const radii = Array.from(path.matchAll(/A([\d.]+)/g), match => Number(match[1]));
  expect(radii.length).toBeGreaterThan(0);
  expect(Math.max(...radii) * (1 - Math.SQRT1_2)).toBeLessThanOrEqual(1);
});

test("older close columns connect at the current zoom even when their base cards overlap", () => {
  const nodes = [0, 250, 500].map(x => ({
    id: String(x), type: "card" as const, position: { x, y: 0 }, data: { ...source, componentKind: source.kind },
  }));
  const edges = [{ id: "a", source: "0", target: "250" }, { id: "b", source: "250", target: "500" }];
  for (const zoom of [0.8, 1]) {
    const { lines } = createRouting()(nodes, edges, zoom);
    for (const { id, source, target } of edges) {
      const line = lines.get(id)!;
      expect(line.points[0].x).toBe(Number(source) + 188 / zoom);
      expect(line.points[line.points.length - 1].x).toBe(Number(target));
      expect(nodes.some(n => intersects(line, n.position))).toBe(false);
    }
  }
});

const cards = (positions: { id: string; x: number; y: number }[]) => positions.map(({ id, x, y }) => ({
  id, type: "card" as const, position: { x, y }, data: { ...source, componentKind: source.kind },
}));

for (const stale of [false, true]) {
  test("crossing 65% during a drag uses the latest resting cards and lines, stale=" + stale, () => {
    const route = createRouting();
    const { nodes, edges } = twentyParts;
    if (stale) route(cards(nodes.slice(0, 8)), edges.slice(0, 5), 0.6).commit();
    route(cards(nodes), edges, 0.95).commit();
    const expected = createRouting();
    expected(cards(nodes), edges, 0.6).commit();
    const moved = cards(nodes);
    moved[0].position = { x: 10, y: 10 };
    route(moved, edges, 0.95);
    for (let i = 1; i <= 30; i++) {
      moved[0].position = { x: i * 4, y: i * 5 };
      expect(route(moved, edges, 0.6).lines).toEqual(expected(moved, edges, 0.6).lines);
    }
  });
}

test("moving past an obstacle restores the resting path before release", () => {
  const route = createRouting();
  const nodes = cards([{ id: "a", x: 0, y: 0 }, { id: "b", x: 750, y: 0 }, { id: "c", x: 350, y: -200 }]);
  const draw = () => route(nodes, [{ id: "line", source: "a", target: "b" }], 1);
  const first = draw();
  first.commit();
  nodes[2].position.y = 0;
  expect(draw().lines).not.toEqual(first.lines);
  nodes[2].position.y = 200;
  expect(draw().lines).toEqual(first.lines);
});

test("a port trapped inside overlapping cards still draws a last-resort path", () => {
  const nodes = cards([0, 300, 150, 700].map((x, i) => ({ id: String(i), x, y: 0 })));
  const { lines } = createRouting()(nodes, [{ id: "line", source: "0", target: "3" }], 1);
  expect(lines.get("line")!.points).toEqual([
    { x: 338, y: 38.5 }, { x: 358, y: 38.5 }, { x: 358, y: -20 },
    { x: 680, y: -20 }, { x: 680, y: 38.5 }, { x: 700, y: 38.5 },
  ]);
});
