# PLAN — StackPlanner v1 (approved 2026-12-19)

Web app where builders design their app architecture (backend + AI) on a canvas, simulate user growth to see bottlenecks and when free tiers break, estimate monthly cost (cloud + AI tokens), get an AI review, and export a blueprint.

**Constraints:** $0 running cost · beginner-friendly codebase · small v1 that actually ships.

## Stack
- Next.js (App Router) + TypeScript strict + Tailwind, hosted on Vercel Hobby
- Canvas: React Flow (`@xyflow/react`) · state: Zustand
- Supabase Postgres: share links + AI Critic daily limit (no login in v1)
- AI Critic: Gemini free tier via `/api/critic`, daily per-IP limit, then bring-your-own-key
- Pricing catalog: 8–12 services in a typed file in `src/core` (Vercel, Supabase, Neon, Cloudflare, Render, OpenAI, Anthropic, Gemini, Groq…)
- Tests: Vitest (logic) + Playwright (flows)

## Database
- `projects(id text pk /* 8-char random */, data jsonb, version int, created_at timestamptz)` — RLS: anon may insert + select; no update/delete; size cap ~100 KB.
- `critic_usage(ip_hash text, day date, count int, pk(ip_hash, day))` — RLS on, no policies; server (service role) only.

## Screens
1. `/` Landing — explain in 5 seconds, "Start designing" button.
2. `/app` Builder — left palette · center canvas · right inspector · bottom simulation bar (DAU slider + total cost) · AI Critic drawer · Export modal. Empty state: pick a template or blank canvas.
3. `/p/[id]` Shared view — read-only, "Duplicate & edit".

States to handle: empty canvas, critic loading, critic limit reached (ask for own key), network error (retry, canvas kept), link too big / not found, corrupt local save (back up, start fresh).

## Simulation model
Inputs: daily active users, requests per user/day, AI calls per user/day, avg tokens in/out. Each node computes monthly usage vs its free-tier limit: <70% green, 70–100% amber, >100% red; cost = overage × unit price. Highest % = bottleneck. All assumptions and price sources are shown.

## Visual style
Light whiteboard: plain `#FAFAF8` background (no dot grid), white cards with 1px border. Category colors: frontend blue, backend violet, database green, LLM orange, storage teal. Inter for text, JetBrains Mono for numbers.

## Milestones
| # | Slice | Done when |
|---|---|---|
| M1 | Canvas + autosave + Supabase share link + deploy | Drag 4 node types, connect, refresh keeps them; Share gives `/p/xxxx` that loads the canvas; live on Vercel. Tests: save/load, RLS blocks update/delete |
| M2 | Cost engine + scale slider | Catalog, inspector, colored nodes, bottleneck badge. Tests: cost formulas |
| M3 | Templates + export | 3 templates, Markdown/PNG/JSON export, JSON import. Tests: export→import round trip |
| M4 | AI Critic | `/api/critic`, Gemini free + daily limit, BYOK, all loading/error states. Tests: mocked AI + `evals/` benchmark (15–20 broken-architecture cases measuring grounding accuracy, latency, and cost) |
| M5 | Portfolio polish | Landing, mobile read-only, README case study, Supabase keep-alive cron |

## Not in v1
Login/accounts, payments, live pricing APIs, real-time collaboration, mobile editing, latency/queue simulation, custom node types.
