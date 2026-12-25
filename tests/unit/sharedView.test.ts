import { ReactFlowProvider } from "@xyflow/react";
import { createElement, Fragment } from "react";
import { jsxDEV } from "react/jsx-dev-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { emptyProject } from "@/core/project";
import { STORAGE_KEYS } from "@/shared/constants";
import { Cost } from "@/ui/cost";
import { SharedView } from "@/ui/SharedView";
import { full, kinds, looks } from "../canvases";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@xyflow/react", async (importOriginal) => {
  const flow = await importOriginal<typeof import("@xyflow/react")>();
  return { ...flow, ReactFlowProvider: vi.fn(flow.ReactFlowProvider) };
});

// Capture the button handler during server rendering, without loading a shared row.
vi.mock("react/jsx-dev-runtime", { spy: true });

it("Duplicate & edit queues the shared name and targets", () => {
  const setItem = vi.fn();
  renderToStaticMarkup(createElement(SharedView, { project: full }));
  vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem } });
  try {
    const button = vi.mocked(jsxDEV).mock.calls.find(([type, props]) =>
      type === "button" && (props as { children: string }).children === "Duplicate & edit"
    );
    const { onClick } = button![1] as { onClick: () => void };
    onClick();
    expect(setItem).toHaveBeenCalledWith(STORAGE_KEYS.pendingImport, JSON.stringify(full));
  } finally {
    vi.unstubAllGlobals();
  }
});

it("renders all sixteen kinds as read-only cards with their own icons", () => {
  // Let React Flow initialize its own provider from the nodes without waiting for a browser mount.
  vi.mocked(ReactFlowProvider).mockImplementationOnce(({ children }) => createElement(Fragment, null, children));
  const html = renderToStaticMarkup(createElement(SharedView, { project: full }));
  expect(Array.from(html.matchAll(/data-kind="([^"]+)"/g), (m) => m[1])).toEqual(looks);
  expect(Array.from(html.matchAll(/data-icon="([^"]+)"/g), (m) => m[1])).toEqual(kinds);
});

// The shared page needs a database, so the browser tests can't open it. React Flow's "light" class is what
// keeps its zoom buttons light in dark mode; the builder's browser test checks the actual colours.
it("keeps the shared canvas in light mode", () => {
  const html = renderToStaticMarkup(createElement(SharedView, { project: emptyProject() }));
  const canvas = /class="(react-flow(?: [^"]*)?)"/.exec(html)?.[1] ?? "";
  expect(canvas.split(" ")).toContain("light");
});

// React Flow turns off pointer events on read-only cards, so the tooltip needs them switched back on.
it("lets people hover a shortened cost on a read-only card to see the exact amount", () => {
  expect(renderToStaticMarkup(createElement(Cost, { amount: 5_400_000_000_000 }))).toBe(
    '<span title="$5,400,000,000,000.00" class="pointer-events-auto">$5.4T</span>',
  );
  expect(renderToStaticMarkup(createElement(Cost, { amount: 310.5 }))).toBe("$310.50");
});
