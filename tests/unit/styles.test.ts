import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";

const banned = {
  font: /\binter\b|jetbrains|mono(?:space)?\b|\b(?:courier|consolas|menlo|monaco)\b/i,
  palette: /\b(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+\b|\b(?:bg|text|border|fill|stroke|ring|outline|divide|from|to|via)-black\b/,
  uppercase: /\buppercase\b/,
  shadow: /(?:\b|box|drop)shadow\b(?!:\s*none)/i,
  gradient: /gradient|\bbg-(?:linear|radial|conic)-/i,
  blur: /\bblur\b/,
};

function violations(source: string, globals = false) {
  const found = Object.entries(banned).filter(([name, pattern]) => pattern.test(name === "blur" ? source.replace(/\.blur\(\)/g, "") : source)).map(([name]) => name);
  if (!globals && /#[\da-f]{3,8}\b/i.test(source)) found.push("hex");
  const sizes = /(?:text-\[|font-?size["']?\s*[:=]\s*[{ "'\x60]*)([\d.]+)(rem|em|px)?/gi;
  for (const [, size, unit] of source.matchAll(sizes)) {
    if (Number(size) * (unit?.endsWith("em") ? 16 : 1) < 12) found.push("size");
  }
  return found;
}

test("app and UI use the design tokens and readable type", () => {
  const errors: string[] = [];
  for (const dir of ["app", "ui"]) {
    for (const name of readdirSync(`src/${dir}`, { recursive: true })) {
      const file = `${dir}/${name}`;
      if (!/\.(?:[jt]sx?|css|svg)$/.test(file)) continue;
      const issues = violations(readFileSync(`src/${file}`, "utf8"), file === "app/globals.css");
      if (issues.length) errors.push(`${file}: ${[...new Set(issues)]}`);
    }
  }
  expect(errors).toEqual([]);
});

test("style guard catches regressions while allowing white and transparent", () => {
  for (const [issue, samples] of Object.entries({
    font: ["Inter", "JetBrains_Mono", "font-mono", "monospace"],
    size: ["text-[11.5px]", "fontSize: 9", 'fontSize={10}', 'font-size="11"', "font-size: .7rem"],
    palette: ["hover:bg-orange-100", "text-zinc-500", "stroke-black"],
    hex: ["#fff"], uppercase: ["uppercase"], shadow: ["shadow-md"], gradient: ["bg-linear-to-r"], blur: ["backdrop-blur-sm", "blur", "filter: blur(4px)"],
  })) {
    for (const sample of samples) expect(violations(sample), sample).toContain(issue);
  }
  expect(violations("event.currentTarget.blur()")).toEqual([]);
  expect(violations("bg-white border-transparent text-white text-[12px] font-size: .75rem")).toEqual([]);
});
