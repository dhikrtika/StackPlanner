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
  return usd.format(amount);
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
  if (amount >= 1_000_000 || (amount < 10 && !Number.isInteger(amount))) return formatCost(amount);
  return formatUSD(Math.round(amount)).slice(0, -3);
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

/** Short DAU label for ticks and badges: 3731 -> "3.7k", 100000 -> "100k", 1000000 -> "1M". */
export function formatDauShort(value: number): string {
  const v = roundAbout(value);
  if (v >= 1_000_000) return `${trim(v / 1_000_000)}M`;
  if (v >= 1_000) return `${trim(v / 1_000)}k`;
  return String(v);
}

function trim(n: number): string {
  return n.toFixed(1).replace(/\.0$/, "");
}

/** Percent of a limit for display: 134.2 -> "134%", 0.4 -> "<1%". */
export function formatPercent(percent: number): string {
  if (percent > 0 && percent < 1) return "<1%";
  const rounded = Math.round(percent);
  const status = statusFor(percent);
  if (status === "over" && rounded === 100) return "101%";
  if (status === "calm" && rounded === 70) return "69%";
  return `${rounded}%`;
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

/**
 * Reads a number typed by the user: "5000", "5,000", "5k", "1.2M", "1e3".
 * Returns null for anything else or a negative number; the caller clamps to its range.
 */
export function parseAmount(text: string): number | null {
  const cleaned = text.trim().replace(/[,_\s]/g, "").toLowerCase();
  const match = /^(\d+(?:\.\d+)?(?:e\d+)?)([km]?)$/.exec(cleaned);
  if (!match) return null;
  const multiplier = match[2] === "k" ? 1_000 : match[2] === "m" ? 1_000_000 : 1;
  const value = Number(match[1]) * multiplier;
  return Number.isFinite(value) ? value : null;
}
