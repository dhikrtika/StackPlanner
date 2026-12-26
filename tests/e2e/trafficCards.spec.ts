import { expect, test, type Page } from "@playwright/test";
import { nineParts as example } from "../canvases";
import { projectV3 } from "../../src/core/project";
import { flowToProject, projectToFlow } from "../../src/ui/flowMapping";

const nineParts = flowToProject(projectToFlow(projectV3.parse(example)));

test.use({ viewport: { width: 1440, height: 900 } });
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
const status = (page: Page, id: string) => node(page, id).locator('[data-row="status"]');

async function open(page: Page, project: unknown) {
  await page.goto("/");
  await page.evaluate(text => localStorage.setItem("stackplanner:project", text), JSON.stringify(project));
  await page.goto("/app");
  await expect(node(page, "frontend")).toBeVisible();
}

test("routed peak, speed and all units appear on the saved cards", async ({ page }) => {
  await open(page, nineParts);
  const sql = node(page, "sql");
  await expect(sql).toHaveAccessibleName("SQL database, SQL, near limit, 83 percent full, 417 requests per second at peak, 120 dollars a month");
  await expect(page.locator('[data-row="status"]')).toHaveText([
    "1,157/s", "29% 1,157/s", "12% 1,157/s", "72% 579/s", "72% 579/s",
    "12% 1,157/s", "83% 417/s", "6% 58/s", "58% 58/s",
  ]);
  await expect(node(page, "frontend").getByTestId("gauge")).toHaveCount(0);
  await expect(page.getByTestId("node-cost")).toHaveText([
    "$20", "$70 · 2 units", "$36 · 2 units", "$70", "$70", "$50", "$120", "$10", "$50 · 2 units",
  ]);
  await sql.hover();
  await expect(page.getByRole("tooltip").locator("div")).toHaveText([
    "SQL · Custom", "Near limit: 83% of 500 requests per second",
    "Receives 417 requests per second at peak.", "Runs out first, at about 1,200,000 daily users",
  ]);
  expect(await page.evaluate(() => localStorage.getItem("stackplanner:project"))).toBe(JSON.stringify(nineParts));
  await page.locator('.react-flow__edge[data-id="cache-sql"]').focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect(status(page, "sql")).toHaveText("No traffic");
  await expect(status(page, "sql").locator("svg")).toHaveCount(1);
  await expect(sql.getByTestId("level")).toHaveCount(0);
  await expect(sql.getByTestId("node-cost")).toHaveText("$120");
  await sql.hover();
  await expect(page.getByRole("tooltip")).toContainText("No traffic. Draw a line to it.");
  await expect(page.getByTestId("inspector")).toContainText("No traffic");
  await sql.click();
  await expect(page.getByTestId("inspector")).toContainText("No traffic. Draw a line to it.");
  await expect(page.getByLabel("Service", { exact: true })).toBeVisible();
});

test("a cycle leaves the downstream gauge empty", async ({ page }) => {
  await open(page, { ...nineParts, edges: [...nineParts.edges, { id: "loop", source: "cache", target: "server1" }] });
  for (const id of ["server1", "sql"]) {
    await expect(status(page, id)).toHaveText("No result");
    await expect(status(page, id).locator("svg")).toHaveCount(1);
    await expect(node(page, id).getByTestId("gauge")).toBeVisible();
    await expect(node(page, id).getByTestId("level")).toHaveCount(0);
  }
  await node(page, "sql").hover();
  await expect(page.getByRole("tooltip")).toContainText("No result. It is in or behind a circle of lines.");
  await expect(page.getByTestId("inspector")).toContainText("No result");
  await node(page, "sql").click();
  await expect(page.getByTestId("inspector")).toContainText("No result. It is in or behind a circle of lines.");
});

test("a queued worker shows peak fill with the average color", async ({ page }) => {
  await open(page, { ...nineParts, nodes: nineParts.nodes.map(n => n.id === "worker" ? { ...n, capacity: 20 } : n) });
  await expect(status(page, "worker")).toHaveText("145% 58/s");
  const worker = node(page, "worker");
  await expect(worker.getByTestId("level")).toHaveCSS("background-color", "rgb(110, 123, 116)");
  await worker.hover();
  await expect(page.getByRole("tooltip")).toContainText("Falls behind at peak, the queue holds the rest.");
});

test("zero requests and zero users leave only the zero rate", async ({ page }) => {
  for (const field of ["dau", "requestsPerUser"]) {
    await open(page, { ...nineParts, workload: { ...nineParts.workload, [field]: 0 } });
    await expect(status(page, "sql")).toHaveText("0/s");
    await expect(status(page, "sql").locator("svg")).toHaveCount(0);
  }
});

