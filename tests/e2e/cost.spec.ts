import { expect, test, type Locator, type Page } from "@playwright/test";
import { source, feed, full, nineParts } from "../canvases";
import { CATALOG } from "../../src/core/catalog";
import { WORKLOAD_MAX } from "../../src/shared/constants";

const card = (page: Page, kind: string) => page.locator(`[data-testid="canvas-card"][data-kind="${kind}"]`);
const total = (page: Page) => page.getByTestId("total-cost");
const dauInput = (page: Page) => page.getByRole("textbox", { name: "Daily users" });

async function setDau(page: Page, value: string) {
  await dauInput(page).fill(value);
  await dauInput(page).press("Enter");
}

test("pick a service, scale traffic, find the bottleneck and switch plan", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add Frontend" }).click();
  await page.getByRole("button", { name: "Add Database" }).click();
  await card(page, "frontend").locator(".source").dragTo(card(page, "database").locator(".target"));

  // A new block is unconfigured until a service is picked; selecting it opens the inspector’s picker.
  await expect(card(page, "database")).toHaveAttribute("data-status", "unconfigured");
  await card(page, "database").click();
  const service = page.getByRole("combobox", { name: "Service" });
  await expect(service).toBeVisible();
  await service.selectOption("supabase");

  await expect(service).toHaveValue("supabase");
  await expect(page.getByRole("radio", { name: /Free/ })).toBeChecked();
  await expect(card(page, "database")).toHaveAttribute("data-status", "calm");
  await expect(total(page)).toHaveText("$0");

  // 5,000 DAU × 20 requests × 30 days × 0.2 KB = 600 MB, over the 500 MB free limit.
  await setDau(page, "5k");
  await expect(dauInput(page)).toHaveValue("5,000");
  await expect(card(page, "database")).toHaveAttribute("data-status", "over");
  await expect(page.getByTestId("node-summary")).toContainText("Breaks at about 4,200 daily users");
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect(page.getByTestId("bottleneck-banner")).toHaveCount(0);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("inspector")).toContainText("Supabase Free runs out of database space first, at about 4,200 daily users.");
  await expect(page.getByTestId("inspector").locator(".tabular-nums").filter({ hasText: "4,200 daily users" })).toBeVisible();
  await card(page, "database").click();
  const over = await card(page, "database").locator('[data-row="status"] svg').innerHTML();
  await expect(page.getByTestId("node-summary").locator("svg").first()).toHaveJSProperty("innerHTML", over);
  await expect(page.getByTestId("breaking-label")).toHaveCount(0);
  await expect(total(page)).toHaveText("$25");
  await expect(page.getByLabel("Where this number comes from")).toContainText(
    "100,000 requests/day × 30 days × 0.0002 MB = 600 MB",
  );
  await expect(page.getByRole("link", { name: /supabase\.com\/pricing/ })).toHaveAttribute(
    "href",
    "https://supabase.com/pricing",
  );

  // On Pro the 600 MB fits easily in the 8 GB included, so nothing is alarming any more.
  await page.getByRole("radio", { name: /Pro/ }).click();
  await expect(service).toHaveValue("supabase");
  await expect(page.getByRole("radio", { name: /Pro/ })).toBeChecked();
  await expect(page.getByTestId("bottleneck-banner")).toBeHidden();
  await expect(total(page)).toHaveText("$25");

  // Closing the inspector shows the project summary.
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("inspector")).toContainText("Project summary");
  await expect(page.getByTestId("summary-total")).toHaveText("$25.00");

  // Everything survives a refresh.
  await page.reload();
  await expect(dauInput(page)).toHaveValue("5,000");
  await expect(page.getByTestId("inspector")).toContainText("Supabase · Pro");
});

