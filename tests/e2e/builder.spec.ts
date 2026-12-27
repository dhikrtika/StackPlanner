import { expect, test, type Page } from "@playwright/test";

const cards = (page: Page) => page.getByTestId("canvas-card");
const edges = (page: Page) => page.locator(".react-flow__edge");

async function connect(page: Page, fromKind: string, toKind: string) {
  const from = page.locator(`[data-testid="canvas-card"][data-kind="${fromKind}"] .react-flow__handle-right`);
  const to = page.locator(`[data-testid="canvas-card"][data-kind="${toKind}"] .react-flow__handle-left`);
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error("handles not found");
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
}

test("landing links to the builder", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Start designing" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText("Your canvas is empty")).toBeVisible();
});

test("add by click and drag, connect, delete, and keep it all after refresh", async ({ page }) => {
  await page.goto("/app");
  await expect(page.getByText("Your canvas is empty")).toBeVisible();

  await page.getByRole("button", { name: "Add Frontend" }).click();
  await page
    .getByRole("button", { name: "Add Backend" })
    .dragTo(page.getByTestId("canvas"), { targetPosition: { x: 520, y: 320 } });
  await page.getByRole("button", { name: "Add Database" }).click();

  await expect(cards(page)).toHaveCount(3);
  await expect(page.getByText("Your canvas is empty")).toBeHidden();

  await connect(page, "frontend", "backend");
  await expect(edges(page)).toHaveCount(1);

  await page.reload();
  await expect(cards(page)).toHaveCount(3);
  await expect(edges(page)).toHaveCount(1);

  // Delete the backend card with the keyboard; its edge goes too.
  await page.locator('[data-testid="canvas-card"][data-kind="backend"]').click({ position: { x: 100, y: 8 } });
  await page.keyboard.press("Delete");
  await expect(cards(page)).toHaveCount(2);
  await expect(edges(page)).toHaveCount(0);

  await page.locator('[data-testid="canvas-card"][data-kind="database"]').click({ position: { x: 100, y: 20 } });
  await page.keyboard.press("Backspace");
  await expect(cards(page)).toHaveCount(1);

  await page.reload();
  await expect(cards(page)).toHaveCount(1);
  await expect(edges(page)).toHaveCount(0);
  await page.screenshot({ path: "test-results/builder.png" });
});

test("a corrupt local save is backed up and the canvas starts fresh", async ({ page }) => {
  await page.goto("/app");
  await page.evaluate(() => localStorage.setItem("stackplanner:project", "{broken"));
  await page.reload();

  await expect(page.getByRole("status")).toContainText("backed it up");
  await expect(page.getByText("Your canvas is empty")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("stackplanner:project-backup"))).toBe("{broken");

  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("status")).toBeHidden();
});

test("a damaged canvas survives reload, dismissal, two shared imports and edits", async ({ page }) => {
  const broken = " \n{broken 🧩\r\n";
  await page.goto("/");
  await page.evaluate(text => localStorage.setItem("stackplanner:project", text), broken);
  await page.goto("/app");
  const status = page.getByRole("status");
  await expect(status).toContainText("backed it up");
  await page.reload();
  await expect(status).toContainText("backed it up");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(status).toBeHidden();

  for (const id of ["first", "second"]) {
    await page.evaluate(id => {
      const nodes = [{ id, kind: "frontend", label: "Web", x: 40, y: 60 }];
      localStorage.setItem("stackplanner:pending-import", JSON.stringify({ version: 1, nodes, edges: [] }));
    }, id);
    await page.reload();
    await expect(status).toContainText("Copied from a shared link");
    await expect(cards(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Dismiss" }).click();
    await page.getByRole("button", { name: "Add Backend" }).click();
    await expect(cards(page)).toHaveCount(2);
    const edited = await page.evaluate(() => localStorage.getItem("stackplanner:project"));
    expect(edited).toContain(`"id":"${id}"`);
    expect(edited).toContain('"server"');
    expect(await page.evaluate(() => Object.values(localStorage))).toContain(broken);
  }
});

test("the builder stays usable when the localStorage getter throws", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
  });
  await page.goto("/app");
  await expect(page.getByRole("status")).toContainText("Couldn't save");
  await expect(page.getByText("Your canvas is empty")).toBeVisible();
  await page.getByRole("button", { name: "Add Backend" }).click();
  await expect(cards(page)).toHaveCount(1);
});

test("a corrupt save stays intact when storage refuses writes and removals", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("stackplanner:project", "{broken");
    const refuse = () => {
      throw new DOMException("Storage blocked", "SecurityError");
    };
    Storage.prototype.setItem = refuse;
    Storage.prototype.removeItem = refuse;
  });
  await page.goto("/app");

  await expect(page.getByText("Your canvas is empty")).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Couldn't save");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("status")).toBeHidden();
  await page.getByRole("button", { name: "Add Backend" }).click();
  await expect(cards(page)).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem("stackplanner:project"))).toBe("{broken");
});

test("edits survive a refresh when the pending import cannot be removed", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const nodes = [{ id: "a", kind: "frontend", label: "Web", x: 40, y: 60 }];
    localStorage.setItem("stackplanner:pending-import", JSON.stringify({ version: 1, nodes, edges: [] }));
  });
  await page.addInitScript(() => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      if (key === "stackplanner:pending-import") throw new DOMException("Storage blocked", "SecurityError");
      remove.call(this, key);
    };
  });
  await page.goto("/app");
  await expect(page.getByRole("status")).toContainText("Copied from a shared link");
  await page.getByRole("button", { name: "Add Backend" }).click();
  await expect(cards(page)).toHaveCount(2);
  const edited = await page.evaluate(() => localStorage.getItem("stackplanner:project"));
  expect(edited).toContain('"server"');

  await page.reload();
  await expect(cards(page)).toHaveCount(2);
  await expect(page.getByRole("status")).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("stackplanner:project"))).toBe(edited);
});

test("an unknown share link shows a friendly not-found page", async ({ page }) => {
  await page.goto("/p/not-a-valid-id");
  await expect(page.getByRole("heading", { name: "Shared canvas not found" })).toBeVisible();
  await page.getByRole("link", { name: "Start a new canvas" }).click();
  await expect(page).toHaveURL(/\/app$/);
});

test("the zoom buttons stay light when the computer uses dark mode", async ({ page }) => {
  await page.goto("/app");
  const zoomIn = page.getByRole("button", { name: "Zoom In" });
  const look = async (colorScheme: "light" | "dark") => {
    await page.emulateMedia({ colorScheme });
    const colors = () =>
      zoomIn.evaluate((el) => {
        const { backgroundColor, color, borderBottomColor } = getComputedStyle(el);
        return { backgroundColor, color, borderBottomColor };
      });
    await page.mouse.move(0, 0);
    const resting = await colors();
    await zoomIn.hover();
    return { resting, hovered: await colors() };
  };

  const light = await look("light");
  expect(light.resting.backgroundColor).toBe("rgb(255, 255, 255)");
  expect(await look("dark")).toEqual(light);
});
