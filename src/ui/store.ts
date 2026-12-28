import { addEdge, type Connection, type EdgeChangeset, type NodeChangeset, type XYPosition } from "@xyflow/react";
import { createStore, type StoreApi } from "zustand/vanilla";
import { CARD_STEP, snapOffset, tooClose } from "@/core/cardPositions";
import { emptyProject, generateProjectId, kindForService, parseProject, serializeProject } from "@/core/project";
import { NODE_KIND_META, STORAGE_KEYS } from "@/shared/constants";
import type { NodeKind, PlanChoice, Project, Workload } from "@/shared/types";
import { flowToProject, projectToFlow, sameInputs, type FlowEdge, type FlowNode, type FlowProject } from "./flowMapping";

/** The part of the Web Storage API we use; injectable so tests run without a browser. */
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type Notice = "reset-corrupt" | "imported" | "save-failed" | "newer";

export interface CanvasState extends FlowProject {
  /** False until the saved canvas has been read; auto-save stays off until then. */
  isHydrated: boolean;
  notice: Notice | null;
  hydrate: () => void;
  flushDrag: () => void;
  onNodesChange: (changes: NodeChangeset<FlowNode>, grabbed?: string) => void;
  onEdgesChange: (changes: EdgeChangeset<FlowEdge>) => void;
  onConnect: (connection: Connection) => void;
  addNode: (kind: NodeKind, position?: XYPosition) => void;
  /** Picks a catalog service for a node (null clears it). The plan resets to free. */
  setService: (nodeId: string, service: string | null) => void;
  setPlan: (nodeId: string, plan: PlanChoice) => void;
  setTargets: (patch: Partial<Project["targets"]>) => void;
  setWorkload: (patch: Partial<Workload>) => void;
  /** Selects one node (or none), like clicking it on the canvas. */
  selectNode: (nodeId: string | null) => void;
  dismissNotice: () => void;
}

export type CanvasStore = StoreApi<CanvasState>;

// Keep a refused read distinct from a missing key, and a successful write from a failure.
function tryStorage<T>(operation: () => T): { value: T } | null {
  try {
    return { value: operation() };
  } catch {
    return null;
  }
}

function browserStorage(): StorageLike | null {
  return typeof window === "undefined" ? null : tryStorage(() => window.localStorage)?.value ?? null;
}

function isBroken(text: string): boolean {
  const result = parseProject(text);
  return !result.ok && result.reason === "invalid";
}

// Recovery keys are append-only. A matching copy needs no further storage.
function recoverySlot(storage: StorageLike, text: string): string | null {
  const base = STORAGE_KEYS.brokenProject;
  for (let i = 1; ; i++) {
    const key = i === 1 ? base : `${base}:${i}`;
    const value = storage.getItem(key);
    if (value === text) return null;
    if (value === null) return key;
  }
}

function backUp(storage: StorageLike, saved: string) {
  const previous = storage.getItem(STORAGE_KEYS.backup);
  if (previous === saved || (isBroken(saved) && recoverySlot(storage, saved) === null)) return;
  // Preserve any damaged canvas before replacing the ordinary backup.
  if (previous !== null && isBroken(previous)) {
    const key = recoverySlot(storage, previous);
    if (key !== null) storage.setItem(key, previous);
  }
  storage.setItem(STORAGE_KEYS.backup, saved);
}

// If storage refuses both ways to clear an import, remember it across stores on this page.
const consumedImports = new WeakMap<StorageLike, string>();

function takeImport(storage: StorageLike, saved: string | null): Project | { blocked: Project } | null {
  const key = STORAGE_KEYS.pendingImport;
  const pending = tryStorage(() => storage.getItem(key))?.value;
  if (!pending || pending === consumedImports.get(storage)) return null;
  const imported = parseProject(pending);
  if (imported.ok && saved !== null) {
    if (!tryStorage(() => backUp(storage, saved))) return { blocked: imported.project };
  }
  // A blank value survives refresh without replaying the import over saved edits.
  const cleared = tryStorage(() => storage.removeItem(key)) || tryStorage(() => storage.setItem(key, ""));
  if (cleared) consumedImports.delete(storage);
  else consumedImports.set(storage, pending);
  return imported.ok ? imported.project : null;
}

function newElementId(prefix: string): string {
  return `${prefix}_${generateProjectId()}`;
}

/** Where a node added by clicking the palette goes: two columns per group. */
const GRID_COLUMNS = 2;
const GRID_ROWS = 4;

