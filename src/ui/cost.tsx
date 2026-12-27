"use client";

import type { CardTraffic } from "./traffic";
import { chargesByUse } from "@/core/costEngine";
import { formatCardCost, formatCost, formatCount, formatUSD, roundAbout } from "@/core/format";

/** A monthly cost. Very large ones are shortened, with the exact amount as a tooltip (also on read-only cards, which ignore the pointer). */
export function Cost({ amount, card = false, exact = false }: { amount: number; card?: boolean; exact?: boolean }) {
  const shown = exact ? formatUSD(amount) : card ? formatCardCost(amount) : formatCost(amount);
  if (shown === "<$0.01") return <SmallCost />;
  return exact || amount < 1_000_000 ? shown : <span title={formatUSD(amount)} className="pointer-events-auto">{shown}</span>;
}

export function SmallCost() {
  return <span role="img" aria-label="less than one cent">{"<$0.01"}</span>;
}

/** Where a service stands on its plan, for the top of the side panel. */
export function summaryLine({ status, plan, service }: Pick<CardTraffic, "status" | "plan" | "service">, speed = false): string {
  if (speed) return status === "over" ? "Over speed limit" : status === "warn" ? "Near limit" : "Within speed limit";
  if (status === "over") return plan === "free" ? "Over free tier" : "Over plan allowance";
  if (status === "warn") return "Close to the limit";
  if (service && plan === "free") return "Inside free tier";
  if (status === "calm") return "Inside plan allowance";
  return service?.meters.some((m) => chargesByUse(m.paid)) ? "Pay for what you use" : "Flat monthly price";
}

/** "Supabase · Free", "Gemini 3.8 Flash · Paid", or "Supabase · needs Pro" when a free plan is over its limit. */
export function planLine(result: CardTraffic, overHint = false, separator = " · "): string {
  const service = result.service;
  if (!service) return result.configured ? "Custom" : "No service yet";
  if (result.plan === "free") {
    if (overHint && result.flow?.pricedAsPaid) return `${service.name}${separator}needs ${service.paidPlan.name}`;
    return `${service.name}${separator}${service.freePlan ?? "Free"}`;
  }
  return `${service.name}${separator}${service.paidPlan.name}`;
}

export function breakingPoint(dau: number): string {
  if (dau < 1) return "below 1 daily user";
  // Preserve whole thousands such as 432,000 even with floating-point noise.
  const thousands = Math.round(dau / 1000) * 1000;
  const count = Math.abs(thousands - dau) < 1e-6 ? thousands : roundAbout(dau);
  const about = Math.abs(count - dau) < 1e-6 ? "" : "about ";
  return `at ${about}${formatCount(count)} daily user${count === 1 ? "" : "s"}`;
}
