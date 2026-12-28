import { EdgeChangeset, NodeChangeset } from "@xyflow/react";
import { describe, expect, it, vi } from "vitest";
import * as placement from "@/core/cardPositions";
import { isValidProjectId, serializeProject, validateProject } from "@/core/project";
import { STORAGE_KEYS } from "@/shared/constants";
import type { Project } from "@/shared/types";
import * as mapping from "@/ui/flowMapping";
import { createCanvasStore, queueImport, type StorageLike } from "@/ui/store";
import { defaults, full, kinds, looks, oldAtSize, v1, v2 } from "../canvases";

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
  ...defaults,
  nodes: [
    { id: "a", kind: "frontend", label: "Web", x: 0, y: 0, service: null, plan: "free" },
    { id: "b", kind: "server", label: "API", x: 200, y: 0, service: null, plan: "free" },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
};

const shared: Project = {
  ...defaults,
  nodes: [{ id: "s", kind: "llm", label: "Gemini", x: 50, y: 50, service: null, plan: "free" }],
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
    expect(store.getState()).toMatchObject({ isHydrated: true, notice: null, nodes: [] });
    store.getState().addNode("database", { x: 5, y: 7 });
    expect(savedProject(storage).nodes).toEqual([expect.objectContaining({ kind: "sql", x: 5, y: 7, service: null, plan: "free" })]);
  });

  it("backs up a corrupt save, starts fresh and shows a notice", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: "{broken" });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe("{broken");
    expect(storage.getItem(STORAGE_KEYS.corruptRecovery)).toBe("1");
    expect(store.getState().nodes).toEqual([]);
    expect(store.getState().notice).toBe("reset-corrupt");
    expect(savedProject(storage)).toEqual({ ...defaults, nodes: [], edges: [] });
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

  it("places eight separated cards per grid and offsets the next grid by 700 horizontally", () => {
    const store = createCanvasStore(null);
    for (let i = 0; i < 9; i++) store.getState().addNode("database");
    const spots = store.getState().nodes.map((n) => n.position);
    expect(spots).toEqual([
      { x: 40, y: 60 }, { x: 390, y: 60 },
      { x: 40, y: 226 }, { x: 390, y: 226 },
      { x: 40, y: 392 }, { x: 390, y: 392 },
      { x: 40, y: 558 }, { x: 390, y: 558 },
      { x: 740, y: 60 },
    ]);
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

describe("keeping damaged canvases", () => {
  const { project, backup, pendingImport } = STORAGE_KEYS;
  const broken = " \n{broken 🧩\r\n";
  const archive = "stackplanner:broken-project";

  it("keeps the original through reload, dismissal, two imports and edits", () => {
    const storage = memoryStorage({ [project]: broken });
    createCanvasStore(storage).getState().hydrate();
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().notice).toBe("reset-corrupt");
    store.getState().dismissNotice();
    for (const canvas of [shared, saved]) {
      const previous = storage.getItem(project);
      expect(queueImport(canvas, storage)).toBe(true);
      expect(storage.getItem(backup)).toBe(previous);
      expect([...storage.data.values()]).toContain(broken);
      store.getState().hydrate();
      expect(savedProject(storage)).toEqual(canvas);
      store.getState().dismissNotice();
      store.getState().addNode("database");
      expect(savedProject(storage).nodes).toHaveLength(canvas.nodes.length + 1);
      expect([...storage.data.values()]).toContain(broken);
    }
  });

  it("keeps each distinct damaged save once, even when an earlier one returns", () => {
    const storage = memoryStorage();
    for (const text of [broken, broken, "", "{}", broken]) {
      storage.setItem(project, text);
      createCanvasStore(storage).getState().hydrate();
      expect([...storage.data.values()].filter(value => value === text)).toHaveLength(1);
    }
    expect(queueImport(shared, storage)).toBe(true);
    for (const text of [broken, "", "{}"]) {
      expect([...storage.data.values()].filter(value => value === text)).toHaveLength(1);
    }
  });

  it.each(["queue", "hydrate"])("keeps an unreadable legacy backup during %s", (step) => {
    const storage = memoryStorage({ [project]: v2, [backup]: "{}" });
    if (step === "queue") expect(queueImport(shared, storage)).toBe(true);
    else storage.setItem(pendingImport, serializeProject(shared));
    createCanvasStore(storage).getState().hydrate();
    expect(storage.getItem(backup)).toBe(v2);
    expect(savedProject(storage)).toEqual(shared);
    expect([...storage.data.values()]).toContain("{}");
  });

  it("does not archive a newer-version backup as damaged during import", () => {
    const storage = memoryStorage({ [project]: serializeProject(saved), [backup]: '{"version":99}' });
    expect(queueImport(shared, storage)).toBe(true);
    createCanvasStore(storage).getState().hydrate();
    expect(savedProject(storage)).toEqual(shared);
    expect(storage.getItem(backup)).toBe(serializeProject(saved));
    expect(storage.getItem(archive)).toBeNull();
  });

  it.each(["queue", "hydrate", "reset"])("stops %s before replacing a backup when the next slot is full", (step) => {
    const storage = memoryStorage({ [project]: step === "reset" ? "{}" : serializeProject(saved), [backup]: broken, [archive]: "older" });
    if (step === "hydrate") storage.setItem(pendingImport, serializeProject(shared));
    const initial = new Map(storage.data);
    storage.refuse.setItem = archive + ":2";
    if (step === "queue") {
      expect(queueImport(shared, storage)).toBe(false);
    } else {
      const store = createCanvasStore(storage);
      store.getState().hydrate();
      expect(store.getState().notice).toBe("save-failed");
      const count = store.getState().nodes.length;
      store.getState().addNode("database");
      expect(store.getState().nodes).toHaveLength(count + 1);
    }
    expect(storage.data).toEqual(initial);
  });

  it.each([backup, pendingImport, project])("keeps the damaged text when writing %s fails during import", (key) => {
    const storage = memoryStorage({ [project]: serializeProject(saved), [backup]: broken });
    storage.refuse.setItem = key;
    expect(queueImport(shared, storage)).toBe(key === project);
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    if (key === project) expect(store.getState().notice).toBe("save-failed");
    expect(savedProject(storage)).toEqual(saved);
    store.getState().addNode("database");
    expect(store.getState().nodes.at(-1)?.data.kind).toBe("database");
    expect([...storage.data.values()]).toContain(broken);
  });

  it("does not rewrite an identical recovery copy when retrying a failed backup", () => {
    const storage = memoryStorage({ [project]: serializeProject(saved), [backup]: broken, [archive]: broken });
    storage.refuse.setItem = archive;
    expect(queueImport(shared, storage)).toBe(true);
    expect(storage.getItem(backup)).toBe(serializeProject(saved));
    expect([...storage.data.values()].filter(value => value === broken)).toHaveLength(1);
  });

  it.each([backup, archive])("does not treat an unreadable %s key as empty", (key) => {
    const storage = memoryStorage({ [project]: broken, [backup]: "{}", [archive]: "older" });
    const initial = new Map(storage.data);
    storage.refuse.getItem = key;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().notice).toBe("save-failed");
    expect(storage.data).toEqual(initial);
  });

  it("leaves only the project key on ordinary reload", () => {
    const storage = memoryStorage({ [project]: serializeProject(saved) });
    createCanvasStore(storage).getState().hydrate();
    expect([...storage.data.keys()]).toEqual([project]);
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
    expect(edited.nodes.map((n) => n.kind)).toEqual(["llm", "sql"]);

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

describe("safe upgrades", () => {
  const before = "stackplanner:project-before-v3";
  const { project, pendingImport } = STORAGE_KEYS;

  it.each([v1, v2])("backs up old text exactly once before saving %#", (text) => {
    const storage = memoryStorage({ [project]: text });
    const writes: string[] = [];
    const write = storage.setItem;
    storage.setItem = (key, value) => {
      writes.push(key);
      write(key, value);
    };
    createCanvasStore(storage).getState().hydrate();
    expect(writes).toEqual([before, project]);
    expect(storage.getItem(before)).toBe(text);
    expect(savedProject(storage).version).toBe(3);
    createCanvasStore(storage).getState().hydrate();
    expect(writes).toEqual([before, project]);
    storage.setItem(project, v1);
    createCanvasStore(storage).getState().hydrate();
    expect(writes.filter((key) => key === before)).toHaveLength(1);
    expect(storage.getItem(before)).toBe(text);
  });

  it.each(["setItem", "getItem"] as const)("blocks saves when backup %s is refused", (method) => {
    const storage = memoryStorage({ [project]: v1 });
    storage.refuse[method] = before;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().nodes).toHaveLength(4);
    expect(store.getState().notice).toBe("save-failed");
    store.getState().dismissNotice();
    store.getState().addNode("llm");
    expect(storage.getItem(project)).toBe(v1);
    expect(storage.data.has(before)).toBe(false);
  });

  it.each(["backup refused", "read refused", "newer canvas"])("keeps edits on a second hydrate with %s", (failure) => {
    const storage = memoryStorage({ [project]: failure === "newer canvas" ? '{"version":4}' : v2 });
    if (failure === "backup refused") storage.refuse.setItem = before;
    else storage.setItem(pendingImport, serializeProject(shared));
    if (failure === "read refused") storage.refuse.getItem = project;
    const initial = new Map(storage.data);
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    store.getState().dismissNotice();
    if (failure !== "backup refused") store.getState().addNode("frontend");
    store.getState().addNode("llm");
    const { nodes } = store.getState();
    store.getState().onConnect({ source: nodes[0].id, target: nodes[nodes.length - 1].id, sourceHandle: null, targetHandle: null });
    store.getState().setWorkload({ dau: 42 });
    store.setState({ name: full.name, targets: full.targets });
    const { edges, workload, name, targets } = store.getState();

    store.getState().hydrate();
    expect(store.getState()).toMatchObject({ nodes, edges, workload, name, targets });
    expect(store.getState().notice).toBe(failure === "newer canvas" ? "newer" : "save-failed");
    expect(storage.data).toEqual(initial);
  });

  it.each(["refused backup", "old tab"])("defers a queued import until refresh after a blocked save (%s)", (route) => {
    const storage = memoryStorage();
    const store = createCanvasStore(storage);
    if (route === "refused backup") {
      storage.setItem(project, v2);
      expect(queueImport(shared, storage)).toBe(true);
      storage.refuse.setItem = before;
    }
    store.getState().hydrate();
    if (route === "old tab") storage.setItem(project, v2);
    store.getState().addNode("frontend");
    store.getState().addNode("llm");
    expect(storage.getItem(project)).toBe(v2);
    expect(store.getState().notice).toBe("save-failed");
    if (route === "old tab") expect(queueImport(shared, storage)).toBe(true);
    store.getState().dismissNotice();
    delete storage.refuse.setItem;
    const initial = new Map(storage.data);
    const state = store.getState();

    store.getState().hydrate();
    expect(store.getState()).toEqual({ ...state, notice: "save-failed" });
    expect(storage.data).toEqual(initial);

    const refreshed = createCanvasStore(storage);
    refreshed.getState().hydrate();
    expect(refreshed.getState().notice).toBe("imported");
    expect(savedProject(storage)).toEqual(shared);
    expect(storage.getItem(pendingImport)).toBeNull();
    expect(storage.getItem(before)).toBe(v2);
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe(v2);
  });

  it.each(["missing", "unreadable"])("checks a %s canvas before saving an edit", (condition) => {
    const storage = memoryStorage({ [project]: serializeProject(saved) });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    if (condition === "missing") storage.removeItem(project);
    else storage.refuse.getItem = project;
    store.getState().setWorkload({ dau: 42 });
    delete storage.refuse.getItem;
    expect(store.getState().notice).toBe(condition === "missing" ? null : "save-failed");
    expect(savedProject(storage)).toEqual(condition === "missing" ? { ...saved, workload: { ...saved.workload, dau: 42 } } : saved);
  });

  it("keeps the original and queued import when writing the upgrade backup is refused", () => {
    const storage = memoryStorage({ [project]: v2, [pendingImport]: serializeProject(shared) });
    const initial = new Map(storage.data);
    storage.refuse.setItem = before;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(storage.data).toEqual(initial);
    expect(store.getState().notice).toBe("save-failed");
    store.getState().addNode("llm");
    expect(storage.data).toEqual(initial);
  });

  it("keeps saving blocked after a refused first read succeeds on the second hydrate", () => {
    const text = serializeProject(saved);
    const storage = memoryStorage({ [project]: text });
    storage.refuse.getItem = project;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    delete storage.refuse.getItem;
    store.getState().hydrate();
    store.getState().addNode("llm");
    expect(storage.getItem(project)).toBe(text);
  });

  it.each([["v3", JSON.stringify(saved, null, 2)], ["v2", v2]])("backs up the exact %s save made after queueing", (_, text) => {
    const storage = memoryStorage({ [project]: serializeProject(full) });
    expect(queueImport(shared, storage)).toBe(true);
    storage.setItem(project, text);
    createCanvasStore(storage).getState().hydrate();
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe(text);
    expect(savedProject(storage)).toEqual(shared);
    expect(storage.getItem(pendingImport)).toBeNull();
  });

  it.each(["setItem", "getItem"] as const)("defers the import when backup %s is refused", (method) => {
    const storage = memoryStorage({ [project]: serializeProject(full) });
    expect(queueImport(shared, storage)).toBe(true);
    const text = serializeProject(saved);
    storage.setItem(project, text);
    const initial = new Map(storage.data);
    storage.refuse[method] = STORAGE_KEYS.backup;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().notice).toBe("save-failed");
    expect(store.getState().nodes.map((node) => node.id)).toEqual(["a", "b"]);
    delete storage.refuse[method];
    store.getState().addNode("llm");
    expect(storage.data).toEqual(initial);

    const refreshed = createCanvasStore(storage);
    refreshed.getState().hydrate();
    expect(refreshed.getState().notice).toBe("imported");
    expect(savedProject(storage)).toEqual(shared);
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe(text);
    expect(storage.getItem(pendingImport)).toBeNull();
  });

  it("opens the import without rewriting an identical backup", () => {
    const storage = memoryStorage({ [project]: serializeProject(saved) });
    expect(queueImport(shared, storage)).toBe(true);
    storage.refuse.setItem = STORAGE_KEYS.backup;
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().notice).toBe("imported");
    expect(savedProject(storage)).toEqual(shared);
  });

  it("keeps the previous backup when no import is waiting", () => {
    const storage = memoryStorage({ [project]: serializeProject(saved), [STORAGE_KEYS.backup]: v1 });
    createCanvasStore(storage).getState().hydrate();
    expect(storage.getItem(STORAGE_KEYS.backup)).toBe(v1);
  });

  it("protects the local original when an import is waiting", () => {
    const storage = memoryStorage({ [project]: v2, [pendingImport]: JSON.stringify(full) });
    createCanvasStore(storage).getState().hydrate();
    expect(storage.getItem(before)).toBe(v2);
    expect(savedProject(storage)).toEqual(full);
  });

  it.each([false, true])("leaves newer text and any queued import untouched (queued %s)", (queued) => {
    const storage = memoryStorage({ [project]: ' { "version": 4, "other": true } ' });
    if (queued) storage.setItem(pendingImport, v1);
    const initial = new Map(storage.data);
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState()).toMatchObject({ notice: "newer", isHydrated: true, nodes: [] });
    store.getState().dismissNotice();
    store.getState().addNode("frontend");
    store.getState().hydrate();
    expect(storage.data).toEqual(initial);
  });

  it("does not overwrite a newer save made while the builder was open", () => {
    const storage = memoryStorage();
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    storage.setItem(project, '{"version":8}');
    store.getState().addNode("frontend");
    expect(storage.getItem(project)).toBe('{"version":8}');
    expect(store.getState().notice).toBe("newer");
  });

  it.each([102_399, 102_400])("saves and refreshes every part from %i bytes", (bytes) => {
    const old = oldAtSize(bytes);
    const storage = memoryStorage({ [project]: JSON.stringify(old) });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    store.getState().setWorkload({ dau: 4 });
    const reopened = createCanvasStore(storage);
    reopened.getState().hydrate();
    expect(reopened.getState().notice).toBeNull();
    expect(reopened.getState().workload.dau).toBe(4);
    expect(savedProject(storage).nodes).toEqual(old.nodes);
    expect(savedProject(storage).version).toBe(3);
  });

  it("retains lines with repeated IDs after refresh", () => {
    const old = JSON.parse(v2);
    old.edges[1].id = old.edges[0].id;
    const storage = memoryStorage({ [project]: JSON.stringify(old) });
    createCanvasStore(storage).getState().hydrate();
    createCanvasStore(storage).getState().hydrate();
    expect(savedProject(storage).edges).toEqual(old.edges);
  });
});

