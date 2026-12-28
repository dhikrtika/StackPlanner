import { expect, test, type Page } from "@playwright/test";
import { feed, source, defaults, v1, v2 } from "../canvases";

function layout(count: number, columns = 3, dx = 350, dy = 166) {
  const nodes = Array.from({ length: count }, (_, i) => ({
    id: String(i), x: 60 + i % columns * dx, y: 100 + Math.floor(i / columns) * dy,
    kind: "server", label: "Main backend", service: "render", plan: "free",
  }));
  return { ...defaults, nodes, edges: [] };
}

const cards = (page: Page) => page.getByTestId("canvas-card");
const saved = (page: Page) => page.evaluate(() => localStorage.getItem("stackplanner:project")!);
const scale = (page: Page) => page.locator(".react-flow__viewport").evaluate(el =>
  new DOMMatrix(getComputedStyle(el).transform).a);

async function open(page: Page, project: string) {
  await page.goto("/");
  await page.evaluate(text => localStorage.setItem("stackplanner:project", text), project);
  await page.goto("/app");
  await expect(cards(page)).toHaveCount(JSON.parse(project).nodes.length);
  await expect(cards(page).first()).toBeVisible();
}

async function zoom(page: Page, target: number) {
  const deltaY = -500 * Math.log2(target / await scale(page));
  await page.locator(".react-flow__pane").evaluate((el, deltaY) => {
    const { x, y } = el.getBoundingClientRect();
    el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY, clientX: x, clientY: y }));
  }, deltaY);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function checkLine(page: Page) {
  const errors = await page.locator(".react-flow__edge-path").first().evaluate((el: SVGPathElement) => {
    return ["right", "left"].map((side, i) => {
      const card = document.querySelectorAll('[data-testid="canvas-card"]')[i];
      const dot = card.querySelector(".react-flow__handle-" + side)!.getBoundingClientRect();
      const box = card.getBoundingClientRect();
      const end = el.getPointAtLength(i * el.getTotalLength()).matrixTransform(el.getScreenCTM()!);
      return Math.max(Math.abs(dot.width - 7), Math.abs(dot.height - 7),
        Math.abs(dot.x + 3.5 - box[side as "right" | "left"]), Math.abs(dot.y + 3.5 - box.y - box.height / 2),
        Math.abs(end.x - dot.x - 3.5), Math.abs(end.y - dot.y - 3.5));
    });
  });
  expect(Math.max(...errors)).toBeLessThan(0.1);
}

test("zoom keeps screen sizes, text, anchors and endpoints exact", async ({ page }) => {
  await open(page, JSON.stringify({ ...layout(2), edges: [{ id: "e", source: "0", target: "1" }] }));
  const opening = (await cards(page).first().boundingBox())!;
  for (const z of [1, 0.8, 0.65, 0.64, 0.56]) {
    await zoom(page, z);
    expect(await scale(page)).toBeCloseTo(z, 5);
    const card = cards(page).first();
    const box = (await card.boundingBox())!;
    const canvas = (await page.getByTestId("canvas").boundingBox())!;
    const small = z < 0.65;
    const icon = (await card.locator("[data-icon]").boundingBox())!;
    expect(icon.x - box.x).toBeCloseTo(small ? 8 : 11);
    expect(icon.width).toBeCloseTo(36);
    expect(icon.height).toBeCloseTo(28);
    expect(box.width).toBeCloseTo(small ? 156 : 188);
    expect(box.height).toBeCloseTo(small ? 64 : 77);
    expect(box.x - canvas.x).toBeCloseTo((opening.x - canvas.x) * z);
    expect(box.y - canvas.y).toBeCloseTo((opening.y - canvas.y) * z);
    const rows = await card.locator("[data-row]").evaluateAll(els => els.map(el => ({
      x: el.getBoundingClientRect().x, size: parseFloat(getComputedStyle(el).fontSize) * el.getBoundingClientRect().width / el.clientWidth,
    })));
    expect(rows).toHaveLength(small ? 2 : 3);
    if (small) {
      expect(rows[0].size).toBeCloseTo(13);
      expect(rows[1].size).toBeCloseTo(12);
      expect((await card.locator('[data-row="name"]').boundingBox())!.width).toBeCloseTo(91);
    }
    for (const row of rows) {
      expect(row.x - box.x).toBeCloseTo(small ? 51 : 56);
      expect(row.size).toBeGreaterThanOrEqual(11.9999);
    }
    await checkLine(page);
    if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/" + Math.round(z * 100) + ".png" });
  }
});

