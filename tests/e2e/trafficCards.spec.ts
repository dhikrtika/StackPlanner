import { expect, test, type Page } from "@playwright/test";
import { nineParts as example } from "../canvases";
import { formatCount, formatPercent, formatShortCount, sliderToDau } from "../../src/core/format";
import { projectV3 } from "../../src/core/project";
import { DAU_MAX, DAU_MIN } from "../../src/shared/constants";
import { flowToProject, projectToFlow } from "../../src/ui/flowMapping";
import { cardTraffic, rateLabel } from "../../src/ui/traffic";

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
  await expect(status(page, "sql").locator("[data-wide]")).toHaveCount(0);
  await expect(node(page, "frontend").getByTestId("gauge")).toHaveCount(0);
  await expect(page.getByTestId("node-cost")).toHaveText([
    "$20", "$70 · 2 units", "$36 · 2 units", "$70", "$70", "$50", "$120", "$10", "$50 · 2 units",
  ]);
  await sql.hover();
  await expect(page.getByRole("tooltip").locator("div")).toHaveText([
    "SQL · Custom", "Near limit: 83% of 500 requests per second",
    "Receives 417 requests per second at peak.", "Runs out first, at 1,200,000 daily users",
  ]);
  expect(await page.evaluate(() => localStorage.getItem("stackplanner:project"))).toBe(JSON.stringify(nineParts));
  await page.locator('.react-flow__edge[data-id="cache-sql"]').focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect(status(page, "sql")).toHaveText("No traffic");
  await expect(page.getByTestId("fullest")).toHaveText("72%");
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

for (const wide of [false, true]) {
  test(`card rates match At peak from the first frame through continuous slider input (wide: ${wide})`, async ({ page }) => {
    const project = wide ? {
      ...nineParts,
      nodes: nineParts.nodes.map(n => n.id === "sql" ? { ...n, capacity: 0.0001 } : n),
      workload: { ...nineParts.workload, dau: DAU_MAX, requestsPerUser: 100_000, peakFactor: 100 },
    } : nineParts;
    const positions = Array.from({ length: 45 }, (_, i) => wide ? 998 - i * 2 : 437 + i * 9);
    const users = [project.workload.dau, ...positions.map(p => sliderToDau(p, DAU_MIN, DAU_MAX))];
    expect(new Set(users).size).toBe(users.length);
    const expected = users.map(dau => {
      const { cards } = cardTraffic({ ...project, workload: { ...project.workload, dau } });
      const sql = cards.get("sql")!.flow!;
      const peak = cards.get("frontend")!.flow!.peak.total;
      return [formatCount(dau) + " daily users", formatPercent(sql.percent!) + " " + rateLabel(sql.peak.total),
        rateLabel(peak), (peak >= 10_000 ? formatShortCount(peak) : formatCount(peak)) + " req/s", wide];
    });

    // Start before navigation so Playwright's visibility checks cannot skip the first paint.
    await page.addInitScript(steps => {
      if (location.pathname !== "/app") return;
      const frames: (string | boolean)[][] = [];
      const row = (id: string) => document.querySelector(`[data-id="${id}"] [data-row="status"]`);
      const sample = () => {
        const slider = document.querySelector<HTMLInputElement>('input[type="range"]');
        const sql = row("sql");
        if (!slider || !sql) return void requestAnimationFrame(sample);
        const peak = Array.from(document.querySelectorAll("footer p")).find(p => p.textContent === "At peak")!;
        frames.push([slider.getAttribute("aria-valuetext")!, sql.textContent!.trim(),
          row("frontend")!.textContent!.trim(), peak.nextElementSibling!.textContent!, !!sql.querySelector("[data-wide]")]);
        const next = steps.shift();
        if (next === undefined) {
          Object.assign(window, { framesRead: frames });
          return;
        }
        // Sample before any deferred update queued by the input handler.
        requestAnimationFrame(sample);
        slider.valueAsNumber = next;
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      };
      requestAnimationFrame(sample);
    }, positions);
    await open(page, project);
    const frames = await page.waitForFunction(() => (window as Window & { framesRead?: unknown[] }).framesRead);
    expect(await frames.jsonValue()).toEqual(expected);
    if (wide) await expect(status(page, "sql").locator("[data-wide]")).toHaveCount(1);
  });
}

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
  expect((await card.boundingBox())!.x).toBeGreaterThan(box.x);
  await page.mouse.up();
  expect((await card.boundingBox())!.x).toBeCloseTo(box.x);
  expect(await monitor.evaluate(stop => stop().filter(t => t > 50))).toEqual([]);
});

async function checkCardSizes(page: Page, id: string, expected: string, icon: boolean, peak?: string) {
  const card = node(page, id);
  for (const width of [188, 156]) {
    if (width === 156) {
      await page.locator(".react-flow__pane").evaluate(el => {
        const { x, y } = el.getBoundingClientRect();
        el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true,
          deltaY: -500 * Math.log2(0.6), clientX: x, clientY: y }));
      });
    }
    await expect(card.getByTestId("canvas-card")).toHaveCSS("width", width + "px");
    const row = status(page, id);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect(row).toHaveText(expected);
    await expect(row.locator("svg")).toHaveCount(icon ? 1 : 0);
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await row.evaluate(el => {
      const rate = el.lastElementChild!;
      const range = document.createRange();
      range.selectNodeContents(rate);
      return range.getBoundingClientRect().width <= rate.getBoundingClientRect().width;
    })).toBe(true);
    const box = (await row.boundingBox())!;
    const kind = (await card.locator("[data-icon]").boundingBox())!;
    expect(box.x + box.width).toBeLessThan((await card.getByTestId("gauge").boundingBox())!.x);
    expect(kind.x + kind.width <= box.x || kind.y + kind.height <= box.y).toBe(true);
    if (peak) {
      await card.hover();
      await expect(page.getByRole("tooltip")).toContainText(peak);
    }
  }
}

test("a five-digit percentage keeps priority over a million-scale rate at both sizes", async ({ page }) => {
  await open(page, {
    ...nineParts, nodes: [{ ...nineParts.nodes[0], capacity: 10000 }], edges: [],
    workload: { ...nineParts.workload, requestsPerUser: 20000 },
  });
  await checkCardSizes(page, "frontend", "12k% 1.2M/s", true, "Receives 1,157,407 requests per second at peak.");
});

