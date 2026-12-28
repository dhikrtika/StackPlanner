"use client";

import { createContext, useContext, useMemo } from "react";
import { CATALOG } from "@/core/catalog";
import { findService, type Status } from "@/core/costEngine";
import { formatAmount, formatCount, formatShortCount } from "@/core/format";
import { computeTrafficProject } from "@/core/trafficProject";
import type { Project } from "@/shared/types";
import { flowToProject, sameInputs, type FlowProject } from "./flowMapping";
import { useCanvas } from "./storeContext";

export function rateLabel(rate: number) {
  return (rate > 0 && rate < 1 ? "<1" : rate >= 10000 ? formatShortCount(rate) : formatCount(rate)) + "/s";
}

export function cleanRate(rate: number) {
  return Number(rate.toPrecision(15));
}

const MAX_FRACTION_DIGITS = 100; // Intl.NumberFormat limit

function peakLabel(peak: number, capacity: number | null) {
  const digits = capacity === null ? 0 : formatAmount(cleanRate(capacity)).split(".")[1]?.length ?? 0;
  if (!digits && peak > 0 && peak < 1) return "<1";
  const rounded = capacity === null ? peak : cleanRate(peak);
  const shown = digits > MAX_FRACTION_DIGITS ? formatAmount(rounded) : rounded.toLocaleString("en-US", { maximumFractionDigits: digits });
  return peak > 0 && shown === "0" ? "<1" : shown;
}

function requests(value: string) {
  return `${value} request${value === "1" ? "" : "s"} per second`;
}

export function rateWords(rate: number, capacity: number | null = null) {
  const shown = peakLabel(rate, capacity);
  return shown === "<1" ? "less than 1 request per second" : requests(shown);
}

export function peakComparison(peak: number, capacity: number) {
  return `${peakLabel(peak, capacity)} of ${capacityWords(capacity)}`;
}

export function capacityWords(rate: number) {
  return requests(formatAmount(cleanRate(rate)));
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

export function createTrafficSelector() {
  let previous: FlowProject | undefined;
  let key: string, traffic: Traffic;
  return (flow: FlowProject) => {
    if (!previous || !sameInputs(flow, previous)) {
      const next = trafficKey(flow);
      if (key !== next) traffic = cardTraffic(JSON.parse(next));
      key = next;
      previous = flow;
    }
    return traffic;
  };
}

export function useCanvasTraffic() {
  return useCanvas(useMemo(() => createTrafficSelector(), []));
}
