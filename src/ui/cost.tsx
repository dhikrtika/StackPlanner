"use client";

import { createContext, useContext, useMemo } from "react";
import { CATALOG } from "@/core/catalog";
import { chargesByUse, computeProject, type NodeInput, type NodeResult, type ProjectResult } from "@/core/costEngine";
import { formatCardCost, formatCost, formatCount, formatUSD, roundAbout } from "@/core/format";
import type { Workload } from "@/shared/types";
import type { FlowNode } from "./flowMapping";
import { useCanvas } from "./storeContext";

const EMPTY: ProjectResult = { nodes: [], total: 0, bottleneck: null, alert: false, firstToBreak: null, breakingDau: null };

export const CostContext = createContext<ProjectResult>(EMPTY);

/** Runs the cost engine for a canvas. Positions don't matter, so dragging reuses the last result. */
export function useProjectCost(nodes: FlowNode[], workload: Workload): ProjectResult {
  const inputs: NodeInput[] = nodes.map((n) => ({ id: n.id, service: n.data.service, plan: n.data.plan }));
  const key = JSON.stringify(inputs);
  return useMemo(() => computeProject(JSON.parse(key) as NodeInput[], workload, CATALOG), [key, workload]);
}

/** Cost for the builder's live canvas. */
export function useCanvasCost(): ProjectResult {
  const nodes = useCanvas((s) => s.nodes);
  const workload = useCanvas((s) => s.workload);
  return useProjectCost(nodes, workload);
}

export function useCost(): ProjectResult {
  return useContext(CostContext);
}

/** A monthly cost. Very large ones are shortened, with the exact amount as a tooltip (also on read-only cards, which ignore the pointer). */
export function Cost({ amount, card = false }: { amount: number; card?: boolean }) {
  const exact = formatUSD(amount);
  const shown = card ? formatCardCost(amount) : formatCost(amount);
  return shown === exact || amount < 1_000_000 ? shown : <span title={exact} className="pointer-events-auto">{shown}</span>;
}

/** Where a service stands on its plan, for the top of the side panel. */
export function summaryLine({ status, plan, service }: NodeResult): string {
  if (status === "over") return plan === "free" ? "Over free tier" : "Over plan allowance";
  if (status === "warn") return "Close to the limit";
  if (service && plan === "free") return "Inside free tier";
  if (status === "calm") return "Inside plan allowance";
  return service?.meters.some((m) => chargesByUse(m.paid)) ? "Pay for what you use" : "Flat monthly price";
}

/** "Supabase · Free", "Gemini 3.8 Flash · Paid", or "Supabase · needs Pro" when a free plan is over its limit. */
export function planLine(result: NodeResult, overHint = false, separator = " · "): string {
  const service = result.service;
  if (!service) return "";
  if (result.plan === "free") {
    if (overHint && result.status === "over") return `${service.name}${separator}needs ${service.paidPlan.name}`;
    return `${service.name}${separator}${service.freePlan ?? "Free"}`;
  }
  return `${service.name}${separator}${service.paidPlan.name}`;
}

export function breakingPoint(dau: number, compact = false) {
  const count = roundAbout(dau);
  const text = dau < 1 ? "below 1 daily user" : count === 1 ? "at about 1 daily user" : null;
  if (!compact) return text ?? `at about ${formatCount(count)} daily users`;
  return <>{!text && "at about "}<span className="tabular-nums text-xs font-medium text-ink">{text ?? `${formatCount(count)} DAU`}.</span></>;
}