test("dragging among twenty connected parts has no task above 50 ms", async ({ page }) => {
  const nodes = Array.from({ length: 20 }, (_, i) => ({
    ...nineParts.nodes[i ? 3 : 0], id: i ? String(i) : "frontend", x: 30 + i % 4 * 215, y: 65 + Math.floor(i / 4) * 108,
  }));
  const edges = nodes.slice(1).map((n, i) => ({ id: "e" + i, source: nodes[i].id, target: n.id }));
  await open(page, { ...nineParts, nodes, edges });
  await expect(page.locator(".react-flow__edge-path")).toHaveCount(19);
  await page.evaluate(() => document.fonts.ready);
  const card = node(page, "frontend");
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 30);
  const monitor = await page.evaluateHandle(() => {
    const times: number[] = [];
    const observer = new PerformanceObserver(list => times.push(...list.getEntries().map(e => e.duration)));
    observer.observe({ type: "longtask" });
    return () => {
      times.push(...observer.takeRecords().map(e => e.duration));
      observer.disconnect();
      return times;
    };
  });
  await page.mouse.down();
  await page.mouse.move(box.x + 110, box.y + 100, { steps: 40 });
  await page.mouse.up();
  expect((await card.boundingBox())!.x).toBeGreaterThan(box.x);
  expect(await monitor.evaluate(stop => stop().filter(t => t > 50))).toEqual([]);
});

test("a five-digit percentage keeps priority over a million-scale rate at both sizes", async ({ page }) => {
  await open(page, {
    ...nineParts, nodes: [{ ...nineParts.nodes[0], capacity: 10000 }], edges: [],
    workload: { ...nineParts.workload, requestsPerUser: 20000 },
  });
  const card = node(page, "frontend");
  for (const width of [188, 156]) {
    if (width === 156) {
      await page.locator(".react-flow__pane").evaluate(el => {
        const { x, y } = el.getBoundingClientRect();
        el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true,
          deltaY: -500 * Math.log2(0.6), clientX: x, clientY: y }));
      });
    }
    await expect(card.getByTestId("canvas-card")).toHaveCSS("width", width + "px");
    const row = status(page, "frontend");
    await expect(row).toHaveText(width === 188 ? "11574% 1.2M/s" : "11574%");
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await card.hover();
    await expect(page.getByRole("tooltip")).toContainText("Receives 1,157,407 requests per second at peak.");
  }
});

for (const mode of ["pointer", "keyboard"]) {
  test(`delete with the tooltip open by ${mode}`, async ({ page }) => {
    const errors: Error[] = [];
    page.on("pageerror", error => errors.push(error));
    await open(page, nineParts);
    const sql = node(page, "sql");
    if (mode === "pointer") await sql.click();
    else {
      await sql.focus();
      await page.keyboard.press("Enter");
    }
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.keyboard.press("Delete");
    await expect(sql).toHaveCount(0);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await expect(page.getByTestId("canvas-card")).toHaveCount(8);
    expect(errors).toEqual([]);
  });
}

test("Escape discards a valid draft in both simulation fields", async ({ page }) => {
  await open(page, nineParts);
  for (const name of ["Daily users", "Requests each"]) {
    const field = page.getByRole("textbox", { name });
    const before = await field.inputValue();
    await field.fill("700");
    await field.press("Escape");
    await expect.soft(field).toHaveValue(before, { timeout: 500 });
  }
});

test("the summary and details explain the first speed limit and fixed prices", async ({ page }) => {
  await open(page, nineParts);
  const panel = page.getByTestId("inspector");
  await expect(panel).toContainText("SQL database reaches its limit of 500 requests per second first, at about 1,200,000 daily users.");
  await expect(page.getByTestId("summary-count")).toHaveText("9 services");
  await expect(page.getByLabel("Where the total comes from")).toContainText("$496.00");
  await expect(page.getByTestId("total-cost")).toHaveText("$496.00");
  await panel.getByRole("button", { name: /SQL database.*Custom/ }).click();
  await expect(panel).toContainText("417 of 500 requests per second");
  await expect(panel).toContainText("Breaks at ~1,200,000 daily users");
});

