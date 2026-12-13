"""Persistent player-spawned Free Play town NPCs (roles, names, homes, undo/reset)."""
import json
import re
import uuid

from freeplay_rules import Refused, coordinate, packed

MAX_NPCS = 64
NPC_ROLES = {
    "villager", "farmer", "blacksmith", "baker", "innkeeper",
    "constable", "stationmaster", "doctor", "child", "rider", "guard",
    "jarl", "huscarl", "shieldmaiden", "skald", "seeress",
    "sheep", "cow", "pony", "dog",
}
NAME_CLEAN = re.compile(r"[^\w \-'\.]")


def valid_id(value):
    return isinstance(value, str) and len(value) == 32 and all(char in "0123456789abcdef" for char in value)


def clean_name(value):
    if not isinstance(value, str):
        raise Refused("npc", "Invalid NPC name.")
    cleaned = NAME_CLEAN.sub("", value).strip()[:32]
    return cleaned


def validate_spawn(command):
    role = command.get("role")
    if not isinstance(role, str) or role not in NPC_ROLES:
        raise Refused("npc", "Choose a valid town folk type.")
    if not coordinate(command.get("pos")):
        raise Refused("npc", "Place town folk inside the playable moor.")
    clean_name(command.get("name", ""))


def get(db, npc_id):
    row = db.execute("SELECT body FROM npcs WHERE id=?", (npc_id,)).fetchone()
    if row is None:
        raise Refused("npc", "That townsperson is no longer here.")
    return json.loads(row[0])


def all_npcs(db):
    return [json.loads(row[0]) for row in db.execute("SELECT body FROM npcs ORDER BY id")]


def save(db, npc):
    db.execute("INSERT OR REPLACE INTO npcs VALUES(?,?)", (npc["id"], packed(npc)))


def restore(db, changes):
    for npc_id, npc in changes.items():
        if npc is None:
            db.execute("DELETE FROM npcs WHERE id=?", (npc_id,))
        else:
            save(db, npc)


def spawn(db, command):
    validate_spawn(command)
    if db.execute("SELECT COUNT(*) FROM npcs").fetchone()[0] >= MAX_NPCS:
        raise Refused("npc-limit", f"At most {MAX_NPCS} spawned town folk can live in this world.")
    npc = {
        "id": uuid.uuid4().hex,
        "role": command["role"],
        "name": clean_name(command.get("name", "")),
        "home": list(command["pos"]),
    }
    save(db, npc)
    return {npc["id"]: None}, {npc["id"]: npc}


def remove(db, npc_id):
    if not valid_id(npc_id):
        raise Refused("npc", "Invalid townsperson identifier.")
    existing = get(db, npc_id)
    db.execute("DELETE FROM npcs WHERE id=?", (npc_id,))
    return {npc_id: existing}, {npc_id: None}
