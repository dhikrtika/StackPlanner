# AGENTS.md — StackPlanner

**Folders:** `src/app` routes only (thin) · `src/ui` components · `src/core` pure logic (cost engine, simulation) · `src/db` Supabase + external APIs (Gemini) · `src/shared` types/constants · `tests/unit` Vitest · `tests/e2e` Playwright.

**Boundaries (enforced by ESLint):** `ui` and `core` never import `db`; only `src/app` (route handlers / server actions) calls `db`. `shared` imports nothing internal. Nothing imports `src/app`.

**Secrets:** `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` are server-only; never prefix them with `NEXT_PUBLIC_` or read them outside `src/db`.

**Before finishing any task:** `npm run check` must pass (typecheck + lint + unit + e2e). Use `npm run check:fast` (no e2e) for quick loops.

**Rules:**
- No excuse comments (`// temporary workaround`, `// TODO hack`) and no `eslint-disable` / `@ts-ignore` to silence errors — fix the cause.
- No unsolicited markdown docs.
- Update `FEATURE_MAP.md` whenever a user-facing feature is added or changed.
- `PLAN.md` holds the approved scope and milestones; ask before going beyond it.
- New logic in `src/core` gets unit tests.
- Never `git push` (blocked by `.claude/settings.json`). The user pushes to GitHub themselves; just say the branch is ready.
- Commits and PRs carry no AI attribution (no Claude co-author trailer, no "Generated with" footer); enforced by `.githooks/commit-msg`. The user is the sole author.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
