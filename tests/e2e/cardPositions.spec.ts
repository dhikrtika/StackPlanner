import { expect, test, type Page } from "@playwright/test";
import { defaults, feed, source } from "../canvases";

const key = "stackplanner:project";
const project = {
  version: 3, name: defaults.name, targets: defaults.targets,
  nodes: [
    { ...source, x: 1040, y: 960 },
    { ...source, id: "api", kind: "server", label: "API", x: 1240, y: 960 },
    { ...source, id: "db", kind: "sql", label: "Database", x: 1040, y: 1050 },
  ],
  edges: [feed("api"), { id: "query", source: "api", target: "db" }], workload: defaults.workload,
};
const original = JSON.stringify(project);
const saved = (page: Page) => page.evaluate(k => localStorage.getItem(k), key);
const card = (page: Page, id: string) => page.locator('.react-flow__node[data-id="' + id + '"]:visible');
const view = (page: Page) => page.locator(".react-flow__viewport:visible").evaluate(el => getComputedStyle(el).transform);
const positions = (page: Page) => page.locator(".react-flow__node:visible").evaluateAll(nodes => nodes.map(el => {
  const m = new DOMMatrix(getComputedStyle(el).transform);
  return [m.e, m.f];
}));
const spread = [[1040, 960], [1390, 960], [1040, 1126]];

async function open(page: Page) {
  await page.goto("/");
  await page.evaluate(([k, text]) => localStorage.setItem(k, text), [key, original]);
  await page.goto("/app");
  await expect.poll(() => positions(page)).toEqual(spread);
  await expectFit(page);
}

async function expectFit(page: Page) {
  for (const n of project.nodes) await expect(card(page, n.id)).toBeInViewport({ ratio: 1 });
  const before = await view(page);
  await page.getByRole("button", { name: "Fit View" }).click();
  expect(await view(page)).toBe(before);
}

async function shot(page: Page, name: string) {
  if (!process.env.POSITION_SHOTS) return;
  await page.mouse.move(1, 1);
  await page.screenshot({ path: process.env.POSITION_SHOTS + "/" + name + ".png" });
}

async function drag(page: Page, id: string, dx: number, dy: number, release = true) {
  const { x, y } = (await card(page, id).boundingBox())!;
  await page.mouse.move(x + 40, y + 30);
  await page.mouse.down();
  await page.mouse.move(x + 40 + dx, y + 30 + dy, { steps: 4 });
  if (release) await page.mouse.up();
}

test("spread is display-only through reload, zoom, edits, fake sharing and duplicate", async ({ page }) => {
  await open(page);
  await shot(page, "opened");
  await page.getByRole("button", { name: "Zoom Out" }).click();
  expect(await saved(page)).toBe(original);
  const zoomed = await view(page);
  const users = page.getByRole("textbox", { name: "Daily users" });
  await users.fill("2100");
  await users.press("Enter");
  const edited = original.replace('"dau":1000', '"dau":2100');
  expect(await saved(page)).toBe(edited);
  expect(await view(page)).toBe(zoomed);
  await page.reload();
  await expectFit(page);
  expect(await saved(page)).toBe(edited);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const link = page.getByLabel("Share link");
  await expect(link).toBeVisible();
  expect(await saved(page)).toBe(edited);
  await page.goto(await link.inputValue());
  await expect.poll(() => positions(page)).toEqual(spread);
  await expectFit(page);
  await page.getByRole("button", { name: "Duplicate & edit" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expectFit(page);
  expect(await saved(page)).toBe(edited);
});

test("dropping and removing a part keeps the others and the view in place", async ({ page }) => {
  await open(page);
  const before = await view(page);
  const canvas = page.getByTestId("canvas");
  const bounds = (await canvas.boundingBox())!;
  const api = (await card(page, "api").boundingBox())!;
  await page.getByRole("button", { name: "Add Database" }).dragTo(canvas, {
    targetPosition: { x: api.x - bounds.x + 50, y: api.y - bounds.y + 100 },
  });
  await expect.poll(() => positions(page)).toEqual([...spread, [1390, 1126]]);
  expect(await saved(page)).toContain(JSON.stringify(project.nodes).slice(1, -1));
  expect(await view(page)).toBe(before);
  await page.locator(".react-flow__node").last().click();
  await page.keyboard.press("Delete");
  await expect.poll(() => positions(page)).toEqual(spread);
  expect(await saved(page)).toBe(original);
});

test("two quick releases save the displayed canvas once each and keep the view", async ({ page }) => {
  await open(page);
  const before = await view(page);
  const writes = await page.evaluateHandle(k => {
    const writes: string[] = [];
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, text) {
      if (name === k) writes.push(text);
      write.call(this, name, text);
    };
    return writes;
  }, key);
  await drag(page, "db", 90, 50);
  const moved = original.replace('"x":1240', '"x":1390').replace('"y":1050', '"y":1176');
  expect(await saved(page)).toBe(moved);
  await shot(page, "moved");
  await drag(page, "db", 265, 30);
  const snapped = moved.replace('"x":1040,"y":1176', '"x":1390,"y":1206');
  expect(await writes.jsonValue()).toEqual([moved, snapped]);
  expect(await saved(page)).toBe(snapped);
  expect(await view(page)).toBe(before);
  await shot(page, "snapped");
  await page.reload();
  await expectFit(page);
  expect(await saved(page)).toBe(snapped);
  await shot(page, "reloaded");
});

test("reload in a drag saves the unsnapped point and spreads it only on screen", async ({ page }) => {
  await open(page);
  await drag(page, "api", -250, 30, false);
  expect(await saved(page)).toBe(original);
  await page.reload();
  await expectFit(page);
  const interrupted = original.replace('"x":1240,"y":960', '"x":1140,"y":990').replace('"y":1050', '"y":1126');
  expect(await saved(page)).toBe(interrupted);
  await expect.poll(() => positions(page)).toEqual([[1040, 960], [1390, 990], [1040, 1126]]);
});

test("a refused release preserves the original text and retries the snapped result", async ({ page }) => {
  await open(page);
  const restore = await page.evaluateHandle(k => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, text) {
      if (name === k) throw new DOMException("Full", "QuotaExceededError");
      write.call(this, name, text);
    };
    return () => { Storage.prototype.setItem = write; };
  }, key);
  await drag(page, "db", 90, 50);
  await expect(page.getByText(/Couldn't save/)).toBeVisible();
  expect(await saved(page)).toBe(original);
  await restore.evaluate(reset => reset());
  await card(page, "api").click();
  expect(await saved(page)).toBe(original.replace('"x":1240', '"x":1390').replace('"y":1050', '"y":1176'));
});