for (const [expected, dau, requestsPerUser, peakFactor, capacity, icon] of [
  ["12k% 1.2M/s", 1_000_000, 20000, 5, 10000, true],
  ["7235% 580M/s", 10_000_000, 100000, 50, 7_999_000, true],
  ["1158% 12k/s", 1_000_500, 200, 5, 1000, true],
  ["100M% 580M/s", 10_000_000, 100000, 50, 579, true],
  ["1200B% 580M/s", 10_000_000, 100000, 50, 0.05, true],
  ["100% 580M/s", 10_000_000, 100000, 50, 579_000_000, true],
  ["83% 580M/s", 10_000_000, 100000, 50, 700_000_000, true],
  ["58% 580M/s", 10_000_000, 100000, 50, 1_000_000_000, false],
] as const) {
  test(`both card sizes show ${expected} with wider text`, async ({ page }) => {
    await open(page, {
      ...nineParts, nodes: [{ ...nineParts.nodes[0], capacity }], edges: [],
      workload: { ...nineParts.workload, dau, requestsPerUser, peakFactor },
    });
    // 0.04em per character adds at least 6% to these tabular labels.
    await page.addStyleTag({ content: '[data-row="status"] > span { letter-spacing: 0.04em }' });
    await checkCardSizes(page, "frontend", expected, icon);
  });
}

test("the compact row makes room as soon as the warning icon appears", async ({ page }) => {
  await open(page, {
    ...nineParts, nodes: [{ ...nineParts.nodes[0], capacity: 700_000_000 }], edges: [],
    workload: { ...nineParts.workload, dau: 8_400_000, requestsPerUser: 100_000, peakFactor: 50 },
  });
  await page.addStyleTag({ content: '[data-row="status"] > span { letter-spacing: 0.16em }' });
  await checkCardSizes(page, "frontend", "69% 490M/s", false);
  const row = status(page, "frontend");
  await expect(row.locator("[data-wide]")).toHaveCount(0);
  // At 8.5M users only the icon changes the width of the tabular labels.
  const frame = await row.evaluate(el => new Promise(resolve => {
    const slider = document.querySelector<HTMLInputElement>('input[type="range"]')!;
    requestAnimationFrame(() => resolve([el.textContent, !!el.querySelector("svg"), !!el.querySelector("[data-wide]")]));
    slider.valueAsNumber = 986;
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  }));
  expect(frame).toEqual(["70% 490M/s", true, true]);
});

// Behind a queue, even a four-digit peak can have a calm or near-limit average.
for (const [capacity, expected, icon] of [[7_999_000, "7235% 580M/s", true], [10_000_000, "5787% 580M/s", false]] as const) {
  for (const spacing of ["normal", "0.04em"]) {
    test(`queued peak ${expected} fits at both sizes with ${spacing} spacing`, async ({ page }) => {
      const [frontend, queue, worker] = [nineParts.nodes[0], nineParts.nodes[7], nineParts.nodes[8]];
      await open(page, {
        ...nineParts,
        nodes: [frontend, { ...queue, x: 350, y: 100 }, { ...worker, x: 700, y: 100, units: 1, capacity }],
        edges: [{ id: "in", source: "frontend", target: "queue" }, { id: "out", source: "queue", target: "worker" }],
        workload: { ...nineParts.workload, dau: 5_000_000, requestsPerUser: 100000, peakFactor: 100 },
      });
      await page.addStyleTag({ content: `[data-row="status"] > span { letter-spacing: ${spacing} }` });
      await expect(node(page, "worker").getByTestId("canvas-card")).toHaveAttribute("data-status", icon ? "warn" : "calm");
      await checkCardSizes(page, "worker", expected, icon);
    });
  }
}