describe("editing version 3", () => {
  it("saves the four palette choices with their new kinds", () => {
    const storage = memoryStorage();
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    for (const kind of ["frontend", "backend", "database", "llm"] as const) store.getState().addNode(kind);
    expect(savedProject(storage).nodes.map((n) => n.kind)).toEqual(["frontend", "server", "sql", "llm"]);
  });

  it("keeps every hidden setting through service, plan, traffic and connection edits", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: JSON.stringify(full) });
    const store = createCanvasStore(storage);
    const { hydrate, setService, setPlan, setWorkload, onConnect } = store.getState();
    hydrate();
    const expected: Project = structuredClone(full);
    const server = expected.nodes.find((node) => node.id === "server")!;

    setService(server.id, "vercel-functions");
    server.service = "vercel-functions";
    server.kind = "serverless";
    expect(savedProject(storage)).toStrictEqual(expected);
    setPlan(server.id, "paid");
    server.plan = "paid";
    expect(savedProject(storage)).toStrictEqual(expected);
    setWorkload({ dau: 42 });
    expected.workload.dau = 42;
    expect(savedProject(storage)).toStrictEqual(expected);
    onConnect({ source: "cdn", target: server.id, sourceHandle: null, targetHandle: null });
    expected.edges.push({ id: expect.any(String), source: "cdn", target: server.id });
    expect(savedProject(storage)).toStrictEqual(expected);
  });

  it.each([{ name: full.name }, { targets: full.targets }])("saves a standalone change to %o", (patch) => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: JSON.stringify(saved) });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    store.setState(patch);
    expect(savedProject(storage)).toStrictEqual({ ...saved, ...patch });
  });

  it("keeps all hidden settings after a move and refresh", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: JSON.stringify(full) });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    expect(store.getState().nodes.map((n) => n.data.kind)).toEqual(looks);
    const position = { x: -85, y: 320 };
    const displayed = store.getState().nodes.map(n => n.position);
    store.getState().onNodesChange(new NodeChangeset([{ type: "position", id: "cdn", position }]));
    const expected = structuredClone(full);
    expected.nodes.forEach((n, i) => Object.assign(n, displayed[i]));
    Object.assign(expected.nodes[1], position);
    expect(savedProject(storage)).toStrictEqual(expected);
    createCanvasStore(storage).getState().hydrate();
    expect(savedProject(storage)).toStrictEqual(expected);
  });

  it("switches service families in both directions and leaves unrelated kinds intact", () => {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: JSON.stringify(full) });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    for (const id of kinds) {
      store.getState().setService(id, looks[kinds.indexOf(id)] === "database" ? "upstash-redis" : "vercel-functions");
    }
    expect(savedProject(storage).nodes.map((n) => n.kind)).toEqual(
      kinds.map((k) => k === "server" ? "serverless" : k === "sql" ? "nosql" : k),
    );
    for (const id of kinds) store.getState().setService(id, null);
    expect(savedProject(storage).nodes.map((n) => n.kind)).toEqual(
      kinds.map((k) => k === "serverless" ? "server" : k === "nosql" ? "sql" : k),
    );
  });
});

