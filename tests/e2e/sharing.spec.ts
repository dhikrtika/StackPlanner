import { expect, test, type Page } from "@playwright/test";
import { defaults } from "../canvases";

const link = (page: Page) => page.getByRole("textbox", { name: "Share link" });
const share = (page: Page) => page.getByRole("button", { name: "Share", exact: true }).click();
const cards = (page: Page) => page.getByTestId("canvas-card");

async function shareFrontend(page: Page) {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add Frontend" }).click();
  await share(page);
  await expect(link(page)).toBeVisible();
  return link(page).inputValue();
}

test("Copy writes the displayed link and shows Copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const url = await shareFrontend(page);
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
});

test("clipboard refusal leaves Copy and a selectable link", async ({ page }) => {
  const url = await shareFrontend(page);
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      document.body.dataset.refused = "true";
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  const copy = page.getByRole("button", { name: "Copy", exact: true });
  await copy.click();
  await expect(page.locator("body")).toHaveAttribute("data-refused", "true");
  await link(page).focus();
  expect(await link(page).evaluate((input: HTMLInputElement) =>
    input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0)
  )).toBe(url);
  await expect(copy).toBeVisible();
  await expect(page.getByRole("button", { name: "Copied" })).toHaveCount(0);
});

test("offline sharing keeps the canvas and Retry shares it when online", async ({ page, context }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add Backend" }).click();
  await context.setOffline(true);
  await share(page);
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't reach the server" })).toBeVisible();
  await expect(cards(page)).toHaveAttribute("data-kind", "backend");
  await context.setOffline(false);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(link(page)).toHaveValue(/\/p\/[A-Za-z0-9]{8}$/);
  await page.goto(await link(page).inputValue());
  await expect(cards(page)).toHaveAttribute("data-kind", "backend");
});

test("Try again shows another failure and then the recovered canvas", async ({ page, request }, info) => {
  const id = "Retry123";
  const data = {
    version: 1,
    nodes: [{ id: "api", kind: "backend", label: "Recovered API", x: 0, y: 0 }],
    edges: [],
  };
  const seed = await request.put(`${info.config.metadata.fakeURL}/fixture`, { data: { id, data, failures: 2 } });
  expect(seed.ok()).toBe(true);
  await page.goto(`/p/${id}`);
  const error = page.getByRole("heading", { name: "Couldn't load this canvas" });
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(error).toBeVisible();
  // Wait for a fresh response so the original error cannot satisfy the assertion.
  const read = page.waitForResponse(response => new URL(response.url()).pathname === `/p/${id}`, { timeout: 5000 });
  await retry.click();
  await (await read).finished();
  await expect(error).toBeVisible();
  await retry.click();
  await expect(cards(page)).toContainText("Recovered API");
  await expect(error).toBeHidden();
});

test("a missing valid ID offers a new canvas", async ({ page }) => {
  await page.goto("/p/Miss1234");
  await expect(page.getByRole("heading", { name: "Shared canvas not found" })).toBeVisible();
  await page.getByRole("link", { name: "Start a new canvas" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText("Your canvas is empty")).toBeVisible();
});

test("Duplicate & edit backs up the previous canvas and persists the copy", async ({ page }) => {
  const url = await shareFrontend(page);
  await page.getByRole("button", { name: "Add Database" }).click();
  const saved = () => page.evaluate(() => localStorage.getItem("stackplanner:project"));
  await expect.poll(async () => JSON.parse((await saved()) ?? "{}").nodes).toHaveLength(2);
  const previous = await saved();
  await page.goto(url);
  await expect(page.getByText("Read-only")).toBeVisible();
  await expect(cards(page)).toHaveAttribute("data-kind", "frontend");
  await expect(page.getByRole("button", { name: /^Add / })).toHaveCount(0);
  await cards(page).click();
  await page.keyboard.press("Delete");
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Duplicate & edit" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("button", { name: "Add Database" })).toBeEnabled();
  await expect(cards(page)).toHaveAttribute("data-kind", "frontend");
  await page.reload();
  await expect(cards(page)).toHaveAttribute("data-kind", "frontend");
  expect(await page.evaluate(() => localStorage.getItem("stackplanner:project-backup"))).toBe(previous);
});

test("sharing and duplicating preserves the entire saved project", async ({ page, browser }) => {
  const project = {
    ...defaults,
    name: "Checkout traffic",
    workload: { ...defaults.workload, dau: 7200, requestsPerUser: 35, peakFactor: 2 },
    targets: { maxPercent: 75, maxCost: 120, noSinglePoint: true },
    nodes: [
      { id: "web", kind: "frontend", label: "Shop", x: 40, y: 40, service: "vercel", plan: "paid" },
      { id: "api", kind: "server", label: "Checkout", x: 440, y: 100, service: "render", plan: "free" },
    ],
    edges: [{ id: "orders", source: "web", target: "api", calls: 3, label: "Order requests" }],
  };
  const saved = (tab: Page) => tab.evaluate(() => JSON.parse(localStorage.getItem("stackplanner:project") ?? "null"));
  await page.goto("/");
  await page.evaluate(data => localStorage.setItem("stackplanner:project", JSON.stringify(data)), project);
  await page.goto("/app");
  await expect(cards(page)).toHaveCount(2);
  const original = await saved(page);
  expect(original).toEqual(project);
  await share(page);
  await expect(link(page)).toBeVisible();

  // The recipient starts with no local copy that could mask a failed import.
  const viewer = await browser.newPage();
  try {
    await viewer.goto(await link(page).inputValue());
    await expect(viewer.getByText("Read-only")).toBeVisible();
    await expect(viewer.locator(".react-flow__edge-path")).toBeVisible();
    await viewer.getByRole("button", { name: "Duplicate & edit" }).click();
    await expect(viewer).toHaveURL(/\/app$/);
    await expect(cards(viewer)).toHaveCount(2);
    expect(await saved(viewer)).toEqual(original);
  } finally {
    await viewer.close();
  }
});

test("a shared link opens the same parts in a fresh browser context", async ({ page, browser }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add Frontend" }).click();
  await page.getByRole("button", { name: "Add Database" }).click();
  await expect(cards(page)).toHaveCount(2);
  await share(page);
  await expect(link(page)).toHaveValue(/\/p\/[A-Za-z0-9]{8}$/);
  const viewer = await browser.newPage();
  try {
    await viewer.goto(await link(page).inputValue());
    await expect(viewer.getByText("Read-only")).toBeVisible();
    await expect(cards(viewer)).toHaveCount(2);
    await expect(viewer.locator('[data-testid="canvas-card"][data-kind="frontend"]')).toBeVisible();
    await expect(viewer.locator('[data-testid="canvas-card"][data-kind="database"]')).toBeVisible();
  } finally {
    await viewer.close();
  }
});
