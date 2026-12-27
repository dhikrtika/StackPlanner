import { expect, it } from "vitest";
import { lineRoutes } from "@/core/lineRoutes";
import { cardSize } from "@/ui/cardZoom";
import { nineParts, twentyParts } from "../canvases";
import { largeLayout, randomLayouts } from "../routeLayouts";

type Layout = typeof twentyParts;
type Point = { x: number; y: number };
const dimensions = (z: number) => ({ width: cardSize(z).width / z, height: cardSize(z).height / z });
const run = (l: Layout, z = 1, before?: ReturnType<typeof lineRoutes>) =>
  lineRoutes(l.nodes, dimensions(z), z, l.edges, before);
const epsilon = 1e-7;

function segments(path: Point[]) {
  return path.slice(1).map((b, i) => {
    const a = path[i];
    if ((a.x === b.x) === (a.y === b.y) || !Number.isFinite(a.x + a.y + b.x + b.y)) throw Error("Invalid segment");
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y),
      horizontal: a.y === b.y, forward: a.x + a.y < b.x + b.y };
  });
}

function hits(s: ReturnType<typeof segments>[number], p: Point, z: number, margin: number) {
  const { width, height } = dimensions(z);
  return s.right > p.x - margin + epsilon && s.x < p.x + width + margin - epsilon &&
    s.bottom > p.y - margin + epsilon && s.y < p.y + height + margin - epsilon;
}

function inspect(l: Layout, z: number) {
  const { routes, joins } = run(l, z);
  for (const j of joins) {
    const members = j.ids.map(id => l.edges.find(e => e.id === id)!);
    if (!members.every(e => e.source === members[0].source) && !members.every(e => e.target === members[0].target))
      throw Error("Unrelated lines marked as joined");
  }
  const { width, height } = dimensions(z);
  const gap = 8 / z;
  const seen = [];
  let tight = 0;
  for (const e of l.edges) {
    const { points, constrained } = routes.get(e.id)!;
    const a = l.nodes.find(p => p.id === e.source)!;
    const b = l.nodes.find(p => p.id === e.target)!;
    const last = points[points.length - 1];
    if (points.length < 2 || points[0].x !== a.x + width || points[0].y !== a.y + height / 2 ||
      last.x !== b.x || last.y !== b.y + height / 2 || points[1].x <= points[0].x ||
      points[points.length - 2].x >= last.x) throw Error("Wrong port");
    if (constrained) tight++;
    const pieces = segments(points);
    if (b.x <= a.x && !pieces.some(s => s.horizontal && !s.forward)) throw Error("Missing detour");
    for (const [i, s] of pieces.entries()) {
      for (const p of l.nodes) {
        const port = (!i && p === a) || (i === pieces.length - 1 && p === b);
        if (hits(s, p, z, constrained || port ? 0 : gap)) throw Error("Card hit " + JSON.stringify({ e, s, p, z }));
      }
      for (const prior of seen) {
        const t = prior.s;
        if (s.horizontal !== t.horizontal || constrained || prior.constrained) continue;
        const distance = Math.abs(s.horizontal ? t.y - s.y : t.x - s.x);
        if (distance >= gap - epsilon) continue;
        const start = Math.max(s.horizontal ? t.x : t.y, s.horizontal ? s.x : s.y);
        const end = Math.min(s.horizontal ? t.right : t.bottom, s.horizontal ? s.right : s.bottom);
        if (end <= start + epsilon) continue;
        if (distance > epsilon || s.forward !== t.forward || (e.source !== prior.e.source && e.target !== prior.e.target))
          throw Error("Parallel conflict " + JSON.stringify({ e, s, prior, z }));
        const covered = joins.filter(j => j.ids.includes(e.id) && j.ids.includes(prior.e.id)).reduce((sum, j) => {
          const [part] = segments([j.from, j.to]);
          if (part.horizontal !== s.horizontal || (s.horizontal ? s.y !== part.y : s.x !== part.x)) return sum;
          return sum + Math.max(0, Math.min(end, s.horizontal ? part.right : part.bottom) - Math.max(start, s.horizontal ? part.x : part.y));
        }, 0);
        if (Math.abs(covered - end + start) > epsilon) throw Error("Missing shared segment " + JSON.stringify({ s, prior, points, e, z, covered }));
      }
      seen.push({ e, s, constrained });
    }
    for (const other of l.edges) {
      if (other !== e && other.target === b.id && !joins.some(j => j.to.x === b.x && j.to.y === last.y &&
        j.ids.includes(e.id) && j.ids.includes(other.id))) throw Error("Missing shared arrow");
    }
  }
  return tight;
}

