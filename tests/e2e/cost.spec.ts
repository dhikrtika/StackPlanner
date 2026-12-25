import { expect, test, type Page } from "@playwright/test";

const card = (page: Page, kind: string) => page.locator(`[data-testid="canvas-card"][data-kind="${kind}"]`);
const total = (page: Page) => page.getByTestId("total-cost");
const dauInput = (page: Page) => page.getByRole("textbox", { name: "Daily active users" });

async function setDau(page: Page, value: string) {
  await dauInput(page).fill(value);
  await dauInput(page).press("Enter");
}

test("pick a service, scale traffic, find the bottleneck and switch plan", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add Database" }).click();

  // A new block is unconfigured until a service is picked; the button opens the inspector's picker.
  await expect(card(page, "database")).toHaveAttribute("data-status", "unconfigured");
  await card(page, "database").getByRole("button", { name: "Pick a service" }).click();
  const service = page.getByRole("combobox", { name: "Service" });
  await expect(service).toBeFocused();
  await service.selectOption("supabase");

  await expect(card(page, "database")).toContainText("Supabase · Free");
  await expect(card(page, "database")).toHaveAttribute("data-status", "calm");
  await expect(total(page)).toHaveText("$0.00");

  // 5,000 DAU × 20 requests × 30 days × 0.2 KB = 600 MB, over the 500 MB free limit.
  await setDau(page, "5k");
  await expect(dauInput(page)).toHaveValue("5,000");
  await expect(card(page, "database")).toHaveAttribute("data-status", "over");
  await expect(card(page, "database").getByTestId("bottleneck-badge")).toBeVisible();
  await expect(page.getByTestId("bottleneck-banner")).toHaveText(
    "Supabase Free runs out of database space first, at about 4,200 DAU",
  );
  await expect(page.getByTestId("breaking-label")).toHaveText("4.2k");
  await expect(total(page)).toHaveText("$25.00");
  await expect(page.getByLabel("Where this number comes from")).toContainText(
    "5,000 DAU × 20 requests × 30 days × 0.0002 MB = 600 MB",
  );
  await expect(page.getByRole("link", { name: /supabase\.com\/pricing/ })).toHaveAttribute(
    "href",
    "https://supabase.com/pricing",
  );

  // On Pro the 600 MB fits easily in the 8 GB included, so nothing is alarming any more.
  await page.getByRole("radio", { name: /Pro/ }).click();
  await expect(card(page, "database")).toContainText("Supabase · Pro");
  await expect(page.getByTestId("bottleneck-banner")).toBeHidden();
  await expect(total(page)).toHaveText("$25.00");

  // Closing the inspector shows the project summary.
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("inspector")).toContainText("Project summary");
  await expect(page.getByTestId("summary-total")).toHaveText("$25.00");

  // Everything survives a refresh.
  await page.reload();
  await expect(dauInput(page)).toHaveValue("5,000");
  await expect(card(page, "database")).toContainText("Supabase · Pro");
});

test("the log slider and the assumptions drive the AI cost", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add LLM" }).click();
  await card(page, "llm").getByRole("button", { name: "Pick a service" }).click();
  await page.getByRole("combobox", { name: "Service" }).selectOption("gemini-flash");

  // 1,000 DAU × 3 calls × 30 days = 90,000 calls: 72M tokens in × $1.50/M + 27M out × $7.50/M.
  await expect(total(page)).toHaveText("$310.50");
  await expect(card(page, "llm")).toContainText("No free tier · pay per token");

  // Halfway along the log slider is 10,000 DAU.
  await page.getByRole("slider", { name: /Daily active users/ }).fill("500");
  await expect(dauInput(page)).toHaveValue("10,000");
  await expect(total(page)).toHaveText("$3,105.00");

  await page.getByRole("textbox", { name: "AI calls/user" }).fill("1");
  await page.getByRole("textbox", { name: "AI calls/user" }).press("Enter");
  await expect(total(page)).toHaveText("$1,035.00");

  // Junk input is ignored and the last good value stays.
  await page.getByRole("textbox", { name: "tokens in" }).fill("lots");
  await page.getByRole("textbox", { name: "tokens in" }).press("Enter");
  await expect(page.getByRole("textbox", { name: "tokens in" })).toHaveValue("800");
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

test("labels, counts and the bottleneck badge stay readable", async ({ page }) => {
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

  const badge = (await card(page, "frontend").getByTestId("bottleneck-badge").boundingBox())!;
  const urlBar = (await card(page, "frontend").getByText("vercel.app").locator("..").boundingBox())!;
  expect(badge.y + badge.height, "badge sits above the URL bar").toBeLessThanOrEqual(urlBar.y);

  await expect(dauInput(page)).toHaveValue("1,000,000");
  const fitsInput = await dauInput(page).evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(fitsInput, "1,000,000 fits in the DAU box").toBe(true);
  const input = (await dauInput(page).boundingBox())!;
  const pencil = (await dauInput(page).locator("xpath=following-sibling::*[1]").boundingBox())!;
  expect(input.x + input.width).toBeLessThanOrEqual(pencil.x);

  // The free-tier line in "Where this number comes from" stays on one line, even at 1M DAU.
  for (const id of ["web", "api", "db", "cache"]) {
    await page.locator(`.react-flow__node[data-id="${id}"]`).click({ position: { x: 100, y: 12 } });
    const row = page.getByTestId("limit-row").first();
    await expect(row).toBeVisible();
    const height = await row.evaluate((el) => el.getBoundingClientRect().height);
    expect(height, `${id}: limit row is one line`).toBeLessThan(20);
  }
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
