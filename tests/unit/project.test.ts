import { afterEach, describe, expect, it, vi } from "vitest";
import {
  emptyProject,
  generateProjectId,
  isValidProjectId,
  parseProject,
  projectSizeBytes,
  serializeProject,
  validateProject,
} from "@/core/project";
import { MAX_PROJECT_BYTES } from "@/shared/constants";
import type { Project } from "@/shared/types";

const sample: Project = {
  version: 2,
  nodes: [
    { id: "n_web", kind: "frontend", label: "Web app", x: 0, y: 0, service: null, plan: "free" },
    { id: "n_api", kind: "backend", label: "API", x: 240, y: 0, service: null, plan: "free" },
  ],
  edges: [{ id: "e_1", source: "n_web", target: "n_api" }],
  workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
};

describe("save and load", () => {
  it("round-trips a project unchanged", () => {
    expect(parseProject(serializeProject(sample))).toEqual({ ok: true, project: sample });
  });

  it("round-trips an empty project", () => {
    expect(parseProject(serializeProject(emptyProject()))).toEqual({ ok: true, project: emptyProject() });
  });
});

describe("older saves", () => {
  it("upgrades a version 1 project (before the cost engine) to version 2", () => {
    const v1 = {
      version: 1,
      nodes: [{ id: "n_web", kind: "frontend", label: "Web app", x: 0, y: 0 }],
      edges: [],
    };
    expect(parseProject(JSON.stringify(v1))).toEqual({
      ok: true,
      project: {
        version: 2,
        nodes: [{ id: "n_web", kind: "frontend", label: "Web app", x: 0, y: 0, service: null, plan: "free" }],
        edges: [],
        workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
      },
    });
  });

  it("still rejects a broken version 1 project", () => {
    const v1 = { version: 1, nodes: [{ id: "a", kind: "queue", label: "", x: 0, y: 0 }], edges: [] };
    expect(parseProject(JSON.stringify(v1))).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("rejects corrupt data", () => {
  it.each([
    ["broken JSON", "{not json"],
    ["unknown version", JSON.stringify({ ...sample, version: 3 })],
    ["unknown plan", JSON.stringify({ ...sample, nodes: [{ ...sample.nodes[0], plan: "enterprise" }] })],
    ["negative DAU", JSON.stringify({ ...sample, workload: { ...sample.workload, dau: -1 } })],
    ["DAU above the slider range", JSON.stringify({ ...sample, workload: { ...sample.workload, dau: 2_000_000 } })],
    ["missing workload", JSON.stringify({ ...sample, workload: undefined })],
    ["unknown node kind", JSON.stringify({ ...sample, nodes: [{ ...sample.nodes[0], kind: "queue" }] })],
    ["extra React Flow fields", JSON.stringify({ ...sample, nodes: [{ ...sample.nodes[0], selected: true }] })],
    ["edge to a missing node", JSON.stringify({ ...sample, edges: [{ id: "e", source: "n_web", target: "ghost" }] })],
    ["duplicate node ids", JSON.stringify({ ...sample, nodes: [sample.nodes[0], sample.nodes[0]], edges: [] })],
    ["null", "null"],
  ])("%s", (_name, text) => {
    expect(parseProject(text)).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("size limit", () => {
  function projectWithNodes(count: number): Project {
    return {
      version: 2,
      nodes: Array.from({ length: count }, (_, i) => ({
        id: `n_${i}`,
        kind: "backend" as const,
        label: "A fairly long service label for padding",
        x: i,
        y: i,
        service: null,
        plan: "free" as const,
      })),
      edges: [],
      workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
    };
  }

  it("measures size the way Postgres jsonb prints it (space after : and ,)", () => {
    const project: Project = {
      version: 2,
      nodes: [],
      edges: [],
      workload: { dau: 1, requestsPerUser: 2, aiCallsPerUser: 3, tokensIn: 4, tokensOut: 5 },
    };
    expect(projectSizeBytes(project)).toBe(
      '{"version": 2, "nodes": [], "edges": [], "workload": {"dau": 1, "requestsPerUser": 2, "aiCallsPerUser": 3, "tokensIn": 4, "tokensOut": 5}}'
        .length,
    );
  });

  it("rejects projects over the limit", () => {
    const big = projectWithNodes(2000);
    expect(projectSizeBytes(big)).toBeGreaterThan(MAX_PROJECT_BYTES);
    expect(validateProject(big)).toEqual({ ok: false, reason: "too_large" });
  });

  it("accepts projects under the limit", () => {
    expect(validateProject(projectWithNodes(50)).ok).toBe(true);
  });
});

describe("share ids", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("takes all 8 characters from the crypto random source by default", () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      bytes.set(bytes.map((_, i) => i));
      return bytes;
    });
    vi.stubGlobal("crypto", { getRandomValues });
    expect(generateProjectId()).toBe("ABCDEFGH");
    expect(getRandomValues).toHaveBeenCalledTimes(1);
  });

  it("makes 8 alphanumeric characters", () => {
    for (let i = 0; i < 200; i++) {
      const id = generateProjectId();
      expect(id).toMatch(/^[A-Za-z0-9]{8}$/);
      expect(isValidProjectId(id)).toBe(true);
    }
  });

  it("skips bytes that would bias the result", () => {
    // 248..255 are skipped; 0 -> "A", 61 -> "9", 62 wraps to "A".
    const bytes = new Uint8Array([255, 248, 0, 61, 62, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(generateProjectId(() => bytes)).toBe("A9ABCDEF");
  });

  it("rejects malformed ids", () => {
    for (const id of ["", "abc", "abcdefghi", "abc-defg", "../../..", "abcdefg "]) {
      expect(isValidProjectId(id)).toBe(false);
    }
  });
});
