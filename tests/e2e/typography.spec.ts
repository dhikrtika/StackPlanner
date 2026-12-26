import { expect, test, type Page } from "@playwright/test";

const project = {
  version: 2,
  nodes: [
    { id: "web", kind: "frontend", label: "Website", x: 30, y: 80, service: "vercel", plan: "free" },
    { id: "api", kind: "backend", label: "API", x: 310, y: 80, service: "render", plan: "free" },
    { id: "db", kind: "database", label: "Database", x: 30, y: 345, service: "supabase", plan: "free" },
    { id: "ai", kind: "llm", label: "Assistant", x: 310, y: 345, service: "gemini-flash", plan: "paid" },
  ],
  edges: ["api", "db", "ai"].map(target => ({ id: target, source: "web", target })),
  workload: { dau: 7200, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
};

test("builder text uses Hanken Grotesk at 12px or larger before canvas zoom", async ({ page }) => {
  await page.addInitScript((p) => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
  await page.goto("/app");
  const cards = page.getByTestId("canvas-card");
  await expect(cards).toHaveCount(4);
  await expect(cards.filter({ hasText: "API" })).toHaveAttribute("data-status", "warn");
  const database = cards.filter({ hasText: "Database" });
  await expect(database).toHaveAttribute("data-status", "over");
  await database.click();
  await expect(page.getByRole("combobox", { name: "Service" })).toHaveValue("supabase");

  const labels = await checkFonts(page);
  expect(labels).toContain("StackPlanner");
  expect(labels).toContain("Database");
  expect(labels).toContain("Daily active users");
});

test("two-line palette buttons have room for both labels", async ({ page }) => {
  await page.goto("/app");
  const buttons = page.getByRole("button", { name: /^Add / });
  await expect(buttons).toHaveCount(4);
  for (const button of await buttons.all()) await expect(button).toHaveCSS("height", "44px");
});

test("notice and Share error and ready states use readable Hanken Grotesk", async ({ page }) => {
  let retry = false;
  let respond!: () => void;
  const pending = new Promise<void>(resolve => { respond = resolve; });
  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    // Stand in for the Next server action. No POST reaches the server.
    await pending;
    const result = retry ? { ok: true, id: "Abcd1234" } : { ok: false, reason: "server" };
    return route.fulfill({
      contentType: "text/x-component",
      body: `0:{"a":"$1","f":""}\n1:${JSON.stringify(result)}\n`,
    });
  });
  await page.addInitScript(() => localStorage.setItem("stackplanner:project", "broken"));
  await page.goto("/app");
  const notice = page.getByRole("status").filter({ hasText: "backed it up" });
  await expect(notice).toBeVisible();
  expect(await checkFonts(page)).toContain("Dismiss");
  await notice.getByRole("button").click();
  await expect(notice).toBeHidden();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const busy = page.getByRole("button", { name: "Sharing…" });
  await expect(busy).toBeDisabled();
  expect.soft(await busy.evaluate(el => {
    const { backgroundColor, color } = getComputedStyle(el);
    return [backgroundColor, color];
  })).toEqual(["rgb(229, 234, 231)", "rgb(78, 90, 84)"]);
  respond();
  const header = (await page.getByRole("banner").boundingBox())!;
  const checkPanel = async (text: RegExp) => {
    const panel = page.getByText(text).locator("..");
    await expect(panel).toBeVisible();
    expect.soft((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height);
    expect.soft(await panel.evaluate(el => getComputedStyle(el).padding)).toBe("12px");
  };
  await expect(page.getByText(/The share service had a problem/)).toBeVisible();
  await checkPanel(/The share service had a problem/);
  expect(await checkFonts(page)).toContain("Retry");
  retry = true;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByLabel("Share link")).toHaveValue(/\/p\/Abcd1234$/);
  await checkPanel(/Read-only link ready/);
  expect(await checkFonts(page)).toContain("Read-only link ready");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByLabel("Share link")).toBeHidden();
});

