import { expect, test } from "@playwright/test";
import { defaults, full, kinds } from "../canvases";

const cases = [
  [0, "calm", 0, 0], [1, "calm", 1, 2], [50, "calm", 50, 27],
  [69, "calm", 69, 37.26], [69.9, "calm", 69, 37.746],
  [70, "warn", 70, 37.8], [83, "warn", 83, 44.82], [100, "warn", 100, 54],
  [100.4, "over", 101, 54.216], [101, "over", 101, 54.54],
  [143, "over", 143, 77], [200, "over", 200, 77], [null, "none", null, 0],
] as const;

test("exact usage controls the gauge, warning and displayed percentage", async ({ page }) => {
  await page.goto("/");
  for (const [usage, state, shown, height] of cases) {
    // Render includes 5,184,000 requests/month, so one percent is 1,728 daily requests.
    const node = { id: "a", x: 50, y: 100, label: "Main", plan: "free",
      ...(usage === null ? { kind: "llm", service: "gemini-flash" } : { kind: "server", service: "render" }) };
    const workload = { ...defaults.workload, requestsPerUser: 1, dau: (usage ?? 1) * 1728 };
    await page.evaluate(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), { ...defaults, nodes: [node], edges: [], workload });
    await page.goto("/app");
    const card = page.getByTestId("canvas-card");
    await expect(card).toHaveAttribute("data-status", state);
    await card.hover();
    const copy = state === "warn" ? "Near limit" : state === "over" ? "Over limit" : "OK";
    await expect(page.getByRole("tooltip")).toContainText(shown === null ? "No limit." : `${copy}. ${shown}% of its limit.`);
    const box = (await card.boundingBox())!;
    expect([box.width, box.height]).toEqual([188, 77]);
    const icon = (await card.locator("[data-icon]").boundingBox())!;
    expect([icon.x - box.x, icon.y - box.y, icon.width, icon.height]).toEqual([11, 24.5, 36, 28]);
    const outline = card.locator("svg[width='188'] rect");
    await expect(outline).toHaveAttribute("stroke-width", state === "over" ? "2" : "1.5");
    await expect(card.locator("[data-row]")).toHaveCount(shown === null ? 2 : 3);
    for (const row of await card.locator("[data-row]").all()) {
      expect((await row.boundingBox())!.x - box.x).toBe(56);
    }
    const gauge = card.getByTestId("gauge");
    const status = card.locator('[data-row="status"]');
    await expect(gauge).toHaveCount(shown === null ? 0 : 1);
    await expect(status).toHaveCount(shown === null ? 0 : 1);
    if (shown === null) continue;
    await expect(status).toHaveText(shown + "%");
    await expect(status.locator("svg")).toHaveCount(state === "calm" ? 0 : 1);
    if (state !== "calm") await expect(status.locator("svg > :first-child")).toHaveJSProperty("localName", state === "warn" ? "path" : "circle");
    const line = gauge.getByTestId("limit");
    const mark = (await line.boundingBox())!;
    expect([mark.y - box.y, mark.width, mark.height]).toEqual([23, 12, 2]);
    await expect(line).toHaveCSS("background-color", state === "over" ? "rgb(255, 255, 255)" : "rgb(22, 32, 28)");
    const level = gauge.getByTestId("level");
    if (height === 0) await expect(level).toHaveCount(0);
    else {
      const fill = (await level.boundingBox())!;
      expect(Math.abs(fill.height - height)).toBeLessThan(0.02);
      expect(fill.y + fill.height).toBeCloseTo(box.y + 77);
      await expect(level).toHaveCSS("background-color", { calm: "rgb(110, 123, 116)", warn: "rgb(143, 78, 0)", over: "rgb(168, 45, 16)" }[state]);
    }
    await card.click();
    await expect(outline).toHaveAttribute("stroke-width", "2.5");
    await expect(outline).toHaveCSS("stroke", "rgb(22, 32, 28)");
    await expect(page.getByTestId("inspector").getByText(shown + "%", { exact: true })).toBeVisible();
    expect(await card.boundingBox()).toEqual(box);
  }
});

test("saved kinds have distinct drawings and long names stay within two lines", async ({ page }) => {
  const nodes = full.nodes.map((n, i) => ({ ...n, x: i % 4 * 210, y: Math.floor(i / 4) * 110,
    label: ["Long name ".repeat(6), "W".repeat(60)][i] ?? n.label }));
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), { ...full, nodes });
  await page.goto("/app");
  const icons = page.locator("[data-icon]");
  await expect(icons).toHaveCount(16);
  expect(await icons.evaluateAll(els => els.map(el => el.getAttribute("data-icon")))).toEqual(kinds);
  expect(new Set(await icons.evaluateAll(els => els.map(el => el.innerHTML))).size).toBe(16);
  for (const i of [0, 1]) {
    const card = page.getByTestId("canvas-card").nth(i);
    const name = card.locator('[data-row="name"]');
    await expect(name).toHaveText(nodes[i].label);
    expect(await name.evaluate(el => [el.clientWidth, el.scrollWidth, el.clientHeight, getComputedStyle(el).webkitLineClamp])).toEqual([114, 114, 40, "2"]);
    await expect(card).toContainText("No service");
    await card.hover();
    const tip = page.getByRole("tooltip");
    await expect(tip).toContainText("No service chosen.");
    await expect(tip).toContainText(nodes[i].label);
    expect(await tip.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(card.locator('[data-testid="node-cost"], [data-testid="gauge"], button')).toHaveCount(0);
  }
});

