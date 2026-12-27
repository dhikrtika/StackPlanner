import { describe, expect, it } from "vitest";
import { formatComparison, dauToSlider, formatCardCost, formatCost, formatCount, formatShortCount, formatPercent, formatUSD, parseAmount, roundAbout, sliderToDau, stepDau, formatAmount } from "@/core/format";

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

describe("formatCost", () => {
  it.each([
    [0, "$0.00"],
    [0.00499, "<$0.01"],
    [0.005, "<$0.01"],
    [0.00999, "<$0.01"],
    [0.01, "$0.01"],
    [310.5, "$310.50"],
    [3_105, "$3,105.00"],
    [999_999, "$999,999.00"],
    [999_999.99, "$999,999.99"],
  ])("keeps %s in full with cents", (cost, expected) => {
    expect(formatCost(cost)).toBe(expected);
    expect(formatCost(cost)).toBe(formatUSD(cost));
  });

  it.each([
    [1_000_000, "$1M"],
    [1_004_999, "$1M"],
    [1_005_001, "$1.01M"],
    [1_234_567, "$1.23M"],
    [999_994_999, "$999.99M"],
    [999_995_001, "$1B"],
    [999_999_999.99, "$1B"],
    [1_000_000_000, "$1B"],
    [999_994_999_999, "$999.99B"],
    [999_995_000_001, "$1T"],
    [1_000_000_000_000, "$1T"],
    [2_700_000_000_000, "$2.7T"],
    [5_400_000_000_000, "$5.4T"],
    [4_320_000_000_000_000, "$4,320T"],
  ])("shortens %s to %s", (cost, expected) => {
    expect(formatCost(cost)).toBe(expected);
  });

  it("rejects negative or invalid amounts", () => {
    expect(() => formatCost(-1)).toThrow(RangeError);
    expect(() => formatCost(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe("DAU and percent formatting", () => {
  it.each([
    [3731.3, 3_700],
    [5_000, 5_000],
    [96, 96],
    [123_456, 120_000],
    [0, 0],
  ])("roundAbout(%s) = %s", (input, expected) => {
    expect(roundAbout(input)).toBe(expected);
  });

  it.each([
    [3731.3, "3.7k"],
    [100, "100"],
    [1_000, "1k"],
    [10_000, "10k"],
    [100_000, "100k"],
    [1_000_000, "1M"],
    [1_157_407_407, "1.2B"],
  ])("formatShortCount(%s) = %s", (input, expected) => {
    expect(formatShortCount(input)).toBe(expected);
  });

  it("formats percents", () => {
    expect(formatPercent(134.2)).toBe("134%");
    expect(formatPercent(69.9)).toBe("69%");
    expect(formatPercent(100.4)).toBe("101%");
    expect(formatPercent(0.4)).toBe("<1%");
    expect(formatPercent(0)).toBe("0%");
  });

  it("groups counts", () => {
    expect(formatCount(5_000)).toBe("5,000");
  });
});

describe("log slider", () => {
  it("maps the ends and the decades evenly", () => {
    expect(dauToSlider(100, 100, 1_000_000)).toBe(0);
    expect(dauToSlider(1_000, 100, 1_000_000)).toBe(250);
    expect(dauToSlider(10_000, 100, 1_000_000)).toBe(500);
    expect(dauToSlider(1_000_000, 100, 1_000_000)).toBe(1_000);
  });

  it("clamps out-of-range DAU", () => {
    expect(dauToSlider(5, 100, 1_000_000)).toBe(0);
    expect(dauToSlider(9e9, 100, 1_000_000)).toBe(1_000);
  });

  it("turns positions back into tidy DAU values", () => {
    expect(sliderToDau(0, 100, 1_000_000)).toBe(100);
    expect(sliderToDau(500, 100, 1_000_000)).toBe(10_000);
    expect(sliderToDau(1_000, 100, 1_000_000)).toBe(1_000_000);
    expect(sliderToDau(dauToSlider(5_000, 100, 1_000_000), 100, 1_000_000)).toBe(5_000);
  });
});

describe("typed amounts", () => {
  it.each([
    ["5000", 5_000],
    ["5,000", 5_000],
    ["5_000", 5_000],
    ["5 000", 5_000],
    [" 5k ", 5_000],
    ["1.2M", 1_200_000],
    ["1e3", 1_000],
    ["0", 0],
  ])("parses %j as %s", (text, expected) => {
    expect(parseAmount(text)).toBe(expected);
  });

  it.each(["", "abc", "-5", "5kk", "1.2.3", "k", "1,2", "5,,000"])("rejects %j", (text) => {
    expect(parseAmount(text)).toBeNull();
  });
});

it.each([
  [0, "$0"], [0.42, "$0.42"], [1, "$1"], [9.9, "$9.90"], [10, "$10"],
  [7, "$7"], [9.994, "$9.99"], [9.996, "$10"], [20.18, "$20.18"], [2_235.60, "$2,235.60"],
  [999_999.40, "$999,999.40"], [999_999.60, "$999,999.60"], [1_000_000, "$1M"],
  [19.51, "$19.51"], [2236.44, "$2,236.44"], [1_234_567, "$1.23M"],
])("formats %s for the card", (amount, expected) => {
  expect(formatCardCost(amount)).toBe(expected);
});

it("moves to each adjacent two-digit value in both directions", () => {
  for (let step = 10; step <= 100_000; step *= 10) {
    for (let n = 10; n < 100; n++) {
      expect(stepDau(n * step, 1)).toBe((n + 1) * step);
      expect(stepDau((n + 1) * step, -1)).toBe(n * step);
    }
  }
  expect(stepDau(1_001, -1)).toBe(1_000);
  expect(stepDau(1_099, 1)).toBe(1_100);
  expect(dauToSlider(25_000_000, 100, 10_000_000)).toBe(1_000);
});

it("shows loaded numbers without applying editing limits or percent noise", () => {
  expect(formatAmount(25_000_000)).toBe("25,000,000");
  expect(formatAmount(0.57, "%")).toBe("57%");
  expect(formatAmount(0.805, "%")).toBe("80.5%");
  expect(formatAmount(5.125, "x")).toBe("5.125x");
  expect(parseAmount("5x", "x")).toBe(5);
  expect(parseAmount("80.5%", "%")).toBe(0.805);
  expect(parseAmount("57", "%")).toBe(0.57);
  expect(parseAmount("80%", "x")).toBeNull();
});

it("keeps fractional saves and rejects decimals that would silently round", () => {
  expect(formatAmount(1.5)).toBe("1.5");
  expect(parseAmount("10000000.0000000001")).toBeNull();
  expect(parseAmount("1.00000000000000001")).toBeNull();
  expect(parseAmount("1.00000000000000000")).toBe(1);
  expect(parseAmount("0.001k")).toBe(1);
});

it("shortens percentages starting at ten thousand", () => {
  expect(formatPercent(9999)).toBe("9999%");
  expect(formatPercent(9999.6)).toBe("10k%");
  expect(formatPercent(10000)).toBe("10k%");
  expect(formatPercent(72_337_962)).toBe("72M%");
});

it.each([
  ["$", 10_700_000, 10_500_000, "$10.7M", "$10.5M"],
  ["$", 10_501_000, 10_500_000, "$10.501M", "$10.5M"],
  ["$", 1000.5, 1000.5, "$1,000.50", "$1,000.50"],
  ["$", 10_550_001, 10_550_002, "$10.55M", "$10.55M"],
  ["$", 10_550_002, 10_550_001, "$10.550002M", "$10.550001M"],
  ["$", 1e-100, 0, "<$0.01", "$0"],
  ["$", 1e-100, 10_500_000, "<$0.01", "$10.5M"],
  ["$", 0.009, 1, "<$0.01", "$1"],
  ["$", 0.004, 0.003, "$0.004", "$0.003"],
  ["$", 0.003, 0.003, "$0.003", "$0.003"],
  ["$", 310.501, 310.5, "$310.501", "$310.50"],
  ["%", 83.74, 83.75, "83.7%", "83.75%"],
  ["%", 83.751, 83.75, "84%", "83.75%"],
  ["%", 83.341, 83.34, "83.341%", "83.34%"],
] as const)("shows the verdict for %s %s against %s", (unit, value, limit, result, target) => {
  expect(formatComparison(unit, value, limit, value <= limit)).toMatchObject({ result, target });
});

it("shortens thousands of dollars with the same small k as everywhere else", () => {
  expect(formatComparison("$", 950_100.55, null).result).toBe("$950k");
});

it("never shows a result and target that contradict the verdict", () => {
  const scale = { k: 1e3, M: 1e6, B: 1e9, T: 1e12 };
  const read = (text: string) => {
    const [, number, suffix] = /^[$]?([\d,.]+)([kMBT]?)%?$/.exec(text)!;
    return Number(Number(number.replaceAll(",", "") + "e" + Math.log10(scale[suffix as "k"] ?? 1)));
  };
  const limits = { "%": [1, 69.5, 83.75, 99.9, 100, 83.3333333, 1000], "$": [0, 0.01, 310.5, 999.99, 12_345.67, 100_000, 999_999.99, 10_500_000, 10_550_001, 123_456_789.12] };
  for (const unit of ["%", "$"] as const) for (const limit of limits[unit]) {
    for (const change of [0, 1e-9, 1e-6, 1e-4, 0.003, 0.01, 0.4]) for (const sign of [-1, 1]) {
      const value = limit * (1 + sign * change);
      const { result, target } = formatComparison(unit, value, limit, value <= limit);
      if (result === "<1%") { expect(value).toBeLessThan(1); continue; }
      if (result === "<$0.01") {
        expect(value).toBeGreaterThan(0);
        expect(value).toBeLessThan(0.01);
        expect(read(target) >= 0.01).toBe(value <= limit);
        continue;
      }
      const text = `${result} against ${target} for ${value} and ${limit}`;
      expect(read(result) <= read(target), text).toBe(value <= limit);
      expect(read(result) <= limit, text).toBe(value <= limit);
    }
  }
});
