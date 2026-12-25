import { EdgeChangeset, NodeChangeset } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { serializeProject } from "@/core/project";
import { STORAGE_KEYS } from "@/shared/constants";
import type { Project } from "@/shared/types";
import { createCanvasStore, queueImport, type StorageLike } from "@/ui/store";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const refuse: Partial<Record<keyof StorageLike, string | true>> = {};
  function check(method: keyof StorageLike, key: string) {
    if (refuse[method] === true || refuse[method] === key) throw new Error("Storage blocked");
  }
  return {
    data,
    refuse,
    getItem(key: string) {
      check("getItem", key);
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      check("setItem", key);
      data.set(key, value);
    },
    removeItem(key: string) {
      check("removeItem", key);
      data.delete(key);
    },
  };
}

const saved: Project = {
  version: 2,
  nodes: [
    { id: "a", kind: "frontend", label: "Web", x: 0, y: 0, service: null, plan: "free" },
    { id: "b", kind: "backend", label: "API", x: 200, y: 0, service: null, plan: "free" },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
  workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
};

const shared: Project = {
  version: 2,
  nodes: [{ id: "s", kind: "llm", label: "Gemini", x: 50, y: 50, service: null, plan: "free" }],
  edges: [],
  workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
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
    expect(store.getState()).toMatchObject({ isHydrated: true, notice: null, nodes: [] });
    store.getState().addNode("database", { x: 5, y: 7 });
    expect(savedProject(storage).nodes).toEqual([expect.objectContaining({ kind: "database", x: 5, y: 7, service: null, plan: "free" })]);
  });

  it("backs up a corrupt save, starts fresh and shows a notice", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: "{broken" });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe("{broken");
    expect(storage.getItem(STORAGE_KEYS.corruptRecovery)).toBe("1");
    expect(store.getState().nodes).toEqual([]);
    expect(store.getState().notice).toBe("reset-corrupt");
    expect(savedProject(storage)).toEqual({ version: 2, nodes: [], edges: [], workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 } });
  });

  it("works with no storage at all", () => {
    const store = createCanvasStore(null);
    store.getState().hydrate();
    expect(store.getState()).toMatchObject({ isHydrated: true, notice: "save-failed" });
    store.getState().addNode("llm");
    expect(store.getState().nodes).toHaveLength(1);
  });

  it("keeps the recovery notice across reloads until Dismiss", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: "{broken" });
    createCanvasStore(storage).getState().hydrate();
    const reloaded = createCanvasStore(storage);
    reloaded.getState().hydrate();
    expect(reloaded.getState().notice).toBe("reset-corrupt");
    reloaded.getState().dismissNotice();
    expect(reloaded.getState().notice).toBeNull();
    const reopened = createCanvasStore(storage);
    reopened.getState().hydrate();
    expect(reopened.getState().notice).toBeNull();
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe("{broken");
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

