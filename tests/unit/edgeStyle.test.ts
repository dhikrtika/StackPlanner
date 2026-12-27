import { expect, test } from "vitest";
import { roundedPath } from "@/ui/edgeStyle";

test("circular corners use eight screen pixels capped by both half segments", () => {
  const points = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 40 }, { x: 72, y: 40 }];
  expect(roundedPath(points, 0.64)).toBe("M0 0 L47.5 0 A12.5 12.5 0 0 1 60 12.5 L60 34 A6 6 0 0 0 66 40 L72 40");
});