test("the rate returns when the percentage no longer needs the whole row", async ({ page }) => {
  await open(page, {
    ...nineParts, nodes: [{ ...nineParts.nodes[0], capacity: 7_999_000 }], edges: [],
    workload: { ...nineParts.workload, dau: 10_000_000, requestsPerUser: 100000, peakFactor: 50 },
  });
  const row = status(page, "frontend");
  const wide = await page.addStyleTag({ content: '[data-row="status"] > span { letter-spacing: 5px }' });
  await expect(row).toHaveText("7235%");
  await wide.evaluate(el => { el.textContent = ""; });
  await expect(row).toHaveText("7235% 580M/s");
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
  await expect(panel).toContainText("SQL database reaches its limit of 500 requests per second first, at 1,200,000 daily users.");
  await expect(page.getByTestId("summary-count")).toHaveText("9 services");
  await expect(page.getByLabel("Where the total comes from")).toContainText("$496.00");
  await expect(page.getByTestId("total-cost")).toHaveText("$496");
  await panel.getByRole("button", { name: /SQL database.*Custom/ }).click();
  await expect(panel).toContainText("417 of 500 requests per second");
  await expect(panel).toContainText("Breaks at 1,200,000 daily users");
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
    ["Daily users", "5.5", "whole numbers from 0 to 10,000,000"],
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
    await expect(bar.getByRole("slider")).toBeVisible();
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

const budget = { ...nineParts, targets: { ...nineParts.targets, maxCost: 600 } };
const shot = async (page: Page, name: string) => {
  if (process.env.BAR_SHOTS) await page.screenshot({ path: process.env.BAR_SHOTS + "/" + name + ".png" });
};

test("targets and live result line up at desktop and tablet sizes", async ({ page }) => {
  await open(page, budget);
  const bar = page.getByLabel("Simulation", { exact: true });
  const live = bar.locator('[aria-live="polite"]');
  await expect(live).toContainText("Pass, both targets met");
  await expect(live).toContainText("SQL database breaks first, at 1,200,000 daily users.");
  await expect(bar).toContainText("3 single points of failure. An estimate, not a load test.");
  await expect(bar.getByTestId("fullest")).toHaveText("83%");
  await expect(bar.getByTestId("total-cost")).toHaveText("$496");
  expect(await bar.getByRole("img", { name: "Pass" }).evaluateAll(icons => icons.map(icon => {
    const { x, width } = icon.getBoundingClientRect();
    return [x, width];
  }))).toEqual([[633, 13], [803, 13], [912, 24]]);
  expect(await live.getByTitle(/breaks first/).boundingBox()).toMatchObject({ x: 912, y: 838 });
  for (const [name, x, value] of [["Fullest part, max", 548, "90%"], ["Monthly cost, max", 718, "$600"]] as const) {
    const field = bar.getByLabel(name);
    await expect(field).toHaveValue(value);
    expect(await field.boundingBox()).toMatchObject({ x, y: 827, width: 76 });
  }
  expect(await bar.getByTestId("fullest").boundingBox()).toMatchObject({ x: 651 });
  expect(await bar.getByTestId("total-cost").boundingBox()).toMatchObject({ x: 821 });
  expect(await live.getByText("Pass, both targets met").boundingBox()).toMatchObject({ x: 944 });
  expect(await bar.getByText(/3 single points/).boundingBox()).toMatchObject({ x: 912, y: 861 });
  expect(await bar.evaluate(el => el.tabIndex)).toBe(-1);
  await shot(page, "pass");
  await node(page, "sql").click();
  await page.mouse.move(0, 0);
  await expect(page.getByTestId("node-summary")).toContainText("Breaks at 1,200,000");
  await shot(page, "sql");
  await page.setViewportSize({ width: 1024, height: 768 });
  // Keep all three columns in the narrow canvas at the zoom floor.
  await open(page, { ...budget, nodes: budget.nodes.map(n => ({ ...n, x: (n.x - 12) / 350 * 302 })) });
  await expect(live).toContainText("Pass, both targets met");
  expect(await bar.boundingBox()).toMatchObject({ height: 184 });
  expect((await live.boundingBox())!.y).toBeGreaterThan((await bar.getByLabel("Monthly cost, max").boundingBox())!.y + 36);
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
  await page.getByRole("button", { name: /fit view/i }).click();
  await page.mouse.move(0, 0);
  await shot(page, "tablet");
});

test("removing the cache misses only the fullness target", async ({ page }) => {
  await open(page, { ...budget, nodes: budget.nodes.filter(n => n.id !== "cache"),
    edges: budget.edges.filter(e => e.source !== "cache").map(e => e.target === "cache" ? { ...e, target: "sql" } : e) });
  const bar = page.getByLabel("Simulation", { exact: true });
  await expect(bar.getByTestId("fullest")).toHaveText("231%");
  await expect(bar.getByTestId("total-cost")).toHaveText("$446");
  await expect(bar).toContainText("Fail, 1 of 2 targets missed");
  await expect(bar).toContainText("SQL database breaks first, at 432,000 daily users.");
  await expect(bar).toContainText("2 single points of failure.");
  await expect(page.getByTestId("inspector")).toContainText("first, at 432,000 daily users.");
  await expect(bar.getByTestId("fullest").locator("..").getByRole("img", { name: "Fail" })).toBeVisible();
  await expect(bar.getByTestId("total-cost").locator("..").getByRole("img", { name: "Pass" })).toBeVisible();
  await shot(page, "fail");
});

test("a circle blocks fullness but preserves a known cost and a missed budget", async ({ page }) => {
  await open(page, { ...budget, edges: [...budget.edges, { id: "loop", source: "cache", target: "server1" }] });
  const bar = page.getByLabel("Simulation", { exact: true });
  await expect(bar.locator("[aria-live]")).toContainText("No result");
  await expect(bar).toContainText("Some parts are in or behind a circle of lines.");
  await expect(bar.getByTestId("total-cost")).toHaveText("$496");
  await expect.soft(bar).toContainText("Weak points can't be checked. An estimate, not a load test.");
  await expect.soft(bar).not.toContainText("No single points of failure");
  const summary = page.getByTestId("inspector");
  await expect.soft(summary).toContainText("Some parts are in or behind a circle of lines.");
  await expect.soft(summary).not.toContainText("first, at");
  await shot(page, "circle");
  await bar.getByLabel("Monthly cost, max").fill("400");
  await bar.getByLabel("Monthly cost, max").blur();
  await expect(bar).toContainText("Fail, 1 of 2 targets missed");
});

test("targets accept decimals and empty values, reject bad drafts and preserve the saved design", async ({ page }) => {
  await open(page, nineParts);
  const bar = page.getByLabel("Simulation", { exact: true });
  const percent = bar.getByLabel("Fullest part, max");
  const cost = bar.getByLabel("Monthly cost, max");
  const saved = () => page.evaluate(() => localStorage.getItem("stackplanner:project"));
  expect(await saved()).toBe(JSON.stringify(nineParts));
  await expect(cost).toHaveAttribute("placeholder", "None");
  await percent.fill("83%");
  await percent.press("Enter");
  await expect(bar.getByTestId("fullest")).toHaveText("83.3%");
  await cost.fill("1.2k");
  await cost.blur();
  expect(JSON.parse((await saved())!).targets.maxCost).toBe(1200);
  await cost.fill("$496");
  await cost.press("Enter");
  await percent.fill("90.4");
  await percent.blur();
  await page.reload();
  await expect(percent).toHaveValue("90.4%");
  await expect(bar).toContainText("Pass, both targets met");
  const before = await saved();
  for (const [field, text, message] of [
    [percent, "1001%", "Fullest part: 1 to 1,000%, or empty for no target."],
    [cost, "-1", "Monthly cost: $0 to $1,000,000,000, or empty for no target."],
  ] as const) {
    await field.fill(text);
    await field.press("Enter");
    await expect(field).toHaveValue(text);
    await expect(field).toHaveAccessibleDescription(message);
    await expect(bar).toContainText("Pass, both targets met");
    expect(await saved()).toBe(before);
    if (field === cost) await shot(page, "refused");
    await field.press("Escape");
  }
  for (const field of [percent, cost]) {
    await field.fill("");
    await field.blur();
    await expect(field).toHaveValue("");
  }
  await expect(bar).toContainText("No target set");
  await expect(bar.getByTestId("fullest")).toHaveText("83%");
  await expect(bar.getByTestId("total-cost")).toHaveText("$496");
  await expect(bar.locator("svg:not(.dau-slider)")).toHaveCount(1);
});

test("empty and unlimited designs have no verdict", async ({ page }) => {
  await page.goto("/app");
  const bar = page.getByLabel("Simulation", { exact: true });
  await expect(bar.locator("[aria-live]")).toHaveText("Add a part to see a result.");
  await shot(page, "empty");
  await page.getByRole("button", { name: "Add Frontend" }).click();
  await expect(bar.getByTestId("fullest")).toHaveText("No limit");
  await expect(bar).toContainText("No target set");
  await expect(bar).toContainText("No part has a limit yet.");
});

test("a fractional miss is visible and the threshold survives a long label", async ({ page }) => {
  const label = "W".repeat(60);
  await open(page, { ...budget, workload: { ...budget.workload, dau: 1_084_800 },
    nodes: budget.nodes.map(n => n.id === "sql" ? { ...n, label, price: 224.4 } : n) });
  const bar = page.getByLabel("Simulation", { exact: true });
  await expect(bar.getByTestId("fullest")).toHaveText("90.4%");
  await expect(bar.getByTestId("total-cost")).toHaveText("$600.40");
  await expect(bar).toContainText("Fail, 2 of 2 targets missed");
  const line = bar.getByTitle(label + " breaks first, at 1,200,000 daily users.");
  await expect(line).toBeVisible();
  expect(await line.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(line.getByText(label)).toHaveCSS("text-overflow", "ellipsis");
});

test("status rounding never hides a miss, and unchanged results stay quiet", async ({ page }) => {
  await open(page, { ...budget, workload: { ...budget.workload, dau: 835_200 },
    targets: { ...budget.targets, maxPercent: 69 } });
  const bar = page.getByRole("contentinfo", { name: "Simulation" });
  await expect(bar).toContainText("Fail, 1 of 2 targets missed");
  await expect(bar.getByTestId("fullest")).toHaveText("69.6%");
  const live = bar.locator("[aria-live]");
  const changes = await live.evaluateHandle(el => {
    let count = 0;
    const observer = new MutationObserver(() => count++);
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    return () => count;
  });
  const cost = bar.getByLabel("Monthly cost, max");
  await cost.fill("$1,000,000,000");
  await cost.blur();
  await expect(cost).toHaveAttribute("title", "$1,000,000,000");
  await expect(cost).toHaveValue("$1B");
  expect(await changes.evaluate(count => count())).toBe(0);
  await cost.fill("0");
  await cost.blur();
  await expect(live).toContainText("Fail, 2 of 2 targets missed");
  expect(await changes.evaluate(count => count())).toBeGreaterThan(0);
});

test("the summary names the plan that runs out before peak capacity", async ({ page }) => {
  const nodes = ["frontend", "queue", "worker", "server"].map((kind, i) => ({
    id: kind, kind, label: kind, x: 250 * i, y: 0, plan: "free",
    service: kind === "server" ? "render" : null,
    capacity: kind === "worker" ? 3 : kind === "server" ? 4 : undefined,
  }));
  const edges = nodes.slice(1).map(({ id }, i) => ({ id: String(i), source: nodes[i].id, target: id }));
  await open(page, { ...nineParts, nodes, edges, workload: { ...nineParts.workload, dau: 4320 } });
  await expect(status(page, "server")).toContainText("75%");
  await expect(page.getByTestId("inspector")).toContainText("Render Free runs out of server capacity first");
});

test("each invalid draft keeps its description until that value changes", async ({ page }) => {
  await open(page, { ...budget, workload: { ...budget.workload, requestsPerUser: 1.5 } });
  const requests = page.getByLabel("Requests each");
  const users = page.getByRole("textbox", { name: "Daily users" });
  await expect.soft(requests).toHaveValue("1.5");
  await requests.fill("bad");
  await users.fill("1.00000000000000001");
  await users.blur();
  await expect.soft(users).toHaveAccessibleDescription(/^Daily users:/);
  await expect(requests).toHaveAccessibleDescription(/^Requests each:/);
  await users.fill("bad");
  await users.blur();
  await expect(users).toHaveAccessibleDescription(/^Daily users:/);
  await expect(requests).toHaveAccessibleDescription(/^Requests each:/);
  await page.getByRole("slider").click();
  await expect(users).toHaveValue("32,000");
  await expect(users).not.toHaveAttribute("aria-invalid");
  await expect(users).not.toHaveAttribute("aria-describedby");
  await expect(requests).toHaveValue("bad");
  await expect(requests).toHaveAccessibleDescription(/^Requests each:/);
  await expect(page.getByLabel("Simulation", { exact: true }).getByRole("alert")).toHaveText(/^Requests each:/);
});

test("budget shows grouped dollars, cents and precise compact amounts", async ({ page }) => {
  await open(page, { ...budget, nodes: [{ ...budget.nodes[0], price: 1070, units: 10000 }], edges: [] });
  const cost = page.getByLabel("Monthly cost, max");
  for (const [raw, shown] of [["310.50", "$310.50"], ["1000", "$1,000"], ["1000.50", "$1,000.50"], ["10500000", "$10.5M"]]) {
    await cost.fill(raw);
    await cost.blur();
    await expect.soft(cost).toHaveValue(shown);
  }
  await expect(page.getByTestId("total-cost")).toHaveText("$10.7M");
  await expect(page.getByTestId("total-cost").locator("..").getByRole("img", { name: "Fail" })).toBeVisible();
  await cost.focus();
  await expect(cost).toHaveValue("$10,500,000");
});

test("large percentages keep the peak rate readable throughout the design", async ({ page }) => {
  await open(page, { ...budget, nodes: [{ ...budget.nodes[0], capacity: 1.6 }], edges: [],
    workload: { ...budget.workload, requestsPerUser: 20000 } });
  await expect(status(page, "frontend")).toHaveText("72M% 1.2M/s");
  await expect(page.getByTestId("fullest")).toHaveText("72M%");
  await expect(page.getByTestId("inspector")).toContainText("72M%");
  await node(page, "frontend").hover();
  await expect(page.getByRole("tooltip")).toContainText("72M%");
  await node(page, "frontend").click();
  await expect(page.getByTestId("node-summary")).toContainText("72M%");
});

test("ten thousand units fit on one line with exact accessible quantities", async ({ page }) => {
  await open(page, { ...budget, nodes: [{ ...budget.nodes[0], price: 95.01, units: 10000 }], edges: [] });
  const row = page.getByTestId("node-cost");
  await expect(row).toHaveText("$950,100 · 10k units");
  expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight <= 16)).toBe(true);
  await expect(row).toHaveAttribute("title", /10,000 units/);
  await expect(node(page, "frontend")).toHaveAccessibleName(/950,100 dollars a month, 10,?000 units/);
});

for (const [width, height, font] of [[1440, 900, 200], [720, 450, 100]]) {
  test(`bar stays reachable at ${width} with ${font}% text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, budget);
    await page.evaluate(size => document.documentElement.style.fontSize = size + "%", font);
    const bar = page.getByLabel("Simulation", { exact: true });
    expect(await bar.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth > el.clientWidth &&
      el.clientWidth <= innerWidth && getComputedStyle(el).overflowX === "auto")).toBe(true);
    await bar.getByRole("textbox").first().focus();
    await page.keyboard.press("Shift+Tab");
    await expect(bar).toBeFocused();
    await expect(bar).toHaveCSS("outline-style", "solid");
    const scroll = async (key: string) => {
      for (let i = 0; i < 50; i++) await page.keyboard.press(key);
    };
    await scroll("ArrowRight");
    await expect.poll(() => bar.evaluate(el => el.scrollWidth - el.clientWidth - el.scrollLeft)).toBeLessThan(1);
    await expect(bar.getByText("Pass, both targets met")).toBeInViewport({ ratio: 1 });
    await expect(bar.getByTestId("total-cost")).toBeInViewport({ ratio: 1 });
    await shot(page, "keyboard-" + width);
    await scroll("ArrowLeft");
    await expect.poll(() => bar.evaluate(el => el.scrollLeft)).toBe(0);
    for (const item of [...await bar.getByRole("textbox").all(), bar.locator("[aria-live]")]) {
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport({ ratio: 0.99 });
      expect(await item.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  });
}

for (const [capacity, average, peak, reason] of [
  [5, "116%", "579%", "the queue keeps growing."],
  [6, "96%", "482%", "the queue holds the jobs until the worker catches up."],
] as const) {
  test(`worker verdict uses the average of ${average}`, async ({ page }) => {
    await open(page, { ...budget, nodes: budget.nodes.map(n => n.id === "worker" ? { ...n, capacity } : n) });
    const result = page.getByTestId("fullest");
    await expect(result).toHaveText(average);
    await expect(result.locator("span")).toHaveAttribute("title", average + " on average");
    await node(page, "worker").click();
    await expect(page.getByTestId("inspector")).toContainText(
      average + " on average, which decides pass or fail. " + peak + " at peak: " + reason);
  });
}

test("a paid service in a circle has no result and the fixed prices add up to the total", async ({ page }) => {
  await open(page, { ...budget, nodes: budget.nodes.map(n => n.id === "cache"
    ? { ...n, price: undefined, capacity: undefined, service: "upstash-redis", plan: "paid" } : n),
    edges: [...budget.edges, { id: "loop", source: "cache", target: "server1" }] });
  const breakdown = page.getByLabel("Where the total comes from");
  await expect(breakdown.getByText("No result").locator("..")).toHaveText("Upstash RedisNo result");
  await expect(breakdown).not.toContainText("(free)");
  await expect(page.getByTestId("summary-total")).toHaveText("$446.00");
  await expect(breakdown.getByText("$446.00")).toHaveCount(2);
});

for (const [width, height] of [[1440, 108], [1024, 184]]) {
  test(`the bar stays ${height} high at ${width} wide, also with errors`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, budget);
    const bar = page.getByLabel("Simulation", { exact: true });
    const size = () => bar.evaluate(el => [el.getBoundingClientRect().height, el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth]);
    expect(await size()).toEqual([height, 0, 0]);
    for (const name of ["Daily users", "Monthly cost, max"]) {
      const field = bar.getByRole("textbox", { name });
      await field.fill("1.00000000000000001x");
      await field.blur();
      await expect(field).toHaveAttribute("aria-invalid", "true");
      expect.soft(await size()).toEqual([height, 0, 0]);
    }
    const slider = (await bar.locator("svg circle").first().boundingBox())!;
    const alert = (await bar.getByRole("alert").first().boundingBox())!;
    expect(alert.y).toBeGreaterThanOrEqual(slider.y + slider.height);
  });
}

test("the result keeps its place while a narrow bar scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 450 });
  await open(page, budget);
  const bar = page.getByLabel("Simulation", { exact: true });
  const result = bar.locator("[aria-live]").locator("..");
  for (const left of [0, 9999]) {
    await bar.evaluate((el, x) => { el.scrollLeft = x; }, left);
    const box = (await result.boundingBox())!;
    expect([box.x, box.x + box.width]).toEqual([24, 696]);
  }
});

test("a refused decimal explains that whole numbers are needed", async ({ page }) => {
  await open(page, budget);
  const users = page.getByRole("textbox", { name: "Daily users" });
  for (const text of ["1.5", "10000000.0000000001"]) {
    await users.fill(text);
    await users.blur();
    await expect(users).toHaveAccessibleDescription(/^Daily users: whole numbers from 0 to/);
  }
});

test("a price with cents and thousands of units fits, with the exact amount in its title", async ({ page }) => {
  for (const [price, units, text, exact] of [
    [99.99, 9999, "$999,800 · 10k units", "$999,800.01 · 9,999 units"],
    [12.34, 99, "$1,221.66 · 99 units", "$1,221.66 · 99 units"],
  ] as const) {
    await open(page, { ...budget, nodes: [{ ...budget.nodes[0], price, units }], edges: [] });
    const row = page.getByTestId("node-cost");
    await expect.soft(row).toHaveText(text);
    await expect(row).toHaveAttribute("title", exact);
    expect.soft(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

test("a percentage too long for the card stops before the gauge", async ({ page }) => {
  await open(page, { ...budget, nodes: [{ ...budget.nodes[0], capacity: 1e-9 }], edges: [] });
  const row = status(page, "frontend");
  await expect(row).toHaveCSS("overflow-x", "hidden");
  const box = (await row.boundingBox())!;
  const gauge = (await node(page, "frontend").getByTestId("gauge").boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(gauge.x);
});

test("a worker with the same shown average and peak gets no extra sentence", async ({ page }) => {
  await open(page, { ...budget, workload: { ...budget.workload, peakFactor: 1.001 } });
  await node(page, "worker").click();
  await expect(page.getByTestId("node-summary")).toBeVisible();
  await expect(page.getByTestId("inspector")).not.toContainText("on average");
});

test("a rounded breaking point is marked as approximate", async ({ page }) => {
  await open(page, { ...budget, nodes: [{ ...budget.nodes[0], capacity: 100 }], edges: [] });
  await expect(page.getByLabel("Simulation", { exact: true })).toContainText("at about 86,000 daily users");
});

test("Enter keeps the exact grouped budget in the focused field", async ({ page }) => {
  await open(page, budget);
  const cost = page.getByLabel("Monthly cost, max");
  for (const value of ["$310.50", "$10,500,000", "$12,345.67"]) {
    await cost.fill(value);
    await cost.press("Enter");
    await expect(cost).toBeFocused();
    await expect(cost).toHaveValue(value);
  }
});

test("a tiny charge misses a zero budget without growing the bar", async ({ page }) => {
  await open(page, { ...budget, nodes: [{ ...budget.nodes[0], price: 1e-100 }], edges: [],
    targets: { ...budget.targets, maxCost: 0 } });
  const cost = page.getByTestId("total-cost");
  await expect(cost.locator("..").getByRole("img", { name: "Fail" })).toBeVisible();
  await expect(cost).toHaveText("<$0.01");
  expect(await page.getByLabel("Simulation", { exact: true }).boundingBox()).toMatchObject({ height: 108 });
});

test("a fractional capacity stays exact in the summary, tooltip and details", async ({ page }) => {
  await open(page, { ...budget, nodes: [{ ...budget.nodes[0], capacity: 1.5 }], edges: [] });
  const panel = page.getByTestId("inspector");
  const capacity = "1.5 requests per second";
  await expect(panel).toContainText(capacity);
  await node(page, "frontend").hover();
  await expect(page.getByRole("tooltip")).toContainText(capacity);
  await node(page, "frontend").click();
  await expect(panel).toContainText(capacity);
});

test("a circle keeps the paid Supabase fee with prices and only the zero estimate has no result", async ({ page }) => {
  await open(page, { ...budget, nodes: budget.nodes.map(n => n.id === "cache" || n.id === "sql"
    ? { ...n, price: undefined, capacity: undefined, service: n.id === "sql" ? "supabase" : "upstash-redis", plan: "paid" } : n),
    edges: [...budget.edges, { id: "loop", source: "sql", target: "server1" }] });
  const breakdown = page.getByLabel("Where the total comes from");
  await expect(breakdown.getByText("No result").locator("..")).toHaveText("Upstash RedisNo result");
  await expect(breakdown.getByText(/Supabase/).locator("../..")).toContainText("$351.00");
  await expect(page.getByTestId("summary-total")).toHaveText("$351.00");
});

test("longer targets add a bar tab stop without resizing the window", async ({ page }) => {
  await page.setViewportSize({ width: 920, height: 768 });
  await open(page, budget);
  const bar = page.getByLabel("Simulation", { exact: true });
  const overflow = () => bar.evaluate(el => el.scrollWidth > el.clientWidth);
  await page.evaluate(() => document.fonts.ready);
  expect(await overflow()).toBe(false);
  expect(await bar.evaluate(el => el.tabIndex)).toBe(-1);
  await bar.getByLabel("Fullest part, max").fill("83.3333332");
  const cost = bar.getByLabel("Monthly cost, max");
  await cost.fill("495.999999");
  await cost.blur();
  await expect.poll(overflow).toBe(true);
  await bar.getByRole("textbox").first().focus();
  await page.keyboard.press("Shift+Tab");
  await expect(bar).toBeFocused();
});

test("the gap after the first part scales with the text", async ({ page }) => {
  await open(page, budget);
  const name = page.getByLabel("Simulation", { exact: true }).getByText("SQL database", { exact: true });
  await expect(name).toHaveCSS("margin-right", "3px");
  await page.evaluate(() => document.documentElement.style.fontSize = "200%");
  await expect(name).toHaveCSS("margin-right", "6px");
});

async function checkSliderRing(page: Page) {
  const { width, height } = page.viewportSize()!;
  const bar = page.getByLabel("Simulation", { exact: true });
  const slider = bar.getByRole("slider");
  const knob = slider.locator("..").locator("svg");
  const reads = bar.getByRole("textbox", { name: "Reads" });
  await expect(slider).toBeFocused();
  await expect(slider).toHaveCSS("outline-style", "none");
  await expect(knob).toHaveCSS("outline-style", "solid");
  await expect(knob).toHaveCSS("outline-width", "2px");
  const ring = await knob.evaluate(el => {
    const style = getComputedStyle(el);
    const extra = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return { left: left - extra, right: right + extra, top: top - extra, bottom: bottom + extra };
  });
  const box = (await bar.boundingBox())!;
  const field = (await reads.boundingBox())!;
  expect(ring.left).toBeGreaterThanOrEqual(Math.max(0, box.x));
  expect(ring.right).toBeLessThanOrEqual(Math.min(width, box.x + box.width));
  expect(ring.top).toBeGreaterThanOrEqual(Math.max(box.y, field.y + field.height));
  expect(ring.bottom).toBeLessThanOrEqual(Math.min(height, box.y + box.height));
  return ring;
}

for (const [width, height, font] of [[720, 450, 100], [1440, 900, 200]]) {
  test(`scrolled bar keeps the keyboard slider in view at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, nineParts);
    await page.evaluate(size => document.documentElement.style.fontSize = size + "%", font);
    const bar = page.getByLabel("Simulation", { exact: true });
    const scroll = () => bar.evaluate(el => el.scrollLeft);
    const outside = () => page.locator(".react-flow__viewport").evaluate(el => [scrollX, scrollY, el.getAttribute("style")]);
    await page.evaluate(() => document.fonts.ready);
    const before = await outside();
    for (const value of [null, "100", "31623", "10000000"]) {
      if (value) await bar.getByLabel("Daily users", { exact: true }).fill(value);
      await bar.getByLabel("Reads").focus();
      await page.keyboard.press("Tab");
      await checkSliderRing(page);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await expect(bar.getByLabel("Monthly cost, max")).toBeFocused();
      expect(await scroll()).toBeGreaterThan(0);
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Shift+Tab");
      await checkSliderRing(page);
      const start = await scroll();
      await page.keyboard.press("Home");
      const ring = await checkSliderRing(page);
      expect(ring.left).toBeLessThan(1);
      if (!value) await shot(page, `slider-home-${width}`);
      const afterHome = await scroll();
      expect(afterHome).toBeLessThanOrEqual(start);
      for (const key of ["ArrowRight", "ArrowLeft", "End", "ArrowLeft", "ArrowRight"]) {
        await page.keyboard.press(key);
        await checkSliderRing(page);
        expect(await scroll()).toBe(afterHome);
      }
      expect(await outside()).toEqual(before);
    }
    // Page keys move the native range without using the custom arrow steps.
    for (const key of ["Tab", "Tab", "Shift+Tab", "Shift+Tab"]) await page.keyboard.press(key);
    expect(await scroll()).toBeGreaterThan(20);
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("PageDown");
      await checkSliderRing(page);
    }
    await expect(bar.getByRole("slider")).toHaveValue("0");
  });
}

