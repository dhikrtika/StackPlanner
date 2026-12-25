import type { Node } from "@xyflow/react";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { emptyProject } from "@/core/project";
import { Cost } from "@/ui/cost";
import { SharedView } from "@/ui/SharedView";
import { full, looks } from "../canvases";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// Server rendering has no mount effect to populate the outer provider from ReactFlow's props.
vi.mock("@xyflow/react", async (importOriginal) => {
  const flow = await importOriginal<typeof import("@xyflow/react")>();
  return {
    ...flow,
    ReactFlowProvider: ({ children }: { children: ReactElement<{ nodes: Node[] }> }) =>
      createElement(flow.ReactFlowProvider, { initialNodes: children.props.nodes, children }),
  };
});

it("renders all sixteen kinds as read-only cards with their familiar shapes", () => {
  const html = renderToStaticMarkup(createElement(SharedView, { project: full }));
  expect(Array.from(html.matchAll(/data-kind="([^"]+)"/g), (m) => m[1])).toEqual(looks);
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