describe("display positions", () => {
  const key = STORAGE_KEYS.project;
  const original = { ...saved, nodes: saved.nodes.map((n, i) => ({ ...n, x: i * 200.25 })) };

  it("keeps fractional coordinates through rename and adopts the visible places on click-add", () => {
    const text = JSON.stringify(original);
    const storage = memoryStorage({ [key]: text });
    const store = createCanvasStore(storage);
    const state = store.getState();
    state.hydrate();
    const positions = () => store.getState().nodes.map(n => n.position);
    const displayed = positions();
    expect(displayed).toEqual([{ x: 0, y: 0 }, { x: 350, y: 0 }]);
    expect(storage.getItem(key)).toBe(text);
    store.setState({ name: "Renamed" });
    expect(storage.getItem(key)).toContain('"x":200.25,"y":0');
    state.addNode("llm");
    expect(positions()).toEqual([...displayed, { x: 40, y: 226 }]);
    const adopted = original.nodes.map((n, i) => ({ ...n, ...displayed[i] }));
    expect(savedProject(storage).nodes.slice(0, 2)).toEqual(adopted);
    state.onNodesChange(new NodeChangeset([{ type: "remove", id: store.getState().nodes[2].id }]));
    expect(positions()).toEqual(displayed);
    expect(savedProject(storage)).toEqual({ ...original, nodes: adopted, name: "Renamed" });
    state.onNodesChange(new NodeChangeset([{ type: "position", id: "a", position: { x: 1, y: 0 }, dragging: false }]));
    expect(savedProject(storage).nodes.map(n => n.x)).toEqual([1, 350]);
  });

  it("snaps a drop and a whole selection without moving the other cards", () => {
    const storage = memoryStorage({ [key]: JSON.stringify(saved) });
    const store = createCanvasStore(storage);
    const state = store.getState();
    state.hydrate();
    state.addNode("database", { x: 99, y: 45 });
    const positions = () => store.getState().nodes.map(n => n.position);
    expect(positions()[2]).toEqual({ x: 0, y: 166 });
    expect(savedProject(storage).nodes.slice(0, 2)).toEqual(saved.nodes.map((n, i) => ({ ...n, x: i * 350 })));
    const writes = vi.spyOn(storage, "setItem");
    for (const dragging of [true, false]) {
      state.onNodesChange(new NodeChangeset(["a", "b"].map((id, i) => ({
        type: "position", id, position: { x: 35 + i * 350, y: 210 }, dragging,
      }))));
    }
    expect(writes).toHaveBeenCalledTimes(1);
    expect(positions()).toEqual([{ x: 0, y: 332 }, { x: 350, y: 332 }, { x: 0, y: 166 }]);
    expect(savedProject(storage).nodes.map(n => n.x)).toEqual([0, 350, 0]);
  });

  it("does not pull a displayed card back when its original neighbor is deleted", () => {
    const text = JSON.stringify(original, null, 2);
    const storage = memoryStorage({ [key]: text });
    const store = createCanvasStore(storage);
    const state = store.getState();
    state.hydrate();
    state.selectNode("b");
    expect(storage.getItem(key)).toBe(text);
    state.onEdgesChange(new EdgeChangeset([{ type: "remove", id: "e" }]));
    expect(savedProject(storage).nodes).toEqual(original.nodes);
    state.onConnect({ source: "a", target: "b", sourceHandle: null, targetHandle: null });
    expect(savedProject(storage).nodes).toEqual(original.nodes);
    state.onEdgesChange(new EdgeChangeset([{ type: "remove", id: store.getState().edges[0].id }]));
    state.onNodesChange(new NodeChangeset([{ type: "remove", id: "a" }]));
    expect(store.getState().nodes[0].position.x).toBe(350);
    expect(savedProject(storage).nodes).toEqual([original.nodes[1]]);
  });

  it("snaps the grabbed member even when it is last in the selection", () => {
    const store = createCanvasStore(null);
    const state = store.getState();
    for (let i = 0; i < 3; i++) state.addNode("database");
    const ids = store.getState().nodes.map(n => n.id);
    for (const dragging of [true, false]) {
      state.onNodesChange(new NodeChangeset(ids.slice(0, 2).map((id, i) => ({
        type: "position", id, position: { x: -300 + i * 350, y: 60 }, dragging,
      }))), ids[1]);
    }
    expect(store.getState().nodes.map(n => n.position.x)).toEqual([-310, 40, 40]);
  });
});