test("the log slider and the assumptions drive the AI cost", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add LLM" }).click();
  await page.getByRole("button", { name: "Add Frontend" }).click();
  await card(page, "frontend").locator(".source").dragTo(card(page, "llm").locator(".target"));
  await expect(page.getByLabel("AI calls per user")).toHaveCount(0);
  await card(page, "llm").click();
  const panel = page.getByTestId("inspector");
  await expect(panel).toContainText("These numbers count for every AI part.");
  const tokens = panel.getByLabel("Tokens out");
  await tokens.fill("567");
  await tokens.press("Escape");
  await expect(tokens).toHaveValue("300");
  await page.getByRole("combobox", { name: "Service" }).selectOption("gemini-flash");

  // 1,000 DAU × 3 calls × 30 days = 90,000 calls: 72M tokens in × $1.50/M + 27M out × $7.50/M.
  await expect(total(page)).toHaveText("$310.50");
  await expect(panel).not.toContainText("Assumes tokens in");
  expect(await page.locator("body").innerText()).not.toMatch(/\bDAU\b/);
  await expect(page.getByTestId("inspector")).toContainText("no free tier, pay per token");

  // 40% along the log slider is 10,000 DAU.
  await page.getByRole("slider", { name: /Daily users/ }).fill("400");
  await expect(dauInput(page)).toHaveValue("10,000");
  await expect(total(page)).toHaveText("$3,105");

  await page.getByRole("textbox", { name: "AI calls per user" }).fill("1");
  await page.getByRole("textbox", { name: "AI calls per user" }).press("Enter");
  await expect(total(page)).toHaveText("$1,035");

  // Keep the refused draft and the last good cost.
  await page.getByRole("textbox", { name: "Tokens in" }).fill("lots");
  await page.getByRole("textbox", { name: "Tokens in" }).press("Enter");
  await expect(page.getByRole("textbox", { name: "Tokens in" })).toHaveValue("lots");
  await expect(panel.getByRole("alert")).toHaveText("Tokens in: 0 to 2,000,000.");
  await expect(total(page)).toHaveText("$1,035");
});

