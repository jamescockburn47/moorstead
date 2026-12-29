# Villager brain

The FastAPI service behind villager conversations, moods, errands and the gazette.
It runs on the EVO from `~/moorstead/yorkshire_bot` as `moorstead-brain` (:8010).
Merging here does not update the running copy.

## Not in this repo

- **The model.** Weights, fine-tunes and training data stay on the EVO. The brain talks to
  whatever `BRAIN_BACKEND`, `BRAIN_URL` and `BRAIN_MODEL` name (see `brain/config.py`).
- **Villager memories** (`brain_memory/`), which hold player conversations.
- **Settings**, in `/etc/moorstead/brain.env`.

## Shared data files

The brain reads four JSON files from `brain/` that already exist elsewhere in this repo, so
they are not duplicated here. From the repo root, before running or deploying it:

```bash
cp data/moors-data.json brain-sync/items.json brain-sync/timetable.json brain-sync/timetable-fixture.json deploy/yorkshire_bot/brain/
```

They are git-ignored in that folder.

## Tests

With `requirements.txt` installed in a virtual environment, from this folder:

```bash
BRAIN_MEMORY_DIR=/tmp/brain-test python -m pytest -m "not integration" brain
```

Known failures as of December 2026: five tests predate the live code and need updating
(`test_characters_returns_roster`, `test_talk_reasserts_on_ooc`,
`test_persona_block_includes_prompt_and_light_lilt`,
`test_talk_accepts_player_name_and_persists_fact`, `test_persona_includes_voice_exemplars`).