describe("drag saves", () => {
  function setup(project = saved) {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(project) });
    const store = createCanvasStore(storage);
    const state = store.getState();
    state.hydrate();
    const reads = vi.spyOn(storage, "getItem");
    const writes = vi.spyOn(storage, "setItem");
    function move(x: number, dragging = true, ids = ["a"]) {
      state.onNodesChange(new NodeChangeset(ids.map(id => ({
        type: "position", id, position: { x, y: id === "a" ? 0 : 100 }, dragging,
      }))));
    }
    return { storage, store, state, reads, writes, move };
  }

  it.each([1, 2])("reloads the snapped layout after adding while holding %i selected cards", count => {
    const { storage, store, state } = setup();
    const held = saved.nodes.slice(0, count);
    state.onNodesChange(new NodeChangeset(held.map(({ id }) => ({ type: "select", id, selected: true }))));
    function drag(dragging: boolean) {
      state.onNodesChange(new NodeChangeset(held.map(({ id }, i) => ({
        type: "position", id, position: { x: 80.4 + i * 350, y: 500 }, dragging,
      }))), "a");
    }
    drag(true);
    state.addNode("database");
    expect(savedProject(storage).nodes[0].x).toBe(80.4);
    drag(false);
    const visible = store.getState().nodes.map(n => n.position);
    expect(visible[0]).toEqual({ x: 40, y: 500 });
    if (count === 2) expect(visible[1]).toEqual({ x: 390, y: 500 });
    const reload = createCanvasStore(storage);
    reload.getState().hydrate();
    expect(reload.getState().nodes.map(n => n.position)).toEqual(visible);
  });

  it("keeps the original crowded positions on selection and a stationary release", () => {
    const { storage, state, writes, move } = setup(mapping.flowToProject(mapping.projectToFlow(saved)));
    state.selectNode("a");
    move(0);
    move(0, false);
    expect(savedProject(storage)).toEqual(saved);
    expect(writes).not.toHaveBeenCalled();
  });

  it.each(["update", "replace"] as const)("adopts visible positions when a node %s moves a card", type => {
    const { storage, store, state } = setup();
    const item = { ...store.getState().nodes[0], position: { x: -10, y: 0 } };
    state.onNodesChange(new NodeChangeset([{ type, id: item.id, item }]));
    expect(store.getState().nodes[0].position.x).toBe(-10);
    expect(savedProject(storage).nodes.map(n => n.x)).toEqual([-10, 350]);
  });

  it("defers only the drag, including multi-selection, until the final position", () => {
    const { storage, state, reads, writes, move } = setup();
    move(15, true, ["a", "b"]);
    state.selectNode("a");
    state.onEdgesChange(new EdgeChangeset([{ type: "select", id: "e", selected: true }]));
    state.onNodesChange(new NodeChangeset([{ type: "dimensions", id: "b", dimensions: { width: 188, height: 77 } }]));
    move(22, true, ["a", "b"]);
    expect(reads).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
    move(23, false, ["a", "b"]);
    expect(writes).toHaveBeenCalledTimes(1);
    expect(savedProject(storage).nodes.map(n => [n.x, n.y])).toEqual([[23, 0], [23, 100]]);
  });

  it("retries a failed service save on each selection, then skips unchanged inputs again", () => {
    const { storage, state, writes, store } = setup();
    storage.refuse.setItem = STORAGE_KEYS.project;
    state.setService("a", "vercel");
    expect(store.getState().notice).toBe("save-failed");
    expect(writes).toHaveBeenCalledTimes(1);
    state.selectNode("a");
    expect(writes).toHaveBeenCalledTimes(2);
    delete storage.refuse.setItem;
    state.selectNode("b");
    expect(writes).toHaveBeenCalledTimes(3);
    expect(savedProject(storage).nodes[0].service).toBe("vercel");
    using conversions = vi.spyOn(mapping, "flowToProject");
    state.selectNode("a");
    expect(conversions).not.toHaveBeenCalled();
    expect(writes).toHaveBeenCalledTimes(3);
  });

  it("retries a failed release on measurement even after the notice is dismissed", () => {
    const { storage, state, move, writes } = setup();
    move(21);
    storage.refuse.setItem = STORAGE_KEYS.project;
    move(21, false);
    expect(savedProject(storage).nodes[0].x).toBe(0);
    state.dismissNotice();
    expect(writes).toHaveBeenCalledTimes(2);
    delete storage.refuse.setItem;
    state.onNodesChange(new NodeChangeset([{ type: "dimensions", id: "b", dimensions: { width: 188, height: 77 } }]));
    expect(savedProject(storage).nodes[0].x).toBe(21);
    expect(writes).toHaveBeenCalledTimes(3);
  });

  it("waits for a flush during a new drag and rechecks the other tab on retry", () => {
    const { storage, store, state, move, writes } = setup();
    storage.refuse.setItem = STORAGE_KEYS.project;
    state.setPlan("a", "paid");
    delete storage.refuse.setItem;
    move(10);
    move(12);
    expect(writes).toHaveBeenCalledTimes(1);
    storage.data.set(STORAGE_KEYS.project, '{"version":4}');
    state.flushDrag();
    expect(store.getState().notice).toBe("newer");
    expect(writes).toHaveBeenCalledTimes(1);
    expect(storage.data.get(STORAGE_KEYS.project)).toBe('{"version":4}');
  });

  it("saves other edits immediately even between moves of the same drag", () => {
    const { storage, state, writes, move } = setup();
    const edits = [
      () => state.setService("a", "vercel"),
      () => state.setPlan("a", "paid"),
      () => state.setTargets({ maxCost: 45 }),
      () => state.setWorkload({ dau: 15 }),
      () => state.onEdgesChange(new EdgeChangeset([{ type: "remove", id: "e" }])),
      () => state.onConnect({ source: "a", target: "b", sourceHandle: null, targetHandle: null }),
      () => move(77, false, ["b"]),
      () => state.addNode("database"),
      () => state.onNodesChange(new NodeChangeset([{ type: "remove", id: "a" }])),
    ];
    edits.forEach((edit, i) => {
      move(i + 1);
      expect(writes).toHaveBeenCalledTimes(i);
      edit();
      expect(writes).toHaveBeenCalledTimes(i + 1);
      const project = savedProject(storage);
      if (i < edits.length - 1) expect(project.nodes[0].x).toBe(i + 1);
      if (i === 4) expect(project.edges).toHaveLength(0);
      if (i === 7) expect(project).toMatchObject({
        nodes: [{ service: "vercel", plan: "paid" }, { x: 77 }, { kind: "sql" }],
        edges: [{ source: "a", target: "b" }], targets: { maxCost: 45 }, workload: { dau: 15 },
      });
    });
    expect(savedProject(storage).nodes.map(n => n.kind)).toEqual(["server", "sql"]);
  });

  it.each([v2, "{broken", '{"version":4}'])("checks other tabs again at release (%#)", text => {
    const { storage, store, move } = setup();
    move(12);
    storage.data.set(STORAGE_KEYS.project, text);
    move(12, false);
    expect(storage.data.get(STORAGE_KEYS.project)).toBe(text);
    expect(store.getState().notice).toBe(text === '{"version":4}' ? "newer" : "save-failed");
  });

  it.each(["getItem", "setItem"] as const)("reports refused %s at release", method => {
    const { storage, store, move } = setup();
    const before = storage.data.get(STORAGE_KEYS.project);
    expect(savedProject(storage)).toEqual(saved);
    move(12);
    storage.refuse[method] = STORAGE_KEYS.project;
    move(12, false);
    expect(store.getState().notice).toBe("save-failed");
    expect(storage.data.get(STORAGE_KEYS.project)).toBe(before);
  });

  it("retries a refused release read on selection and keeps the move and service on reload", () => {
    const { storage, store, state, move, reads, writes } = setup();
    move(60, false);
    writes.mockClear();
    move(160);
    reads.mockImplementationOnce(() => { throw new Error("Read refused"); });
    move(160, false);
    expect(store.getState().notice).toBe("save-failed");
    expect(writes).not.toHaveBeenCalled();
    expect(savedProject(storage).nodes[0].x).toBe(60);
    state.selectNode("b");
    expect(writes).toHaveBeenCalledTimes(1);
    expect(savedProject(storage).nodes[0].x).toBe(160);
    state.selectNode("a");
    state.setService("a", "vercel");
    const reloaded = createCanvasStore(storage);
    reloaded.getState().hydrate();
    expect(reloaded.getState().nodes[0]).toMatchObject({ id: "a", position: { x: 160 }, data: { service: "vercel" } });
  });

  it("protects a newer canvas from another tab on retry after a refused release read", () => {
    const { storage, store, state, move, reads, writes } = setup();
    move(160);
    reads.mockImplementationOnce(() => { throw new Error("Read refused"); });
    move(160, false);
    expect(store.getState().notice).toBe("save-failed");
    expect(writes).not.toHaveBeenCalled();
    storage.data.set(STORAGE_KEYS.project, '{"version":4}');
    state.selectNode("b");
    expect(store.getState().notice).toBe("newer");
    state.setService("a", "vercel");
    expect(reads).toHaveBeenCalledTimes(2);
    expect(writes).not.toHaveBeenCalled();
    expect(storage.data.get(STORAGE_KEYS.project)).toBe('{"version":4}');
  });

  it("backs up the latest move before importing and never replays it", () => {
    const { storage, state, move } = setup();
    move(12);
    expect(queueImport(shared, storage)).toBe(true);
    state.hydrate();
    expect(JSON.parse(storage.data.get(STORAGE_KEYS.backup)!).nodes[0].x).toBe(12);
    move(12, false);
    expect(savedProject(storage)).toEqual(shared);
  });
});

