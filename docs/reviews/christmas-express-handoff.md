# Claude Code handoff for Moorstead Christmas Express

James and Henry built a procedural browser game set on the North York Moors around 1900. A 44-second LinkedIn film will send many first-time visitors directly to https://www.moorstead.app/?christmas. The complete solo trip should take roughly four to six minutes if the visitor follows the railway. Exploration, stops and Merrills are unhurried. Treat this as a public release review with authority to improve the code locally. Report findings with evidence, implement the fixes, add regression tests and show the results. Leave production publishing to the release owner.

## Start here

Use /home/james/moorstead/repo on EVO. Read ../AGENTS.md, AGENTS.md, CLAUDE.md, docs/ARCHITECTURE.md, docs/INVARIANTS.md and docs/FREEPLAY.md as needed. Check git status and the current diff. Preserve existing edits and keep private files out of the review. Never touch game-src, change credentials or production services, post to LinkedIn, or use public visitors for testing. The baseline for this handoff is v3.9.38 including the downloadable cards. Check package.json and the deployed version separately. Work within the existing Three.js/Vite code and procedural art and audio rules.

## Release blockers and requested improvements

1. **A rider must never sit inside another person.** Reproduce the reported regression before and after. Audit the transformation in main.js updateRide, seatOffset, trainSeatWorld, boardTrainFolk, dismount and camera smoothing, train.js seat and bench geometry, christmasExpress.js seated decorations, trainfolk.js and multiplayer rider positioning. Trace actual world matrices. Separate static decorations from dynamic villagers and other riders. Check the player's reserved seat even when a villager boarded before the player. Use one seat layout and occupancy policy. Skip a spawn when full. Check other coaches, platforms, ordinary Victorian journeys and Free Play where relevant. Test repeated boarding, every stop, switching 1/2/3, looking behind, curves, low frame rates, replay and reconnect. Inspect the eye and near plane against visible head, torso, hats, sleeves and props, including during transitions. A comment promising a clear seat is insufficient evidence.

2. **Merrills is reported broken.** Use the shared src/games/merrils.js engine and inspect src/expressMerrills.js, gameTable.js and the inn's UI. Solo only in the Express. Red plays against green Mrs Whitmore locally. Verify nine placements each, one per turn, including pieces captured while reserves remain. Show reserve, pieces still on the board and captures clearly. After both reserves are exhausted only slide along an edge to an empty neighbour. At three pieces allow flight. Check mill formation, breaking and reforming mills, choice of valid victim, protected mills, last remaining legal captures, blocking, fewer than three, both winner values including zero, draw, restart and AI legality. Highlight the last move and explain captures. Never let the board jump under the finger or allow a double move. Preserve turn, board, selection and pending removal over close/reopen, boarding, dismounts and arrival. Only a new journey or intentional rematch resets it. Test a whole match through actual controls. Identify real causes rather than assuming the report specifies the bug.

3. **Boot tracks and crunching snow.** Inspect existing src/footprints.js, snow.js, mesher.js, player.js, audio.js, main.js and freeplay/runtime.js. TrampleBuffer currently compares each walker with the previous print across all walkers. Check visual snow vs snow-line predicates, terrain height, paths, rails, slopes, roofs, bridges and snowy platforms. Implement readable alternating, heading-aligned prints, with stride per individual, fade, bounded retention, cleanup and no idle spam. Use the same grounded, distance-based event for a subtle varied procedural crunch, obeying sound preferences and audio unlock. No airborne, underwater, vehicle, camera, teleport or bare-ground trails. Test actual walking in the snow and looking back, several walkers and a train journey. Check frame and draw-call costs.

## End-to-end acceptance

