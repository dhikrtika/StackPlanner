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