it.each([v1, v2])("preserves fractional imports over old save %#", text => {
  const storage = memoryStorage({ [STORAGE_KEYS.project]: text });
  const imported = { ...shared, nodes: [{ ...shared.nodes[0], x: 30.25, y: -10.75 }] };
  expect(queueImport(imported, storage)).toBe(true);
  const store = createCanvasStore(storage);
  store.getState().hydrate();
  expect(store.getState().nodes[0].position).toEqual({ x: 30.25, y: -10.75 });
  expect(savedProject(storage)).toEqual(imported);
});

function checkReload(points: { x: number; y: number }[], drop?: { x: number; y: number }) {
  const nodes = points.map((p, i) => ({ ...saved.nodes[0], id: String(i), ...p }));
  const storage = memoryStorage({ [STORAGE_KEYS.project]: JSON.stringify({ ...defaults, nodes, edges: [] }) });
  const store = createCanvasStore(storage);
  store.getState().hydrate();
  store.getState().addNode("database", drop);
  const visible = store.getState().nodes;
  const added = visible.at(-1)!;
  expect(visible.slice(0, -1).some(n => placement.tooClose(n.position, added.position))).toBe(false);
  expect(savedProject(storage).nodes.slice(0, nodes.length)).toEqual(
    nodes.map((n, i) => ({ ...n, ...visible[i].position })));
  const reload = createCanvasStore(storage);
  reload.getState().hydrate();
  const after = reload.getState().nodes;
  expect(after).toHaveLength(nodes.length + 1);
  expect(after.map(n => n.position)).toEqual(visible.map(n => n.position));
}

