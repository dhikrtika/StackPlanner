import { describe, expect, it } from "vitest";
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
  version: 1,
  nodes: [
    { id: "n_web", kind: "frontend", label: "Web app", x: 0, y: 0 },
    { id: "n_api", kind: "backend", label: "API", x: 240, y: 0 },
  ],
  edges: [{ id: "e_1", source: "n_web", target: "n_api" }],
};

describe("save and load", () => {
  it("round-trips a project unchanged", () => {
    expect(parseProject(serializeProject(sample))).toEqual({ ok: true, project: sample });
  });

  it("round-trips an empty project", () => {
    expect(parseProject(serializeProject(emptyProject()))).toEqual({ ok: true, project: emptyProject() });
  });
});

describe("rejects corrupt data", () => {
  it.each([
    ["broken JSON", "{not json"],
    ["wrong version", JSON.stringify({ ...sample, version: 2 })],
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
      version: 1,
      nodes: Array.from({ length: count }, (_, i) => ({
        id: `n_${i}`,
        kind: "backend" as const,
        label: "A fairly long service label for padding",
        x: i,
        y: i,
      })),
      edges: [],
    };
  }

  it("measures size the way Postgres jsonb prints it (space after : and ,)", () => {
    const project: Project = { version: 1, nodes: [], edges: [] };
    // jsonb text: {"edges": [], "nodes": [], "version": 1}
    expect(projectSizeBytes(project)).toBe('{"version": 1, "nodes": [], "edges": []}'.length);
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
