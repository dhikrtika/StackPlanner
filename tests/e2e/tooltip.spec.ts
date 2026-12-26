import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import type { Project } from "@/shared/types";
import { feed, source, defaults } from "../canvases";

const name = "<b>😀" + "W".repeat(55);
const project: Project = {
  ...defaults, workload: { ...defaults.workload, dau: 5000 }, edges: [feed("0"), feed("1")],
  nodes: [...[name, "Backup"].map((label, i): Project["nodes"][number] => ({
    id: String(i), label, x: 70 + i * 350, y: 150, kind: "sql", service: "supabase", plan: "free",
  })), { ...source, x: 70 }],
};

// Mount the real client component with a local project and stub only Next navigation.
async function shared(page: Page, fixture = project) {
  const { build } = await import("vite");
  const result = await build({
    configFile: false, logLevel: "error",
    resolve: { alias: { "@": resolve("src") } },
    plugins: [{
      name: "shared-fixture", enforce: "pre",
      resolveId(id) {
        if (id === resolve("fixture")) return "\0fixture";
        if (["fixture", "next/navigation", "next/link"].includes(id)) return "\0" + id;
      },
      load(id) {
        if (id === "\0next/navigation") return "export const useRouter = () => ({})";
        if (id === "\0next/link") return 'export default "a"';
        if (id === "\0fixture") return `
          import { createRoot } from "react-dom/client";
          import { createElement } from "react";
          import { SharedView } from "@/ui/SharedView";
          createRoot(document.body).render(createElement(SharedView, {project: ${JSON.stringify(fixture)}}));
        `;
      },
    }],
    define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' },
    build: { write: false, lib: { entry: "fixture", formats: ["iife"], name: "Shared" } },
  });
  if ("close" in result) throw Error("Unexpected watch mode");
  const bundle = Array.isArray(result) ? result[0] : result;
  const response = await page.request.get("/app");
  const styles = (await response.text()).match(/<html[^>]*>|<body[^>]*>|<link[^>]+rel="stylesheet"[^>]*>/g);
  await page.route("**/fixture", route => route.fulfill({ contentType: "text/html", body: `<!doctype html>${styles?.join("")}</body></html>` }));
  await page.goto("/fixture");
  await page.addScriptTag({ content: bundle.output[0].code });
  await page.evaluate(() => document.fonts.ready);
}