describe("refused storage calls", () => {
  it.each([STORAGE_KEYS.pendingImport, STORAGE_KEYS.corruptRecovery])("loads and saves when reading %s fails", (key) => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved) });
    storage.refuse.getItem = key;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState()).toMatchObject({ isHydrated: true, notice: null });
    expect(store.getState().nodes.map((n) => n.id)).toEqual(["a", "b"]);
    store.getState().addNode("llm");
    expect(savedProject(storage).nodes).toHaveLength(3);
  });

  it.each(["project read", "all calls"])("preserves unread data when storage refuses %s", (failure) => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved) });
    storage.refuse.getItem = STORAGE_KEYS.project;
    if (failure === "all calls") {
      storage.refuse.getItem = storage.refuse.setItem = storage.refuse.removeItem = true;
    }
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState()).toMatchObject({ isHydrated: true, notice: "save-failed" });
    store.getState().dismissNotice();
    expect(store.getState().notice).toBeNull();
    store.getState().addNode("llm");
    expect(store.getState().nodes).toHaveLength(1);
    expect(storage.data.get(STORAGE_KEYS.project)).toBe(serializeProject(saved));
  });

  it.each([false, true])("protects an unbacked save for the session (pending import %s)", (pending) => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: "{broken" });
    if (pending) storage.setItem(STORAGE_KEYS.pendingImport, serializeProject(shared));
    storage.refuse.setItem = STORAGE_KEYS.backup;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState()).toMatchObject({ isHydrated: true, notice: "save-failed" });
    expect(store.getState().nodes).toHaveLength(pending ? 1 : 0);
    expect(storage.getItem(STORAGE_KEYS.project)).toBe("{broken");
    expect(storage.getItem(STORAGE_KEYS.backup)).toBeNull();
    expect(storage.getItem(STORAGE_KEYS.corruptRecovery)).toBeNull();
    delete storage.refuse.setItem;
    store.getState().dismissNotice();
    store.getState().addNode("llm");
    store.getState().hydrate();
    expect(storage.getItem(STORAGE_KEYS.project)).toBe("{broken");
  });

  it.each([
    ["setItem", STORAGE_KEYS.corruptRecovery],
    ["removeItem", STORAGE_KEYS.project],
  ] as const)("recovers after backup despite refused %s on %s", (method, key) => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: "{broken" });
    storage.refuse[method] = key;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState()).toMatchObject({ isHydrated: true, notice: "reset-corrupt" });
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe("{broken");
    expect(savedProject(storage).nodes).toEqual([]);
    store.getState().addNode("llm");
    expect(savedProject(storage).nodes).toHaveLength(1);
  });

  it("reports a refused fresh save after backup and saves the next edit", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: "{broken" });
    storage.refuse.setItem = STORAGE_KEYS.project;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState()).toMatchObject({ isHydrated: true, notice: "save-failed" });
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe("{broken");
    delete storage.refuse.setItem;
    store.getState().addNode("llm");
    expect(savedProject(storage).nodes).toHaveLength(1);
  });

  it("dismisses locally if the recovery marker cannot be removed", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: "{broken" });
    storage.refuse.removeItem = STORAGE_KEYS.corruptRecovery;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().notice).toBe("reset-corrupt");
    store.getState().dismissNotice();
    expect(store.getState().notice).toBeNull();
    const reloaded = createCanvasStore(storage);
    reloaded.getState().hydrate();
    expect(reloaded.getState().notice).toBe("reset-corrupt");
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
    expect(savedProject(storage)).toEqual({ ...saved, nodes: [saved.nodes[0]], edges: [] });
  });

  it("picks a service and plan for a node and saves them", () => {
    const { store, storage } = hydratedStore();
    store.getState().setService("a", "vercel");
    store.getState().setPlan("a", "paid");
    expect(savedProject(storage).nodes[0]).toMatchObject({ service: "vercel", plan: "paid" });
    // Picking another service starts it on the free plan again.
    store.getState().setService("a", "cloudflare-pages");
    expect(savedProject(storage).nodes[0]).toMatchObject({ service: "cloudflare-pages", plan: "free" });
  });

  it("saves workload changes", () => {
    const { store, storage } = hydratedStore();
    store.getState().setWorkload({ dau: 5_000 });
    expect(savedProject(storage).workload).toEqual({ ...saved.workload, dau: 5_000 });
  });

  it("new nodes start unconfigured on the free plan", () => {
    const { store } = hydratedStore();
    store.getState().addNode("llm");
    expect(store.getState().nodes[2].data).toMatchObject({ service: null, plan: "free" });
  });

  it("selects exactly one node, or none", () => {
    const { store } = hydratedStore();
    store.getState().selectNode("b");
    expect(store.getState().nodes.map((n) => !!n.selected)).toEqual([false, true]);
    store.getState().selectNode(null);
    expect(store.getState().nodes.map((n) => !!n.selected)).toEqual([false, false]);
  });

  it("places click-added nodes in a grid without overlap", () => {
    const store = createCanvasStore(null);
    for (let i = 0; i < 9; i++) store.getState().addNode("database");
    const spots = store.getState().nodes.map((n) => n.position);
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++) {
        const apart = Math.abs(spots[i].x - spots[j].x) >= 220 || Math.abs(spots[i].y - spots[j].y) >= 280;
        expect(apart).toBe(true);
      }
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
  it.each([false, true])("keeps saved edits after refresh (removal restored %s)", (restored) => {
    const storage = memoryStorage();
    storage.refuse.removeItem = STORAGE_KEYS.pendingImport;
    expect(queueImport(shared, storage)).toBe(true);
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().notice).toBe("imported");
    store.getState().addNode("database");
    const edited = savedProject(storage);
    expect(edited.nodes.map((n) => n.kind)).toEqual(["llm", "database"]);

    if (restored) delete storage.refuse.removeItem;
    // A refresh keeps the same backing data but gives Storage a new object identity.
    const refreshed = createCanvasStore({ ...storage });
    refreshed.getState().hydrate();
    expect(refreshed.getState().nodes.map((n) => n.id)).toEqual(edited.nodes.map((n) => n.id));
    expect(refreshed.getState().notice).toBeNull();
    expect(savedProject(storage)).toEqual(edited);
  });

  it("remembers a used import across stores on one page when removal and blanking both fail", () => {
    const storage = memoryStorage();
    expect(queueImport(shared, storage)).toBe(true);
    storage.refuse.removeItem = STORAGE_KEYS.pendingImport;
    storage.refuse.setItem = STORAGE_KEYS.pendingImport;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().notice).toBe("imported");
    store.getState().addNode("database");
    store.getState().hydrate();
    expect(store.getState().nodes).toHaveLength(2);
    expect(storage.getItem(STORAGE_KEYS.pendingImport)).toBe(serializeProject(shared));

    const reopened = createCanvasStore(storage);
    reopened.getState().hydrate();
    expect(reopened.getState().nodes.map((n) => n.data.kind)).toEqual(["llm", "database"]);
    expect(reopened.getState().notice).toBeNull();
  });

  it("ignores a damaged pending import and keeps the saved canvas", () => {
    const storage = memoryStorage({
      [STORAGE_KEYS.project]: serializeProject(saved),
      [STORAGE_KEYS.pendingImport]: "{broken",
    });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(store.getState().notice).toBeNull();
    expect(savedProject(storage)).toEqual(saved);
  });

  it("shows a save failure when importing into an already open builder", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved) });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(queueImport(shared, storage)).toBe(true);
    storage.refuse.setItem = STORAGE_KEYS.project;
    store.getState().hydrate();
    expect(store.getState().nodes.map((n) => n.id)).toEqual(["s"]);
    expect(store.getState().notice).toBe("save-failed");
    expect(savedProject(storage)).toEqual(saved);
  });

  it("backs up the exact damaged text before replacing it with an import", () => {
    const storage = memoryStorage({
      [STORAGE_KEYS.project]: "{broken",
      [STORAGE_KEYS.pendingImport]: serializeProject(shared),
    });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe("{broken");
    expect(savedProject(storage)).toEqual(shared);
    expect(store.getState().notice).toBe("imported");
  });

  it.each([STORAGE_KEYS.pendingImport, STORAGE_KEYS.corruptRecovery])("imports once when removing %s fails", (key) => {
    const storage = memoryStorage({ [STORAGE_KEYS.corruptRecovery]: "1" });
    storage.refuse.removeItem = key;
    expect(queueImport(shared, storage)).toBe(true);
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState()).toMatchObject({ isHydrated: true, notice: "imported" });
    expect(savedProject(storage)).toEqual(shared);
    if (key === STORAGE_KEYS.pendingImport) expect(storage.getItem(key)).toBe("");
    store.getState().addNode("database");
    store.getState().hydrate();
    expect(store.getState().nodes).toHaveLength(2);
    // A fresh Duplicate & edit can even request the same shared canvas again.
    expect(queueImport(shared, storage)).toBe(true);
    store.getState().hydrate();
    expect(store.getState().nodes.map((n) => n.id)).toEqual(["s"]);
    expect(queueImport(saved, storage)).toBe(true);
    store.getState().hydrate();
    expect(store.getState().nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(savedProject(storage)).toEqual(saved);
  });

  it("a queued import wins over the normal save, and the old save is backed up", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved), [STORAGE_KEYS.corruptRecovery]: "1" });
    expect(queueImport(shared, storage)).toBe(true);
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().nodes.map((n) => n.id)).toEqual(["s"]);
    expect(store.getState().notice).toBe("imported");
    expect(savedProject(storage)).toEqual(shared);
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.backup) ?? "null")).toEqual(saved);
    expect(storage.getItem(STORAGE_KEYS.pendingImport)).toBeNull();
    expect(storage.getItem(STORAGE_KEYS.corruptRecovery)).toBeNull();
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