it("gives identical routes and joins in reverse input order", () => {
  for (const l of [nineParts, twentyParts]) {
    expect(run(l)).toEqual(run({ nodes: [...l.nodes].reverse(), edges: [...l.edges].reverse() }));
    for (const z of [0.56, 0.65, 1]) expect(inspect(l, z)).toBe(0);
  }
});

it("keeps cards clear and lanes separate across 1,000 layouts and three zooms", { timeout: 120000 }, () => {
  let tight = 0, total = 0;
  for (const l of randomLayouts(735, 1000)) {
    for (const z of [0.56, 0.65, 1]) {
      tight += inspect(l, z);
      total += l.edges.length;
    }
  }
  console.log({ tight, total });
  expect(tight / total).toBeLessThan(0.01);
});

it("keeps unrelated unblocked lines stationary through 500 moves", { timeout: 30000 }, () => {
  let changed = 0, checked = 0;
  for (const [i, l] of randomLayouts(83, 500).entries()) {
    const z = [0.56, 0.65, 1][i % 3];
    const before = run(l, z);
    const moved = l.nodes[i % l.nodes.length];
    moved.x += i % 2 ? 24 : -30;
    moved.y += i % 3 ? -40 : 44;
    const after = run(l, z, before);
    for (const e of l.edges) {
      const path = before.routes.get(e.id)!.points;
      if (moved.id === e.source || moved.id === e.target || segments(path).some(s => hits(s, moved, z, 8 / z))) continue;
      checked++;
      if (JSON.stringify(after.routes.get(e.id)!.points) !== JSON.stringify(path)) changed++;
    }
  }
  console.log({ changed, checked });
  expect(changed).toBe(0);
});

it("uses the same gaps throughout each card size range", () => {
  for (const l of [nineParts, twentyParts, ...randomLayouts(258, 10)]) {
    for (const [low, high] of [[0.56, 0.64], [0.65, 1]]) {
      const normalize = (z: number) => Array.from(run(l, z).routes.values(), r => r.points.slice(1, -1).map(p =>
        [Math.round((p.x - dimensions(z).width / 2) * 1e5), Math.round((p.y - dimensions(z).height / 2) * 1e5)]));
      expect(normalize(low)).toEqual(normalize(high));
    }
  }
});

it("flags tight clearances while routing around the cards", () => {
  const nodes = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 193, y: 0 }, { id: "c", x: 0, y: 100 }];
  expect(inspect({ nodes, edges: [{ id: "edge", source: "a", target: "c" }] }, 1)).toBe(1);
});

it("handles empty, missing, coincident, duplicate, cyclic and self connections", () => {
  const nodes = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 350, y: 0 }];
  const edges = ["__proto__", "second", "return", "self"].map((id, i) =>
    ({ id, source: i === 2 ? "b" : "a", target: i < 2 ? "b" : "a" }));
  expect(run({ nodes: [], edges: [] }).routes.size).toBe(0);
  for (const list of [[], nodes.slice(0, 1), nodes, nodes.map(p => ({ ...p, x: 0 }))]) {
    const { routes } = run({ nodes: list, edges });
    expect(routes.size).toBe(4);
    for (const { points } of routes.values()) segments(points);
    if (list.length < 2) expect(routes.get("second")).toMatchObject({ points: [], constrained: true });
  }
  expect(inspect({ nodes, edges }, 1)).toBe(0);
});

it("bounds full calculation time with headroom for shared machines", () => {
  for (const layout of [twentyParts, largeLayout]) {
    for (let i = 0; i < 5; i++) run(layout);
    const times = Array.from({ length: 20 }, () => {
      const start = performance.now();
      run(layout);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    expect((times[9] + times[10]) / 2).toBeLessThan(100);
  }
});

it("uses the available space in older designs and avoids needless detours in the sample", () => {
  const nodes = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 250, y: 0 }];
  expect(inspect({ nodes, edges: [{ id: "one", source: "a", target: "b" }] }, 1)).toBe(0);
  const path = run(nineParts, 0.65).routes.get("server2-cache")!.points;
  expect(path.every((p, i) => !i || p.y <= path[i - 1].y)).toBe(true);
  const { routes } = run(nineParts, 0.65);
  expect(routes.get("balancer-server1")!.points.slice(0, 4)).toEqual(routes.get("balancer-server2")!.points.slice(0, 4));
});

it("reports invalid geometry without passing on non-finite coordinates", () => {
  const nodes = [{ id: "a", x: 0, y: NaN }, { id: "b", x: 0, y: 0 }];
  const edges = [{ id: "bad", source: "a", target: "b" }];
  expect(run({ nodes, edges }).routes.get("bad")).toEqual({ points: [], constrained: true });
  expect(run({ nodes, edges }, 0).routes.get("bad")).toEqual({ points: [], constrained: true });
});
