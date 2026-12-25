import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Layer rules: app (routes) -> ui / core / db; ui -> core, shared; core -> shared; db -> core, shared.
const ban = (target, message) => ({
  group: [`@/${target}`, `@/${target}/*`, `**/${target}`, `**/${target}/*`],
  message,
});

const noDb = ban(
  "db",
  "UI/core must not touch the database. Call src/db only from src/app (route handlers / server actions).",
);
const noUi = ban("ui", "Only src/app and src/ui may import UI components.");
const noApp = ban("app", "Nothing imports from src/app; move shared code to src/core or src/shared.");
const noCore = ban("core", "src/shared holds only types and constants; it must not import other layers.");
const noFramework = {
  group: ["react", "react/*", "react-dom", "react-dom/*", "next", "next/*"],
  message: "src/core is pure logic: no React or Next.js. Put components/hooks in src/ui and routes in src/app.",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/ban-ts-comment": "error",
    },
  },
  {
    files: ["src/ui/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [noDb, noApp] }],
      "no-restricted-syntax": [
        "error",
        {
          selector: "BinaryExpression[operator=/^[<>]=?$/] > Literal:matches([value=70], [value=100], [value=0.7])",
          message: "Usage thresholds live in src/core/costEngine.ts: use statusFor() instead of comparing to 70 or 100 here.",
        },
      ],
    },
  },
  {
    files: ["src/core/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [noDb, noUi, noApp, noFramework] }],
    },
  },
  {
    files: ["src/db/**"],
    rules: { "no-restricted-imports": ["error", { patterns: [noUi, noApp] }] },
  },
  {
    files: ["src/shared/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [noDb, noUi, noApp, noCore] }],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
  ]),
]);

export default eslintConfig;