it("reloads additions without any shift across 1 to 200 cards", () => {
  let seed = 12345;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let count = 1; count <= 200; count++) {
    const origin = count % 3 === 0 ? -1e10 : count % 3 === 1 ? 1e10 : 0;
    const point = () => ({ x: origin + random() * 3000 - 1500, y: random() * 2000 - 1000 });
    const points = Array.from({ length: count }, point);
    if (count % 2) points.forEach(p => { p.x = Math.round(p.x); p.y = Math.round(p.y); });
    checkReload(points, point());
  }
});

it.each([[210, 110], [200, 90]])("keeps a click-add in place on a %i by %i grid", (dx, dy) => {
  checkReload(Array.from({ length: 14 }, (_, i) => ({ x: 40 + i % 4 * dx, y: 60 + Math.floor(i / 4) * dy })));
});

it("keeps 1000 random clicks and drops stable through reload with duplicate pairs", () => {
  let seed = 12345;
  const random = (max: number) => (seed = seed * 16807 % 2147483647) % max;
  for (let i = 0; i < 1000; i++) {
    const dx = 100 + random(151), dy = 100 + random(151);
    const points = [0, 0, 1, 2, 3, 4, 4, 5].map(j => ({ x: 40 + j % 3 * dx, y: 60 + Math.floor(j / 3) * dy }));
    checkReload(points, i % 2 ? { x: random(1400) - 200, y: random(900) - 200 } : undefined);
  }
});

