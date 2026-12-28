import { expect, test, type Locator } from "@playwright/test";
import { CATALOG } from "../../src/core/catalog";
import { DEFAULT_WORKLOAD, NODE_KIND_META } from "../../src/shared/constants";

// Linux already renders the wider text that we simulate on other platforms.
const summaryTextScale = process.platform === "linux" ? 1 : 1.04;

const nodes = CATALOG.map(({ id, kind }, i) => ({
  id, kind, label: NODE_KIND_META[kind].label, x: i * 240, y: 50, service: id, plan: "paid",
}));
const { dau, requestsPerUser, aiCallsPerUser, tokensIn, tokensOut } = DEFAULT_WORKLOAD;
const project = { version: 2, nodes, edges: [], workload: { dau, requestsPerUser, aiCallsPerUser, tokensIn, tokensOut } };

async function tooTight(labels: Locator, minimumSpare = 0, textScale = 1) {
  return labels.evaluateAll((elements, { minimumSpare, textScale }) => elements.filter(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return el.getBoundingClientRect().width - range.getBoundingClientRect().width * textScale < minimumSpare;
  }).map(el => el.textContent), { minimumSpare, textScale });
}

for (const [width, height] of [[1440, 900], [1100, 800]]) {
  test(`catalog labels and prices fit at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
    await page.goto("/app");
    const rows = page.getByTestId("inspector").getByRole("listitem").getByRole("button");
    await expect(rows).toHaveCount(nodes.length);
    await page.evaluate(() => document.fonts.ready);
    const summary = rows.locator("span > span").filter({ hasText: / · / });
    await expect(summary).toHaveCount(nodes.length);
    expect.soft(await tooTight(summary, 6, summaryTextScale)).toEqual([]);
    for (const service of CATALOG) {
      const row = rows.filter({ hasText: service.name + " · " });
      await expect(row).toContainText(service.paidPlan.name);
      if (!service.freePlan) continue;
      await row.click();
      const choices = page.getByRole("radio");
      await expect(choices).toHaveCount(2);
      for (const selected of [1, 0]) {
        if (selected === 0) await choices.first().click();
        await expect(choices.nth(selected)).toBeChecked();
        for (const forcedColors of ["none", "active"] as const) {
          await page.emulateMedia({ forcedColors });
          expect.soft(await tooTight(choices.locator("span")), `${service.name}, forced colors ${forcedColors}`).toEqual([]);
        }
      }
      await page.emulateMedia({ forcedColors: "none" });
      await page.getByRole("button", { name: "Close", exact: true }).click();
    }
    await expect(summary).toHaveCount(nodes.length);
    expect.soft(await tooTight(summary, 6, summaryTextScale)).toEqual([]);
  });
}

test("forced colors keep a distinct border on the selected plan", async ({ page }) => {
  await page.setViewportSize({ width: 800 + 350 * nodes.length, height: 900 });
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
  await page.goto("/app");
  await page.getByTestId("canvas-card").first().click();
  const borders = () => page.getByRole("radio").evaluateAll(buttons => buttons.map(el => getComputedStyle(el).borderTopWidth));
  await expect(page.getByRole("radio")).toHaveCount(2);
  expect(await borders()).toEqual(["1px", "1px"]);
  await page.emulateMedia({ forcedColors: "active" });
  expect.soft(await borders()).toEqual(["1px", "2px"]);
  await page.getByRole("radio").first().click();
  expect(await borders()).toEqual(["2px", "1px"]);
});

test("empty canvas title and slider use the card and track styles", async ({ page }) => {
  await page.goto("/app");
  const title = page.getByText("Your canvas is empty");
  await expect(title).toBeVisible();
  expect.soft(await title.evaluate(el => {
    const { fontSize, lineHeight, fontWeight } = getComputedStyle(el);
    return [fontSize, lineHeight, fontWeight];
  })).toEqual(["15px", "20px", "600"]);
  const bars = page.getByRole("slider").locator("..").locator(":scope > div");
  expect.soft(await bars.evaluateAll(items => items.map(el => {
    const { backgroundColor, borderRadius } = getComputedStyle(el);
    return [backgroundColor, borderRadius];
  }))).toEqual([["rgb(214, 220, 216)", "2px"], ["rgb(22, 32, 28)", "2px"]]);
});

test("keyboard outlines are visible around complete controls", async ({ page }) => {
  await page.goto("/app");
  await page.keyboard.press("Tab");
  const zoom = page.getByRole("button", { name: "Zoom In" });
  const field = page.getByRole("textbox", { name: "Daily users", exact: true });
  const link = page.getByRole("link", { name: /React Flow/ });
  for (const control of [page.getByRole("button", { name: "Share", exact: true }), page.getByLabel("Requests each"), field, zoom, link]) {
    await control.focus();
    await expect(control).toBeFocused();
    const ring = control;
    expect.soft(await ring.evaluate(el => getComputedStyle(el).outline)).toBe("2px solid rgb(22, 32, 28)");
  }
  expect.soft(await link.evaluate(el => {
    const bounds = el.closest(".react-flow")!.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return Math.min(bounds.right - rect.right, bounds.bottom - rect.bottom) >=
      parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
  })).toBe(true);
  await field.focus();
  expect.soft(await field.evaluate(el => getComputedStyle(el).outlineStyle)).toBe("solid");
  await zoom.focus();
  expect.soft(await zoom.evaluate(el => Number(getComputedStyle(el).zIndex))).toBeGreaterThan(0);
  for (let i = 0; i < 6 && await zoom.isEnabled(); i++) await zoom.click();
  await expect(zoom).toBeDisabled();
  await expect(zoom).toHaveCSS("opacity", "1");
  const icon = zoom.locator("svg");
  expect.soft(await icon.evaluate(el => getComputedStyle(el).fillOpacity)).toBe("1");
  expect.soft(await icon.evaluate(el => getComputedStyle(el).opacity)).toBe("1");
  expect.soft(await icon.evaluate(el => getComputedStyle(el).fill)).toBe("rgb(78, 90, 84)");
});
