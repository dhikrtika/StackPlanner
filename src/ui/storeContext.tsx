"use client";

import { createContext, useContext } from "react";
import { useStore } from "zustand";
import type { CanvasState, CanvasStore } from "./store";

export const CanvasStoreContext = createContext<CanvasStore | null>(null);

export function useCanvas<T>(selector: (state: CanvasState) => T): T {
  const store = useContext(CanvasStoreContext);
  if (!store) throw new Error("useCanvas must be used inside <CanvasStoreContext.Provider>");
  return useStore(store, selector);
}

/** The store itself, for reading the latest state inside event handlers. */
export function useCanvasStore(): CanvasStore {
  const store = useContext(CanvasStoreContext);
  if (!store) throw new Error("useCanvasStore must be used inside <CanvasStoreContext.Provider>");
  return store;
}