for (const usage of [69, 70, 100, 101]) {
  test(`small card at ${usage}%`, async ({ page }) => {
    await open(page, JSON.stringify({ ...layout(1), nodes: [...layout(1).nodes, source], edges: [feed("0")], workload: { ...defaults.workload, requestsPerUser: 1, dau: usage * 1728 } }));
    await zoom(page, 0.56);
    const card = cards(page).first();
    await expect(card).toHaveAttribute("data-status", usage < 70 ? "calm" : usage > 100 ? "over" : "warn");
    await expect(card.locator('[data-row="status"]')).toHaveText(usage + "% " + Math.round(usage / 10) + "/s");
    await expect(card.getByTestId("node-cost")).toHaveCount(0);
    const box = (await card.boundingBox())!;
    const line = (await card.getByTestId("limit").boundingBox())!;
    expect(line.width).toBeCloseTo(10);
    expect(line.y - box.y).toBeCloseTo(19);
    expect(Math.abs((await card.getByTestId("level").boundingBox())!.height - usage * 0.45)).toBeLessThan(0.02);
  });
}

for (const z of [0.56, 0.8, 1.5]) {
  test(`drag, connect and drop at ${z}`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1100 });
    await open(page, JSON.stringify(layout(2)));
    await zoom(page, z);
    expect(await scale(page)).toBeCloseTo(z);
    const card = cards(page).first();
    const before = (await card.boundingBox())!;
    await page.mouse.move(before.x + 20, before.y + 20);
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.mouse.down();
    await page.mouse.move(before.x + 41, before.y + 62, { steps: 8 });
    expect((await card.boundingBox())!.y - before.y).toBeCloseTo(42, 1);
    await page.mouse.up();
    const after = (await card.boundingBox())!;
    expect(after.x - before.x).toBeCloseTo(21, 1);
    expect(after.y - before.y).toBeCloseTo(166 * z, 1);
    expect(JSON.parse(await saved(page)).nodes[0]).toMatchObject({ x: Math.round(60 + 21 / z), y: 266 });
    await card.locator(".react-flow__handle-right").dragTo(cards(page).last().locator(".react-flow__handle-left"));
    await expect(page.locator(".react-flow__edge")).toHaveCount(1);
    await checkLine(page);
    const canvas = page.getByTestId("canvas");
    const bounds = (await canvas.boundingBox())!;
    const column = (await cards(page).last().boundingBox())!;
    const target = { x: column.x - bounds.x + 25, y: 20 };
    await page.getByRole("button", { name: "Add Database" }).dragTo(canvas, { targetPosition: target });
    await expect(cards(page)).toHaveCount(3);
    const dropped = (await cards(page).last().boundingBox())!;
    expect(dropped.x).toBeCloseTo(column.x, 1);
    const top = await page.locator(".react-flow__viewport").evaluate(el =>
      new DOMMatrix(getComputedStyle(el).transform).f);
    const y = Math.round((target.y - top) / z);
    expect(dropped.y - bounds.y).toBeCloseTo(top + y * z, 1);
    expect(JSON.parse(await saved(page)).nodes[2].y).toBe(y);
  });
}

for (const [i, text] of [v1, v2, JSON.stringify(layout(9, 3, 240, 300)), JSON.stringify(layout(4, 2, 200, 90))].entries()) {
  test(`existing layout ${i} keeps its saved text and clearance`, async ({ page }) => {
    await open(page, text);
    const before = await saved(page);
    await zoom(page, 0.1);
    expect(await scale(page)).toBeCloseTo(0.56, 5);
    const boxes = await cards(page).evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
    for (const [index, a] of boxes.entries()) for (const b of boxes.slice(index + 1)) {
      expect(Math.max(a.x - b.right, b.x - a.right, a.y - b.bottom, b.y - a.bottom)).toBeGreaterThan(7.999);
    }
    expect(await saved(page)).toBe(before);
  });
}