for (const view of ["builder", "shared"]) {
  test(`${view} card details follow hover, focus and window edges`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    if (view === "shared") await shared(page);
    else {
      await page.goto("/");
      await page.evaluate(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
      await page.goto("/app");
    }
    const nodes = page.locator('.react-flow__node:not([data-id="input"])');
    const first = nodes.first();
    const tip = page.getByRole("tooltip");
    await expect(first).toBeVisible();
    expect(await page.locator("body").innerText()).not.toMatch(/\bDAU\b/);
    for (const zoom of [1, 0.56]) {
      await page.locator(".react-flow__pane").evaluate((el, z) => {
        const { x, y } = el.getBoundingClientRect();
        const scale = new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport")!).transform).a;
        el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -500 * Math.log2(z / scale), clientX: x, clientY: y }));
      }, zoom);
      await expect(first).toHaveCSS("width", zoom === 1 ? "188px" : /278/);
      const bounds = (await first.boundingBox())!;
      await page.mouse.move(bounds.x + 20, bounds.y + 20);
      await expect(tip).toContainText(name);
      await expect(tip.locator("b")).toHaveCount(0);
      await expect(tip).toContainText("Over limit: 120% of database space");
      await expect(tip).toContainText("Supabase, Free");
      await expect.soft(tip).toContainText("SQL");
      await expect.soft(tip).toContainText("database space");
      expect.soft((await tip.innerText()).match(/4,200/g)).toHaveLength(1);
      await expect(tip.locator("div")).toHaveText([name, "SQL · Supabase, Free", "Over limit: 120% of database space", "Receives 6 requests per second at peak.", "Runs out first, at about 4,200 daily users"]);
      await expect(tip).toHaveCSS("pointer-events", "none");
      await expect(tip).toHaveCSS("font-weight", "500");
      await expect(tip).toHaveCSS("line-height", "16px");
      await expect(tip).toHaveCSS("font-size", "12px");
      await expect(first).toHaveAttribute("aria-describedby", new RegExp(await tip.getAttribute("id") || "missing"));
      expect(await tip.evaluate(async el => {
        const measure = el.getBoundingClientRect.bind(el);
        let reads = 0;
        el.getBoundingClientRect = () => { reads++; return measure(); };
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        el.getBoundingClientRect = measure;
        return reads;
      })).toBe(0);
      if (process.env.CARD_SHOTS) await page.screenshot({ path: `${process.env.CARD_SHOTS}/${view}-${zoom}.png` });
      await page.keyboard.press("Escape");
      await expect(tip).toBeHidden();
      await page.mouse.move(1, 1);
      await first.focus();
      await page.keyboard.press("Tab");
      await expect(nodes.last()).toBeFocused();
      await expect(tip).toContainText("Supabase, Free");
      await expect(tip).not.toContainText("Runs out first");
      await expect(tip.locator("div")).toHaveText(["SQL · Supabase, Free", "Over limit: 120% of database space", "Receives 6 requests per second at peak.", "Runs out at about 4,200 daily users"]);
      await page.keyboard.press("Shift+Tab");
      await expect(tip).toContainText(name);
      const canvas = (await page.locator(".react-flow").boundingBox())!;
      for (const [x, y] of [[1, 1], [1099, 799], [canvas.x, canvas.y], [canvas.x + canvas.width, canvas.y + canvas.height]]) {
        await first.evaluate((el, [x, y, zoom, left, top]) => {
          const box = el.getBoundingClientRect();
          el.style.translate = `${(x - (x === 1 || x === left ? box.left : box.right)) / (zoom)}px ${(y - (y === 1 || y === top ? box.top : box.bottom)) / (zoom)}px`;
        }, [x, y, zoom, canvas.x, canvas.y]);
        await expect.poll(() => tip.evaluate(el => {
          const b = el.getBoundingClientRect();
          return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight && el.scrollWidth <= el.clientWidth;
        })).toBe(true);
        const card = (await first.boundingBox())!;
        await expect.poll(async () => {
          const b = (await tip.boundingBox())!;
          return Math.min(b.x - canvas.x, b.y - canvas.y, canvas.x + canvas.width - b.x - b.width, canvas.y + canvas.height - b.y - b.height);
        }).toBeGreaterThanOrEqual(8);
        await expect.poll(async () => {
          const box = (await tip.boundingBox())!;
          const expected = y === 1 || y === canvas.y
            ? Math.max(canvas.y + 8, card.y + card.height + 8)
            : Math.min(canvas.y + canvas.height - box.height - 8, card.y - box.height - 6);
          return box.y - expected;
        }).toBeCloseTo(0, 0);
        await first.evaluate(el => el.style.removeProperty("translate"));
      }
      await page.keyboard.press("Escape");
      await expect(tip).toBeHidden();
      await first.blur();
    }
    if (view === "shared") {
      const before = await first.getAttribute("style");
      await first.dragTo(nodes.last());
      await expect(first).toHaveAttribute("style", before!);
      await first.click();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Delete");
      await expect(nodes).toHaveCount(2);
      await expect(first).not.toHaveClass(/selected|draggable/);
    } else {
      const strip = page.getByTestId("inspector");
      await expect(strip).toContainText(`Supabase Free runs out of database space first, at about 4,200 daily users.`);
      expect(await strip.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await first.hover();
      await first.click();
      await expect(first).toHaveClass(/selected/);
    }
  });
}

