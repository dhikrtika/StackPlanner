import { describe, expect, it } from "vitest";
import { formatUSD } from "@/core/format";

describe("formatUSD", () => {
  it("formats costs with two decimals", () => {
    expect(formatUSD(0)).toBe("$0.00");
    expect(formatUSD(84.5)).toBe("$84.50");
    expect(formatUSD(1234.567)).toBe("$1,234.57");
  });

  it("rejects negative or invalid amounts", () => {
    expect(() => formatUSD(-1)).toThrow(RangeError);
    expect(() => formatUSD(Number.NaN)).toThrow(RangeError);
  });
});