for (const [width, height] of [[1440, 928], [1100, 904]]) {
  test(`fit shows every card at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const count of [1, 9, 20]) {
      await open(page, JSON.stringify(layout(count)));
      await zoom(page, 1.5);
      await page.getByRole("button", { name: /fit view/i }).click();
      await expect.poll(() => scale(page)).toBeLessThanOrEqual(1);
      const z = await scale(page);
      expect(z).toBeGreaterThanOrEqual(0.56);
      expect(z).toBeLessThanOrEqual(1);
      const clipped = await cards(page).evaluateAll(els => {
        const canvas = document.querySelector('[data-testid="canvas"]')!.getBoundingClientRect();
        const controls = document.querySelector(".react-flow__controls")!.getBoundingClientRect();
        return els.filter(el => {
          const b = el.getBoundingClientRect();
          return b.left < canvas.left || b.right > canvas.right || b.top < canvas.top || b.bottom > canvas.bottom
            || (b.left < controls.right && b.right > controls.left && b.top < controls.bottom && b.bottom > controls.top);
        }).map(el => el.getBoundingClientRect().toJSON());
      });
      expect(clipped).toEqual([]);
      if (process.env.CARD_SHOTS && count === 20) await page.screenshot({ path: process.env.CARD_SHOTS + "/fit-" + width + ".png" });
    }
  });
}

test("zooming twenty cards has no task longer than 100ms", async ({ page }) => {
  const edges = Array.from({ length: 19 }, (_, i) => ({ id: "e" + i, source: String(i), target: String(i + 1) }));
  await open(page, JSON.stringify({ ...layout(20), edges }));
  await expect(page.locator(".react-flow__edge-path")).toHaveCount(19);
  await page.evaluate(() => document.fonts.ready);
  const durations = await page.locator(".react-flow__pane").evaluate(async el => {
    const tasks: number[] = [];
    const path = document.querySelector<SVGPathElement>(".react-flow__edge-path")!;
    const dot = document.querySelector(".react-flow__handle-right")!;
    let error = 0;
    const observer = new PerformanceObserver(list => tasks.push(...list.getEntries().map(e => e.duration)));
    observer.observe({ type: "longtask" });
    for (let i = 0; i < 24; i++) {
      el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -500 * Math.log2(0.56) / 24 }));
      await new Promise(requestAnimationFrame);
      const point = path.getPointAtLength(0).matrixTransform(path.getScreenCTM()!);
      const box = dot.getBoundingClientRect();
      error = Math.max(error, Math.abs(point.x - box.x - 3.5), Math.abs(point.y - box.y - 3.5));
    }
    await new Promise(requestAnimationFrame);
    tasks.push(...observer.takeRecords().map(e => e.duration));
    observer.disconnect();
    return { tasks, error };
  });
  expect(await scale(page)).toBeCloseTo(0.56, 5);
  console.log("Zoom long tasks (ms) and maximum endpoint error (px)", durations);
  expect(durations.error).toBeLessThan(0.1);
  expect(Math.max(0, ...durations.tasks)).toBeLessThanOrEqual(100);
});

test("fit keeps a single card and its dots inside a 184px canvas", async ({ page }) => {
  await page.setViewportSize({ width: 712, height: 884 });
  await open(page, JSON.stringify(layout(1)));
  await page.getByRole("button", { name: /fit view/i }).click();
  const canvas = (await page.getByTestId("canvas").boundingBox())!;
  expect(canvas.width).toBe(184);
  await expect(cards(page)).toHaveCSS("width", "156px");
  await expect(cards(page)).toHaveCSS("height", "64px");
  await cards(page).hover();
  for (const dot of await page.locator(".react-flow__handle").all()) {
    await expect(dot).toHaveCSS("opacity", "1");
    const box = (await dot.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(canvas.x);
    expect(box.x + box.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  }
});

test("arrow keys defer the zoom correction until the card loses focus", async ({ page }) => {
  await open(page, JSON.stringify(layout(2, 2, 305)));
  await zoom(page, 0.56);
  const node = page.locator(".react-flow__node").last();
  await node.focus();
  await page.keyboard.press("Enter");
  await expect(node).toHaveClass(/selected/);
  const before = (await node.boundingBox())!;
  await page.keyboard.press("ArrowLeft");
  await expect(node).toBeFocused();
  expect(await scale(page)).toBeCloseTo(0.56);
  expect((await node.boundingBox())!.x - before.x).toBeCloseTo(-5 * 0.56, 1);
  await page.keyboard.press("ArrowLeft");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Escape");
  await expect(node).toBeFocused();
  expect(await scale(page)).toBeCloseTo(0.56);
  await page.keyboard.press("Tab");
  await expect(node).not.toBeFocused();
  await expect.poll(() => scale(page)).toBeCloseTo(196 / 280, 4);
  const first = (await cards(page).first().boundingBox())!;
  const last = (await cards(page).last().boundingBox())!;
  expect(last.x - first.x - first.width).toBeCloseTo(8, 1);
});

test("builder dots follow hover, keyboard focus, selection and drawing a line", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, JSON.stringify(layout(2)));
  const first = page.locator(".react-flow__node").first();
  const dots = page.locator(".react-flow__handle");
  const opacity = () => dots.evaluateAll(els => els.map(el => Number(getComputedStyle(el).opacity)));
  await expect.poll(opacity).toEqual([0, 0, 0, 0]);
  if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/rest.png" });
  await first.hover();
  await expect.poll(opacity).toEqual([1, 1, 0, 0]);
  if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/hover.png" });
  await page.mouse.move(0, 0);
  await page.keyboard.press("Tab");
  await first.focus();
  await expect.poll(opacity).toEqual([1, 1, 0, 0]);
  await page.keyboard.press("Enter");
  await first.blur();
  await expect.poll(opacity).toEqual([1, 1, 0, 0]);
  if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/selected.png" });
  await page.locator(".react-flow__pane").click({ position: { x: 10, y: 10 } });
  await expect.poll(opacity).toEqual([0, 0, 0, 0]);
  const from = (await dots.nth(1).boundingBox())!;
  const to = (await dots.nth(2).boundingBox())!;
  await page.mouse.move(from.x + 3, from.y + 3);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, from.y + 3, { steps: 4 });
  await expect(page.locator(".react-flow__connection-path")).toBeVisible();
  await expect.poll(opacity).toEqual([1, 1, 1, 1]);
  await page.mouse.move(to.x + 3, to.y + 3, { steps: 4 });
  await page.mouse.up();
  await page.mouse.move(0, 0);
  await expect.poll(opacity).toEqual([0, 0, 0, 0]);
  await checkLine(page);
});

test.describe("builder touch", () => {
  test.use({ hasTouch: true });
  test("a tap selects a card and reveals its dots", async ({ page }) => {
    await open(page, JSON.stringify(layout(1)));
    const node = page.locator(".react-flow__node");
    const dots = node.locator(".react-flow__handle");
    await expect(dots.first()).toHaveCSS("opacity", "0");
    await node.tap();
    await expect(node).toHaveClass(/selected/);
    await expect(dots.first()).toHaveCSS("opacity", "1");
    await expect(dots.last()).toHaveCSS("opacity", "1");
  });
});

test("release clears its neighbor and keyboard correction keeps the center fixed until deletion", async ({ page }) => {
  const project = layout(2);
  for (const node of project.nodes) node.y = 300;
  await open(page, JSON.stringify(project));
  await zoom(page, 0.56);
  const canvas = (await page.getByTestId("canvas").boundingBox())!;
  const first = (await cards(page).first().boundingBox())!;
  const last = (await cards(page).last().boundingBox())!;
  await page.mouse.move(last.x + 20, last.y + 20);
  await page.mouse.down();
  await page.mouse.move(last.x - 36, last.y + 20, { steps: 8 });
  expect(await scale(page)).toBeCloseTo(0.56);
  await page.mouse.up();
  expect(await scale(page)).toBeCloseTo(0.56);
  const moved = (await cards(page).first().boundingBox())!;
  const center = canvas.x + canvas.width / 2;
  expect(moved.x - center).toBeCloseTo(first.x - center, 1);
  expect((await cards(page).last().boundingBox())!.y - first.y).toBeCloseTo(166 * 0.56, 1);
  const node = page.locator(".react-flow__node").last();
  await node.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowUp");
  await node.blur();
  await expect.poll(() => scale(page)).toBeCloseTo(196 / 250, 4);
  const corrected = (await cards(page).first().boundingBox())!;
  expect(corrected.x - center).toBeCloseTo((first.x - center) * (196 / 250) / 0.56, 1);
  await cards(page).last().click();
  await page.keyboard.press("Delete");
  await expect(cards(page)).toHaveCount(1);
  await zoom(page, 0.1);
  expect(await scale(page)).toBeCloseTo(0.56);
});

for (const z of [0.56, 1, 2]) {
  test(`keyboard ring stays two pixels wide with four pixels of space at ${z}`, async ({ page }) => {
    await open(page, JSON.stringify(layout(1)));
    await zoom(page, z);
    expect(await scale(page)).toBeCloseTo(z);
    const node = page.locator(".react-flow__node");
    await node.focus();
    const ring = await node.evaluate(el => {
      const card = el.querySelector('[data-testid="canvas-card"]')!;
      const target = getComputedStyle(el).outlineStyle === "none" ? card : el;
      const style = getComputedStyle(target);
      const scale = target.getBoundingClientRect().width / parseFloat(style.width);
      return [parseFloat(style.outlineWidth) * scale, parseFloat(style.outlineOffset) * scale];
    });
    expect(ring[0]).toBeCloseTo(2);
    expect(ring[1]).toBeCloseTo(4);
  });
}

test("fast drag follows the first 40 pixels before release", async ({ page }) => {
  await open(page, JSON.stringify(layout(1)));
  const before = (await cards(page).boundingBox())!;
  await page.mouse.move(before.x + 20, before.y + 20);
  await page.mouse.down();
  await page.mouse.move(before.x + 60, before.y + 20);
  await expect.poll(async () => (await cards(page).boundingBox())!.x - before.x).toBeCloseTo(40, 1);
  await page.mouse.up();
});

test("fit uses the full canvas above the controls", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 904 });
  const project = layout(8, 2, 240, 200);
  await open(page, JSON.stringify({
    ...project, workload: { ...defaults.workload, dau: 5000 },
    nodes: project.nodes.map(n => ({ ...n, kind: "sql", service: "supabase" })),
  }));
  const banner = page.getByTestId("bottleneck-banner");
  await expect(banner).toHaveCount(0);
  await page.getByRole("button", { name: /fit view/i }).click();
  await expect.poll(() => scale(page)).toBeLessThan(1);
  const canvas = (await page.getByTestId("canvas").boundingBox())!;
  expect((await cards(page).first().boundingBox())!.y).toBeGreaterThanOrEqual(canvas.y);
  const last = (await cards(page).last().boundingBox())!;
  expect(last.y + last.height).toBeCloseTo(canvas.y + canvas.height - 48);
});

for (const [width, height, count] of [[1100, 876, 9], [1440, 900, 10]]) {
  test(`palette click pans only as far as needed at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/app");
    const add = page.getByRole("button", { name: "Add Database" });
    const canvas = page.getByTestId("canvas");
    const bounds = (await canvas.boundingBox())!;
    const transform = () => page.locator(".react-flow__viewport").evaluate(el => getComputedStyle(el).transform);
    const initial = await transform();
    for (let i = 1; i <= count; i++) {
      await add.click();
      await expect(cards(page)).toHaveCount(i);
      if (i === 1) {
        expect(await transform()).toBe(initial);
        expect((await cards(page).first().boundingBox())!.y).toBeCloseTo(bounds.y + 60);
      }
      if (i === 8 && width === 1100) {
        const eighth = (await cards(page).last().boundingBox())!;
        expect(eighth.y + eighth.height).toBeCloseTo(bounds.y + bounds.height - 48);
      }
    }
    const box = (await cards(page).last().boundingBox())!;
    const dot = (await cards(page).last().locator(".react-flow__handle-right").boundingBox())!;
    expect(dot.x + dot.width).toBeCloseTo(bounds.x + bounds.width);
    // At 1100 × 876 the fourth row moves up 39px to clear the zoom buttons.
    expect(box.y).toBeCloseTo(bounds.y + (width === 1100 ? 21 : 60));
    expect(await scale(page)).toBe(1);
    const beforeDrop = await transform();
    await add.dragTo(canvas, { targetPosition: { x: bounds.width - 30, y: 300 } });
    await expect(cards(page)).toHaveCount(count + 1);
    expect(await transform()).toBe(beforeDrop);
  });
}

