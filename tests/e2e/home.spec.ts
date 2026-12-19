import { expect, test } from "@playwright/test";

test("home page loads", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "StackPlanner" })).toBeVisible();
  await page.screenshot({ path: "test-results/home.png" });
});
