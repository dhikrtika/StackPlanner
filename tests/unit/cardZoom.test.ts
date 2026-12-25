import { createCanvasStore } from "@/ui/store";
import { expect, it } from "vitest";
import { minimumZoom } from "@/ui/cardZoom";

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
