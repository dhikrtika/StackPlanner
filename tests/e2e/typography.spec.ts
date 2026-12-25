import { expect, test, type Page } from "@playwright/test";

const project = {
  version: 2,
  nodes: [
    { id: "web", kind: "frontend", label: "Website", x: 30, y: 80, service: "vercel", plan: "free" },
    { id: "api", kind: "backend", label: "API", x: 310, y: 80, service: "render", plan: "free" },
    { id: "db", kind: "database", label: "Database", x: 30, y: 345, service: "supabase", plan: "free" },
    { id: "ai", kind: "llm", label: "Assistant", x: 310, y: 345, service: "gemini-flash", plan: "paid" },
  ],
  edges: [],
  workload: { dau: 7200, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
};

test("builder text uses Hanken Grotesk at 12px or larger before canvas zoom", async ({ page }) => {
  await page.addInitScript((p) => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
  await page.goto("/app");
  const cards = page.getByTestId("canvas-card");
  await expect(cards).toHaveCount(4);
  await expect(cards.filter({ hasText: "API" })).toHaveAttribute("data-status", "warn");
  const database = cards.filter({ hasText: "Supabase" });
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
  await page.route("**/*", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    // Stand in for the Next server action. No POST reaches the server.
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
  await expect(page.getByText(/The share service had a problem/)).toBeVisible();
  expect(await checkFonts(page)).toContain("Retry");
  retry = true;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByLabel("Share link")).toHaveValue(/\/p\/Abcd1234$/);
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
