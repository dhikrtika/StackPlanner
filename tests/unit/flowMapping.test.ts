import { describe, expect, it } from "vitest";
import type { Project } from "@/shared/types";
import { flowToProject, projectToFlow, type FlowNode } from "@/ui/flowMapping";

const project: Project = {
  version: 2,
  nodes: [
    { id: "a", kind: "database", label: "Postgres", x: 10, y: 20, service: null, plan: "free" },
    { id: "b", kind: "llm", label: "Claude", x: 300, y: 20, service: null, plan: "free" },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
  workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
};

describe("React Flow mapping", () => {
  it("round-trips a project", () => {
    const { nodes, edges, workload } = projectToFlow(project);
    expect(flowToProject(nodes, edges, workload)).toEqual(project);
  });

  it("drops runtime fields and rounds positions", () => {
    const node: FlowNode = {
      id: "a",
      type: "card",
      position: { x: 10.6, y: 19.2 },
      data: { kind: "database", label: "Postgres", service: null, plan: "free" },
      selected: true,
      dragging: true,
      measured: { width: 176, height: 56 },
    };
    const saved = flowToProject(
      [node],
      [{ id: "e", source: "a", target: "a", selected: true, animated: true }],
      project.workload,
    );
    expect(saved).toEqual({
      version: 2,
      nodes: [{ id: "a", kind: "database", label: "Postgres", x: 11, y: 19, service: null, plan: "free" }],
      edges: [{ id: "e", source: "a", target: "a" }],
      workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
    });
  });
});
