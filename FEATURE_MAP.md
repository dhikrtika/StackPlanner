# Feature Map

Plain-English list of what users can do, where to find it, and what "working" looks like.

| Feature | How to reach it | Working means |
|---|---|---|
| Home page | Open `/` | Shows the "StackPlanner" title, a one-line description and a "Start designing" button that opens `/app` |
| Canvas builder | `/app` | Four building blocks (Frontend, Backend, Database, LLM) in the left palette; click one or drag it onto the canvas to add a card |
| Connect cards | `/app`, drag from a card's right dot to another card's left dot | A line appears between the two cards; a card can't connect to itself |
| Delete cards / lines | `/app`, click a card or line, press Delete or Backspace | It disappears; deleting a card also removes its lines |
| Empty canvas hint | `/app` with nothing on the canvas | A centered message explains how to add and connect cards |
| Autosave | Automatic in `/app` | Refreshing the page keeps every card, position and line (saved in this browser) |
| Corrupt save recovery | Automatic in `/app` | If the saved canvas can't be read, it's backed up in the browser, a fresh canvas starts, and a yellow banner explains it |
| Share link | `/app`, "Share" button (top right) | Gives a read-only link `/p/xxxxxxxx` with a Copy button. Over 100 KB or a network error shows a message (with Retry for network/server errors) and the canvas stays as it was |
| Shared view | Open a `/p/xxxxxxxx` link | Shows the shared canvas read-only (no dragging, connecting or deleting), marked "Read-only" |
| Duplicate & edit | Shared view, "Duplicate & edit" button | Opens `/app` with the shared canvas; the previous local canvas is backed up and a banner says so |
| Missing share link | Open `/p/<unknown or malformed id>` | "Shared canvas not found" page with a "Start a new canvas" button |
| Share link load error | Shared view when the server can't be reached | "Couldn't load this canvas" with a "Try again" button |

_Planned (see PLAN.md): cost engine + scale slider, templates, export, AI Critic._

## Developer checks
- `npm run check` — typecheck, lint, unit and e2e tests (no Supabase needed; this is what CI runs).
- `npm run test:db` — live tests against the Supabase project in `.env.local`: RLS (insert/select allowed; update/delete blocked; >100 KB and bad ids rejected) and the full share → open → duplicate flow. Each run leaves a few small rows behind, because nothing can delete them.
