import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";

const banned = {
  font: /\binter\b|jetbrains|mono(?:space)?\b|\b(?:courier|consolas|menlo|monaco)\b/i,
  palette: /\b(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+\b|\b(?:bg|text|border|fill|stroke|ring|outline|divide|from|to|via)-black\b/,
  color: /\b(?:bg|text)-white\b|\b(?:rgb|hsl)a?\(/i,
  radius: /\brounded-(?:md|lg|\d*xl)\b/,
  uppercase: /\buppercase\b/,
  shadow: /(?:\b|box|drop)shadow\b(?!:\s*none)/i,
  gradient: /gradient|\bbg-(?:linear|radial|conic)-/i,
  blur: /\bblur\b/,
};

function violations(source: string, globals = false) {
  const styles = source.replace(/\.blur\(\)|window\.addEventListener\("blur",/g, "");
  const found = Object.entries(banned).filter(([name, pattern]) => pattern.test(name === "blur" ? styles : source)).map(([name]) => name);
  if (!globals && /#[\da-f]{3,8}\b/i.test(source)) found.push("hex");
  const sizes = /(?:text-\[|font-?size["']?\s*[:=]\s*[{ "'\x60]*)([\d.]+)(rem|em|px)?/gi;
  for (const [, size, unit] of source.matchAll(sizes)) {
    if (Number(size) * (unit?.endsWith("em") ? 16 : 1) < 12) found.push("size");
  }
  return found;
}

test("app, UI and shared files use the design tokens and readable type", () => {
  const errors: string[] = [];
  for (const dir of ["app", "ui", "shared"]) {
    for (const name of readdirSync(`src/${dir}`, { recursive: true })) {
      const file = `${dir}/${name}`;
      if (!/\.(?:[jt]sx?|css|svg)$/.test(file)) continue;
      const issues = violations(readFileSync(`src/${file}`, "utf8"), file === "app/globals.css");
      if (issues.length) errors.push(`${file}: ${[...new Set(issues)]}`);
    }
  }
  expect(errors).toEqual([]);
});

test("style guard catches regressions while allowing theme colors and transparent", () => {
  for (const [issue, samples] of Object.entries({
    font: ["Inter", "JetBrains_Mono", "font-mono", "monospace"],
    size: ["text-[11.5px]", "fontSize: 9", 'fontSize={10}', 'font-size="11"', "font-size: .7rem"],
    palette: ["hover:bg-orange-100", "text-zinc-500", "stroke-black"],
    color: ["bg-white", "text-white", "rgb(1 2 3)", "hsl(0 0% 0%)"],
    radius: ["rounded-md", "rounded-lg", "rounded-xl", "rounded-2xl"],
    hex: ["#fff"], uppercase: ["uppercase"], shadow: ["shadow-md"], gradient: ["bg-linear-to-r"], blur: ["backdrop-blur-sm", "blur", "filter: blur(4px)"],
  })) {
    for (const sample of samples) expect(violations(sample), sample).toContain(issue);
  }
  expect(violations("event.currentTarget.blur()")).toEqual([]);
  const listener = 'window.addEventListener("blur", save)';
  expect(violations(listener)).toEqual([]);
  expect(violations(listener + '; el.style.filter = "blur(4px)"')).toContain("blur");
  expect(violations("bg-surface border-transparent text-surface rounded rounded-xs rounded-full text-[12px] font-size: .75rem")).toEqual([]);
});

test("theme text and marks have sufficient contrast on their backgrounds", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const luminance = (token: string) => {
    const hex = css.match(new RegExp(`--color-${token}: #([0-9a-f]{6});`, "i"))![1];
    const [r, g, b] = hex.match(/../g)!.map(pair => {
      const c = parseInt(pair, 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  function check(mark: string, background: string, minimum: number) {
    const ratio = (luminance(background) + 0.05) / (luminance(mark) + 0.05);
    expect(ratio, `${mark} on ${background}`).toBeGreaterThanOrEqual(minimum);
  }
  for (const background of ["surface", "canvas", "tone"]) {
    for (const text of ["ink", "muted", "status-near", "status-over"]) check(text, background, 4.5);
    check("control", background, 3);
  }
  check("ink", "line", 3);
});
