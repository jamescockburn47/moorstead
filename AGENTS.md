# Moorstead Project Guide (Antigravity Workspace Rules)

## Overview & Repository
- **Repo:** `github.com/jamescockburn47/moorstead` (`main` branch).
  - **Linux EVO workspace:** `/home/james/moorstead/repo` (inside the `/home/james/moorstead` project root; never touch the old June 2026 `/home/james/moorstead/game-src` folder)
  - **Windows laptop workspace:** `C:\Users\James\Projects\moorstead`
- **Never touch:** `C:\Users\James\Desktop\Moorcraft` (old unrelated copy).
- **Branch discipline:** Work off `main`. Do **not** merge unrelated unmerged feature branches (e.g. `origin/feature/homesteads-and-first-evenings`) unless explicitly requested.
- **100% Procedural Policy:** Never add external binary assets (`.png`, `.jpg`, `.mp3`, `.glb`). All textures, models, shaders, sky, water, longships, trains, and WebAudio are procedural code.

## Global Cross-World Centralization Rule
Whenever implementing or fixing any shared gameplay, visual, or physics mechanic, put it in a **single central engine** so changes automatically apply across **all worlds** (Victorian 1900, c. 900 AD Viking Age, Multiplayer, and Free Play) **and** the live title/intro previews:
- **Atmosphere, aerial haze, HorizonSkirt & meshed-view horizon:** `src/environmentFrame.js` (`applyWorldAtmosphere`, `applyUnderwaterFog`, `updateSharedEnvironment`, `computeAtmosphereRange`, `isWithinMeshedView`) and `src/horizon.js` (keep upward `+Y` triangle winding on `HorizonSkirt`).
- **Drawing in bulk:** `src/landRegions.js` joins settled chunks 4 × 4 for drawing (always remove a chunk's meshes with `world.dropMeshes(c)`). `src/crowdBatch.js` draws all Free Play people and animals together; each rig keeps its joints, so animate those as usual.
- **Painted textures:** get the canvas context with `softContext(canvas)` from `src/softCanvas.js`, or the picture is wiped (black) when the browser restarts its graphics.
- **Free Play edits:** never clear scenery because a block changed. `src/freeplay/edit-news.js` says what an edit could affect, and layers swap in their new set when it is ready. Find placed blocks with `overrides.find(id)`, not by walking every cell.
  - Never duplicate fog/haze/horizon math in `src/main.js` or `src/freeplay/runtime.js`.
  - Keep Fine/Ultra aerial haze stretched smoothly across `HorizonSkirt` (calm cool slate-blue daytime tint, no harsh white mid-distance silhouettes) while keeping Plain mode strictly inside the meshed edge.
  - Clip rails, roads, trains, props, and NPCs with `isWithinMeshedView()` so nothing renders floating beyond meshed terrain.
- **Water flow & hydrostatic culverts:** `src/waterFlow.js` (`WaterFlowController`, `planWaterFillAfterEdits`, `planWaterFillFromWorld`, `findConfinedHead`, `isBasinContainedAtLevel`) + `src/freeplay/water-sync.js`.
  - Digging down from a river/sea/tarn, across under a bank, and up into an enclosed pool must pressurize and fill the pool to the local river surface while never creating floating pillars over open plains or flooding sloped rivers/bridges.
- **Character & crew models:** `src/entities.js` (`makeVillager`, `lookFromSpec`, `outfitSpecFor`). Never use blocky placeholder cubes — including Viking longship crews (`src/longship.js`, tagged `userData.sharedVillager = true` so fleet disposal preserves shared caches).
- **Locomotion, terrain & audio engines:** `src/mobMotion.js` (NPC/animal climbing & obstacle steering), `src/animalBump.js` (animals are solid and bounce off each other in every world; each world passes in its own animals), `src/treePhysics.js`, `src/blockRules.js`, `src/homeBaseLogic.js`, `src/animalAudio.js` (strict 3D spatialized animal audio, zero ghost ambient wildlife loops), `src/trainSim.js`, `src/interactions.js`.
- **Free Play active blocks & conveyor belts:** `src/freeplay/conveyor.js`, `src/freeplay/conveyor-riders.js`, `src/freeplay/active-blocks.js`. Conveyor belts (`id: 216`) carry players (walk + touch-down fly, via `player.surfaceCarry` before `player.update`), gliding 3D placed blocks, NPCs/animals, launched sheep, and driven vehicles along 4-way tracks, corners, wide belts, and 1-block ramps.

## Dual-Era Architecture (`1900` & `c. 900 AD Viking Age`)
- **Single source of truth:** `src/era.js` defines `ERA_1900` (`SEED_1900 = strSeed('t-moors-1900')`) and `ERA_VIKING` (`SEED_VIKING = strSeed('t-moors-0900')`), Old Norse gazetteer (`VIKING_TOWNS`, `VIKING_LANDMARKS`, `VIKING_HALL_NAMES`), Hacksilver (`formatCurrency`), deterministic Norse NPC translation (`vikingPersonaFor`, `vikingActivityText`), and Viking multiplayer rooms (`eraRoomName`).
- **Keep 1900 untouched:** Every Viking-specific change MUST be gated on `era === 'viking'` so all existing 1900 saves, worldgen parity, railways, and 100+ verify scripts stay 100% green.
- **Strict c. 900 AD Anachronism Rules:** In Viking mode:
  - Zero railways, stations, trains, monkey-puzzle trees, or 18th–19th c. Parliamentary Enclosure drystone wall grids (`wallAt()` returns `false`).
  - Zero llamas, pheasants, Count Dracula / *Demeter* wreck, Victorian brass band, church-organ carols, 1605 Guy Fawkes fireworks, Victorian Christmas/Easter/May Day bunting, or 1900 `game-facts.js` injection.
  - All streamed NPCs translate to Anglo-Norse names/roles via `vikingPersonaFor`, and EVO X2 `personas.py` uses pure **900 AD Saga-English** (explicitly forbidding modern Yorkshire slang like `tha`/`thi`/`nowt`/`owt`/`t'`).
- **Multiplayer Kid Safety:** `bairns` accounts map ONLY to `bairns` and `bairns-viking` (`isChildrensWorld()` stays `true`). Adult accounts use `moor` and `moor-viking`. Free Play (`family-freeplay`) remains strictly isolated on `/freeplay/ws`.

## Key Codebase Invariants
- **One look for every world:** Tone mapping, sun shadows, bloom, sun shafts, colour grade, sky depth and the frame-time governor live in `src/fineStack.js`. `Game` (`src/main.js`) and `FreeplayLook` (`src/freeplay/look.js`) both extend it. Never copy that code into one world.
- **Free Play villagers at tables:** `src/freeplay/table-plan.js` finds tables with food, `table-folk.js` brings villagers and seats them, `table-party.js` runs the rounds (eat, tea, chat, game, song), and `table-talk.js` holds every line they say. `table-waiter.js` tells villagers where they are (tables, food, company, signs, highlighted places) and takes waiter orders, which are always written lines naming a real food. Anything else that wants to move a villager sets `m.goal`, and the villager leaves the table.
- **Free Play villagers as waiters:** a player asks (`staff-talk.js`), the server keeps the job (`npc-job`, `npc.job = { kind, at }`), and `table-staff.js` runs the work: who is on duty for the number of guests (`waitersNeeded`), then ask, fetch, serve (`m.serving`). Their dishes are drawn only (`TableTop.dish`), never placed as blocks, so they do not fill the Undo history. `table-way.js` maps the way in from the street, up stairs. Update the live relay before the website: an older server refuses `npc-job`.
- **Free Play villagers at bedtime:** `src/freeplay/bedrooms.js` finds the room a sign belongs to, its beds and the villagers it names; `bedtime.js` sends villagers there at night, keeps them asleep (`m.bed`) and gets them up in the morning. Meals are at set times (`MEALS` in `day-clock.js`), never at night; only a waiter's customers eat outside them. Monsters leave sleepers alone, and setting `m.goal` gets a villager up. Walking to a chair or a bed shares `path-walk.js`.
- **Terrain Shader Budget:** `verify-graphics.mjs` enforces strictly 3 terrain shader programs (2 `customProgramCacheKey` values in `src/mesher.js`). Keep Plain quality fallback clean and fast.
- **Pinned strings/constants:** `verify-graphics.mjs` and `verify-lighthouse.mjs` assert constants in `src/sky.js` (`STREAM_RADIUS`, `FOG_FAR_MAX`, `FOG_KNEE`, `fogBand`) and calls in `src/main.js` (`setWetSky(fc.r, fc.g, fc.b);`, `setValleyMist(0)`).
- **NPC Wardrobe Budget:** `verify-npclooks.mjs` enforces `<= 4` extra outfit boxes per role in `WARDROBE` (`src/entities.js`).
- **Free Play Module Limit:** Every `.js` file under `src/freeplay/` MUST stay `<= 300` lines (`scripts/verify-freeplay-client.mjs`). Free Play NPC roles (`NPC_CATALOGUE` in `src/freeplay/npc-catalogue.js`) must stay in sync with `NPC_ROLES` in `deploy/free-play/worldsvc/freeplay_npcs.py` AND `/home/james/moorstead/worldsvc/freeplay_npcs.py` on EVO X2.

## Verification & Deployment Workflow
- **Always run before pushing/deploying:**
  - On Linux EVO, prefix the Free Play venv so `python` resolves with test deps:
    `PATH="/home/james/moorstead/venv/bin:$PATH" npm run verify && npm run build`
  - Includes 105+ Node verify scripts (`verify-centralized-systems.mjs`, `verify-water-flow.mjs`, `verify-viking.mjs`, `verify-freeplay-conveyor.mjs`, etc.), 118 Python Free Play tests, Vite build, and `verify-playtest-build.mjs`.
  - Visually inspect headless Playwright WebGL screenshots when changing UI, atmosphere, models, or intro previews (on Linux EVO sandbox, pass `XDG_CONFIG_HOME=/tmp/pw-cfg XDG_CACHE_HOME=/tmp/pw-cache` with `/home/james/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome`).
- **Public Production Site (Vercel):** `https://www.moorstead.app` (project `james-cockburns-projects/moorcraft`, connected to `github.com/jamescockburn47/moorstead`).
  - Bump `package.json` `version` on every user-facing release so open tabs detect the new `version.json`.
  - **`git push origin main` automatically builds & deploys to `www.moorstead.app`** (~16s via Vercel GitHub integration). Manual fallback: `npx --yes vercel@latest deploy --prod --yes`.
  - Verify live post-deploy: `node scripts/verify-live.mjs --expect-live` (checks `www.moorstead.app/version.json`, brain `/status`, roster, and two-bot WebSocket relay).
- **EVO X2 Backend & Local Mirror (`https://moorstead.sovren.xyz`):**
  - `llama-server-moorstead.service` (`:8086`): `Gemma4NPC-E4B-Q4_K_M.gguf` (`--alias gemma4npc-e4b`).
  - `moorstead-brain.service` (`:8010`): `/home/james/moorstead/yorkshire_bot` (`brain/app.py`, `brain/personas.py`, `brain/act.py`, `brain/population.py`).
  - `moorstead-world.service` (`:8096`): `/home/james/moorstead/worldsvc` (`server.py`, `freeplay_npcs.py`, `freeplay_rules.py`, `freeplay_store.py`).
  - `caddy` (`:8090` → `https://moorstead.sovren.xyz`): serves `/home/james/moorstead/game`, proxies `/brain/*` → `:8010`, `/dash/*` → `:8095`, `/ws` & `/freeplay/ws` → `:8096`.
  - Keep EVO static mirror synced after builds: `rsync -a --delete-after dist/ /home/james/moorstead/game/` (or from Windows via `deploy/ship.ps1`).
- **PowerShell + SSH Tip (from Windows):** Never nest complex Python quotes inside `ssh "..."`; write scripts to a local file and pipe with `Get-Content -Raw script.py | ssh evo-tailscale "python3 -"`.
