import { NodeChangeset } from "@xyflow/react";
import { createCanvasStore } from "@/ui/store";
import { expect, it } from "vitest";
import { cardSize, fitCards, minimumZoom } from "@/ui/cardZoom";

it("switches the entire card layout at 65% zoom", () => {
  expect(cardSize(0.649)).toMatchObject({ width: 156, height: 64, gauge: 10, text: 91, gap: 7, padding: 8 });
  expect(cardSize(0.65)).toMatchObject({ width: 188, height: 77, gauge: 12, text: 114, gap: 9, padding: 11 });
});

const origin = { x: 0, y: 0 };

it("allows the full range for one card or widely spaced cards", () => {
  expect(minimumZoom([origin])).toBe(0.56);
  expect(minimumZoom([origin, { x: 350, y: 0 }, { x: 0, y: 166 }])).toBe(0.56);
});

it("leaves eight pixels even when crossing into the larger size", () => {
  expect(minimumZoom([origin, { x: 240, y: 0 }])).toBeCloseTo(196 / 240);
  expect(minimumZoom([origin, { x: 0, y: -100 }])).toBe(0.85);
  expect(minimumZoom([origin, { x: 280, y: 0 }])).toBe(0.7);
  expect(minimumZoom([origin, origin])).toBe(0.56);
});

it("checks all pairs of 200 cards quickly", () => {
  const points = Array.from({ length: 200 }, (_, i) => ({ x: i * 350, y: 0 }));
  points[199].x -= 110;
  const start = performance.now();
  expect(minimumZoom(points)).toBeCloseTo(196 / 240);
  expect(performance.now() - start).toBeLessThan(100);
});

it.each([9, 17, 40])("places %i clicked parts on separate grid points", count => {
  const store = createCanvasStore(null);
  for (let i = 0; i < count; i++) store.getState().addNode("backend");
  const points = store.getState().nodes.map(n => n.position);
  expect(points).toEqual(Array.from({ length: count }, (_, i) => ({
    x: 40 + 350 * (i % 2) + 700 * Math.floor(i / 8),
    y: 60 + 166 * Math.floor(i % 8 / 2),
  })));
  expect(minimumZoom(points)).toBe(0.56);
});

it("keeps the closest safe pair on old canvases and with coincident nodes", () => {
  const old = Array.from({ length: 10 }, (_, i) => ({
    x: i % 3 * 240 + Math.floor(i / 9) * 30,
    y: Math.floor(i % 9 / 3) * 300 + Math.floor(i / 9) * 30,
  }));
  expect(minimumZoom(old)).toBeCloseTo(196 / 210);
  expect(minimumZoom([origin, origin, { x: 240, y: 0 }])).toBeCloseTo(196 / 240);
  expect(minimumZoom([origin, { x: 196, y: 0 }])).toBe(1);
});

it.each([
  [60, 80, 390, 60],
  [215, 60, 40, 226],
  [236, 60, 40, 60],
  [40, 145, 40, 60],
])("places a click safely after moving a card to %i,%i", (x, y, nextX, nextY) => {
  const store = createCanvasStore(null);
  store.getState().addNode("database", { x, y });
  store.getState().addNode("database");
  expect(store.getState().nodes[1].position).toEqual({ x: nextX, y: nextY });
});

it("checks all 40 scattered cards before placing a click", () => {
  const store = createCanvasStore(null);
  let seed = 42;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 40; i++) {
    store.getState().addNode("database", { x: random() * 1600, y: random() * 650 });
  }
  const previous = store.getState().nodes;
  store.getState().addNode("database");
  const { x, y } = store.getState().nodes[40].position;
  for (const { position } of previous) {
    expect(Math.abs(position.x - x) >= 196 || Math.abs(position.y - y) >= 85).toBe(true);
  }
});

it("reuses a deleted card's slot", () => {
  const store = createCanvasStore(null);
  const { addNode, onNodesChange } = store.getState();
  addNode("database");
  addNode("database");
  const first = store.getState().nodes[0];
  onNodesChange(new NodeChangeset([{ type: "remove", id: first.id }]));
  addNode("database");
  expect(store.getState().nodes[1].position).toEqual(first.position);
});

it("centers Fit between the strip and the bottom row with twelve pixel side margins", () => {
  expect(fitCards([{ x: 20, y: 30 }, { x: 332, y: 130 }], 524, 425, 0.56, 40))
    .toEqual({ x: -8, y: 90, zoom: 1 });
});

it.each([
  [[origin], 184, 640],
  [[origin], 640, 68],
  [[origin, { x: 0, y: 166 }], 184, 640],
  [[origin, { x: 350, y: 0 }], 640, 68],
] as const)("fits small cards and dots for %j in %i × %i free pixels", (points, width, height) => {
  const banner = 40;
  const { x, y, zoom } = fitCards([...points], width, height + 48 + banner, 0.56, banner)!;
  expect(cardSize(zoom)).toMatchObject({ width: 156, height: 64 });
  for (const point of points) {
    expect(x + point.x * zoom - 3.5).toBeGreaterThanOrEqual(0);
    expect(x + point.x * zoom + 156 + 3.5).toBeLessThanOrEqual(width);
    expect(y + point.y * zoom).toBeGreaterThanOrEqual(banner);
    expect(y + point.y * zoom + 64).toBeLessThanOrEqual(banner + height);
  }
});

it("uses the zoom floor when even a small card cannot fit and keeps normal cards when there is room", () => {
  expect(fitCards([origin], 150, 640, 0.56)?.zoom).toBe(0.56);
  expect(fitCards([origin], 640, 111, 0.6)?.zoom).toBe(0.6);
  expect(fitCards([origin], 212, 125, 0.56)).toEqual({ x: 12, y: 0, zoom: 1 });
});

it.each([0, 40])("starts an oversized layout at the top below %i pixels", banner => {
  expect(fitCards([origin, { x: 0, y: 1000 }], 500, 400, 0.56, banner))
    .toEqual({ x: 172, y: banner, zoom: 0.56 });
});

it("protects gaps below eight pixels and touching edges, skipping only real overlaps", () => {
  expect(minimumZoom([{ x: 40, y: 100 }, { x: 230, y: 100 }])).toBe(1);
  expect(minimumZoom([origin, { x: -188, y: 0 }])).toBe(1);
  expect(minimumZoom([origin, { x: 0, y: 80 }])).toBe(1);
  expect(minimumZoom([origin, { x: 187, y: -77 }])).toBe(1);
  expect(minimumZoom([origin, { x: 187, y: 76 }])).toBe(0.56);
});