function gridPosition(count: number): XYPosition {
  const slot = count % (GRID_COLUMNS * GRID_ROWS);
  const layer = Math.floor(count / (GRID_COLUMNS * GRID_ROWS));
  return {
    x: 40 + (slot % GRID_COLUMNS) * CARD_STEP.x + layer * GRID_COLUMNS * CARD_STEP.x,
    y: 60 + Math.floor(slot / GRID_COLUMNS) * CARD_STEP.y,
  };
}

function nextClickPosition(nodes: FlowNode[]): XYPosition {
  for (let index = 0; ; index++) {
    const point = gridPosition(index);
    if (!nodes.some(n => tooClose(n.position, point))) return point;
  }
}

function snapReleased(nodes: FlowNode[], released: Set<string>, grabbed?: string) {
  const moving = nodes.filter(n => released.has(n.id));
  if (!moving.length) return nodes;
  const fixed = nodes.filter(n => !released.has(n.id));
  const offset = snapOffset(moving.map(n => n.position), fixed.map(n => n.position),
    moving.find(n => n.id === grabbed)?.position);
  return nodes.map(n => released.has(n.id) ? {
    ...n, position: { x: n.position.x + offset.x, y: n.position.y + offset.y },
  } : n);
}

export function createCanvasStore(storage: StorageLike | null = browserStorage()): CanvasStore {
  let lastSaved: string | null = null;
  let saveBlocked = false;
  let retrySave = false;
  let loadingSaved = false;

  const store = createStore<CanvasState>()((set, get) => {
    return {
      ...projectToFlow(emptyProject()),
      isHydrated: false,
      notice: null,

      flushDrag: () => { if (get().nodes.some(n => n.dragging)) save(get()); },
      hydrate: () => {
        get().flushDrag();
        if (!storage) {
          set({ isHydrated: true, notice: "save-failed" });
          return;
        }
        // Hydration triggers auto-save. Protect the original before consuming a queued import.
        const saved = tryStorage(() => storage.getItem(STORAGE_KEYS.project))?.value;
        if (saved === undefined) {
          saveBlocked = true;
          set({ isHydrated: true, notice: "save-failed" });
          return;
        }
        const result = saved === null ? null : parseProject(saved);
        if (result && !result.ok && result.reason === "newer") {
          saveBlocked = true;
          set({ isHydrated: true, notice: "newer" });
          return;
        }
        if (saveBlocked) {
          set({ notice: "save-failed" });
          return;
        }
        if (saved !== null && result?.ok && result.converted) {
          const backedUp = tryStorage(() => {
            if (storage.getItem(STORAGE_KEYS.beforeV3) === null) storage.setItem(STORAGE_KEYS.beforeV3, saved);
          });
          if (!backedUp) {
            saveBlocked = true;
            set({ ...(!get().isHydrated && projectToFlow(result.project)), isHydrated: true, notice: "save-failed" });
            return;
          }
        }

        // Duplicate & edit can arrive even if we hydrated before.
        const imported = takeImport(storage, saved);
        if (imported && "blocked" in imported) {
          const canvas = result?.ok ? result.project : imported.blocked;
          saveBlocked = true;
          set({ ...(!get().isHydrated && projectToFlow(canvas)), isHydrated: true, notice: "save-failed" });
          return;
        }
        if (!imported && get().isHydrated) return;

        let project = imported;
        let notice: Notice | null = null;
        if (imported) {
          tryStorage(() => storage.removeItem(STORAGE_KEYS.corruptRecovery));
          notice = "imported";
        } else if (tryStorage(() => storage.getItem(STORAGE_KEYS.corruptRecovery))?.value != null) {
          notice = "reset-corrupt";
        }

        lastSaved = saved;
        if (result?.ok) {
          project ??= result.project;
        } else if (saved !== null && !imported) {
          if (!tryStorage(() => backUp(storage, saved))) {
            saveBlocked = true;
          } else {
            tryStorage(() => storage.setItem(STORAGE_KEYS.corruptRecovery, "1"));
            if (tryStorage(() => storage.removeItem(STORAGE_KEYS.project))) lastSaved = null;
            project = emptyProject();
            notice = "reset-corrupt";
          }
        }
        loadingSaved = !!result?.ok && !result.converted && !imported;
        const flow = project && projectToFlow(project, !imported && result?.ok && result.converted);
        set({ ...flow, isHydrated: true, notice: saveBlocked ? "save-failed" : notice });
        loadingSaved = false;
      },

      onNodesChange: (changes, grabbed) => {
        const previous = get().nodes;
        let nodes = changes.applyTo(previous);
        if (!changes.getByType("position").length && !changes.getByType("update").length &&
          !changes.getByType("replace").length) return set({ nodes });
        // Only a transition out of dragging is a release. Arrow keys send
        // dragging=false too, and must commit without snapping.
        const released = new Set(previous.filter(n => n.dragging && changes.getForNode(n.id)
          .some(m => m.type === "position" && m.dragging === false)).map(n => n.id));
        nodes = snapReleased(nodes, released, grabbed);
        // The first actual move adopts the whole visible layout, including
        // when the page closes before a pointer release.
        const moved = get().savedPositions && nodes.some(({ id, position }, i) => {
          const before = previous[i]?.id === id ? previous[i].position : previous.find(n => n.id === id)?.position;
          return before && (position.x !== before.x || position.y !== before.y);
        });
        set({ nodes, ...(moved && { savedPositions: undefined }) });
      },
      onEdgesChange: (changes) => set({ edges: changes.applyTo(get().edges) }),

      onConnect: (connection) => {
        if (connection.source === connection.target) return;
        set({ edges: addEdge({ ...connection, id: newElementId("e") }, get().edges) });
      },

      addNode: (kind, position) => {
        const { nodes } = get();
        position = position && { x: Math.round(position.x), y: Math.round(position.y) };
        const offset = position && snapOffset([position], nodes.map(n => n.position));
        const node: FlowNode = {
          id: newElementId("n"),
          type: "card",
          position: position && offset
            ? { x: position.x + offset.x, y: position.y + offset.y } : nextClickPosition(nodes),
          data: { kind, componentKind: kindForService(kind, null), label: NODE_KIND_META[kind].label, service: null, plan: "free" },
        };
        // A fractional gap of 166 can subtract back to slightly less than 166.
        // Continue in the snap direction to the next clear whole pixel.
        if (offset) {
          const up = offset.y < 0;
          // At huge coordinates even a whole-pixel correction can round back to the same point.
          for (let i = 0; i < nodes.length; i++) {
            const obstacle = nodes.find(n => tooClose(n.position, node.position));
            if (!obstacle) break;
            const y = obstacle.position.y;
            node.position.y = up ? Math.floor(y - CARD_STEP.y) : Math.ceil(y + CARD_STEP.y);
          }
        }
        const all = [...nodes, node];
        set({ nodes: all, savedPositions: new Map(all.map(n => [n.id, n.position])) });
      },

      setService: (nodeId, service) =>
        set({
          nodes: get().nodes.map((n) => {
            if (n.id !== nodeId) return n;
            const componentKind = kindForService(n.data.componentKind, service);
            return { ...n, data: { ...n.data, componentKind, service, plan: "free" } };
          }),
        }),

      setPlan: (nodeId, plan) =>
        set({ nodes: get().nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, plan } } : n)) }),

      setTargets: (patch) => set({ targets: { ...get().targets, ...patch } }),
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
        if (storage) tryStorage(() => storage.removeItem(STORAGE_KEYS.corruptRecovery));
        set({ notice: null });
      },
    };
  });

  store.subscribe((state, prev) => {
    if (loadingSaved) return;
    const retryNow = retrySave && !state.nodes.some(n => n.dragging);
    // A release can change only the dragging flag. Keyboard moves also arrive with dragging false.
    if (!retryNow && prev.isHydrated && sameInputs(state, prev) && state.nodes.every((n, i) =>
      n.dragging || (!prev.nodes[i].dragging && n.position === prev.nodes[i].position))) return;
    save(state);
  });
  function save(state: CanvasState) {
    if (!storage || saveBlocked || !state.isHydrated) return;
    // Publishing a failure notice also notifies this subscriber. Retry on the next change after it.
    retrySave = false;
    const text = serializeProject(flowToProject(state));
    if (text === lastSaved) return;
    // Another tab may have written a newer or unbacked canvas since hydration.
    const current = tryStorage(() => storage.getItem(STORAGE_KEYS.project))?.value;
    if (current != null && current !== lastSaved) {
      const other = parseProject(current);
      if (!other.ok || other.converted) {
        saveBlocked = true;
        store.setState({ notice: !other.ok && other.reason === "newer" ? "newer" : "save-failed" });
        return;
      }
    }
    if (current !== undefined && tryStorage(() => storage.setItem(STORAGE_KEYS.project, text))) {
      lastSaved = text;
    } else {
      store.setState({ notice: "save-failed" });
      retrySave = true;
    }
  }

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
    if (current !== null) backUp(storage, current);
    storage.setItem(STORAGE_KEYS.pendingImport, serializeProject(project));
    consumedImports.delete(storage);
    return true;
  } catch {
    return false;
  }
}