for (const [palette, first, second] of [
  ["Frontend", ["vercel", "frontend"], ["cloudflare-pages", "frontend"]],
  ["Backend", ["render", "server"], ["vercel-functions", "serverless"]],
  ["Database", ["supabase", "sql"], ["upstash-redis", "nosql"]],
  ["LLM", ["gemini-flash", "llm"], ["gemini-flash-lite", "llm"]],
] as const) {
  test(`${palette} follows the saved kind on service changes`, async ({ page }) => {
    await page.goto("/app");
    await page.getByRole("button", { name: "Add " + palette }).click();
    const card = page.getByTestId("canvas-card");
    await card.click();
    for (const [service, kind] of [first, second, first]) {
      await page.getByRole("combobox", { name: "Service" }).selectOption(service);
      await expect(card.locator("[data-icon]")).toHaveAttribute("data-icon", kind);
    }
  });
}

test("a selected card keeps its keyboard ring and can move without resizing", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add Database" }).click();
  const card = page.getByTestId("canvas-card");
  const node = page.locator(".react-flow__node");
  await expect(node).toHaveAccessibleName("New database, SQL, no service chosen");
  await page.keyboard.press("Tab");
  await node.focus();
  await page.keyboard.press("Enter");
  await expect(node).toHaveClass(/selected/);
  await expect(card).toHaveCSS("outline-offset", "4px");
  const before = (await card.boundingBox())!;
  await page.mouse.move(before.x + 30, before.y + 30);
  await page.mouse.down();
  await page.mouse.move(before.x + 100, before.y + 80, { steps: 10 });
  await page.mouse.up();
  const after = (await card.boundingBox())!;
  expect(after.x).toBeGreaterThan(before.x);
  expect([after.width, after.height]).toEqual([188, 77]);
  await page.reload();
  await expect(card).toBeVisible();
  expect(await card.boundingBox()).toEqual(after);
});

test("the largest saved workload leaves room between text and gauge", async ({ page }) => {
  const workload = { ...defaults.workload, dau: 10_000_000, requestsPerUser: 100_000,
    aiCallsPerUser: 10_000, tokensIn: 2_000_000, tokensOut: 2_000_000 };
  const nodes = [
    { id: "a", x: 40, y: 100, label: "API", kind: "serverless", service: "vercel-functions", plan: "free" },
    { id: "b", x: 40, y: 200, label: "AI", kind: "llm", service: "gemini-flash", plan: "paid" },
  ];
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), { ...defaults, workload, nodes, edges: [] });
  await page.goto("/app");
  await expect(page.locator('[data-row="status"]')).toHaveText("3000000000%");
  await expect(page.getByTestId("node-cost").last()).toHaveText("$54T");
  for (const row of await page.locator("[data-row]").all()) {
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientWidth === 114)).toBe(true);
  }
});

test("selection preserves gauge colors, divider and ink for OK usage", async ({ page }) => {
  const nodes = [0, 1, 2].map(i => ({ id: String(i), label: "Main", x: 40, y: 50 + i * 105,
    kind: ["sql", "server", "serverless"][i], service: ["supabase", "render", "vercel-functions"][i], plan: "free" }));
  const workload = { ...defaults.workload, dau: 7000 };
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), { ...defaults, nodes, edges: [], workload });
  await page.goto("/app");
  await expect(page.getByTestId("canvas-card")).toHaveCount(3);
  for (const card of await page.getByTestId("canvas-card").all()) {
    const level = card.getByTestId("level");
    const color = await level.evaluate(el => getComputedStyle(el).backgroundColor);
    await card.click();
    await expect(card.locator("svg[width='188'] rect")).toHaveAttribute("stroke-width", "2.5");
    expect.soft(await level.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(color);
    expect.soft(await card.getByTestId("gauge").evaluate(el => getComputedStyle(el).borderLeftWidth)).toBe("1px");
    if (await card.getAttribute("data-status") === "calm") {
      expect.soft(await card.locator('[data-row="status"]').evaluate(el => getComputedStyle(el).color)).toBe("rgb(22, 32, 28)");
    }
  }
});
