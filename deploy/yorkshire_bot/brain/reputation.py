import json
import os

from . import config, memory


def new_state():
    return {"villagers": {}}


_DELTAS = {
    "insult": -4,
    "compliment": 2,
    "promise": 1,
    "gift_given": 3,
    "task_complete": 4,
}


def apply_event(state, event):
    target_id = event.get("target_id")
    if not target_id:
        return state
    delta = _DELTAS.get(event.get("type"), 0)
    villagers = state.setdefault("villagers", {})
    villagers[target_id] = max(-100, min(100, int(villagers.get(target_id, 0)) + delta))
    return state


# Per-player namespacing, mirroring memory._path: None = the legacy shared
# file (MEMORY_DIR/_reputation.json); a player id routes to
# MEMORY_DIR/players/<pid>/_reputation.json so one player's insults never
# colour how a villager treats another player.
def _path(player_id=None):
    base = config.MEMORY_DIR
    pid = memory.sanitise_player_id(player_id)
    if pid is not None:
        base = os.path.join(base, "players", pid)
    os.makedirs(base, exist_ok=True)
    return os.path.join(base, "_reputation.json")


def load(player_id=None):
    path = _path(player_id)
    if not os.path.exists(path):
        return new_state()
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def save(state, player_id=None):
    with open(_path(player_id), "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2, ensure_ascii=False)


def apply_and_save(event, player_id=None):
    state = load(player_id)
    apply_event(state, event)
    save(state, player_id)
    return state


def score(character_id, player_id=None):
    """This player's standing with one character (0 when unknown)."""
    return int(load(player_id).get("villagers", {}).get(character_id, 0))


def context_block(state, character_id):
    score = int(state.get("villagers", {}).get(character_id, 0))
    if score <= -4:
        return "This villager is wary because of how the player has spoken to them."
    if score >= 4:
        return "This villager has heard and felt reasons to trust the player."
    if score > 0:
        return "This villager has a mildly positive impression of the player."
    return ""