it("keeps drops clear of the visible layout even over hidden original positions", () => {
  let seed = 12345;
  const random = (max: number) => (seed = seed * 16807 % 2147483647) % max;
  for (let i = 0; i < 1000; i++) {
    const points = Array.from({ length: 8 }, () => ({ x: random(800) + i % 2 * 0.25, y: random(600) + i % 2 * 0.75 }));
    checkReload(points, { x: random(1200), y: random(900) });
  }
});

it("keeps fractional places on a clear canvas and accepts an old placed ID as ordinary text", () => {
  const node = { ...shared.nodes[0], id: "n_placed_example", x: 10.25, y: -50.75 };
  const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject({ ...shared, nodes: [node] }) });
  const store = createCanvasStore(storage);
  store.getState().hydrate();
  store.getState().addNode("database", { x: 10, y: 0 });
  expect(savedProject(storage).nodes).toEqual([node, expect.objectContaining({ x: 10.25, y: 115.25 })]);
});

it("saves two successive additions at the visible places with ordinary IDs", () => {
  const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(saved) });
  const store = createCanvasStore(storage);
  store.getState().hydrate();
  const drop = { x: 925, y: -70 };
  store.getState().addNode("database", drop);
  expect(store.getState().savedPositions).toEqual(new Map(store.getState().nodes.map(n => [n.id, n.position])));
  expect(store.getState().nodes[2].position).toEqual(drop);
  store.getState().addNode("llm");
  const state = store.getState();
  const project = savedProject(storage);
  expect(mapping.flowToProject(state)).toEqual(project);
  expect(validateProject(project).ok).toBe(true);
  for (const { id } of project.nodes.slice(2)) {
    expect(id.startsWith("n_") && isValidProjectId(id.slice(2))).toBe(true);
  }
  const reload = createCanvasStore(storage);
  reload.getState().hydrate();
  expect(reload.getState().nodes).toEqual(state.nodes);
});

