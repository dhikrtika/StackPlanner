import { describe, expect, it } from "vitest";
import { parseProject, validateProject } from "@/core/project";
import type { Project } from "@/shared/types";
import { defaults } from "../canvases";
import { flowToProject, projectToFlow, sameInputs, type FlowNode, type FlowEdge } from "@/ui/flowMapping";
import { cardTraffic, trafficKey } from "@/ui/traffic";

const project: Project = {
  ...defaults,
  nodes: [
    { id: "a", kind: "sql", label: "Postgres", x: 10, y: 20, service: null, plan: "free" },
    { id: "b", kind: "llm", label: "Claude", x: 300, y: 20, service: null, plan: "free" },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
};

describe("sameInputs", () => {
  const flow = projectToFlow(project);
  const node = (patch: Partial<FlowNode>) => ({ nodes: [{ ...flow.nodes[0], ...patch }, flow.nodes[1]] });
  const edge = (patch: Partial<FlowEdge>) => ({ edges: [{ ...flow.edges[0], ...patch }] });
  it.each([
    ["node id", node({ id: "c" }), false],
    ["node data", node({ data: { ...flow.nodes[0].data } }), false],
    ["node count", { nodes: flow.nodes.slice(0, 1) }, false],
    ["line id", edge({ id: "f" }), false],
    ["savedId", edge({ savedId: "original" }), false],
    ["line data", edge({ data: { ...flow.edges[0].data } }), false],
    ["source", edge({ source: "c" }), false],
    ["target", edge({ target: "c" }), false],
    ["line count", { edges: flow.edges.slice(1) }, false],
    ["workload", { workload: { ...flow.workload } }, false],
    ["targets", { targets: { ...flow.targets } }, false],
    ["name", { name: "Other" }, false],
    ["node selection", node({ selected: true }), true],
    ["line selection", edge({ selected: true }), true],
    ["position", node({ position: { x: 25, y: 30 } }), true],
    ["measurement", node({ measured: { width: 188, height: 77 } }), true],
    ["dragging", node({ dragging: true }), true],
  ] as const)("%s alone", (_, patch, expected) => {
    expect(sameInputs({ ...flow, ...patch }, flow)).toBe(expected);
  });
});

describe("React Flow mapping", () => {
  it("round-trips a project", () => {
    expect(flowToProject(projectToFlow(project))).toEqual(project);
  });

  it("reserves even later IDs and keeps repairs stable in the canvas and traffic only", () => {
    const original = { ...project.edges[0], id: "__proto__" };
    const repeated = { ...original, calls: 2, carries: "writes" as const, share: 0.25, label: "write" };
    const firstChoice = projectToFlow({ ...project, edges: [original, repeated] }).edges[1].id;
    const edges = [original, repeated, { ...original, id: firstChoice }, original, { ...original, id: "z".repeat(64) }];
    const text = JSON.stringify({ ...project, edges });
    function open() {
      const saved = parseProject(text);
      if (!saved.ok) throw Error(saved.reason);
      return projectToFlow(saved.project);
    }
    const flow = open();
    const ids = flow.edges.map(e => e.id);
    expect(new Set(ids).size).toBe(edges.length);
    expect(ids).toEqual(["__proto__", expect.any(String), firstChoice, expect.any(String), "z".repeat(64)]);
    expect(open()).toEqual(flow);
    expect(flowToProject(flow).edges).toEqual(edges);
    expect(validateProject(JSON.parse(text))).toEqual({ ok: false, reason: "invalid" });
    const active = JSON.parse(trafficKey(flow));
    expect(active.edges).toEqual(edges.map((edge, i) => ({ ...edge, label: undefined, id: ids[i] })));
    expect(validateProject(active).ok).toBe(true);
    expect(projectToFlow(active).edges.map(e => e.id)).toEqual(ids);
    const { result } = cardTraffic(active);
    expect(result?.lines).toHaveLength(edges.length);
    for (const { id } of flow.edges) expect(result?.lines).toContainEqual(expect.objectContaining({ id }));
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