function supabase(points: number[][], label = "DB") {
  return JSON.stringify({
    ...defaults, workload: { ...defaults.workload, dau: 5000 }, edges: [],
    nodes: points.map(([x, y], i) => ({
      id: String(i), x, y, kind: "sql", service: "supabase", plan: "free", label,
    })),
  });
}

async function checkVisible(page: Page, fitHeight?: number) {
  const bounds = (await page.getByTestId("canvas").boundingBox())!;
  const controls = (await page.locator(".react-flow__controls").boundingBox())!;
  const bottom = bounds.y + bounds.height - 48;
  const available = bottom - bounds.y;
  const overflow = Math.max(0, (fitHeight ?? 0) - available);
  const boxes = await (fitHeight ? cards(page) : cards(page).last()).evaluateAll(els =>
    els.flatMap(el => [el, ...el.querySelectorAll(".react-flow__handle")].map(part =>
      part.getBoundingClientRect().toJSON())));
  expect(boxes).toHaveLength(3 * (fitHeight ? await cards(page).count() : 1));
  if (fitHeight) {
    expect(boxes[0].top).toBeCloseTo(bounds.y + Math.max(0, available - fitHeight) / 2);
  }
  for (const box of boxes) {
    expect(box.left).toBeGreaterThanOrEqual(bounds.x - 0.01);
    expect(box.right).toBeLessThanOrEqual(bounds.x + bounds.width + 0.01);
    expect(box.top).toBeGreaterThanOrEqual(bounds.y - 0.01);
    expect(box.bottom).toBeLessThanOrEqual(Math.min(controls.y, bottom + overflow) + 0.01);
  }
  expect(controls.width).toBeGreaterThan(controls.height);
  expect(controls.y).toBeGreaterThanOrEqual(bottom);
}

