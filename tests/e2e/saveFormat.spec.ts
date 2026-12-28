import { expect, test, type Page } from "@playwright/test";
import { full, looks, v1, v2 } from "../canvases";

async function open(page: Page, text: string) {
  await page.goto("/");
  await page.evaluate((text) => localStorage.setItem("stackplanner:project", text), text);
  await page.goto("/app");
}

const read = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("stackplanner:project")!));

test("repeated edge IDs draw a line to each target without changing the save", async ({ page }) => {
  const project = {
    version: 3, name: full.name, targets: full.targets,
    nodes: full.nodes.slice(0, 3).map(({ id, kind, label, service, plan }, i) =>
      ({ id, kind, label, service, plan, x: i ? 450 : 40, y: [200, 50, 350][i] })),
    edges: [full.edges[0], { ...full.edges[0], target: "loadBalancer", calls: 2 }],
    workload: full.workload,
  };
  const text = JSON.stringify(project);
  await open(page, text);
  const paths = page.locator(".react-flow__edge-path");
  await expect(paths).toHaveCount(2);
  for (const { target } of project.edges) {
    const handle = page.locator(`.react-flow__node[data-id="${target}"] .react-flow__handle-left`);
    await expect.poll(() => handle.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const paths = document.querySelectorAll<SVGPathElement>(".react-flow__edge-path");
      return Math.min(...Array.from(paths, path => {
        const end = path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM()!);
        return Math.hypot(end.x - box.x - box.width / 2, end.y - box.y - box.height / 2);
      }));
    }), { message: `Line ends at ${target}` }).toBeLessThan(10);
  }
  expect(await page.evaluate(() => localStorage.getItem("stackplanner:project"))).toBe(text);
});

for (const [i, text] of [v1, v2].entries()) {
  test(`version ${i + 1} preserves the original and spreads only the display`, async ({ page }) => {
    const old = JSON.parse(text);
    const displayedX = i ? [-11, 339, 689, 350, 700, 0] : [-11, 339, 689, 240];
    await open(page, text);
    const check = async () => {
      await expect(page.getByTestId("canvas-card")).toHaveCount(old.nodes.length);
      await expect(page.locator(".react-flow__edge")).toHaveCount(old.edges.length);
      const saved = await read(page);
      expect(saved.version).toBe(3);
      expect(saved.edges).toEqual(old.edges);
      for (const [i, { id, x, y, label }] of old.nodes.entries()) {
        expect(saved.nodes[i]).toMatchObject({ id, x: Math.round(x), y: Math.round(y), label });
        const part = page.locator(`.react-flow__node[data-id="${id}"]`);
        const pos = await part.evaluate((el) => {
          const matrix = new DOMMatrix(getComputedStyle(el).transform);
          return [matrix.e, matrix.f];
        });
        expect(pos).toEqual([displayedX[i], Math.round(y)]);
      }
      expect(await page.evaluate(() => localStorage.getItem("stackplanner:project-before-v3"))).toBe(text);
    };
    await check();
    await page.reload();
    await check();
  });
}

test("all kinds open with four palette choices and daily users at the editing limit", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page, JSON.stringify(full));
  const cards = page.getByTestId("canvas-card");
  await expect(cards).toHaveCount(16);
  expect(await cards.evaluateAll((els) => els.map((el) => el.getAttribute("data-kind")))).toEqual(looks);
  await expect(page.getByRole("button", { name: /^Add / })).toHaveCount(4);
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect(page.getByTestId("canvas").getByText(full.edges[0].label, { exact: true })).toHaveCount(0);
  const input = page.getByRole("textbox", { name: "Daily users" });
  await expect(input).toHaveValue("10,000,000");
  await input.focus();
  await input.blur();
  expect(await read(page)).toEqual(full);
  await input.fill("2000000");
  await input.press("Enter");
  await expect(input).toHaveValue("2,000,000");
  const slider = page.getByRole("slider");
  await slider.press("Home");
  await expect(input).toHaveValue("100");
  await slider.press("End");
  await expect(input).toHaveValue("10,000,000");
  expect(errors).toEqual([]);
});

test("refused before-v3 backup keeps the old text and shows the save warning", async ({ page }) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "stackplanner:project-before-v3") throw new DOMException("Full", "QuotaExceededError");
      write.call(this, key, value);
    };
  });
  await open(page, v1);
  await expect(page.getByRole("status")).toContainText("Couldn't save");
  await page.getByRole("button", { name: "Add Backend" }).click();
  expect(await page.evaluate(() => localStorage.getItem("stackplanner:project"))).toBe(v1);
});

test("newer saves show the refresh notice without consuming a queued import", async ({ page }) => {
  const text = ' {"version":4} ';
  await page.goto("/");
  await page.evaluate(([saved, pending]) => {
    localStorage.setItem("stackplanner:project", saved);
    localStorage.setItem("stackplanner:pending-import", pending);
  }, [text, v2]);
  await page.goto("/app");
  await expect(page.getByRole("status")).toContainText(
    "This canvas was saved by a newer version of StackPlanner. Refresh the page to open it.",
  );
  await page.screenshot({ path: "test-results/newer-canvas.png" });
  await page.getByRole("button", { name: "Add Frontend" }).click();
  expect(await page.evaluate(() => localStorage.getItem("stackplanner:project"))).toBe(text);
  expect(await page.evaluate(() => localStorage.getItem("stackplanner:pending-import"))).toBe(v2);
});

for (const [reason, message] of [
  ["too_large", "This canvas is too big to share (limit is 100 KB). Remove some cards and try again."],
  ["invalid", "This canvas has data we can't share. Try removing the last change."],
]) {
  test(`Share explains ${reason} without contacting the server`, async ({ page }) => {
    const posts: string[] = [];
    await page.route("**/*", (route) => {
      if (route.request().method() !== "POST") return route.continue();
      posts.push(route.request().url());
      return route.abort();
    });
    const project = structuredClone(full);
    if (reason === "invalid") project.edges.push({ ...project.edges[0], target: "server" });
    else {
      project.nodes = Array.from({ length: 160 }, (_, i) => ({
        ...(full.nodes[i] ?? { ...full.nodes[0], id: String(i) }), notes: "x".repeat(500),
      }));
    }
    await open(page, JSON.stringify(project));
    await expect(page.getByTestId("canvas-card")).toHaveCount(project.nodes.length);
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await expect(page.getByRole("alert").getByText(message, { exact: true })).toBeVisible();
    expect(posts).toEqual([]);
  });
}