- Start from the public query, /christmas.html, /whitby.html, /whitby-gold.html and the main title. Explain the three lost parcels, the gold reward, voxel moors, free exploration while the train waits and non-attacking creatures at night. Check the first ten seconds on phone and laptop. No account, fare, survival drain, inventory interruption, remote chat, roster polling, backend writes or lost regular saves. Monitor actual requests, workers, WebSockets, error console and IndexedDB before start, during play, replay and exit. Keep seasonal Merlin out of the Express finale until the player steps off.
- At Pickering face the waiting train. Board by button or B. Check Esc, mouse lock re-entry, trackpad, keyboard, walking stick and swipe look. Check cosy carriage, footplate and sky view, ETA, carols, steam effects, whistle, mute, missing audio, background tabs, orientation changes and narrow landscape screens. Avoid HUD overlap. Merrills never advances or blocks the train.
- Stop at Levisham, Goathland and Grosmont. Test stepping off, finding the golden beacon, compass direction and distance, streamed-in obstructions, wandering away and returning, cancelling or confirming forwarding. The train waits indefinitely and cannot eject anyone in motion. Verify collision against moving and stationary trains, slopes, adjacent carriages, corners, tunnel walls and the grotto. Test a continuous real-time ride in addition to acceleration.
- Whitby must hide Father Christmas, both elves and the snowy grotto until dismount. Check framing, waving, lights, elves, foreground lamp, gift hit target and keyboard. Open the wrapped present manually. Confirm 0/1/2/3 outcomes, gold only for three, the James (45) and Henry (9) signature, free full-game link, explore, reopen and replay. Check both PNG downloads, copy-link fallback and LinkedIn destination without publishing. Each 1200×630 image must be legible and its QR must open https://www.moorstead.app/?christmas. Verify both share URLs return the matching Open Graph image and launch the isolated Express. Check scripts/postcard-art.mjs, src/postcardLinks.js, vite.config.js, vercel.json and the service worker. Investigate stale HTML referencing retired chunks during deployment, seen once at the previous rollout.
- Audit graphics and atmosphere with screenshots in Plain, Fine and Ultra. Inspect snow cover and tracks, roofs and trees, church and village access, night contrast, stars and moon, visibility of creatures, fog, horizon, water and coast, shadows, reflection, steam, brasswork, wheels and coach interiors. Check clothing and faces, lighting continuity, clipping, floating props and animation. Time cold navigation, first interactive frame, frame-time spikes during chunk loads, GPU memory and leaks over replay. Distinguish desktop software rendering from real hardware and emulation from physical phones. Prioritise fixes visible to players. Do not simulate 1,000 real visitors on production.

## Apply every relevant improvement across worlds

For **every** proposal and implementation provide a row giving the symptom, common owner, affected worlds, actual call sites changed, proof per world and any deliberate exclusion. Apply reusable fixes once in the common module and wire every applicable consumer in this change. Verify solo Victorian, multiplayer, Free Play, Viking and live title/intro previews. A follow-up suggestion alone does not satisfy a shared fix. Respect era and world-specific behaviour. Keep the Express quest, frozen night, menu, grotto, gifts, AI passenger and backend isolation local.

| Area | Shared ownership and checks |
| --- | --- |
| Lighting, fog, terrain, snow, horizon | environmentFrame.js, horizon.js, sky.js, mesher.js, seasonalLayer.js and festivals/christmas.js. Check main.js, intro and Free Play at matched settings. Preserve Plain fallback, visibility clipping and era gates. |
| People, steering and effects | entities.js, fatherChristmas.js, mobMotion.js, footprints.js, audio.js and player.js. Check shared rigs, actual Free Play walkers and seasonal changes. Preserve cache ownership, wardrobe budget and cleanup. |
| Railway and collisions | train.js, trainSim.js, trainCollision.js, main.js and freeplay/scenery-trains.js. Inspect both main and branch placement. Preserve driver and rider exclusions. No railways in Viking worlds. |
| Controls, UI and board rules | touch.js, ui.js, style.css, games/merrils.js and gameTable.js. Check touch targets and controller lifecycle in each host. Preserve ordinary inn multiplayer rules. |
| Storage and networking | Keep child/adult room boundaries, deterministic generation, existing saves, local-only special and authoritative Free Play behaviour. Keep Free Play modules at most 300 lines. |

## Verification and return

Run focused tests first, then from the canonical repo on Linux with the project venv on PATH run the following.

```bash
export PATH="/home/james/moorstead/venv/bin:$PATH"
node scripts/verify-merrils.mjs
node scripts/verify-train-collision.mjs
npm run verify && npm run build
CHROME=/usr/bin/google-chrome npm run verify:christmas
git diff --check
```

The journey test accelerates legs and moves the player to parcels. Supplement it with real movement, actual camera positions and WebGL screenshots. Use disposable saves and isolated local fixtures. Keep new tests in the repo. Return a prioritised list of defects, file/line evidence, changes made, shared-world matrix, before/after images and performance observations, commands with outcomes, remaining risks and a release recommendation. Be explicit about untested hardware or worlds. Do not weaken tests. Do not commit, push, deploy or sync the mirror yourself.
