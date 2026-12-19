import { describe, expect, it } from "vitest";
import type { Project } from "@/shared/types";
import { flowToProject, projectToFlow, type FlowNode } from "@/ui/flowMapping";

const project: Project = {
  version: 1,
  nodes: [
    { id: "a", kind: "database", label: "Postgres", x: 10, y: 20 },
    { id: "b", kind: "llm", label: "Claude", x: 300, y: 20 },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
};

describe("React Flow mapping", () => {
  it("round-trips a project", () => {
    const { nodes, edges } = projectToFlow(project);
    expect(flowToProject(nodes, edges)).toEqual(project);
  });

  it("drops runtime fields and rounds positions", () => {
    const node: FlowNode = {
      id: "a",
      type: "card",
      position: { x: 10.6, y: 19.2 },
      data: { kind: "database", label: "Postgres" },
      selected: true,
      dragging: true,
      measured: { width: 176, height: 56 },
    };
    const saved = flowToProject([node], [{ id: "e", source: "a", target: "a", selected: true, animated: true }]);
    expect(saved).toEqual({
      version: 1,
      nodes: [{ id: "a", kind: "database", label: "Postgres", x: 11, y: 19 }],
      edges: [{ id: "e", source: "a", target: "a" }],
    });
  });
});
