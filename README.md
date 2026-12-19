# StackPlanner

**System Design & AI Cost Planner** — design your app architecture (backend + AI) on a visual canvas, simulate user growth to find bottlenecks and see when free tiers break, and estimate your monthly cloud + AI token cost before you write any code.

> 🚧 Work in progress. See [PLAN.md](PLAN.md) for scope and milestones.

## Tech stack
Next.js · TypeScript · Tailwind CSS · React Flow · Supabase · Vercel

## Run locally
```bash
npm install
cp .env.example .env.local   # fill in your Supabase keys
npm run dev                   # http://localhost:3000
```

## Checks
```bash
npm run check:fast   # typecheck + lint + unit tests
npm run check        # everything above + browser (e2e) tests
```