test.describe("slider pointer input", () => {
  test.use({ hasTouch: true, viewport: { width: 720, height: 450 } });

  test("clicks, dragging, taps and typing preserve the scrolled bar", async ({ page }) => {
    await open(page, nineParts);
    const bar = page.getByLabel("Simulation", { exact: true });
    const slider = bar.getByRole("slider");
    const scroll = () => bar.evaluate(el => el.scrollLeft);
    const track = (await slider.boundingBox())!;
    const y = track.y + track.height / 2;
    await page.mouse.move(200, y);
    await page.mouse.wheel(70, 0);
    await expect.poll(scroll).toBe(70);
    await page.mouse.click(180, y);
    expect(await scroll()).toBe(70);
    const initial = await slider.inputValue();
    await page.mouse.down();
    await page.mouse.move(1, y, { steps: 10 });
    expect(await slider.inputValue()).not.toBe(initial);
    expect(await scroll()).toBe(70);
    await page.mouse.up();
    await page.touchscreen.tap(5, y);
    expect(await scroll()).toBe(70);
    const users = bar.getByLabel("Daily users", { exact: true });
    await users.focus();
    await bar.evaluate(el => el.scrollLeft = 30);
    await users.fill("100");
    await page.keyboard.press("Enter");
    await expect(slider).toHaveValue("0");
    expect(await scroll()).toBe(30);
  });
});

