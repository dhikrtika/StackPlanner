# Feature Map

Plain-English list of what users can do, where to find it, and what "working" looks like.

| Feature | How to reach it | Working means |
|---|---|---|
| Home page | Open `/` | Shows the "StackPlanner" title, a one-line description and a "Start designing" button that opens `/app` |
| Canvas builder | `/app` | Four building blocks (Frontend, Backend, Database, LLM) in the left palette; click one (it lands in the next free spot of a grid) or drag it onto the canvas to add a block. Each kind has its own shape: browser window, server rack, cylinder, chip |
| Pick a service | `/app`, "+ Pick a service" on a new block, or select a block and use "Service & plan" in the right panel | The block shows the service and plan (e.g. "Supabase · Free"), its busiest usage meter as a % of the limit, and its monthly cost. Only services for that block's kind are offered |
| Free / paid plan | Right panel, Free / Pro toggle under the service | Switching changes the cost and limits right away. LLMs have no toggle: they are pay-per-token |
| Usage status | Automatic on every block | Under 70% of the limit: grey bar. 70–100%: amber bar and warning triangle. Over 100%: red bar, red outline, "Runs out at ~X DAU". A free plan that is over its limit shows what the paid plan would cost |
| Bottleneck | Automatic once any block reaches 70% | The single block with the highest % gets a red "Bottleneck" badge, and a banner at the top of the canvas says which service runs out first and at about how many DAU |
| Simulation bar | Bottom of `/app` | Drag the log-scale slider (100 to 1M daily active users) or type a DAU like "5000" or "5k". Edit requests/user/day, AI calls/user, tokens in and tokens out. The total per month updates instantly. A red marker and label on the slider show where the first service breaks |
| Block details | `/app`, click a block | Right panel: status, breaking DAU and monthly cost; service and plan; every usage meter vs its limit; "Where this number comes from" with the formula, the assumptions, the price source link and the date it was checked |
| Project summary | `/app`, nothing selected | Right panel: how many blocks have a service ("3 of 4 configured"), total per month, the bottleneck sentence (or "inside its limits"), cost by service (click a row to select that block) and where the total comes from |
| Pricing catalog | Built in | 11 real services (Vercel, Cloudflare Pages, Render, Vercel Functions, Supabase, Neon, Upstash Redis, Gemini 3.8 Flash, Gemini 3.5 Flash-Lite, GPT-5.4 nano, Claude Haiku 5.5), each with a source URL and a checked date |
| Connect cards | `/app`, drag from a card's right dot to another card's left dot | A line appears between the two cards; a card can't connect to itself |
| Delete cards / lines | `/app`, click a card or line, press Delete or Backspace | It disappears; deleting a card also removes its lines |
| Empty canvas hint | `/app` with nothing on the canvas | A centered message explains how to add and connect cards |
| Autosave | Automatic in `/app` | Refreshing the page keeps every block, position, line, chosen service and plan, DAU and assumptions (saved in this browser). Canvases saved before the cost engine load with no services picked and the default assumptions |
| Corrupt save recovery | Automatic in `/app` | If the saved canvas can't be read, it's backed up in the browser, a fresh canvas starts, and a yellow banner explains it |
| Share link | `/app`, "Share" button (top right) | Gives a read-only link `/p/xxxxxxxx` with a Copy button. Over 100 KB or a network error shows a message (with Retry for network/server errors) and the canvas stays as it was |
| Shared view | Open a `/p/xxxxxxxx` link | Shows the shared canvas read-only (no dragging, connecting or deleting), marked "Read-only", with each block's service, usage and cost at the shared DAU |
| Duplicate & edit | Shared view, "Duplicate & edit" button | Opens `/app` with the shared canvas; the previous local canvas is backed up and a banner says so |
| Missing share link | Open `/p/<unknown or malformed id>` | "Shared canvas not found" page with a "Start a new canvas" button |
| Share link load error | Shared view when the server can't be reached | "Couldn't load this canvas" with a "Try again" button |

_Planned (see PLAN.md): templates, export, AI Critic._

## Developer checks
- `npm run check` — typecheck, lint, unit and e2e tests (no Supabase needed; this is what CI runs).
- `npm run test:db` — live tests against the Supabase project in `.env.local`: RLS (insert/select allowed; update/delete blocked; >100 KB and bad ids rejected) and the full share → open → duplicate flow. Each run leaves a few small rows behind, because nothing can delete them.
