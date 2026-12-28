import { expect, test, type Page } from "@playwright/test";
import { busy, defaults, nineParts, source, twentyParts } from "../canvases";

const twenty = { ...defaults, ...twentyParts,
  nodes: twentyParts.nodes.map(n => ({ ...source, ...n, label: n.id })) };
const paths = ".react-flow__edge-path";

async function open(page: Page, data: unknown) {
  await page.goto("/");
  await page.evaluate(text => localStorage.setItem("stackplanner:project", text), JSON.stringify(data));
  await page.goto("/app");
}

for (const project of [nineParts, twenty, busy]) {
  for (const shared of [false, true]) {
    test(`${project === busy ? "busy " : ""}${project.nodes.length} parts in ${shared ? "shared view" : "builder"} avoid every card`, async ({ page, request }, info) => {
      await page.setViewportSize({ width: project === busy ? 2400 : project === twenty ? 2200 : 1640, height: 940 });
      if (shared) {
        const id = (project === busy ? "BusyXX" : "Routes") + String(project.nodes.length).padStart(2, "0");
        expect((await request.put(info.config.metadata.fakeURL + "/fixture",
          { data: { id, data: project, failures: 0 } })).ok()).toBe(true);
        await page.goto("/p/" + id);
      } else await open(page, project);
      await expect(page.locator(paths)).toHaveCount(project.edges.length);
      if (process.env.LINE_SHOTS) {
        await page.getByRole("button", { name: /fit view/i }).click();
        await page.mouse.move(1, 1);
        await page.screenshot({ path: process.env.LINE_SHOTS + "/" + (project === busy ? "busy" : project.nodes.length) + (shared ? "-shared" : "") + ".png" });
      }
      for (const target of [0.56, 0.64, 0.65, 1, 1.5]) {
        const errors = await page.locator(".react-flow__pane").evaluate(async (pane, { target, edges }) => {
          const scale = () => new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport")!).transform).a;
          const bounds = pane.getBoundingClientRect();
          pane.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true,
            clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2,
            deltaY: -500 * Math.log2(target / scale()) }));
          await new Promise(requestAnimationFrame);
          const errors: string[] = [];
          if (Math.abs(scale() - target) > 0.00001) errors.push("zoom " + scale());
          const cards = new Map(Array.from(document.querySelectorAll<HTMLElement>(".react-flow__node"),
            el => [el.dataset.id, el.querySelector('[data-testid="canvas-card"]')!.getBoundingClientRect()]));
          const expected: Record<string, number[]> = {
            "frontend-gateway": [6], "gateway-balancer": [6],
            "balancer-server1": [6, 4.5], "balancer-server2": [6, 4.5],
            "server1-cache": [4.5, 6], "server2-cache": [4.5, 6], "cache-sql": [3],
            "server1-queue": [4.5, 1.5], "server2-queue": [1.5], "queue-worker": [1.5],
          };
          if (edges.length === 10) {
            const cuts = Array.from(document.querySelectorAll(".traffic-line"))
              .filter(el => el.getAttribute("d")!.includes(" M"));
            if (cuts.length !== 1 || cuts[0].closest(".react-flow__edge")?.getAttribute("data-id") !== "server1-queue")
              errors.push("wrong opening");
          }
          const arrivals = new Map<string, number>();
          for (const { id, source, target } of edges) {
            const edge = document.querySelector(`.react-flow__edge[data-id="${id}"]`)!;
            const path = edge.querySelector<SVGPathElement>(".react-flow__edge-path")!;
            const matrix = path.getScreenCTM()!;
            const widths = Array.from(edge.querySelectorAll(".traffic-line"),
              el => Math.round(parseFloat(getComputedStyle(el).strokeWidth) * matrix.a * 100) / 100);
            if (!widths.length || (edges.length === 10 && String(widths) !== String(expected[id])))
              errors.push(id + " widths " + widths);
            if (edge.querySelector("polygon")) arrivals.set(target, widths[widths.length - 1]);
            const at = (d: number) => path.getPointAtLength(d).matrixTransform(matrix);
            const length = path.getTotalLength(), start = at(0), end = at(length);
            const a = cards.get(source)!, b = cards.get(target)!;
            if (Math.abs(start.x - a.right) > 0.1 || start.y < a.top || start.y > a.bottom ||
              Math.hypot(end.x - b.left, end.y - b.top - b.height / 2) > 0.1) errors.push(id + " detached");
            for (let d = 0; d < length; d++) {
              const p = at(d);
              if ([...cards.values()].some(c => p.x > c.left + 0.1 && p.x < c.right - 0.1 &&
                p.y > c.top + 0.1 && p.y < c.bottom - 0.1)) {
                errors.push(id + " crosses a card");
                break;
              }
            }
          }
          for (const id of new Set(edges.map(e => e.target))) {
            const box = cards.get(id)!;
            const arrows = Array.from(document.querySelectorAll(".react-flow__edge polygon"),
              el => el.getBoundingClientRect()).filter(r => Math.hypot(r.right - box.left,
                r.top + r.height / 2 - box.top - box.height / 2) < 0.1);
            if (arrows.length !== 1 || Math.abs(arrows[0].width - (7 + 0.7 * arrivals.get(id)!)) > 0.1 ||
              Math.abs(arrows[0].height - 1.44 * arrows[0].width) > 0.1) errors.push(id + " arrow");
          }
          return errors;
        }, { target, edges: project.edges });
        if (process.env.LINE_SHOTS && target !== 0.64) {
          await page.screenshot({ path: process.env.LINE_SHOTS + "/" + (project === busy ? "busy" : project.nodes.length) +
            (shared ? "-shared" : "") + "-" + Math.round(target * 100) + ".png" });
        }
        expect(errors, String(target)).toEqual([]);
      }
    });
  }
}

