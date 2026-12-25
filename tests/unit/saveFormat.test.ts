import { beforeEach, describe, expect, it, vi } from "vitest";
import { shareProject } from "@/app/app/actions";
import { emptyProject, parseProject, projectSizeBytes, serializeProject } from "@/core/project";
import { createProject } from "@/db/projects";
import { defaults, emptyV1, emptyV2, full, oldAtSize, v1, v2 } from "../canvases";

vi.mock("@/db/projects", () => ({ createProject: vi.fn() }));
beforeEach(() => vi.mocked(createProject).mockReset().mockResolvedValue({ ok: true, id: "abcdEFGH" }));

describe("conversion on read", () => {
  it("starts with the same defaults as an upgraded empty version 1", () => {
    expect(emptyProject()).toEqual({ ...defaults, nodes: [], edges: [] });
  });

  it.each([
    [v1, ["frontend", "server", "sql", "llm"]],
    [v2, ["frontend", "serverless", "nosql", "llm", "server", "sql"]],
    [emptyV1, []],
    [emptyV2, []],
  ] as const)("preserves fields, order and exact coordinates in old save %#", async (text, kinds) => {
    const old = JSON.parse(text);
    const expected = {
      ...defaults,
      nodes: old.nodes.map((n: object, i: number) => ({ service: null, plan: "free", ...n, kind: kinds[i] })),
      edges: old.edges,
      workload: { ...defaults.workload, ...old.workload },
    };
    const result = parseProject(text);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.project).toStrictEqual(expected);
    const saved = serializeProject(result.project);
    expect(parseProject(saved)).toEqual({ ok: true, project: expected });
    await expect(shareProject(old)).resolves.toMatchObject({ ok: true });
    await expect(shareProject(result.project)).resolves.toMatchObject({ ok: true });
    expect(vi.mocked(createProject).mock.calls).toEqual([[expected], [expected]]);
  });

  it.each([102_399, 102_400])("reads %i bytes even when the upgrade exceeds the link limit", async (bytes) => {
    const old = oldAtSize(bytes);
    expect(projectSizeBytes(old)).toBe(bytes);
    const result = parseProject(JSON.stringify(old));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(projectSizeBytes(result.project)).toBeGreaterThan(102_400);
    expect(parseProject(serializeProject(result.project))).toEqual({ ok: true, project: result.project });
    for (const value of [old, result.project]) {
      await expect(shareProject(value)).resolves.toEqual({ ok: false, reason: "too_large" });
    }
    expect(createProject).not.toHaveBeenCalled();
  });

  it.each([4, 101])("distinguishes newer version %i from damage", (version) => {
    expect(parseProject(JSON.stringify({ version }))).toEqual({ ok: false, reason: "newer" });
  });
  it.each([0, 3.5, "4"])("counts version %s as damage", (version) => {
    expect(parseProject(JSON.stringify({ version }))).toEqual({ ok: false, reason: "invalid" });
  });
});

const node = (patch: object) => ({ ...full, nodes: [{ ...full.nodes[0], ...patch }, ...full.nodes.slice(1)] });
const edge = (patch: object) => ({ ...full, edges: [{ ...full.edges[0], ...patch }] });
const workload = (patch: object) => ({ ...full, workload: { ...full.workload, ...patch } });
const targets = (patch: object) => ({ ...full, targets: { ...full.targets, ...patch } });

