import { EdgeChangeset, NodeChangeset } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { serializeProject } from "@/core/project";
import { STORAGE_KEYS } from "@/shared/constants";
import type { Project } from "@/shared/types";
import { createCanvasStore, queueImport, type StorageLike } from "@/ui/store";

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const saved: Project = {
  version: 1,
  nodes: [
    { id: "a", kind: "frontend", label: "Web", x: 0, y: 0 },
    { id: "b", kind: "backend", label: "API", x: 200, y: 0 },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
};

const shared: Project = {
  version: 1,
  nodes: [{ id: "s", kind: "llm", label: "Gemini", x: 50, y: 50 }],
  edges: [],
};

function savedProject(storage: StorageLike): Project {
  return JSON.parse(storage.getItem(STORAGE_KEYS.project) ?? "null");
}

describe("hydration and auto-save", () => {
  it("does not save before hydration, so an old save is never overwritten by an empty canvas", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved) });
    const store = createCanvasStore(storage);
    store.getState().addNode("database");
    expect(savedProject(storage)).toEqual(saved);
  });

  it("loads the saved canvas on hydrate", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved) });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().isHydrated).toBe(true);
    expect(store.getState().nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(store.getState().edges.map((e) => e.id)).toEqual(["e"]);
  });

  it("saves changes after hydration", () => {
    const storage = memoryStorage();
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    store.getState().addNode("database", { x: 5, y: 7 });
    expect(savedProject(storage).nodes).toEqual([expect.objectContaining({ kind: "database", x: 5, y: 7 })]);
  });

  it("backs up a corrupt save, starts fresh and shows a notice", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: "{broken" });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe("{broken");
    expect(store.getState().nodes).toEqual([]);
    expect(store.getState().notice).toBe("reset-corrupt");
    expect(savedProject(storage)).toEqual({ version: 1, nodes: [], edges: [] });
  });

  it("works with no storage at all", () => {
    const store = createCanvasStore(null);
    store.getState().hydrate();
    store.getState().addNode("llm");
    expect(store.getState().nodes).toHaveLength(1);
  });

  it("reports when saving fails", () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    store.getState().addNode("llm");
    expect(store.getState().notice).toBe("save-failed");
  });
});

describe("editing", () => {
  function hydratedStore() {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved) });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    return { storage, store };
  }

  it("connects two nodes but not a node to itself", () => {
    const { store } = hydratedStore();
    store.getState().onConnect({ source: "b", target: "a", sourceHandle: null, targetHandle: null });
    store.getState().onConnect({ source: "a", target: "a", sourceHandle: null, targetHandle: null });
    expect(store.getState().edges.map((e) => [e.source, e.target])).toEqual([
      ["a", "b"],
      ["b", "a"],
    ]);
  });

  it("removes nodes and edges", () => {
    const { store, storage } = hydratedStore();
    store.getState().onEdgesChange(new EdgeChangeset([{ type: "remove", id: "e" }]));
    store.getState().onNodesChange(new NodeChangeset([{ type: "remove", id: "b" }]));
    expect(savedProject(storage)).toEqual({ version: 1, nodes: [saved.nodes[0]], edges: [] });
  });

  it("gives click-added nodes distinct ids and positions", () => {
    const { store } = hydratedStore();
    store.getState().addNode("database");
    store.getState().addNode("database");
    const added = store.getState().nodes.slice(2);
    expect(new Set(added.map((n) => n.id)).size).toBe(2);
    expect(added[0].position).not.toEqual(added[1].position);
  });
});

describe("Duplicate & edit", () => {
  it("a queued import wins over the normal save, and the old save is backed up", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved) });
    expect(queueImport(shared, storage)).toBe(true);
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().nodes.map((n) => n.id)).toEqual(["s"]);
    expect(store.getState().notice).toBe("imported");
    expect(savedProject(storage)).toEqual(shared);
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.backup) ?? "null")).toEqual(saved);
    expect(storage.getItem(STORAGE_KEYS.pendingImport)).toBeNull();
  });

  it("is picked up even when the builder was already hydrated (kept alive between pages)", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved) });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    queueImport(shared, storage);
    store.getState().hydrate();
    expect(store.getState().nodes.map((n) => n.id)).toEqual(["s"]);
  });

  it("a second hydrate without an import keeps the current canvas", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved) });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    store.getState().addNode("llm");
    store.getState().hydrate();
    expect(store.getState().nodes).toHaveLength(3);
  });
});
