import { addEdge, type Connection, type EdgeChangeset, type NodeChangeset, type XYPosition } from "@xyflow/react";
import { createStore, type StoreApi } from "zustand/vanilla";
import { emptyProject, generateProjectId, parseProject, serializeProject } from "@/core/project";
import { DEFAULT_WORKLOAD, NODE_KIND_META, STORAGE_KEYS } from "@/shared/constants";
import type { NodeKind, PlanChoice, Project, Workload } from "@/shared/types";
import { flowToProject, projectToFlow, type FlowEdge, type FlowNode } from "./flowMapping";

/** The part of the Web Storage API we use; injectable so tests run without a browser. */
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type Notice = "reset-corrupt" | "imported" | "save-failed";

export interface CanvasState {
  nodes: FlowNode[];
  edges: FlowEdge[];
  workload: Workload;
  /** False until the saved canvas has been read; auto-save stays off until then. */
  isHydrated: boolean;
  notice: Notice | null;
  hydrate: () => void;
  onNodesChange: (changes: NodeChangeset<FlowNode>) => void;
  onEdgesChange: (changes: EdgeChangeset<FlowEdge>) => void;
  onConnect: (connection: Connection) => void;
  addNode: (kind: NodeKind, position?: XYPosition) => void;
  /** Picks a catalog service for a node (null clears it). The plan resets to free. */
  setService: (nodeId: string, service: string | null) => void;
  setPlan: (nodeId: string, plan: PlanChoice) => void;
  setWorkload: (patch: Partial<Workload>) => void;
  /** Selects one node (or none), like clicking it on the canvas. */
  selectNode: (nodeId: string | null) => void;
  dismissNotice: () => void;
}

export type CanvasStore = StoreApi<CanvasState>;

function browserStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function newElementId(prefix: string): string {
  return `${prefix}_${generateProjectId()}`;
}

/** Where a node added by clicking the palette goes: a loose diagonal so cards don't stack. */
const GRID_COLUMNS = 3;
const GRID_ROWS = 3;
const GRID_STEP = { x: 240, y: 300 };

function nextClickPosition(count: number): XYPosition {
  const slot = count % (GRID_COLUMNS * GRID_ROWS);
  const layer = Math.floor(count / (GRID_COLUMNS * GRID_ROWS));
  return {
    x: 40 + (slot % GRID_COLUMNS) * GRID_STEP.x + layer * 30,
    y: 60 + Math.floor(slot / GRID_COLUMNS) * GRID_STEP.y + layer * 30,
  };
}

export function createCanvasStore(storage: StorageLike | null = browserStorage()): CanvasStore {
  let lastSaved: string | null = null;

  const store = createStore<CanvasState>()((set, get) => {
    const load = (project: Project) => set(projectToFlow(project));

    return {
      nodes: [],
      edges: [],
      workload: { ...DEFAULT_WORKLOAD },
      isHydrated: false,
      notice: null,

      hydrate: () => {
        if (!storage) {
          set({ isHydrated: true });
          return;
        }
        // A "Duplicate & edit" from a shared link always wins, even if we hydrated before.
        const pending = storage.getItem(STORAGE_KEYS.pendingImport);
        if (pending !== null) {
          storage.removeItem(STORAGE_KEYS.pendingImport);
          const imported = parseProject(pending);
          if (imported.ok) {
            storage.removeItem(STORAGE_KEYS.corruptRecovery);
            load(imported.project);
            set({ isHydrated: true, notice: "imported" });
            return;
          }
        }
        if (get().isHydrated) return;

        const recovered = storage.getItem(STORAGE_KEYS.corruptRecovery) !== null;
        const saved = storage.getItem(STORAGE_KEYS.project);
        if (saved === null) {
          set({ isHydrated: true, notice: recovered ? "reset-corrupt" : null });
          return;
        }
        const result = parseProject(saved);
        if (result.ok) {
          lastSaved = saved;
          load(result.project);
          set({ isHydrated: true, notice: recovered ? "reset-corrupt" : null });
          return;
        }
        storage.setItem(STORAGE_KEYS.backup, saved);
        storage.setItem(STORAGE_KEYS.corruptRecovery, "1");
        storage.removeItem(STORAGE_KEYS.project);
        load(emptyProject());
        set({ isHydrated: true, notice: "reset-corrupt" });
      },

      onNodesChange: (changes) => set({ nodes: changes.applyTo(get().nodes) }),
      onEdgesChange: (changes) => set({ edges: changes.applyTo(get().edges) }),

      onConnect: (connection) => {
        if (connection.source === connection.target) return;
        set({ edges: addEdge({ ...connection, id: newElementId("e") }, get().edges) });
      },

      addNode: (kind, position) => {
        const { nodes } = get();
        const node: FlowNode = {
          id: newElementId("n"),
          type: "card",
          position: position ?? nextClickPosition(nodes.length),
          data: { kind, label: NODE_KIND_META[kind].label, service: null, plan: "free" },
        };
        set({ nodes: [...nodes, node] });
      },

      setService: (nodeId, service) =>
        set({
          nodes: get().nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, service, plan: "free" } } : n)),
        }),

      setPlan: (nodeId, plan) =>
        set({ nodes: get().nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, plan } } : n)) }),

      setWorkload: (patch) => set({ workload: { ...get().workload, ...patch } }),

      selectNode: (nodeId) =>
        set({
          nodes: get().nodes.map((n) => {
            const selected = n.id === nodeId;
            return n.selected === selected ? n : { ...n, selected };
          }),
          edges: get().edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
        }),

      dismissNotice: () => {
        if (storage) storage.removeItem(STORAGE_KEYS.corruptRecovery);
        set({ notice: null });
      },
    };
  });

  store.subscribe((state, prev) => {
    if (!storage || !state.isHydrated) return;
    const unchanged = state.nodes === prev.nodes && state.edges === prev.edges && state.workload === prev.workload;
    if (unchanged && prev.isHydrated) return;
    const text = serializeProject(flowToProject(state.nodes, state.edges, state.workload));
    if (text === lastSaved) return;
    try {
      storage.setItem(STORAGE_KEYS.project, text);
      lastSaved = text;
    } catch {
      store.setState({ notice: "save-failed" });
    }
  });

  return store;
}

/**
 * Hands a shared project to the builder: backs up the current local canvas, then
 * leaves the project where the builder's next hydrate() will pick it up.
 */
export function queueImport(project: Project, storage: StorageLike | null = browserStorage()): boolean {
  if (!storage) return false;
  try {
    const current = storage.getItem(STORAGE_KEYS.project);
    if (current !== null) storage.setItem(STORAGE_KEYS.backup, current);
    storage.setItem(STORAGE_KEYS.pendingImport, serializeProject(project));
    return true;
  } catch {
    return false;
  }
}