test("Escape dismisses the focused tooltip before React Flow handles Escape", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add Database" }).click();
  const node = page.locator('.react-flow__node:not([data-id="input"])');
  const service = page.getByRole("combobox", { name: "Service" });
  await page.keyboard.press("Tab");
  await node.focus();
  const tip = page.getByRole("tooltip");
  await expect(tip).toBeVisible();
  await expect(node).not.toHaveClass(/selected/);
  await expect(service).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await expect(node).toBeFocused();
  await expect(node).not.toHaveClass(/selected/);
  await expect(service).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await expect(node).toBeFocused();
  await expect(node).not.toHaveClass(/selected/);
  await expect(service).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(node).toHaveClass(/selected/);
  await expect(service).toBeVisible();
  await node.blur();
  await node.focus();
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await expect(node).toBeFocused();
  await expect(node).toHaveClass(/selected/);
  await expect(service).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(node).not.toHaveClass(/selected/);
  await expect(service).toBeHidden();
});

test("hovering a card leaves Escape available to number fields and the service menu", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Add Database" }).click();
  const node = page.locator('.react-flow__node');
  await node.click();
  const field = page.locator('input[inputmode="numeric"]').first();
  await page.mouse.move(1, 1);
  await field.fill("12345");
  await field.press("Escape");
  await expect(field).not.toBeFocused();
  const baseline = await field.inputValue();
  await field.fill("1000");
  await field.press("Enter");
  await field.fill("12345");
  await node.hover();
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue(baseline);
  await expect(field).not.toBeFocused();
  const service = page.getByRole("combobox", { name: "Service" });
  await service.focus();
  await page.mouse.move(1, 1);
  await node.hover();
  const value = await service.inputValue();
  await service.press("Escape");
  await expect(service).toBeFocused();
  await expect(service).toHaveValue(value);
  await expect(node).toHaveClass(/selected/);
});

for (const view of ["builder", "shared"]) {
  test(`${view} exposes one named card and appropriate keyboard instructions`, async ({ page }) => {
    if (view === "shared") await shared(page);
    else {
      await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
      await page.goto("/app");
    }
    const node = page.locator('.react-flow__node:not([data-id="input"])').last();
    await node.focus();
    await expect(page.getByRole("tooltip")).toBeVisible();
    const description = /Press enter or space to select a node.*arrow keys.*delete/i;
    if (view === "shared") await expect.soft(node).not.toHaveAccessibleDescription(description);
    else await expect.soft(node).toHaveAccessibleDescription(description);
    await expect(node).toHaveAccessibleDescription(/Supabase, Free/);
    await expect(node).toHaveAccessibleName("Backup, SQL, over limit, 120 percent full, 6 requests per second at peak, 25 dollars a month");
    await expect(node.getByTestId("canvas-card")).toHaveAttribute("aria-hidden", "true");
  });
}

test.describe("shared touch", () => {
  test.use({ hasTouch: true });
  test("tap shows details until a tap beside the card", async ({ page }) => {
    await shared(page);
    await page.getByTestId("canvas-card").nth(1).tap();
    const tip = page.getByRole("tooltip");
    await expect(tip).toBeVisible();
    await expect(tip).toContainText("SQL");
    await expect(tip).toContainText("Runs out at about 4,200 daily users");
    if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/touch.png" });
    await page.locator(".react-flow__pane").tap({ position: { x: 10, y: 10 } });
    await expect(tip).toBeHidden();
  });

  test("a header tap also closes details", async ({ page }) => {
    await shared(page);
    const tip = page.getByRole("tooltip");
    await page.getByTestId("canvas-card").nth(1).tap();
    await expect(tip).toBeVisible();
    await page.locator("header").tap();
    await expect(tip).toBeHidden();
  });
});

for (const [requestsPerUser, count] of [[100000, "below 1 daily user"], [80000, "about 1 daily user"]] as const) {
  test(`breaking point says ${count}`, async ({ page }) => {
    const workload = { ...project.workload, requestsPerUser };
    await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), { ...project, workload });
    await page.goto("/app");
    await page.getByTestId("canvas-card").first().hover();
    const point = requestsPerUser === 100000 ? count : "at " + count;
    await expect.soft(page.getByRole("tooltip").locator("div").last()).toHaveText("Runs out first, " + point);
    await expect(page.getByTestId("inspector")).toContainText(count + ".");
    if (requestsPerUser === 100000) {
      await expect.soft(page.getByTestId("inspector")).toContainText("below 1 daily user");
      await page.getByTestId("canvas-card").first().click();
      await expect.soft(page.getByTestId("node-summary")).toContainText("below 1 daily user");
    }
    if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/" + requestsPerUser + ".png" });
  });
}

