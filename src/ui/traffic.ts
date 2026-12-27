"use client";

import { createContext, useContext, useMemo } from "react";
import { CATALOG } from "@/core/catalog";
import { findService, type Status } from "@/core/costEngine";
import { formatAmount, formatCount, formatShortCount } from "@/core/format";
import { computeTrafficProject } from "@/core/trafficProject";
import type { Project } from "@/shared/types";
import { flowToProject, type FlowProject } from "./flowMapping";
import { useCanvas } from "./storeContext";

export function rateLabel(rate: number) {
  return (rate > 0 && rate < 1 ? "<1" : rate >= 10000 ? formatShortCount(rate) : formatCount(rate)) + "/s";
}

export function rateWords(rate: number) {
  if (rate > 0 && rate < 1) return "less than 1 request per second";
  return capacityWords(Math.round(rate));
}

export function peakComparison(peak: number, capacity: number) {
  const digits = formatAmount(capacity).split(".")[1]?.length ?? 0;
  const shown = peak > 0 && peak < 1 ? "<1" : peak.toLocaleString("en-US", { maximumFractionDigits: Math.min(digits, 17) });
  return `${shown} of ${capacityWords(capacity)}`;
}

export function capacityWords(rate: number) {
  return `${formatAmount(rate)} request${rate === 1 ? "" : "s"} per second`;
}

// React Flow also updates nodes on selection, measurement and every drag frame.
export function trafficKey(flow: FlowProject) {
  const project = flowToProject(flow, "traffic");
  project.name = "Canvas";
  for (const node of project.nodes) {
    node.x = node.y = 0;
    node.label = "";
    delete node.notes;
  }
  for (const edge of project.edges) delete edge.label;
  return JSON.stringify(project);
}

function cardStatus(status: string): Status {
  if (status === "ok") return "calm";
  if (status === "near") return "warn";
  return status === "over" ? "over" : "none";
}

export function cardTraffic(project: Project) {
  const { result } = computeTrafficProject(project, CATALOG);
  const idle = !project.workload.dau || !project.workload.requestsPerUser;
  const cards = new Map(project.nodes.map(node => {
    const service = findService(CATALOG, node.service);
    const configured = !!service || node.capacity !== undefined || node.price !== undefined;
    const flow = result?.nodes[node.id];
    const first = result?.firstToBreak?.id === node.id;
    const message = !configured ? "No service yet" : !flow ? "No result"
      : !idle && !flow.average.total && !flow.peak.total ? "No traffic" : null;
    const status: Status = message || !flow ? "none" : cardStatus(flow.status);
    const plan = flow?.plan ?? (service?.freePlan ? node.plan : "paid");
    return [node.id, { service, configured, plan, flow, first, message, status, idle, cost: result?.costs[node.id] }];
  }));
  return { result, cards };
}

type Traffic = ReturnType<typeof cardTraffic>;
export type CardTraffic = NonNullable<ReturnType<Traffic["cards"]["get"]>>;
export const TrafficContext = createContext<Traffic | null>(null);

export function useTraffic() {
  return useContext(TrafficContext)!;
}

export function useCanvasTraffic() {
  const key = useCanvas(trafficKey);
  return useMemo(() => cardTraffic(JSON.parse(key)), [key]);
}
