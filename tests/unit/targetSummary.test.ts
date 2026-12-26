import { expect, it } from "vitest";
import { targetSummary } from "@/core/targetSummary";

it.each([
  [[], "No target set"],
  [[true], "Pass, target met"],
  [[false], "Fail, target missed"],
  [[true, true], "Pass, both targets met"],
  [[true, false], "Fail, 1 of 2 targets missed"],
  [[false, false], "Fail, 2 of 2 targets missed"],
  [[null, false], "Fail, 1 of 2 targets missed"],
  [[true, null], "No result"],
  [[null], "No result"],
] as const)("summarizes %j", (checks, headline) => {
  expect(targetSummary(checks, 3)).toEqual({ headline, warning: "3 single points of failure." });
});

it("single points only warn", () => {
  expect(targetSummary([true], 1)).toEqual({ headline: "Pass, target met", warning: "1 single point of failure." });
  expect(targetSummary([], 0).warning).toBe("No single points of failure.");
});