async function checkFonts(page: Page) {
  const labels = await page.evaluate(async () => {
    await document.fonts.ready;
    document.querySelectorAll("[data-font-check]").forEach(el => el.removeAttribute("data-font-check"));
    const labels: string[] = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (!el.checkVisibility() || !el.getClientRects().length) continue;
      const text = el instanceof HTMLInputElement && el.type === "text" ? el.value :
        el instanceof HTMLSelectElement ? el.selectedOptions[0].text :
        [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join("").trim();
      if (!text) continue;
      el.setAttribute("data-font-check", String(labels.length));
      labels.push(text);
    }
    return labels;
  });
  // Chromium reports the actual glyph fonts, even when a declared family falls back.
  const session = await page.context().newCDPSession(page);
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  const { root } = await session.send("DOM.getDocument");
  const { nodeIds } = await session.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "[data-font-check]" });
  expect(nodeIds).toHaveLength(labels.length);
  const failures: string[] = [];
  for (const [index, nodeId] of nodeIds.entries()) {
    const { fonts } = await session.send("CSS.getPlatformFontsForNode", { nodeId });
    const { computedStyle } = await session.send("CSS.getComputedStyleForNode", { nodeId });
    const size = computedStyle.find(s => s.name === "font-size")!.value;
    if (parseFloat(size) < 12 || !fonts.length || fonts.some(f => f.familyName !== "Hanken Grotesk")) {
      failures.push(`${labels[index]}: ${size} ${fonts.map(f => f.familyName)}`);
    }
  }
  await session.detach();
  expect(failures).toEqual([]);
  return labels;
}

for (const [url, heading] of [["/", "StackPlanner"], ["/p/not-a-valid-id", "Shared canvas not found"]]) {
  test(`readable type and primary link on ${url}`, async ({ page }) => {
    await page.goto(url);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    expect(await checkFonts(page)).toContain(heading);
    const link = page.getByRole("link", { name: /^Start/ });
    await expect(link).toHaveCSS("background-color", "rgb(22, 32, 28)");
    await expect(link).toHaveCSS("color", "rgb(255, 255, 255)");
  });
}

test("card titles scale with their status and cost", async ({ page }) => {
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
  await page.goto("/app");
  const title = page.getByTestId("canvas-card").getByText("Website", { exact: true });
  for (const root of [16, 32]) {
    await page.evaluate(size => { document.documentElement.style.fontSize = size + "px"; }, root);
    expect(await title.evaluate(el => [el, el.nextElementSibling!, el.nextElementSibling!.nextElementSibling!].map(item => {
      const style = getComputedStyle(item);
      return [parseFloat(style.fontSize), parseFloat(style.lineHeight)];
    }))).toEqual([[15, 18], [13, 17], [12, 16]].map(row => row.map(value => value * root / 16)));
  }
});

test("cards expose their labels and distinguish near and over in icon, percentage and level", async ({ page }) => {
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
  await page.goto("/app");
  for (const [label, color] of [["API, Server, near limit", "rgb(143, 78, 0)"], ["Database, SQL, over limit", "rgb(168, 45, 16)"]]) {
    const card = page.getByTestId("canvas-card").filter({ hasText: label.split(",")[0] });
    const percent = card.getByText(/^\d+%$/);
    await expect(percent).toBeVisible();
    expect.soft(await page.locator(".react-flow__node").filter({ has: card }).getAttribute("aria-label")).toContain(label);
    expect.soft(await percent.evaluate(el => [
      getComputedStyle(el.querySelector("svg")!).stroke,
      getComputedStyle(el).color,
      getComputedStyle(el.closest('[data-testid="canvas-card"]')!.querySelector('[data-testid="level"]')!).backgroundColor,
    ])).toEqual([color, color, color]);
  }
});

test("keyboard focus darkens just the connection", async ({ page }) => {
  const edges = [{ id: "link", source: "web", target: "api" }];
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), { ...project, edges });
  await page.goto("/app");
  await page.keyboard.press("Tab");
  const edge = page.locator(".react-flow__edge");
  await edge.focus();
  await expect(edge).toBeFocused();
  await expect(edge.locator(".react-flow__edge-path")).toHaveCSS("stroke", "rgb(22, 32, 28)");
  expect(await edge.evaluate(el => getComputedStyle(el).outlineStyle)).toBe("none");
});
