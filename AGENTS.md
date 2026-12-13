# Moorstead Project Guide (Antigravity Workspace Rules)

## Overview & Repository
- **Repo:** `github.com/jamescockburn47/moorstead` (`main` branch), local workspace at `C:\Users\James\Projects\moorstead`.
- **Never touch:** `C:\Users\James\Desktop\Moorcraft` (old unrelated copy).
- **100% Procedural Policy:** Never add external binary assets (`.png`, `.jpg`, `.mp3`, `.glb`). All textures, models, shaders, sky, water, longships, trains, and WebAudio are procedural code.

## Dual-Era Architecture (`1900` & `c. 900 AD Viking Age`)
- **Single source of truth:** `src/era.js` defines `ERA_1900` (`SEED_1900 = strSeed('t-moors-1900')`) and `ERA_VIKING` (`SEED_VIKING = strSeed('t-moors-0900')`), Old Norse gazetteer (`VIKING_TOWNS`, `VIKING_LANDMARKS`, `VIKING_HALL_NAMES`), Hacksilver (`formatCurrency`), deterministic Norse NPC translation (`vikingPersonaFor`, `vikingActivityText`), and Viking multiplayer rooms (`eraRoomName`).
- **Keep 1900 untouched:** Every Viking-specific change MUST be gated on `era === 'viking'` so all existing 1900 saves, worldgen parity, railways, and 100+ verify scripts stay 100% green.
- **Strict c. 900 AD Anachronism Rules:** In Viking mode:
  - Zero railways, stations, trains, monkey-puzzle trees, or 18th–19th c. Parliamentary Enclosure drystone wall grids (`wallAt()` returns `false`).
  - Zero llamas, pheasants, Count Dracula / *Demeter* wreck, Victorian brass band, church-organ carols, 1605 Guy Fawkes fireworks, Victorian Christmas/Easter/May Day bunting, or 1900 `game-facts.js` injection.
  - All streamed NPCs translate to Anglo-Norse names/roles via `vikingPersonaFor`, and EVO X2 `personas.py` uses pure **900 AD Saga-English** (explicitly forbidding modern Yorkshire slang like `tha`/`thi`/`nowt`/`owt`/`t'`).
- **Multiplayer Kid Safety:** `bairns` accounts map ONLY to `bairns` and `bairns-viking` (`isChildrensWorld()` stays `true`). Adult accounts use `moor` and `moor-viking`. Free Play (`family-freeplay`) remains strictly isolated on `/freeplay/ws`.

## Key Codebase Invariants
- **Terrain Shader Budget:** `verify-graphics.mjs` enforces strictly 3 terrain shader programs (2 `customProgramCacheKey` values in `src/mesher.js`). Keep Plain quality fallback clean and fast.
- **NPC Wardrobe Budget:** `verify-npclooks.mjs` enforces `<= 4` extra outfit boxes per role in `WARDROBE` (`src/entities.js`).
- **Free Play Module Limit:** Every `.js` file under `src/freeplay/` MUST stay `<= 300` lines (`scripts/verify-freeplay-client.mjs`). Free Play NPC roles (`NPC_CATALOGUE` in `src/freeplay/npc-catalogue.js`) must stay in sync with `NPC_ROLES` in `deploy/free-play/worldsvc/freeplay_npcs.py` AND `/home/james/moorstead/worldsvc/freeplay_npcs.py` on EVO X2.
- **Always run before deploying:**
  - `npm run verify` (100+ Node verify scripts + `scripts/verify-viking.mjs` + 118 Free Play Python tests)
  - `npm run build` (includes `verify-playtest-build.mjs`)
  - Visually inspect live Playwright screenshots when changing UI/graphics.

## Live Infrastructure & Deployment
- **Public Production Site (Vercel):** `https://www.moorstead.app` (project linked via local `.vercel/project.json`).
  - Deploy command: `npx --yes vercel@latest --prod --yes`
  - Verify: `https://www.moorstead.app/version.json` and `https://www.moorstead.app/brain/status`
- **EVO X2 Backend via Tailscale (`ssh evo-tailscale`):**
  - `llama-server-moorstead.service` (`:8086`): `Gemma4NPC-E4B-Q4_K_M.gguf` (`--alias gemma4npc-e4b`, 4B fast NPC dialogue model).
  - `moorstead-brain.service` (`:8010`): `/home/james/moorstead/yorkshire_bot` (`brain/app.py`, `brain/personas.py`, `brain/act.py`, `brain/population.py`).
  - `moorstead-world.service` (`:8096`): `/home/james/moorstead/worldsvc` (`server.py`, `freeplay_npcs.py`, `freeplay_rules.py`, `freeplay_store.py`).
  - `caddy` (`:8090` → `https://moorstead.sovren.xyz`): serves `/home/james/moorstead/game`, proxies `/brain/*` → `:8010`, `/ws` & `/freeplay/ws` → `:8096`.
  - When updating `dist/` on EVO X2: tar `dist/`, `scp` to `/tmp/`, extract into `/home/james/moorstead/game/`.
- **GitHub Push:** If local Windows `gh` auth is expired, create a `git bundle`, `scp` to EVO X2 `/tmp/`, clone via EVO X2's authenticated `gh`, pull the bundle, and `git push origin main`.
- **PowerShell + SSH Tip:** Never nest complex Python quotes inside `ssh "..."`; write scripts to a local file and pipe with `Get-Content -Raw script.py | ssh evo-tailscale "python3 -"`.