test("details stay above the users bar and inside the canvas", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
  await page.goto("/app");
  const node = page.locator('.react-flow__node:not([data-id="input"])').last();
  await node.focus();
  const canvas = (await page.getByTestId("canvas").boundingBox())!;
  await node.evaluate((el, c) => {
    const b = el.getBoundingClientRect();
    el.style.translate = `${c.x - b.x}px ${c.y + c.height - b.bottom - 15}px`;
  }, canvas);
  await expect.poll(async () => {
    const box = (await page.getByRole("tooltip").boundingBox())!;
    const card = (await node.boundingBox())!;
    return box.x >= canvas.x + 8 && Math.abs(card.y - box.y - box.height - 6) < 1;
  }).toBe(true);
  if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/edge.png" });
});

test("forced colors keep the gauge level and limit visible", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
  await page.goto("/app");
  const gauge = page.getByTestId("gauge").first();
  const colors = await gauge.evaluate(el => ["level", "limit"].map(id =>
    getComputedStyle(el.querySelector(`[data-testid="${id}"]`)!).backgroundColor));
  expect(colors[0]).not.toBe(colors[1]);
  if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/contrast.png" });
});

test("million-dollar cards speak the full monthly cost", async ({ page }) => {
  const node = { ...project.nodes[0], kind: "llm", service: "gemini-flash" };
  const workload = { ...defaults.workload, dau: 1_000_000, aiCallsPerUser: 12, tokensIn: 760, tokensOut: 1000 };
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), { ...project, workload, nodes: [node, source], edges: [feed("0")] });
  await page.goto("/app");
  await expect(page.getByTestId("node-cost")).toHaveText("$3.11M");
  await expect(page.locator('.react-flow__node:not([data-id="input"])')).toHaveAccessibleName(`${name}, LLM, no limit, 694 requests per second at peak, 3,110,400 dollars a month`);
});

test("token services explain usage and speak the card price including cents", async ({ page }) => {
  const node = { ...project.nodes[0], kind: "llm", service: "gemini-flash" };
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), { ...project, nodes: [node, source], edges: [feed("0")] });
  await page.goto("/app");
  await page.getByTestId("canvas-card").first().hover();
  await expect(page.getByTestId("node-cost")).toHaveText("$1,552.50");
  await expect(page.locator('.react-flow__node:not([data-id="input"])')).toHaveAccessibleName(`${name}, LLM, no limit, less than 1 request per second at peak, 1,552.50 dollars a month`);
  await expect(page.getByTestId("total-cost")).toHaveText("$1,552.50");
  await expect(page.getByRole("tooltip").locator("div")).toHaveText([name, "LLM · Gemini 3.8 Flash, Paid", "No limit, you pay per token", "Receives less than 1 request per second at peak."]);
  if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/token.png" });
});

test("open details follow viewport movement and user changes, then release the description", async ({ page }) => {
  await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), project);
  await page.goto("/app");
  const node = page.locator('.react-flow__node:not([data-id="input"])').first();
  const users = page.getByRole("textbox", { name: "Daily users" });
  await users.fill("1000");
  const previous = await node.getAttribute("aria-describedby");
  await node.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("120%");
  await page.keyboard.press("Enter");
  await expect.soft(tip).toContainText("24%");
  const y = (await tip.boundingBox())!.y;
  await page.locator(".react-flow__viewport").evaluate(el => el.style.translate = "0 10px");
  await expect.soft.poll(async () => (await tip.boundingBox())?.y).toBeCloseTo(y + 10);
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  expect(await node.getAttribute("aria-describedby")).toBe(previous);
});

