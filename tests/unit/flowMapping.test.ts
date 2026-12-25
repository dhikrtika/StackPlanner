import { describe, expect, it } from "vitest";
import type { Project } from "@/shared/types";
import { defaults } from "../canvases";
import { flowToProject, projectToFlow, type FlowNode } from "@/ui/flowMapping";

const project: Project = {
  ...defaults,
  nodes: [
    { id: "a", kind: "sql", label: "Postgres", x: 10, y: 20, service: null, plan: "free" },
    { id: "b", kind: "llm", label: "Claude", x: 300, y: 20, service: null, plan: "free" },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
};

describe("React Flow mapping", () => {
  it("round-trips a project", () => {
    expect(flowToProject(projectToFlow(project))).toEqual(project);
  });

  it("drops runtime fields and rounds positions", () => {
    const node: FlowNode = {
      id: "a",
      type: "card",
      position: { x: 10.6, y: 19.2 },
      data: { kind: "database", componentKind: "sql", label: "Postgres", service: null, plan: "free" },
      selected: true,
      dragging: true,
      measured: { width: 176, height: 56 },
    };
    const saved = flowToProject({
      ...defaults,
      nodes: [node],
      edges: [{ id: "e", source: "a", target: "a", selected: true, animated: true }],
    });
    expect(saved).toEqual({
      ...defaults,
      nodes: [{ id: "a", kind: "sql", label: "Postgres", x: 11, y: 19, service: null, plan: "free" }],
      edges: [{ id: "e", source: "a", target: "a" }],
    });
  });
});
