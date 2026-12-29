# Moorstead — working instructions

Procedural sandbox game (Vite + Three.js). Public client: **www.moorstead.app** (Vercel).
This repo is the source of truth for the **client** and holds the **backend code** too (relay
`deploy/world` + `deploy/free-play/worldsvc`, NPC brain `deploy/yorkshire_bot`, dashboard
`deploy/dash`, Merlin `clint-body`). The backend runs on a separate box ("the EVO") from its own
copies, so merging here does not deploy it. The brain's model files, fine-tuning data and all
live player data stay out of this **public** repo.

## Start here — the structure docs (read before changing code)

These exist so you can change one thing without reading the whole codebase. Read the
relevant one(s) first:

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — the module map: which file owns what,
  what it exposes, which verify script guards it. Find your area here first.
- **[docs/ADDING-A-FEATURE.md](docs/ADDING-A-FEATURE.md)** — the recipe every feature
  follows (data table → builder → verify script → wire into gate → deploy). Prefer adding
  a row to a table over new control flow.
- **[docs/INVARIANTS.md](docs/INVARIANTS.md)** — the 9 load-bearing rules a change must not
  break (additive protocol, append-only content, forward-refuse saves, Plain fallback,
  determinism, resource hygiene, the procedural-only identity…).
- **`scripts/verify-_template.mjs`** — skeleton for a new verify script.
- **[docs/FLOW.md](docs/FLOW.md)** — the game-flow/design backlog (not a rulebook).
- **Graphics work?** [docs/superpowers/2026-07-02-graphics-wow-audit.md](docs/superpowers/2026-07-02-graphics-wow-audit.md)
  (56 red-teamed upgrade proposals + wave plan) and its companion stack-map doc (verified
  rendering-stack reference, file:line). **Do not read wholesale** — each has a master
  index/TOC at the top; read that, then Grep the one item/section you need.

## The server side is reachable — verify it, don't disclaim it

The relay (`worldsvc`), NPC brain (`yorkshire_bot`), and dashboard run on the EVO and are
reachable over Tailscale (`ssh evo-tailscale`, works anywhere on the tailnet) or over LAN
(`ssh evo-wifi`). Passwordless `sudo -n` works there.

When a question needs server-side ground truth — auth/warden enforcement, how the relay
handles a message, what the brain actually returns, live service state — **SSH in and read
the real source** (`~/moorstead/worldsvc/`, `~/moorstead/yorkshire_bot/`, `~/moorstead/dash/`).
Do **not** answer "that's off-repo / I can't reach it / that's yours to check." Read-only first;
back up any file (`cp x x.bak-YYYYMMDD-tag`) before editing on the box.

When you change a running copy on the EVO, copy the same change into this repo (and vice versa).

Systemd units on the EVO: `moorstead-world` (relay), `moorstead-brain` (yorkshire_bot),
`moorstead-dash` (dashboard), `llama-server-moorstead` (the model behind the brain),
`evo-admin` (the Admiralty Board).

**Admin lives on the Admiralty Board: `http://evo:8099/`** (LAN/Tailscale only) —
Moorstead + Saltstead on one page: EVO vitals, services, and mint/copy/revoke invite
codes for both games (Moorstead per-room, incl. approving invite requests). It proxies
to `moorstead-dash` (:8095, which gained LAN-only `/api/codes-full`, `/api/mint`,
`/api/revoke` — kept OFF the Caddy `/dash/*` public allowlist) and `saltstead-dash`
(:8097). Code `~/admin/app.py`; repo copy in Saltstead `tools/admin-app.py`; EVO
backup `~/moorstead/dash/app.py.bak-20260717-admiralty`.

## Build & verify

- `npm run build` — production build (Vite).
- `npm run verify` — the headless gate (~57 `scripts/verify-*.mjs` checks). **Must be green
  before deploy.** Most "visual" bugs here are scene-graph/material/camera state bugs that are
  testable headlessly (e.g. Three.js raycasting under Node) — add a verify script rather than
  relying on eyeballing.

## Direct verification (run the change, don't just reason about it)

Three layers, cheapest first — use the cheapest one that actually exercises the change:

1. **Headless gate** — `npm run verify` (logic, scene-graph, materials; see above).
2. **Live stack** — `npm run verify:live` (`scripts/verify-live.mjs`): network checks against
   production — deployed version.json vs this checkout, brain `/status`, roster shape +
   population, and a real relay WebSocket join + timeq round-trip. The relay accepts
   token-free joins to `verify-*` scratch rooms only (all real worlds still require an
   invite token — patched in `worldsvc/server.py`, backup `server.py.bak-20260702-verifyroom`).
   `npm run deploy` runs this automatically post-deploy with `--expect-live` (warn-only).
3. **In-browser** — start the dev server via the preview tools (`.claude/launch.json`,
   config `moorcraft-dev`, port 5173) and drive the real game: `window.moorstead` is the
   live Game handle (`.state`, `.player.pos`, `.world.chunks.size`, `netDiag()`), and
   `moorstead.debug.*` has `warp('Whitby')`, `setSeason`, `festival(id)`, `viewProbe()`,
   `lookingAt()`, `audit()`. Click "New Single-Player World" on the title to get in-game
   without auth; dev proxies `/brain` + `/dash` to the EVO tunnel so villagers are real.

## Deploy

Use **`npm run deploy`** (`scripts/deploy.mjs`) — not bare `vercel`. It gates on a clean tree /
on-main / pushed, runs verify + build, patch-bumps the version, commits, pushes, and ships to
Vercel. Bump `package.json` `version` only when an update is worth interrupting open tabs for;
bump `minClientVersion` only for breaking (multiplayer-protocol / save-format) changes. EVO
backend services deploy separately (scp + `systemctl restart`). Full detail in `DEPLOY.md`.

## Setting & period

Victorian-era North York Moors, ~1900. Keep all content period-accurate (candles not electric
light, no anachronistic music/tech). See the project memory for the wider world/economy/NPC state.