test("traffic controls line up and persist changes to routed peak traffic", async ({ page }) => {
  await open(page, nineParts);
  const bar = page.getByRole("contentinfo", { name: "Simulation" });
  await expect(bar).toContainText("1,157 req/s");
  expect(await bar.boundingBox()).toMatchObject({ y: 792, height: 108 });
  for (const [name, x, width] of [
    ["Daily users", 24, 106], ["Requests each", 142, 92], ["Peak", 246, 58], ["Reads", 316, 64],
  ] as const) {
    expect(await bar.getByText(name, { exact: true }).boundingBox()).toMatchObject({ x, y: 806 });
    expect(await bar.getByRole("textbox", { name }).boundingBox()).toMatchObject({ x, y: 827, width, height: 36 });
  }
  const reads = bar.getByLabel("Reads");
  const peak = bar.getByLabel("Peak");
  await reads.fill("50%");
  await reads.press("Enter");
  await expect(status(page, "sql")).toContainText("694/s");
  await peak.fill("2.5x");
  await peak.blur();
  await expect(status(page, "sql")).toContainText("347/s");
  await page.reload();
  await expect(peak).toHaveValue("2.5x");
  await expect(reads).toHaveValue("50%");
  await expect(status(page, "sql")).toContainText("347/s");
});

test("invalid traffic stays in the field and never changes the saved load", async ({ page }) => {
  await open(page, nineParts);
  const bar = page.getByRole("contentinfo", { name: "Simulation" });
  const saved = () => page.evaluate(() => localStorage.getItem("stackplanner:project"));
  const before = await saved();
  for (const [name, text, range] of [
    ["Daily users", "10000001", "0 to 10,000,000"], ["Requests each", "", "0 to 100,000"],
    ["Peak", "0.99x", "1 to 100"], ["Reads", "101%", "0 to 100%"],
    ["Reads", "-1", "0 to 100%"], ["Peak", "abc", "1 to 100"],
  ]) {
    const field = bar.getByRole("textbox", { name });
    const previous = await field.inputValue();
    await field.fill(text);
    await field.press("Enter");
    await expect(field).toHaveValue(text);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(name + ": " + range + ".");
    await expect(bar.getByRole("alert")).toHaveText(name + ": " + range + ".");
    await expect(bar.getByRole("slider")).toBeHidden();
    await expect(status(page, "sql")).toContainText("417/s");
    expect(await saved()).toBe(before);
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue(previous);
    await expect(bar.getByRole("slider")).toBeVisible();
  }
});

test("slider keys work across decades and focusing preserves small loads and decimals", async ({ page }) => {
  await open(page, { ...nineParts, workload: { ...nineParts.workload, dau: 50, readShare: 0.805 } });
  const users = page.getByRole("textbox", { name: "Daily users" });
  const slider = page.getByRole("slider");
  await users.focus();
  await users.blur();
  await expect(users).toHaveValue("50");
  await expect(slider).toHaveValue("0");
  await expect(page.getByLabel("Reads")).toHaveValue("80.5%");
  await expect(page.getByText("<1 req/s", { exact: true })).toBeVisible();
  await users.fill("1k");
  await users.press("Enter");
  for (const [key, expected] of [
    ["ArrowRight", "1,100"], ["ArrowLeft", "1,000"], ["ArrowDown", "990"], ["ArrowUp", "1,000"],
    ["End", "10,000,000"], ["ArrowLeft", "9,900,000"], ["Home", "100"], ["ArrowRight", "110"],
  ]) {
    await slider.press(key);
    await expect(users).toHaveValue(expected);
    await expect(slider).toHaveAttribute("aria-valuetext", expected + " daily users");
  }
});

test("maximum traffic fits the compact bar", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page, nineParts);
  const bar = page.getByRole("contentinfo", { name: "Simulation" });
  for (const [name, text] of [["Daily users", "10M"], ["Requests each", "100k"], ["Peak", "100"], ["Reads", "100"]]) {
    const field = bar.getByRole("textbox", { name });
    await field.fill(text);
    await field.press("Enter");
    expect(await field.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await expect(bar.getByTitle("1,157,407,407 req/s")).toHaveText("1.2B req/s");
  await expect(bar).not.toContainText(/Infinity|NaN/);
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("the slider has a visible track, fill and handle in forced colors", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page, nineParts);
  const slider = page.getByRole("slider");
  const track = slider.locator("..");
  const colors = await track.locator(":scope > div").evaluateAll(parts => parts.map(el => getComputedStyle(el).backgroundColor));
  expect(colors).toHaveLength(2);
  expect(colors[0]).not.toBe(colors[1]);
  const handle = track.locator("circle");
  await expect(handle).toBeVisible();
  expect(await handle.evaluate(el => getComputedStyle(el).stroke !== getComputedStyle(el).fill)).toBe(true);
  const field = page.getByRole("textbox", { name: "Daily users" });
  await field.click({ position: { x: 55, y: 34 } });
  await expect(field).toBeFocused();
  await slider.press("ArrowLeft");
  await expect(field).toHaveValue("990,000");
});
