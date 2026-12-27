import { expect, test } from "vitest";
import { cardSize } from "@/ui/cardZoom";
import { createRouting, roundedPath, type LineGeometry } from "@/ui/edgeStyle";
import { source } from "../canvases";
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