const layout = {
  ...defaults,
  nodes: [[30, 240], [620, 240], [320, 50], [30, 530], [620, 530]]
    .map(([x, y], i) => ({ ...source, x, y, id: String(i) })),
  edges: [{ id: "one", source: "0", target: "1" }, { id: "two", source: "3", target: "4" }],
};

test("a temporary obstacle detours only the blocked path until it clears mid-drag", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await open(page, layout);
  await expect(page.locator(paths)).toHaveCount(2);
  const read = () => page.locator(paths).evaluateAll(els => els.map(el => el.getAttribute("d")));
  const before = await read();
  const box = (await page.locator('.react-flow__node[data-id="2"]').boundingBox())!;
  const x = box.x + 40, y = box.y + 30;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 190, { steps: 4 });
  const blocked = await read();
  expect(blocked[0]).not.toEqual(before[0]);
  expect(blocked[1]).toEqual(before[1]);
  if (process.env.LINE_SHOTS) await page.screenshot({ path: process.env.LINE_SHOTS + "/blocked.png" });
  await page.mouse.move(x, y + 350, { steps: 4 });
  expect(await read()).toEqual(before);
  if (process.env.LINE_SHOTS) await page.screenshot({ path: process.env.LINE_SHOTS + "/clear.png" });
  await page.mouse.up();
});

test("overlapping parts retain a selectable fallback", async ({ page }) => {
  await open(page, { ...layout, nodes: [layout.nodes[0], { ...layout.nodes[0], id: "1" }], edges: layout.edges.slice(0, 1) });
  const path = page.locator(paths);
  await expect(path).toHaveCount(1);
  const p = await path.evaluate((el: SVGPathElement) => {
    const p = el.getPointAtLength(el.getTotalLength() / 2).matrixTransform(el.getScreenCTM()!);
    return [p.x, p.y];
  });
  await page.mouse.click(p[0], p[1]);
  await expect(page.locator(".react-flow__edge.selected")).toHaveCount(1);
  const selected = page.locator(".react-flow__edge.selected");
  await expect(selected.locator(".traffic-line")).toHaveCSS("stroke", "rgb(22, 32, 28)");
  const stroke = await selected.locator(paths).evaluate(el => getComputedStyle(el).stroke);
  await expect(selected.locator("polygon")).toHaveCSS("fill", stroke);
  await page.keyboard.press("Delete");
  await expect(path).toHaveCount(0);
});

test("keyboard movement restores the path and group dragging redraws only affected lines", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await open(page, layout);
  await expect(page.locator(paths)).toHaveCount(2);
  const card = (id: number) => page.locator(`.react-flow__node[data-id="${id}"]`);
  const first = page.locator(paths).first();
  const before = await first.getAttribute("d");
  await card(2).focus();
  await page.keyboard.press("Enter");
  for (let i = 0; i < 10; i++) await page.keyboard.press("Shift+ArrowDown");
  expect(await first.getAttribute("d")).not.toBe(before);
  for (let i = 0; i < 8; i++) await page.keyboard.press("Shift+ArrowDown");
  expect(await first.getAttribute("d")).toBe(before);
  const start = (await card(0).boundingBox())!;
  const end = (await card(1).boundingBox())!;
  await page.keyboard.down("Shift");
  await page.mouse.move(start.x - 15, start.y - 15);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width + 15, end.y + end.height + 15, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(2);
  const changes = await page.evaluateHandle(() => {
    const counts = [0, 0];
    document.querySelectorAll(".react-flow__edge-path").forEach((el, i) =>
      new MutationObserver(records => counts[i] += records.length).observe(el, { attributeFilter: ["d"] }));
    return counts;
  });
  const box = (await card(0).boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 60, { steps: 3 });
  await page.mouse.up();
  expect((await card(1).boundingBox())!.y).toBeCloseTo(box.y + 4);
  expect((await card(0).boundingBox())!.y).toBeCloseTo(box.y + 4);
  expect(await changes.jsonValue()).toEqual([4, 0]);
});