for (const [y, label] of [[490, "DB"], [506, "DB"], [487, "W".repeat(30)]] as const) {
  test(`fit reserves the bottom row with the last card at ${y}`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 904 });
    await open(page, supabase([[0, 0], [196, 0], [340, 200], [0, y]], label));
    await expect(page.getByTestId("bottleneck-banner")).toHaveCount(0);
    const before = await saved(page);
    await page.getByRole("button", { name: /fit view/i }).click();
    await checkVisible(page, y + 77);
    expect(await saved(page)).toBe(before);
    if (process.env.CARD_SHOTS) await page.screenshot({ path: `${process.env.CARD_SHOTS}/strip-${y}.png` });
  });
}

test("zoom protects a two pixel gap", async ({ page }) => {
  const project = layout(2, 2, 190);
  project.nodes.forEach(n => n.x -= 20);
  await open(page, JSON.stringify(project));
  // Only a keyboard nudge can now put cards this close together.
  const node = page.locator(".react-flow__node").last();
  await node.focus();
  await page.keyboard.press("Enter");
  for (let i = 0; i < 8; i++) await page.keyboard.press("Shift+ArrowLeft");
  await node.blur();
  await zoom(page, 0.56);
  const first = (await cards(page).first().boundingBox())!;
  const last = (await cards(page).last().boundingBox())!;
  expect(last.x - first.x - first.width).toBeCloseTo(2);
  expect(await scale(page)).toBe(1);
  if (process.env.CARD_SHOTS) await page.screenshot({ path: `${process.env.CARD_SHOTS}/gap.png` });
});

