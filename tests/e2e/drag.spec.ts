import { expect, test, type Page } from "@playwright/test";
import { defaults, source } from "../canvases";

test.use({ hasTouch: true });

const key = "stackplanner:project";
const card = (page: Page) => page.locator(".react-flow__node").first();
const writes = (page: Page) => page.evaluate(() => performance.getEntriesByName("project-write").length);
const savedX = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k)!).nodes[0].x, key);

async function start(page: Page, touch = false) {
  await page.goto("/");
  await page.evaluate(([k, text]) => localStorage.setItem(k, text),
    [key, JSON.stringify({ ...defaults, nodes: [{ ...source, x: 60, y: 110 }], edges: [] })]);
  await page.goto("/app");
  await expect(card(page)).toBeVisible();
  await page.evaluate(k => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, text) {
      if (name === k) performance.mark("project-write");
      write.call(this, name, text);
    };
  }, key);
  const box = (await card(page).boundingBox())!;
  const x = box.x + 35, y = box.y + 30;
  const session = await page.context().newCDPSession(page);
  if (touch) {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (const dx of [24, 48, 72]) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx, y }] });
    }
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 72, y, { steps: 6 });
  }
  await expect.poll(async () => (await card(page).boundingBox())!.x - box.x).toBeCloseTo(72, 0);
  expect.soft(await writes(page)).toBe(0);
  return session;
}

for (const input of ["mouse", "touch"]) {
  test(`${input} drag writes once at release`, async ({ page }) => {
    const session = await start(page, input === "touch");
    if (input === "touch") await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    else await page.mouse.up();
    expect(await savedX(page)).toBe(132);
    expect(await writes(page)).toBe(1);
  });
}

test("reload during a drag restores the current position", async ({ page }) => {
  await start(page);
  await page.reload();
  await expect(card(page)).toBeVisible();
  expect(await savedX(page)).toBe(132);
  await expect(card(page)).toHaveCSS("transform", "matrix(1, 0, 0, 1, 132, 110)");
});

for (const event of ["hidden", "pagehide", "blur", "pointercancel", "Escape"]) {
  test(`${event} saves a pending move without a second write on release`, async ({ page }) => {
    await start(page);
    if (event === "Escape") await page.keyboard.press("Escape");
    else await page.evaluate(name => {
      if (name === "hidden") {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      } else window.dispatchEvent(new Event(name));
    }, event);
    expect(await savedX(page)).toBe(132);
    expect(await writes(page)).toBe(1);
    await page.mouse.up();
    expect(await writes(page)).toBe(1);
  });
}

test("a cancelled touch saves the last position once", async ({ page }) => {
  const session = await start(page, true);
  await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  expect(await savedX(page)).toBe(132);
  expect(await writes(page)).toBe(1);
});

test("leaving the builder mid-drag saves before mouseup", async ({ page }) => {
  await start(page);
  // Follow the client-side link without releasing the mouse or hiding the page.
  await page.getByRole("link", { name: "StackPlanner" }).dispatchEvent("click");
  await expect(page.getByRole("link", { name: "Start designing" })).toBeVisible();
  await expect(page.getByTestId("canvas")).toBeHidden();
  await expect.poll(() => writes(page)).toBe(1);
  expect(await savedX(page)).toBe(132);
});

test("selecting another part retries a failed service save before reload", async ({ page }) => {
  await page.goto("/app");
  await expect(page.getByText("Your canvas is empty")).toBeVisible();
  await page.getByRole("button", { name: "Add Frontend" }).click();
  await page.getByRole("button", { name: "Add Backend" }).click();
  await card(page).click();
  const restore = await page.evaluateHandle(k => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, text) {
      if (name === k) throw new DOMException("Full", "QuotaExceededError");
      write.call(this, name, text);
    };
    return () => { Storage.prototype.setItem = write; };
  }, key);
  const service = page.getByRole("combobox", { name: "Service" });
  await service.selectOption("vercel");
  await expect(page.getByText(/Couldn't save/)).toBeVisible();
  await restore.evaluate(reset => reset());
  await page.locator(".react-flow__node").last().click();
  await page.reload();
  await card(page).click();
  await expect(service).toHaveValue("vercel");
});
