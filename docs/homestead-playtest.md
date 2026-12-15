# Moorstead 3.9.0 beta 1

## Play together

Free Play remains a separate sandbox. The historical worlds keep survival costs, landmarks and licences. In either era, find open ground away from buildings, platforms and the tide. Start with a wall or a small hut. Press B, place a Base Flag or use Pause. Press again to confirm a move. The previous site loses flag protection as soon as you move. An old build may heal on the next sweep, so finish relocating anything valuable first.

The gold circle on the small map shows the home. Home projects are optional. Try a fold with eight fence posts and a gate, a workshop with a bench, strongbox and light, or a lookout with a high window. A neighbour brings a housewarming gift once the home has walls, roof, a light, a window and a bench or range. The projects count work from other builders inside the circle. A gift can be claimed once per player per world.

| Rule | Scope |
|---|---|
| Unflagged building | At least 144 game days in solo, 72 hours on the adult shared clock, seven days on the children's shared clock |
| Flag | One active site per player and world. The circle starts at 10 blocks |
| First expansion | 24 distinct built columns inside radius 10 unlock radius 14 |
| Garden | Keep those inner 24 and cover 64 columns inside radius 14 to unlock radius 18 |
| Excavation | A shallow cellar down to three blocks below grade. Deeper digging still follows quarry and licence rules |
| Resource recovery | Ordinary resource gathering and temporary holes outside the home can heal sooner. The tide still clears unoccupied solo beach digs |
| Moving or dismantling | Protection follows the flag. Removing enough work can shrink the circle. Separate deeds can cover other sites |

This is protection against automatic reversion. A home is a shared building area. The flag does not grant exclusive rights to every block. Avoid placing valuables on the boundary if you intend to remove the inner building.

## Before merging

Run npm run verify and npm run build. Test the production build from a new browser profile. Confirm both saves and recovery before testing a shared room. Use a disposable relay and two isolated players for shared tests.

1. Build before flagging. Advance the game clock beyond expiry. Compare a flagged wall with a matching wall outside the circle and a mined hole.
2. Leave the room. Rejoin and check the flag, circle and saved pocket. Try moving the other player's flag. Move your own and verify one remains.
3. Build the workshop with another player. Collect its gift twice and reload. Verify one award.
4. In Castleton, open Q with a parcel selected. Help Nell. Miss the train once, then ride to Danby. Verify the first ticket is used on boarding. Try changing at Grosmont.
5. Start the Viking world. Complete a hall game and a voyage. Return after spending the resources that earned a milestone. Inspect the journal and visit Sigurd.
6. Review the home circle, pause controls and recovery flow on a real tablet. Watch a child play the first ten minutes without prompting. Ask which thing they would build or explore next.

## Shared service integration

The Python relay here is a reference implementation. Compare it with the running Evo service first. The repository copy does not include all the live service integrations. Do not overwrite the running combined relay with this file. Preserve the deployed account checks, epoch gates, Free Play routes, notes, stalls and other extensions. The new logic belongs only in the ordinary world handlers.

The init payload advertises homeVersion 1 and serverDay. Clients with an older relay display a return-point message without guaranteeing protection. Server-stamp the edits. Use the real-world height mirror and data file for cellar checks. A missing height mirror falls back to flag height for the cellar and reduces foundation protection. Check negative coordinates, era suffixes and shards against production routing.

Back up the room files and saved pockets together before migration. Review an isolated copy first. The upgrade restarts the grace clock for surviving edits on first load and creates a pre-home room backup. Missing legacy edits cannot be reconstructed. Legacy single-pocket files that lack an era default to 1900. Check ambiguous saves before importing. Confirm a clean restart and test rollback with the pre-upgrade room files, pockets and previous service together.

Local verification covers controlled gameplay states and a temporary two-client relay. Live Evo performance, human playtesting and end-to-end production migration remain outstanding.