test("shared dots stay transparent on hover and keyboard focus", async ({ page }) => {
  await shared(page);
  const node = page.locator('.react-flow__node:not([data-id="input"])').last();
  await node.hover();
  await node.focus();
  await expect(node).toBeFocused();
  for (const dot of await node.locator(".react-flow__handle").all()) {
    await expect(dot).toHaveCSS("opacity", "0");
    await expect(dot).toHaveCSS("width", "7px");
  }
});

for (const view of ["builder", "shared"]) {
  test(`${view} edges give keyboard instructions only when editable`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const connected: Project = {
      ...project,
      nodes: project.nodes.slice(0, 2).map((n, i) => ({ ...n, label: i ? "Backup" : "Primary" })),
      edges: [{ id: "link", source: "0", target: "1" }],
    };
    if (view === "shared") await shared(page, connected);
    else {
      await page.addInitScript(p => localStorage.setItem("stackplanner:project", JSON.stringify(p)), connected);
      await page.goto("/app");
    }
    const edge = page.locator(".react-flow__edge");
    await expect(edge).toHaveCount(1);
    const instructions = /select an edge.*delete/i;
    if (view === "shared") {
      await expect(edge).not.toHaveAccessibleDescription(instructions);
      await expect(edge).not.toHaveAttribute("tabindex", "0");
      if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/shared.png" });
    } else {
      await expect(edge).toHaveAccessibleDescription(instructions);
      await expect(edge).toHaveAttribute("tabindex", "0");
    }
  });
}

test("shared handles cannot start a connection by dragging", async ({ page }) => {
  await shared(page, { ...project, edges: [] });
  const from = (await page.locator(".react-flow__handle.source").first().boundingBox())!;
  const to = (await page.locator(".react-flow__handle.target").last().boundingBox())!;
  await page.mouse.move(from.x + 3, from.y + 3);
  await page.mouse.down();
  await page.mouse.move(to.x + 3, to.y + 3, { steps: 12 });
  await expect(page.locator(".react-flow__connection-path")).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator(".react-flow__edge")).toHaveCount(0);
});

for (const view of ["builder", "shared"]) {
  test(`${view} explains the gauge only when there is room and a configured part`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 850 });
    const hint = page.getByText("Each card shows how full a part is and the requests per second it receives at peak.", { exact: true });
    if (view === "shared") await shared(page);
    else {
      await page.goto("/app");
      await expect(hint).toBeHidden();
      await page.getByRole("button", { name: "Add Database" }).click();
      await expect(page.getByTestId("canvas-card")).toBeVisible();
      await expect(hint).toBeHidden();
      await page.getByTestId("canvas-card").click();
      await page.getByRole("combobox", { name: "Service" }).selectOption("supabase");
    }
    await expect(hint).toBeVisible();
    await expect(hint).toHaveCSS("background-color", await page.locator(".react-flow").evaluate(el => getComputedStyle(el).backgroundColor));
    await expect(hint).toHaveCSS("pointer-events", "none");
    await expect(hint).toHaveCSS("color", "rgb(78, 90, 84)");
    await expect(hint).toHaveCSS("font-size", "12px");
    await expect(hint).toHaveCSS("font-weight", "400");
    const area = (await page.locator(".react-flow").boundingBox())!;
    const box = (await hint.boundingBox())!;
    const controls = (await page.locator(".react-flow__controls").boundingBox())!;
    const link = (await page.locator(".react-flow__attribution").boundingBox())!;
    expect(box.height).toBe(16);
    expect(area.x + area.width - box.x - box.width).toBeCloseTo(24);
    expect(box.x).toBeGreaterThan(controls.x + controls.width);
    expect(box.y + box.height).toBeLessThanOrEqual(link.y);
    expect(Math.abs(box.y + 8 - controls.y - controls.height / 2)).toBeLessThanOrEqual(3);
    if (process.env.CARD_SHOTS) await page.screenshot({ path: process.env.CARD_SHOTS + "/" + view + "-hint.png" });
    await page.setViewportSize({ width: 440, height: 850 });
    await expect(hint).toBeHidden();
  });
}
