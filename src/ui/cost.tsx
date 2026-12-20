"use client";

import { createContext, useContext, useMemo } from "react";
import { CATALOG } from "@/core/catalog";
import { computeProject, type NodeInput, type NodeResult, type ProjectResult } from "@/core/costEngine";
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

export function useNodeCost(nodeId: string): NodeResult | null {
  return useCost().nodes.find((n) => n.nodeId === nodeId) ?? null;
}

/** "Supabase · Free", "Gemini 3.8 Flash · Paid", or "Supabase · needs Pro" when a free plan is over its limit. */
export function planLine(result: NodeResult, overHint = false): string {
  const service = result.service;
  if (!service) return "";
  if (result.plan === "free") {
    if (overHint && result.status === "over") return `${service.name} · needs ${service.paidPlan.name}`;
    return `${service.name} · ${service.freePlan ?? "Free"}`;
  }
  return `${service.name} · ${service.paidPlan.name}`;
}