it("keeps the saved coordinates of a free drop when another part is clicked", () => {
  const storage = memoryStorage({ [STORAGE_KEYS.project]: serializeProject(shared) });
  const store = createCanvasStore(storage);
  store.getState().hydrate();
  const drop = { x: 750.25, y: 60.75 };
  store.getState().addNode("database", drop);
  expect(store.getState().nodes[1].position).toEqual({ x: 750, y: 61 });
  const before = savedProject(storage).nodes;
  store.getState().addNode("llm");
  expect(savedProject(storage).nodes.slice(0, 2)).toEqual(before);
});

it.each([-1, 1])("bounds drop corrections near huge coordinates in direction %i", direction => {
  // At these magnitudes the nearest representable gap can be less than 166.
  const nodes = [2e16 + 4, 3e16 + 4, 1e17].map((y, i) => ({
    ...shared.nodes[0], id: String(i), x: i * 400, y,
  }));
  const original = serializeProject({ ...shared, nodes });
  const close = placement.tooClose;
  using collision = vi.spyOn(placement, "tooClose");
  for (const { x, y } of nodes) {
    const storage = memoryStorage({ [STORAGE_KEYS.project]: original });
    const store = createCanvasStore(storage);
    store.getState().hydrate();
    // Fail synchronously even if the correction loop never makes progress.
    let checks = 0;
    collision.mockImplementation((a, b) => {
      if (++checks > nodes.length ** 2) throw Error("Drop exceeded one scan per existing card");
      return close(a, b);
    });
    store.getState().addNode("database", { x, y: y + direction * 64 });
    const after = savedProject(storage).nodes;
    expect(after).toHaveLength(nodes.length + 1);
    expect(after.slice(0, -1)).toEqual(nodes);
    expect((after.at(-1)!.y - y) * direction).toBeGreaterThan(0);
  }
});