const studyBuddy = (dau: number) => ({
  version: 2,
  nodes: [
    { id: "web", kind: "frontend", label: "Web app", x: 60, y: 330, service: "vercel", plan: "free" },
    { id: "api", kind: "backend", label: "API", x: 330, y: 335, service: "render", plan: "free" },
    { id: "db", kind: "database", label: "Postgres", x: 600, y: 90, service: "supabase", plan: "free" },
    { id: "cache", kind: "database", label: "Cache", x: 600, y: 320, service: "upstash-redis", plan: "free" },
    { id: "ai", kind: "llm", label: "Flashcard AI", x: 596, y: 540, service: "gemini-flash", plan: "paid" },
  ],
  edges: [
    { id: "e1", source: "web", target: "api" },
    { id: "e2", source: "api", target: "db" },
    { id: "e3", source: "api", target: "cache" },
    { id: "e4", source: "api", target: "ai" },
  ],
  workload: { dau, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
});

for (const [width, height] of [
  [1440, 900],
  [1280, 800],
]) {
  test(`the Study buddy stack fits at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/app");
    await page.evaluate((p) => localStorage.setItem("stackplanner:project", JSON.stringify(p)), studyBuddy(5_000));
    await page.reload();
    await expect(page.getByTestId("canvas-card")).toHaveCount(5);
    await expect(card(page, "database").first()).toHaveAttribute("data-bottleneck", "true");

    const inspector = page.getByTestId("inspector");
    for (const id of ["", "db", "api"]) {
      if (id) await page.locator(`.react-flow__node[data-id="${id}"]`).click({ position: { x: 100, y: 50 } });
      const fits = await inspector.evaluate((el) => el.scrollHeight <= el.clientHeight);
      expect(fits, `inspector content fits${id ? ` with ${id} selected` : ""}`).toBe(true);
    }
    await page.screenshot({ path: `test-results/study-buddy-${width}.png` });
  });
}

test("labels, counts and the bottleneck sentence stay readable", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/app");
  await page.getByRole("button", { name: "Add LLM" }).click();
  await page.getByRole("button", { name: "Add Database" }).click();
  await expect(card(page, "llm")).toContainText("New LLM");
  await expect(card(page, "database")).toContainText("New database");
  await expect(page.getByTestId("summary-count")).toHaveText("0 of 2 configured");

  // At 1M DAU with Supabase on Pro, Vercel's bandwidth is the bottleneck.
  const stack = studyBuddy(1_000_000);
  stack.nodes[2].plan = "paid";
  await page.evaluate((p) => localStorage.setItem("stackplanner:project", JSON.stringify(p)), stack);
  await page.reload();
  await expect(page.getByTestId("summary-count")).toHaveText("5 services");
  await expect(card(page, "frontend")).toHaveAttribute("data-bottleneck", "true");

  const strip = page.getByTestId("inspector");
  await expect(strip).toContainText("Vercel Hobby runs out");
  const bounds = (await strip.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual((await card(page, "frontend").boundingBox())!.x + (await card(page, "frontend").boundingBox())!.width);

  await expect(dauInput(page)).toHaveValue("1,000,000");
  const fitsInput = await dauInput(page).evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(fitsInput, "1,000,000 fits in the DAU box").toBe(true);
  const input = (await dauInput(page).boundingBox())!;
  const requests = (await page.getByLabel("Requests each").boundingBox())!;
  expect(input.x + input.width + 12).toBe(requests.x);

  // The free-tier line in "Where this number comes from" stays on one line, even at 1M DAU.
  for (const id of ["web", "api", "db", "cache"]) {
    await page.locator(`.react-flow__node[data-id="${id}"]`).click({ position: { x: 100, y: 12 } });
    const row = page.getByTestId("limit-row").first();
    await expect(row).toBeVisible();
    const height = await row.evaluate((el) => el.getBoundingClientRect().height);
    expect(height, `${id}: limit row is one line`).toBeLessThan(20);
  }

  await page.evaluate((p) => localStorage.setItem("stackplanner:project", JSON.stringify(p)), full);
  await page.reload();
  await expect(dauInput(page)).toHaveValue("10,000,000");
  const sizes = await dauInput(page).evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(sizes.scroll, "10,000,000 fits in the DAU box").toBeLessThanOrEqual(sizes.client);
});

test("clicking a row in Cost by service opens that block", async ({ page }) => {
  await page.goto("/app");
  await page.evaluate((p) => localStorage.setItem("stackplanner:project", JSON.stringify(p)), studyBuddy(5_000));
  await page.reload();
  const inspector = page.getByTestId("inspector");
  await expect(inspector).toContainText("Project summary");

  await inspector.getByRole("button", { name: /Postgres/ }).click();
  await expect(inspector.getByRole("heading", { name: "Postgres" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Service" })).toHaveValue("supabase");
  await expect(page.locator('.react-flow__node[data-id="db"]')).toHaveClass(/selected/);

  await page.getByRole("button", { name: "Close" }).click();
  await expect(inspector).toContainText("Project summary");
  await expect(page.locator('.react-flow__node[data-id="db"]')).not.toHaveClass(/selected/);
});

/** Every catalog service on its paid plan, at the largest inputs the app accepts. */
const largestStack = {
  version: 2,
  nodes: CATALOG.map((s, i) => ({
    id: s.id,
    kind: s.kind,
    label: s.name,
    x: 20 + (i % 3) * 225,
    y: 60 + Math.floor(i / 3) * 210,
    service: s.id,
    plan: "paid",
  })),
  edges: CATALOG.filter(s => s.kind !== "frontend").map(s => ({ id: s.id, source: "vercel", target: s.id })),
  workload: WORKLOAD_MAX,
};

/** Text in `container` that pokes out past its inner edges. Leaves out source links and text shortened with "…" on purpose. */
const textOutside = (container: Locator) =>
  container.evaluate((root) => {
    const style = getComputedStyle(root);
    const box = root.getBoundingClientRect();
    const left = box.left + parseFloat(style.paddingLeft);
    const right = box.right - parseFloat(style.paddingRight);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const outside: string[] = [];
    while (walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const parent = walker.currentNode.parentElement!;
      if (parent.closest("a, select, .truncate")) continue;
      for (const r of range.getClientRects()) {
        if (r.left < left - 0.5 || r.right > right + 0.5) outside.push(walker.currentNode.textContent ?? "");
      }
    }
    return outside;
  });

for (const [width, height] of [
  [1440, 900],
  [1280, 800],
]) {
  test(`the largest inputs and costs fit at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/app");
    await page.evaluate((p) => localStorage.setItem("stackplanner:project", JSON.stringify(p)), largestStack);
    await page.reload();
    await expect(page.getByTestId("canvas-card")).toHaveCount(CATALOG.length);
    await page.screenshot({ path: `test-results/largest-${width}.png` });

    await page.getByTestId("inspector").getByRole("button", { name: /Gemini/ }).first().click();
    // Simulation and AI fields: whole numbers in the boxes, one row, nothing touching or leaving the window.
    for (const [name, value] of [
      ["Requests each", "100,000"],
      ["AI calls per user", "10,000"],
      ["Tokens in", "2,000,000"],
      ["Tokens out", "2,000,000"],
    ]) {
      const box = page.getByRole("textbox", { name });
      expect.soft((await page.getByText(name, { exact: true }).boundingBox())!.height).toBeLessThan(20);
      await expect(box).toHaveValue(value);
      const { scroll, client } = await box.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
      expect.soft(scroll, `${name} shows ${value} in full`).toBeLessThanOrEqual(client);
    }
    await page.getByRole("button", { name: "Close" }).click();
    const bar = page.getByRole("contentinfo", { name: "Simulation" });
    const spans = await bar.evaluate((footer) => {
      const items = footer.querySelectorAll("label span, input[type='text'], input:not([type]), p, [role=img], [data-testid], [aria-live] span:not([role])");
      return [...items].map(item => {
        const { left, right, top, bottom } = item.getBoundingClientRect();
        return { left, right, top, bottom, name: item.getAttribute("aria-label") ?? item.textContent };
      });
    });
    expect(spans.length).toBeGreaterThan(14);
    for (const [i, a] of spans.entries()) {
      expect.soft(a.right, a.name ?? "").toBeLessThanOrEqual(width - 20);
      for (const b of spans.slice(i + 1)) {
        if (a.top >= b.bottom || b.top >= a.bottom) continue;
        expect.soft(a.right <= b.left || b.right <= a.left, a.name + " overlaps " + b.name).toBe(true);
      }
    }
    expect.soft(await textOutside(bar)).toEqual([]);
    for (const text of ["Requests each", "Monthly cost, max"]) {
      expect.soft((await bar.getByText(text, { exact: true }).boundingBox())!.height, `${text} is one line`).toBeLessThan(20);
    }
    expect.soft((await total(page).boundingBox())!.height, "the total is one line").toBeLessThan(40);

    // Cards and the side panel.
    const inspector = page.getByTestId("inspector");
    const panelFits = async (what: string) => {
      expect.soft(await textOutside(inspector), `${what}: text inside the panel`).toEqual([]);
      for (const section of await inspector.locator("section").all()) {
        expect.soft(await textOutside(section), `${what}: text inside its box`).toEqual([]);
      }
    };
    await panelFits("summary");
    for (const s of CATALOG) {
      const node = page.locator(`.react-flow__node[data-id="${s.id}"]`);
      const row = node.getByTestId("node-cost").locator("..");
      expect.soft(await textOutside(row), `${s.name} card`).toEqual([]);
      await inspector.getByRole("button", { name: s.name }).first().click();
      await expect(inspector.getByRole("heading", { name: s.name, exact: true })).toBeVisible();
      await panelFits(s.name);
      if (s.id === "gemini-flash") await page.screenshot({ path: `test-results/largest-gemini-${width}.png` });
      await page.getByRole("button", { name: "Close" }).click();
    }
  });
}

