import { DAU_MAX, DAU_MIN } from "@/shared/constants";
import { statusFor } from "./costEngine";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Formats a monthly cost for display, e.g. 84.5 -> "$84.50". Free (0) shows as "$0.00". */
export function formatUSD(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new RangeError(`Cost must be a non-negative finite number, got ${amount}`);
  }
  const shown = usd.format(amount);
  return amount > 0 && shown === "$0.00" ? "<$0.01" : shown;
}

const compactUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  useGrouping: "always",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Like formatUSD, but $1,000,000 or more is shortened to fit the UI: 2700000000000 -> "$2.7T". */
export function formatCost(amount: number): string {
  const exact = formatUSD(amount);
  return amount >= 1_000_000 ? compactUsd.format(amount) : exact;
}

export function formatCardCost(amount: number): string {
  return formatCost(amount).replace(/\.00$/, "");
}

const grouped = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Rounds to 2 significant figures, for "about" numbers: 3731 -> 3700. */
export function roundAbout(value: number): number {
  if (value <= 0 || !Number.isFinite(value)) return 0;
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1);
  return Math.round(value / magnitude) * magnitude;
}

/** Whole number with thousands separators: 5000 -> "5,000". */
export function formatCount(value: number): string {
  return grouped.format(value);
}

/** Short count: 3731 -> "3.7k", 100000 -> "100k", 1000000 -> "1M". */
export function formatShortCount(value: number): string {
  const v = roundAbout(value);
  if (v >= 1_000_000_000) return `${trim(v / 1_000_000_000)}B`;
  if (v >= 1_000_000) return `${trim(v / 1_000_000)}M`;
  if (v >= 1_000) return `${trim(v / 1_000)}k`;
  return String(v);
}

function trim(n: number): string {
  return n.toFixed(1).replace(/\.0$/, "");
}

/** Percent of a limit for display: 134.2 -> "134%", 0.4 -> "<1%". */
export function formatPercent(percent: number): string {
  if (Math.round(percent) >= 10_000) return formatShortCount(percent) + "%";
  if (percent > 0 && percent < 1) return "<1%";
  const rounded = Math.round(percent);
  const status = statusFor(percent);
  if (status === "over" && rounded === 100) return "101%";
  if (status === "calm" && rounded === 70) return "69%";
  return `${rounded}%`;
}

const compactMoney = new Intl.NumberFormat("en-US", {
  notation: "compact", maximumSignificantDigits: 17, useGrouping: "always",
});

function shortDollars(value: number) {
  return "$" + compactMoney.format(value).replace("K", "k");
}

export function dollars(value: number) {
  return Number.isInteger(value) ? "$" + formatCount(value)
    : value === Number(value.toFixed(2)) ? formatUSD(value) : "$" + formatAmount(value);
}

/** Round the pair together, keeping the verdict true even when the field expands on focus. */
export function formatComparison(unit: "$" | "%", value: number | null, limit: number | null, pass?: boolean) {
  const money = unit === "$";
  const exact = limit === null ? "" : money ? dollars(limit) : limit + "%";
  const title = value === null ? undefined : money ? (Number.isInteger(value) ? formatUSD(value) : dollars(value)) : value + "%";
  // In the 76px field a comma and decimal point together take about one digit.
  const short = exact.length > (exact.includes(",") && exact.includes(".") ? 9 : 8);
  const shorten = money && value !== null && (value >= 1_000_000 || formatCardCost(value).length > 9);
  for (let extra = 0; extra <= 17; extra++) {
    const compact = (n: number) => Number(n.toPrecision(3 + extra));
    const max = !short || limit === null || extra === 17 ? limit : money ? compact(limit) : Number(limit.toFixed(3 + extra));
    const target = !short || max === null ? exact : money ? shortDollars(max) : max + "%";
    if (value === null) return { target, result: "", title };
    if (money && value > 0 && value < 0.01) {
      return value >= 0.005 && limit !== null && limit > 0 && limit < 0.01
        ? { target: exact, result: dollars(value), title }
        : { target, result: "<$0.01", title };
    }
    const shown = extra === 17 ? value : shorten ? compact(value) : Number(value.toFixed((money ? 2 : 0) + extra));
    const result = money ? shorten ? shortDollars(shown) : dollars(shown)
      : extra ? shown + "%" : formatPercent(value);
    const displayed = money || extra || Math.round(value) >= 10_000 || value < 1 ? shown : parseFloat(result);
    if (pass === undefined || limit === null || max === null ||
        ((displayed <= max) === pass && (displayed <= limit) === pass)) {
      return { target, result, title };
    }
  }
  return { target: exact, result: pass ? exact : ">" + exact, title };
}

/** The DAU slider is logarithmic: position 0..SLIDER_STEPS maps to min..max DAU. */
export const SLIDER_STEPS = 1_000;

export function dauToSlider(dau: number, min: number, max: number): number {
  const clamped = Math.min(max, Math.max(min, dau));
  return Math.round((Math.log10(clamped / min) / Math.log10(max / min)) * SLIDER_STEPS);
}

/** Slider position back to a tidy DAU (2 significant figures). */
export function sliderToDau(position: number, min: number, max: number): number {
  const raw = min * (max / min) ** (position / SLIDER_STEPS);
  return Math.min(max, Math.max(min, roundAbout(raw)));
}

/** Moving down across a power of ten uses the smaller decade's spacing. */
export function stepDau(value: number, direction: -1 | 1): number {
  const decade = 10 ** Math.floor(Math.log10(Math.max(value, DAU_MIN)));
  const step = direction < 0 && value === decade ? decade / 100 : decade / 10;
  const next = direction > 0 ? Math.floor(value / step) + 1 : Math.ceil(value / step) - 1;
  return Math.min(DAU_MAX, Math.max(DAU_MIN, next * step));
}

type Suffix = "" | "x" | "%";
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 20 });

export function formatAmount(value: number, suffix: Suffix = ""): string {
  if (suffix === "%") return percent.format(value);
  return suffix === "x" ? `${value}x` : value.toLocaleString("en-US", { maximumSignificantDigits: 17 });
}

/** Shift the decimal exponent before converting percentages and abbreviations to numbers. */
export function parseAmount(text: string, suffix: Suffix = ""): number | null {
  const cleaned = text.trim().toLowerCase();
  const number = suffix && cleaned.endsWith(suffix) ? cleaned.slice(0, -1).trim() : cleaned;
  const match = /^(\d{1,3}(?:[,_\s]\d{3})+|\d+)(\.\d+)?(?:e(\d+))?([km]?)$/.exec(number);
  if (!match) return null;
  const scale = match[4] === "k" ? 3 : match[4] === "m" ? 6 : 0;
  const exponent = Number(match[3] ?? 0) + scale - (suffix === "%" ? 2 : 0);
  const decimal = match[1].replace(/[,_\s]/g, "") + (match[2] ?? "");
  const value = Number(decimal + "e" + exponent);
  // Ignore decimal shifts and insignificant zeros, but never silently lose input digits.
  const digits = (n: string) => n.split("e")[0].replace(".", "").replace(/^0+|0+$/g, "");
  return Number.isFinite(value) && digits(decimal) === digits(String(value)) ? value : null;
}