for (const [width, height] of [[1440, 900], [1024, 768]]) for (const font of [100, 200]) {
  test(`slider focus follows the knob at ${width} with ${font}% text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, budget);
    await page.evaluate(size => document.documentElement.style.fontSize = size + "%", font);
    const bar = page.getByLabel("Simulation", { exact: true });
    const slider = bar.getByRole("slider");
    const knob = slider.locator("..").locator("svg");
    const reads = bar.getByRole("textbox", { name: "Reads" });
    await reads.focus();
    await page.keyboard.press("Tab");
    for (const key of ["Home", "End"]) {
      await page.keyboard.press(key);
      await checkSliderRing(page);
      await shot(page, `slider-${width}-${font}-${key}`);
    }
    await bar.getByLabel("Daily users", { exact: true }).fill("31623");
    await reads.focus();
    await page.keyboard.press("Tab");
    await checkSliderRing(page);
    await shot(page, `slider-${width}-${font}-middle`);
    await page.emulateMedia({ forcedColors: "active" });
    await reads.fill("200%");
    await page.keyboard.press("Tab");
    await expect(bar.getByRole("alert")).toBeVisible();
    await checkSliderRing(page);
    expect(await knob.evaluate(el => getComputedStyle(el).outlineColor === getComputedStyle(el).stroke)).toBe(true);
  });
}

test("three frontends share the free invocation limit without phantom overage", async ({ page }) => {
  const front = nineParts.nodes[0];
  for (const [dau, gap] of [[100000, "0 left"], [99999, "10 left"], [100001, "10 over"]] as const) {
    await open(page, {
      ...nineParts, workload: { ...nineParts.workload, dau, requestsPerUser: 1 },
      nodes: [front, { ...front, id: "b", y: 300 }, { ...front, id: "c", y: 500 },
        { id: "fn", kind: "serverless", service: "vercel-functions", plan: "free", label: "Functions", x: 350, y: 100 }],
      edges: [{ id: "in", source: "frontend", target: "fn" }],
    });
    await node(page, "fn").click();
    await expect(page.getByTestId("limit-row")).toBeVisible();
    await expect(page.getByTestId("limit-row")).toHaveText("Free tier: 1M invocations" + gap);
  }
});

test("fractional peak and positive sub-cent bill stay readable", async ({ page }) => {
  await open(page, { ...nineParts, nodes: [{ ...nineParts.nodes[0], capacity: 1.5, price: 0.009 }], edges: [],
    workload: { ...nineParts.workload, dau: 129600, requestsPerUser: 1, peakFactor: 1 } });
  const card = node(page, "frontend");
  await expect(page.getByTestId("summary-total")).toHaveText("<$0.01");
  await expect(page.getByTestId("total-cost").getByRole("img")).toHaveAccessibleName("less than one cent");
  await card.hover();
  await expect(page.getByRole("tooltip")).toContainText("Receives 1.5 requests per second at peak.");
  await card.click();
  await expect.soft(page.getByTestId("inspector")).toContainText("1.5 of 1.5 requests per second");
  await expect.soft(card).toHaveAccessibleName(/less than one cent a month/);
  for (const id of ["node-cost", "total-cost", "inspector"]) {
    await expect.soft(page.getByTestId(id)).toContainText("<$0.01");
  }
});

test("the panel deducts only the used credit and multiplies the per-unit price", async ({ page }) => {
  await open(page, {
    ...nineParts, workload: { ...nineParts.workload, dau: 100000, requestsPerUser: 1 },
    nodes: [nineParts.nodes[0], { id: "fn", kind: "serverless", service: "vercel-functions",
      plan: "paid", units: 2, label: "Functions", x: 350, y: 100 }],
    edges: [{ id: "in", source: "frontend", target: "fn" }],
  });
  await node(page, "fn").click();
  const formula = page.getByLabel("Where this number comes from");
  await expect(formula).toBeVisible();
  const text = await formula.textContent();
  expect.soft(text).toContain("Function invocations usage$0.90");
  expect.soft(text).toContain("Included usage credit−$0.90");
  expect.soft(text).toContain("2 units × $20.00$40.00");
});

test("three units show a clean speed limit throughout the canvas", async ({ page }) => {
  await open(page, { ...nineParts, nodes: [{ ...nineParts.nodes[0], capacity: 1.1, units: 3 }], edges: [],
    workload: { ...nineParts.workload, dau: 100000, requestsPerUser: 288, peakFactor: 1 } });
  const card = node(page, "frontend");
  await expect.soft(page.getByTestId("inspector")).toContainText("limit of 3.3 requests per second");
  await card.hover();
  await expect.soft(page.getByRole("tooltip")).toContainText("of 3.3 requests per second");
  await expect.soft(page.getByRole("tooltip")).toContainText("Receives 333.3 requests per second at peak.");
  await card.click();
  await expect(page.getByTestId("inspector")).toContainText("333.3 of 3.3 requests per second");
});

test("the slider handle can be dragged from its centre after keyboard input", async ({ page }) => {
  await open(page, nineParts);
  const bar = page.getByLabel("Simulation", { exact: true });
  const slider = bar.getByRole("slider");
  await bar.getByLabel("Reads").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toBeFocused();
  const value = await slider.inputValue();
  const ring = await checkSliderRing(page);
  const x = (ring.left + ring.right) / 2;
  const y = (ring.top + ring.bottom) / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 80, y, { steps: 5 });
  await page.mouse.up();
  expect(await slider.inputValue()).not.toBe(value);
  await expect(slider).toBeFocused();
});

test("rate spacing changes move the row back beside the icon when it fits", async ({ page }) => {
  await open(page, nineParts);
  const row = status(page, "sql");
  const name = node(page, "sql").locator('[data-row="name"]');
  const offset = async () => (await name.boundingBox())!.x - (await row.boundingBox())!.x;
  await expect(row).toHaveText("83% 417/s");
  const sample = row.locator(":scope > span:last-child > span:last-child");
  expect(await sample.evaluate(el => getComputedStyle(el, "::before").visibility)).toBe("hidden");
  await page.evaluate(() => document.fonts.ready);
  expect(await offset()).toBe(0);
  await row.locator(":scope > span").first().evaluate(el => el.style.letterSpacing = "1px");
  for (const spacing of [7, 0, 18, 7, 0]) {
    await row.locator(":scope > span").last().evaluate((el, px) => el.style.letterSpacing = px + "px", spacing);
    await expect(row).toHaveText(spacing === 18 ? "83%" : "83% 417/s");
    await expect.poll(offset).toBe(spacing ? 40 : 0);
  }
});

test("slider keys bring a wheel-scrolled handle back even at the limits", async ({ page }) => {
  await page.setViewportSize({ width: 450, height: 450 });
  await open(page, nineParts);
  const bar = page.getByLabel("Simulation", { exact: true });
  await bar.getByLabel("Reads").focus();
  await page.keyboard.press("Tab");
  await page.mouse.move(200, 330);
  for (const key of ["Home", "ArrowLeft", "ArrowDown", "PageDown", "End", "ArrowRight", "ArrowUp", "PageUp"]) {
    await page.keyboard.press(key);
    await checkSliderRing(page);
    await page.mouse.wheel(1000, 0);
    await expect.poll(() => bar.evaluate(el => el.scrollLeft)).toBeGreaterThan(400);
    await page.keyboard.press(key);
    await checkSliderRing(page);
  }
});

for (const forcedColors of ["none", "active"] as const) {
  test(`slider ring stays intact across the result divider in ${forcedColors} forced colors`, async ({ page }) => {
    await page.emulateMedia({ forcedColors });
    await open(page, nineParts);
    await page.evaluate(() => document.fonts.ready);
    const bar = page.getByLabel("Simulation", { exact: true });
    const reference = new Map<string, number[]>();
    for (const [width, height] of [[1440, 900], [720, 450], [1024, 768], [1100, 800], [1360, 800]]) {
      await page.setViewportSize({ width, height });
      if (forcedColors === "none" && (width === 1440 || width === 720)) {
        await open(page, nineParts);
        await page.evaluate(() => document.fonts.ready);
        await shot(page, `unfocused-${width}`);
      }
      for (const value of ["100", "31623", "10000000"]) {
        await bar.getByLabel("Daily users", { exact: true }).fill(value);
        await bar.getByLabel("Reads").focus();
        await page.keyboard.press("Tab");
        const ring = await checkSliderRing(page);
        if (width === 720 && value === "100") await shot(page, `divider-${forcedColors}`);
        const image = await page.screenshot({ clip: { x: ring.left, y: ring.top, width: 26, height: 26 } });
        // Compare the opaque ink pixels with the unobstructed single-row layout.
        const ink = await page.evaluate(async base64 => {
          const img = new Image();
          img.src = "data:image/png;base64," + base64;
          await img.decode();
          const ctx = document.createElement("canvas").getContext("2d")!;
          ctx.drawImage(img, 0, 0);
          const pixels = ctx.getImageData(0, 0, 26, 26).data;
          return Array.from({ length: 676 }, (_, i) => i).filter(i => pixels[4 * i + 1] <= 32);
        }, image.toString("base64"));
        if (width === 1440) {
          expect(ink.length).toBeGreaterThan(100);
          reference.set(value, ink);
        } else {
          expect.soft(reference.get(value)!.filter(i => !ink.includes(i)), `${width} at ${value}`).toEqual([]);
        }
      }
    }
  });
}