for (const drop of [false, true]) {
  test(`a new ${drop ? "drop" : "click"} keeps the zoom floor and clears its neighbor`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    const project = layout(1);
    const position = drop ? { x: 100, y: 300 } : { x: 260, y: 60 };
    Object.assign(project.nodes[0], position);
    await open(page, JSON.stringify(project));
    await zoom(page, 0.56);
    const canvas = page.getByTestId("canvas");
    const bounds = (await canvas.boundingBox())!;
    const add = page.getByRole("button", { name: "Add Database" });
    const first = (await cards(page).first().boundingBox())!;
    const target = { x: Math.round(first.x - bounds.x + 140), y: Math.round(first.y - bounds.y + 10) };
    if (drop) await add.dragTo(canvas, { targetPosition: target });
    else await add.click();
    await expect(cards(page)).toHaveCount(2);
    expect(await scale(page)).toBeCloseTo(0.56);
    const box = (await cards(page).last().boundingBox())!;
    const dx = Math.round((bounds.x + target.x - first.x) / 0.56);
    if (drop) expect(box.x - first.x).toBeCloseTo(dx * 0.56, 1);
    else expect(box.x - bounds.x).toBeCloseTo(3.5, 1);
    expect(box.y - first.y).toBeCloseTo(166 * 0.56, 1);
    const nodes = JSON.parse(await saved(page)).nodes;
    expect(nodes[0]).toMatchObject(position);
    expect(nodes[1].x).toBe(drop ? Math.round(position.x + (bounds.x + target.x - first.x) / 0.56) : 40);
    expect(nodes[1].y).toBe(position.y + 166);
    if (process.env.CARD_SHOTS) await page.screenshot({ path: `${process.env.CARD_SHOTS}/${drop ? "drop" : "click"}.png` });
  });
}

