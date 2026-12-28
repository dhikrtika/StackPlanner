import { NodeChangeset } from "@xyflow/react";
import { expect, test, vi } from "vitest";
import * as engine from "@/core/trafficProject";
import { serializeProject } from "@/core/project";
import { createDisplayEdges, createDisplayNodes } from "@/ui/CardFlow";
import * as mapping from "@/ui/flowMapping";
import * as shape from "@/ui/nodes/ShapeNode";
import { Inspector } from "@/ui/panels/Inspector";
import { createCanvasStore } from "@/ui/store";
import * as context from "@/ui/storeContext";
import { createTrafficSelector } from "@/ui/traffic";
import { nineParts } from "../canvases";

test("the inspector memo skips movement but redraws for selected data alone", () => {
  const { nodes } = mapping.projectToFlow(nineParts);
  const selected = { ...nodes[0], selected: true };
  using canvas = vi.spyOn(context, "useCanvas");
  canvas.mockReturnValue([selected]);
  const panel = Inspector();
  const compare = panel.type.compare;
  const moved = { ...selected, position: { x: 250, y: 40 }, dragging: true };
  expect(compare(panel.props, { nodes: [moved] })).toBe(true);
  const renamed = { ...selected, data: { ...selected.data, label: "Home" } };
  expect(compare(panel.props, { nodes: [renamed] })).toBe(false);
});

test("60 moves reuse labels and traffic, edits invalidate them, and only committed moves write", () => {
  const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
  storage.getItem.mockReturnValueOnce(serializeProject(nineParts)).mockReturnValue(null);
  const store = createCanvasStore(storage);
  const state = store.getState();
  state.hydrate();
  storage.setItem.mockClear();
  using labels = vi.spyOn(shape, "cardDescription");
  using runs = vi.spyOn(engine, "computeTrafficProject");
  using conversions = vi.spyOn(mapping, "flowToProject");
  const traffic = createTrafficSelector();
  const initial = traffic(store.getState());
  const display = createDisplayNodes(initial.cards);
  const first = display(store.getState().nodes, 1);
  expect(labels).toHaveBeenCalledTimes(9);
  expect(runs).toHaveBeenCalledTimes(1);
  conversions.mockClear();
  for (let x = 1; x <= 60; x++) {
    state.onNodesChange(new NodeChangeset([{ type: "position", id: "frontend", position: { x, y: 100 }, dragging: true }]));
    const current = store.getState();
    expect(traffic(current)).toBe(initial);
    const nodes = display(current.nodes, 1);
    expect(nodes[1]).toBe(first[1]);
    expect(nodes[0].position.x).toBe(x);
  }
  expect(storage.setItem).not.toHaveBeenCalled();
  expect(conversions).not.toHaveBeenCalled();
  for (const x of [60, 65, 70]) {
    state.onNodesChange(new NodeChangeset([{ type: "position", id: "frontend", position: { x, y: 100 }, dragging: false }]));
    expect(traffic(store.getState())).toBe(initial);
    display(store.getState().nodes, 1);
  }
  expect(storage.setItem).toHaveBeenCalledTimes(3);
  expect(display(store.getState().nodes, 0.6)[0].width).not.toBe(first[0].width);
  expect(labels).toHaveBeenCalledTimes(9);
  expect(runs).toHaveBeenCalledTimes(1);
  store.setState(({ nodes }) => ({ nodes: nodes.map((n, i) => i ? n : { ...n, data: { ...n.data, label: "Home" } }) }));
  expect(traffic(store.getState())).toBe(initial);
  expect(display(store.getState().nodes, 1)[0].ariaLabel).toContain("Home");
  expect(labels).toHaveBeenCalledTimes(10);
  const edits = [
    () => state.setService("server1", "render"),
    () => state.setPlan("server1", "paid"),
    () => store.setState(({ edges }) => ({ edges: edges.slice(1) })),
    () => state.setWorkload({ dau: 2000 }),
  ];
  edits.forEach((edit, i) => {
    edit();
    traffic(store.getState());
    expect(runs).toHaveBeenCalledTimes(i + 2);
  });
});

test("deleting the line with the shared arrow gives it to the unchanged line", () => {
  const display = createDisplayEdges();
  const first = { id: "a>c", source: "a", target: "c" };
  const other = { id: "b>c", source: "b", target: "c" };
  const points = [{ x: 0, y: 20 }, { x: 350, y: 20 }];
  const line = { points, pieces: [{ points, width: 1.5 }], zoom: 1, arrow: true };
  const lines = new Map([
    [first.id, { ...line, points: [{ x: 0, y: 0 }, ...line.points] }],
    [other.id, { ...line, arrow: false }],
  ]);
  expect(display([first, other], lines).map(e => e.data.line?.arrow)).toEqual([true, false]);
  expect(display([other], new Map([[other.id, line]]))[0].data.line?.arrow).toBe(true);
});