test("keyboard moves and release close to a neighbor leave distant lanes alone", async ({ page }) => {
  await page.setViewportSize({ width: 1640, height: 940 });
  await open(page, nineParts);
  const line = page.locator('.react-flow__edge[data-id="server2-cache"] .react-flow__edge-path');
  const before = await line.getAttribute("d");
  const moved = page.locator('.react-flow__node[data-id="frontend"]');
  await moved.focus();
  await page.keyboard.press("Enter");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowRight");
  expect(await line.getAttribute("d")).toBe(before);
  await moved.blur();
  expect(await line.getAttribute("d")).toBe(before);
});

test("traffic edits redraw the builder without persisting widths", async ({ page }) => {
  await open(page, nineParts);
  const width = (id: string) => page.locator(`.react-flow__edge[data-id="${id}"] .traffic-line`).last()
    .evaluate(el => Math.round(parseFloat(getComputedStyle(el).strokeWidth) * (el as SVGPathElement).getScreenCTM()!.a * 10) / 10);
  await expect(page.locator(paths)).toHaveCount(10);
  await page.getByLabel("Reads", { exact: true }).fill("0");
  await page.getByLabel("Reads", { exact: true }).press("Enter");
  await expect.poll(() => width("cache-sql")).toBe(6);
  await page.getByLabel("Daily users", { exact: true }).fill("1000");
  await page.getByLabel("Daily users", { exact: true }).press("Enter");
  await expect.poll(() => width("server1-cache")).toBe(1.5);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("stackplanner:project")!).workload.dau)).toBe(1000);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("stackplanner:project")!).edges)).toEqual(nineParts.edges);
});

test("the sample opening has flat ends and remains selectable", async ({ page }) => {
  await page.setViewportSize({ width: 1640, height: 940 });
  await open(page, nineParts);
  const edge = page.locator('.react-flow__edge[data-id="server1-queue"]');
  const cut = edge.locator(".traffic-line").last();
  await expect(cut).toHaveCSS("stroke-linecap", "butt");
  const [x, y, size] = await cut.evaluate((el: SVGPathElement) => {
    const [, a, b, c, d] = el.getAttribute("d")!.match(/L([\d.-]+) ([\d.-]+) M([\d.-]+) ([\d.-]+)/)!.map(Number);
    const matrix = el.getScreenCTM()!;
    const p = new DOMPoint((a + c) / 2, (b + d) / 2).matrixTransform(matrix);
    return [p.x, p.y, Math.hypot(a - c, b - d) * matrix.a];
  });
  expect(size).toBeCloseTo(10);
  await page.mouse.click(x, y);
  await expect(edge).toHaveClass(/selected/);
});

test("a drag moves the opening on a stationary route and deleting the crossing closes it", async ({ page }) => {
  await page.setViewportSize({ width: 1640, height: 940 });
  await open(page, nineParts);
  const owner = page.locator('.react-flow__edge[data-id="server1-queue"]');
  const stroke = owner.locator(".traffic-line").last();
  const path = owner.locator(paths);
  const original = await path.getAttribute("d");
  const before = await stroke.getAttribute("d");
  const card = (await page.locator('.react-flow__node[data-id="server2"]').boundingBox())!;
  await page.mouse.move(card.x + 40, card.y + 30);
  await page.mouse.down();
  await page.mouse.move(card.x + 40, card.y + 6, { steps: 4 });
  await expect(stroke).not.toHaveAttribute("d", before!);
  await expect(stroke).toHaveAttribute("d", / M/);
  expect(await path.getAttribute("d")).toBe(original);
  await page.mouse.up();
  const crossing = page.locator('.react-flow__edge[data-id="server2-cache"]');
  await crossing.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect(crossing).toHaveCount(0);
  await expect(stroke).not.toHaveAttribute("d", / M/);
});

test("shared and editable views draw identical busy strokes at 100%", async ({ page, request }, info) => {
  await page.setViewportSize({ width: 2600, height: 1120 });
  const drawing = async () => {
    await expect(page.locator(paths)).toHaveCount(30);
    await page.getByRole("button", { name: /fit view/i }).click();
    await expect(page.locator(".react-flow__viewport")).toHaveCSS("transform", /^matrix\(1, 0, 0, 1,/);
    return page.locator(".traffic-line").evaluateAll(els => els.map(el =>
      [el.getAttribute("d"), el.getAttribute("stroke-width"), el.getAttribute("stroke-linecap")]));
  };
  await open(page, busy);
  const builder = await drawing();
  expect((await request.put(info.config.metadata.fakeURL + "/fixture",
    { data: { id: "BusyPair", data: busy, failures: 0 } })).ok()).toBe(true);
  await page.goto("/p/BusyPair");
  expect(await drawing()).toEqual(builder);
});