test("twenty clicks from a distant view keep each new card and both dots clear", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await open(page, supabase([[4000, 4000]]));
  await expect(page.getByTestId("bottleneck-banner")).toHaveCount(0);
  await zoom(page, 0.56);
  const bounds = (await page.getByTestId("canvas").boundingBox())!;
  const add = page.getByRole("button", { name: "Add Database" });
  for (let i = 1; i <= 20; i++) {
    if (i === 1 || i === 8) {
      await page.mouse.move(bounds.x + bounds.width - 20, bounds.y + 320);
      await page.mouse.down();
      await page.mouse.move(i === 1 ? -500 : 1500, i === 1 ? -500 : 1100, { steps: 5 });
      await page.mouse.up();
    }
    await add.click();
    await expect(cards(page)).toHaveCount(i + 1);
    expect(await scale(page)).toBeCloseTo(0.56);
    await checkVisible(page);
    if (process.env.CARD_SHOTS && [1, 8, 20].includes(i)) {
      await page.screenshot({ path: `${process.env.CARD_SHOTS}/part-${i}.png` });
    }
  }
});

test("Fit anchors an oversized design at the top and panning clears the fixed controls", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 768 });
  await open(page, supabase([[0, 0], [196, 0], [340, 200], [0, 620]]));
  const controls = page.locator(".react-flow__controls");
  const before = (await controls.boundingBox())!;
  const canvas = (await page.getByTestId("canvas").boundingBox())!;
  await page.getByRole("button", { name: /fit view/i }).click();
  await expect.poll(async () => (await cards(page).first().boundingBox())!.y).toBeCloseTo(canvas.y);
  expect(await controls.boundingBox()).toEqual(before);
  expect(before.x - canvas.x).toBeLessThan(24);
  await page.mouse.move(canvas.x + 280, canvas.y + 370);
  await page.mouse.down();
  await page.mouse.move(canvas.x + 280, canvas.y + 70, { steps: 8 });
  await page.mouse.up();
  await checkVisible(page);
  expect(await controls.boundingBox()).toEqual(before);
});

test("every arrow key moves a card after deleting a held card", async ({ page }) => {
  await open(page, JSON.stringify(layout(4, 2, 400, 200)));
  await zoom(page, 0.56);
  expect(await scale(page)).toBeCloseTo(0.56);
  await cards(page).first().hover();
  await page.mouse.down();
  await page.keyboard.press("Delete");
  await expect(cards(page)).toHaveCount(3);
  await page.mouse.up();

  const nodes = page.locator(".react-flow__node");
  await nodes.first().focus();
  await page.keyboard.press("Tab");
  const node = nodes.nth(1);
  await expect(node).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(node).toHaveClass(/selected/);
  const before = (await node.boundingBox())!;
  for (const dx of [5, 10, 15]) {
    await page.keyboard.press("ArrowRight");
    expect((await node.boundingBox())!.x - before.x).toBeCloseTo(dx * 0.56, 1);
  }
});