describe("share action", () => {
  async function invalid(value: unknown) {
    await expect(shareProject(value)).resolves.toEqual({ ok: false, reason: "invalid" });
    expect(createProject).not.toHaveBeenCalled();
  }

  it.each([[v1, "nodes"], [v2, "nodes"], [v1, "edges"]])("rejects extra fields on old parts and lines %#", async (text, key) => {
    const old = JSON.parse(text);
    old[key][0].extra = true;
    expect(parseProject(JSON.stringify(old))).toEqual({ ok: false, reason: "invalid" });
    await invalid(old);
  });

  it("shares exactly 102,400 bytes and refuses one more byte", async () => {
    const project = { ...defaults, nodes: oldAtSize(102_000).nodes, edges: [] };
    project.nodes[0].notes = "";
    project.nodes[0].notes = "x".repeat(102_400 - projectSizeBytes(project));
    expect(projectSizeBytes(project)).toBe(102_400);
    await expect(shareProject(project)).resolves.toMatchObject({ ok: true });
    project.nodes[0].notes += "x";
    expect(projectSizeBytes(project)).toBe(102_401);
    await expect(shareProject(project)).resolves.toEqual({ ok: false, reason: "too_large" });
    expect(createProject).toHaveBeenCalledTimes(1);
  });

  it("trims only the name and stores every setting", async () => {
    await expect(shareProject({ ...full, name: "  Read replicas  " })).resolves.toMatchObject({ ok: true });
    expect(createProject).toHaveBeenCalledWith(full);
  });

  it.each([
    [workload, "dau", 0, 10_000_000],
    [workload, "requestsPerUser", 0, 100_000],
    [workload, "aiCallsPerUser", 0, 10_000],
    [workload, "tokensIn", 0, 2_000_000],
    [workload, "tokensOut", 0, 2_000_000],
    [workload, "peakFactor", 1, 100],
    [workload, "readShare", 0, 1],
    [targets, "maxPercent", 1, 1000],
    [targets, "maxCost", 0, 1_000_000_000],
    [node, "units", 1, 10_000],
    [node, "capacity", 0.01, 1_000_000_000],
    [node, "price", 0, 1_000_000],
    [node, "hitRate", 0, 1],
    [node, "share", 0, 1],
    [edge, "share", 0, 1],
    [edge, "calls", 0, 1000],
  ] as const)("checks %s %s", async (patch, key, min, max) => {
    for (const bad of [min - 1, max + 1, NaN, Infinity, String(min)]) await invalid(patch({ [key]: bad }));
    for (const value of [min, max]) {
      const input = patch({ [key]: value });
      await expect(shareProject(input)).resolves.toMatchObject({ ok: true });
      expect(createProject).toHaveBeenLastCalledWith(input);
    }
  });

  it.each([
    { ...full, version: 4 }, { ...full, name: " " }, { ...full, name: "x".repeat(81) },
    { ...full, extra: 1 }, node({ extra: 1 }), edge({ extra: 1 }), workload({ extra: 1 }), targets({ extra: 1 }),
    node({ kind: "backend" }), node({ kind: "bad" }), node({ units: 1.5 }), node({ capacity: 0 }),
    node({ notes: "n".repeat(501) }), node({ id: "cdn" }), node({ x: Infinity }), node({ y: NaN }),
    node({ label: "x".repeat(61) }), node({ service: "" }), node({ service: "x".repeat(41) }),
    edge({ carries: "all" }), edge({ label: "l".repeat(61) }), edge({ target: "missing" }),
    edge({ id: "" }), edge({ id: "e".repeat(65) }), targets({ noSinglePoint: 1 }),
    { ...full, edges: [...full.edges, ...full.edges] },
    { ...JSON.parse(v1), name: "unexpected" }, { ...JSON.parse(v2), targets: full.targets },
  ])("refuses invalid input %# before a write", invalid);

  it("accepts the remaining text limits, null targets and line modes", async () => {
    for (const carries of ["same", "writes"]) {
      const input = {
        ...full, name: "n".repeat(80), targets: { ...full.targets, maxCost: null },
        nodes: node({ notes: "n".repeat(500), service: "x".repeat(40) }).nodes,
        edges: edge({ id: "e".repeat(64), label: "l".repeat(60), carries }).edges,
      };
      await expect(shareProject(input)).resolves.toMatchObject({ ok: true });
      expect(createProject).toHaveBeenLastCalledWith(input);
    }
  });

  it.each([v1, v2])("keeps repeated line IDs readable but refuses to share old save %#", async (text) => {
    const old = JSON.parse(text);
    old.edges[1].id = old.edges[0].id;
    await invalid(old);
    expect(parseProject(JSON.stringify(old))).toMatchObject({ ok: true, project: { edges: old.edges } });
  });
});