test("a very large cost is shortened everywhere, with the exact amount in its title", async ({ page }) => {
  await page.goto("/app");
  const project = { ...largestStack, workload: { ...WORKLOAD_MAX, dau: 1_000_000 }, nodes: [...largestStack.nodes.filter((n) => n.id === "gemini-flash"), source], edges: [feed("gemini-flash")] };
  await page.evaluate((p) => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
  await page.reload();

  // 1M DAU × 10,000 calls × 30 days × 2M tokens = 600,000T tokens each way: × $1.50/M in + × $7.50/M out.
  const exact = "$5,400,000,000,000.00";
  for (const cost of [total(page), page.getByTestId("summary-total"), page.getByTestId("node-cost")]) {
    await expect(cost).toHaveText("$5.4T");
    await expect(cost.getByTitle(exact)).toBeVisible();
  }

  const inspector = page.getByTestId("inspector");
  await inspector.getByRole("button", { name: /Gemini/ }).click();
  await expect(page.getByTestId("node-summary").getByTitle(exact)).toHaveText("$5.4T");
  const formula = page.getByLabel("Where this number comes from");
  await expect(formula.getByTitle("$900,000,000,000.00")).toHaveText("$900B");
  await expect(formula.getByTitle("$4,500,000,000,000.00")).toHaveText("$4.5T");
  await expect(formula.getByTitle(exact)).toHaveText("$5.4T");

  // 1M DAU × 100,000 requests × 30 days × $0.60/M = $1.8M. The $20 credit offsets the Pro fee.
  await page.getByRole("button", { name: "Add Backend" }).click();
  // The existing edge covers the source handle. Supply its second line in the saved canvas.
  await page.evaluate(() => {
    const key = "stackplanner:project";
    const saved = JSON.parse(localStorage.getItem(key)!);
    saved.edges.push({ id: "backend", source: "input", target: saved.nodes.at(-1).id });
    localStorage.setItem(key, JSON.stringify(saved));
  });
  await page.reload();
  await card(page, "backend").click();
  await page.getByRole("combobox", { name: "Service" }).selectOption("vercel-functions");
  await page.getByRole("radio", { name: /Pro/ }).click();
  await page.getByRole("button", { name: "Close" }).click();

  const breakdown = page.getByLabel("Where the total comes from");
  const row = (label: RegExp) => breakdown.getByText(label).locator("xpath=ancestor::div[1]");
  const infra = "$1,800,000.00";
  for (const [container, shown, title] of [
    [inspector.getByRole("button", { name: /Gemini/ }), "$5.4T", exact],
    [inspector.getByRole("button", { name: /Vercel Functions/ }), "$1.8M", infra],
    [row(/^AI:/), "$5.4T", exact],
    [row(/^Vercel Functions$/), "$1.8M", infra],
    [row(/^Total$/), "$5.4T", "$5,400,001,800,000.00"],
  ] as const) {
    const amount = container.getByText(/^\$/);
    await expect(amount).toHaveText(shown);
    await expect(amount).toHaveAttribute("title", title);
  }
});

test("a flat monthly plan isn't called pay for what you use", async ({ page }) => {
  await page.goto("/app");
  await page.evaluate((p) => localStorage.setItem("stackplanner:project", JSON.stringify(p)), studyBuddy(5_000));
  await page.reload();
  await page.locator('.react-flow__node[data-id="web"]').click({ position: { x: 100, y: 50 } });
  await page.getByRole("radio", { name: /Pro/ }).click();
  await expect(page.getByTestId("node-summary")).toContainText("Flat monthly price");
  await page.locator('.react-flow__node[data-id="api"]').click({ position: { x: 100, y: 50 } });
  await page.getByRole("radio", { name: /Paid/ }).click();
  await expect(page.getByTestId("node-summary")).toContainText("Pay for what you use");
});

for (const [name, project] of [["nine parts", nineParts], ["Study buddy", studyBuddy(5000)]] as const) {
  test(`card, spoken name, summary and details agree for ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.evaluate(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
    await page.goto("/app");
    const panel = page.getByTestId("inspector");
    await expect(panel.locator("li")).toHaveCount(project.nodes.length);
    const writes = await page.evaluateHandle(() => {
      let count = 0;
      const save = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "stackplanner:project") count++;
        save.call(this, key, value);
      };
      return () => count;
    });
    let sum = 0;
    for (const [i, part] of project.nodes.entries()) {
      const node = page.locator(`.react-flow__node[data-id="${part.id}"]`);
      const price = (await node.getByTestId("node-cost").innerText()).split(" ")[0];
      const percent = (await node.locator('[data-row="status"]').innerText()).match(/[\d<]+%/)?.[0];
      const spoken = await node.getAttribute("aria-label");
      expect(spoken).toContain(price.slice(1) + " dollars a month");
      if (percent) expect(spoken).toContain(percent.replace("%", " percent full").replace("<", "less than "));
      const row = panel.locator("li").nth(i);
      const exact = price.includes(".") ? price : price + ".00";
      sum += Number(price.slice(1).replaceAll(",", ""));
      await expect(row).toContainText(exact);
      await expect(row).toContainText(percent ?? "cost only");
      await row.getByRole("button").click();
      const details = page.getByTestId("node-summary");
      await expect(details).toContainText(exact);
      if (percent) await expect(details).toContainText(percent);
      else await expect(details).not.toContainText("%");
      await panel.getByRole("button", { name: "Close" }).click();
    }
    const total = sum.toLocaleString("en-US", { style: "currency", currency: "USD" });
    await expect(page.getByTestId("summary-total")).toHaveText(total);
    await expect(page.getByTestId("total-cost")).toHaveText(total.replace(/\.00$/, ""));
    expect(await writes.evaluate(count => count())).toBe(0);
  });
}

test("a routed AI call count and fixed unit prices explain the total", async ({ page }) => {
  const ai = { ...source, id: "ai", kind: "llm", service: "gemini-flash", price: 8, units: 3, x: 0 };
  const project = { ...nineParts, nodes: [source, ai], edges: [{ ...feed("ai"), calls: 0.01 }] };
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
  await page.goto("/app");
  const breakdown = page.getByLabel("Where the total comes from");
  await expect(breakdown).toContainText("AI: 6M calls");
  await expect(breakdown.getByText("$24.00")).toHaveCount(2);
});

test("the AI controls, routed formulas and source fit at 1100 × 800", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), studyBuddy(7200));
  await page.goto("/app");
  const panel = page.getByTestId("inspector");
  await panel.getByRole("button", { name: /Flashcard AI/ }).click();
  await expect(panel).toContainText("21,600 AI calls/day");
  await expect.soft(panel).not.toContainText("simulation bar", { timeout: 300 });
  expect(await panel.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0);
  await panel.getByRole("button", { name: "Close" }).click();
  await panel.getByRole("button", { name: /Postgres/ }).click();
  await expect(panel).toContainText("144,000 requests/day × 30 days × 0.0002 MB = 864 MB");
});

test("each AI limit preserves the draft and the last valid settings", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add LLM" }).click();
  await card(page, "llm").click();
  const panel = page.getByTestId("inspector");
  for (const [name, limit] of [["AI calls per user", "10,000"], ["Tokens in", "2,000,000"], ["Tokens out", "2,000,000"]]) {
    const field = panel.getByLabel(name);
    await field.fill("5M");
    await field.blur();
    await expect(field).toHaveValue("5M");
    await expect(field).toHaveAccessibleDescription(name + ": 0 to " + limit + ".");
    await expect(panel.getByRole("alert")).toHaveText(name + ": 0 to " + limit + ".");
    expect(await textOutside(panel)).toEqual([]);
    await field.fill(limit);
    await field.press("Enter");
    await expect(field).toHaveValue(limit);
    await expect(panel.getByRole("alert")).toHaveCount(0);
  }
});
