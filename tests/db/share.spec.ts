import { expect, test } from "@playwright/test";

// Live share flow: needs the Supabase project from .env.local. Run with `npm run test:db`.

test("share a canvas, open the link, then duplicate it back into the builder", async ({ page, context }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add Frontend" }).click();
  await page.getByRole("button", { name: "Add LLM" }).click();
  await expect(page.getByTestId("canvas-card")).toHaveCount(2);

  await page.getByRole("button", { name: "Share" }).click();
  const link = page.getByRole("textbox", { name: "Share link" });
  await expect(link).toBeVisible({ timeout: 15_000 });
  const url = await link.inputValue();
  expect(url).toMatch(/\/p\/[A-Za-z0-9]{8}$/);

  // Open the link in a second tab (same browser, so it shares localStorage with the builder tab).
  const viewer = await context.newPage();
  await viewer.goto(url);
  await expect(viewer.getByText("Read-only")).toBeVisible();
  await expect(viewer.getByTestId("canvas-card")).toHaveCount(2);

  // Change the local canvas, then duplicate: the shared version must replace it.
  await page.getByRole("button", { name: "Add Database" }).click();
  await expect(page.getByTestId("canvas-card")).toHaveCount(3);

  await viewer.getByRole("button", { name: "Duplicate & edit" }).click();
  await expect(viewer).toHaveURL(/\/app$/);
  await expect(viewer.getByRole("status")).toContainText("Copied from a shared link");
  await expect(viewer.getByTestId("canvas-card")).toHaveCount(2);

  await viewer.reload();
  await expect(viewer.getByTestId("canvas-card")).toHaveCount(2);
  const backup = await viewer.evaluate(() => localStorage.getItem("stackplanner:project-backup"));
  expect(JSON.parse(backup ?? "null")?.nodes).toHaveLength(3);
});

test("a share failure keeps the canvas and offers a retry", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add Backend" }).click();

  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Share" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't reach the server" })).toBeVisible();
  await expect(page.getByTestId("canvas-card")).toHaveCount(1);

  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("textbox", { name: "Share link" })).toBeVisible({ timeout: 15_000 });
});
