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
  expect(minimumZoom([origin, origin])).toBe(1);
});

it("checks all pairs of 200 cards quickly", () => {
  const points = Array.from({ length: 200 }, (_, i) => ({ x: i * 350, y: 0 }));
  points[199].x -= 110;
  const start = performance.now();
  expect(minimumZoom(points)).toBeCloseTo(196 / 240);
  expect(performance.now() - start).toBeLessThan(100);
});
