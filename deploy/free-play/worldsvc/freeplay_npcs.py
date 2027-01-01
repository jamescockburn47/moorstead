"""Persistent player-spawned Free Play town NPCs (roles, names, homes, custom profiles, spawners)."""
import json
import re
import uuid

from freeplay_rules import Refused, coordinate, packed

MAX_NPCS = 100
NPC_ROLES = {
    "villager", "farmer", "blacksmith", "baker", "innkeeper",
    "constable", "stationmaster", "doctor", "knight", "child", "rider", "guard",
    "jarl", "huscarl", "shieldmaiden", "skald", "seeress",
    "sheep", "cow", "pony", "dog",
    "spawner-sheep", "spawner-cow", "spawner-pony", "spawner-dog",
}
NPC_JOBS = {"waiter"}  # work a player has asked somebody to do, kept apart from their role
AGE_GROUPS = {"baby", "child", "adult", "elderly"}
GENDERS = {"boy", "girl"}
NAME_CLEAN = re.compile(r"[^\w \-'\.]")
TEXT_CLEAN = re.compile(r"[\x00-\x1f\x7f]+")


def valid_id(value):
    return isinstance(value, str) and len(value) == 32 and all(char in "0123456789abcdef" for char in value)


def clean_name(value):
    if not isinstance(value, str):
        raise Refused("npc", "Invalid NPC name.")
    return NAME_CLEAN.sub("", value).strip()[:32]


def _clean_text(value, limit=80):
    if value is None:
        return ""
    if not isinstance(value, str):
        raise Refused("npc", "Profile text fields must be strings.")
    return TEXT_CLEAN.sub(" ", value).strip()[:limit]


def clean_profile(value):
    if value is None:
        return None
    if not isinstance(value, dict):
        raise Refused("npc", "Invalid NPC profile.")
    if len(packed(value)) > 2200:
        raise Refused("npc", "NPC profile is too large.")
    age_group = str(value.get("ageGroup", "adult")).lower().strip()
    if age_group not in AGE_GROUPS:
        raise Refused("npc", "Choose baby, child, adult, or elderly.")
    age = value.get("age", 30)
    if type(age) is not int or not 0 <= age <= 110:
        raise Refused("npc", "Choose an age between 0 and 110.")
    gender = str(value.get("gender", "boy")).lower().strip()
    if gender not in GENDERS:
        raise Refused("npc", "Choose boy or girl.")
    raw_friends = value.get("friends", [])
    if not isinstance(raw_friends, list) or len(raw_friends) > 8:
        raise Refused("npc", "Friends must be a list of up to 8 names.")
    friends = [_clean_text(item, 36) for item in raw_friends if _clean_text(item, 36)]
    raw_routines = value.get("routines", {})
    if not isinstance(raw_routines, dict):
        raise Refused("npc", "Invalid routines.")
    routines = {
        slot: _clean_text(raw_routines.get(slot, ""), 80)
        for slot in ("morning", "midday", "afternoon", "evening")
    }
    clothes_seed = value.get("clothesSeed", 0)
    if type(clothes_seed) is not int or not 0 <= clothes_seed <= 1_000_000_000:
        clothes_seed = 0
    hair_style = value.get("hairStyle", 0)
    if type(hair_style) is not int or not 0 <= hair_style <= 16:
        hair_style = 0
    return {
        "ageGroup": age_group,
        "age": age,
        "gender": gender,
        "parents": _clean_text(value.get("parents", ""), 80),
        "friends": friends,
        "family": _clean_text(value.get("family", ""), 100),
        "dream": _clean_text(value.get("dream", ""), 80),
        "hobby": _clean_text(value.get("hobby", ""), 80),
        "personality": _clean_text(value.get("personality", ""), 160),
        "routines": routines,
        "animalPersonality": _clean_text(value.get("animalPersonality", ""), 100),
        "clothesSeed": clothes_seed,
        "hairStyle": hair_style,
        "spawner": bool(value.get("spawner", False)),
    }


def validate_spawn(command):
    role = command.get("role")
    if not isinstance(role, str) or role not in NPC_ROLES:
        raise Refused("npc", "Choose a valid town folk type.")
    if not coordinate(command.get("pos")):
        raise Refused("npc", "Place town folk inside the playable moor.")
    clean_name(command.get("name", ""))
    if "profile" in command:
        clean_profile(command["profile"])


def validate_job(command):
    if not valid_id(command["npcId"]):
        raise Refused("npc", "Invalid townsperson identifier.")
    job = command["job"]
    if job is not None and (not isinstance(job, str) or job not in NPC_JOBS):
        raise Refused("npc-job", "Choose a job they know how to do.")
    if not (command["at"] is None if job is None else coordinate(command["at"])):
        raise Refused("npc-job", "Show them where they will work.")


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
    if "profile" in command and command["profile"] is not None:
        npc["profile"] = clean_profile(command["profile"])
    save(db, npc)
    return {npc["id"]: None}, {npc["id"]: npc}


def remove(db, npc_id):
    if not valid_id(npc_id):
        raise Refused("npc", "Invalid townsperson identifier.")
    existing = get(db, npc_id)
    db.execute("DELETE FROM npcs WHERE id=?", (npc_id,))
    return {npc_id: existing}, {npc_id: None}


def employ(db, command):
    """Gives somebody a job at a place, or ends it. Everything else about them stays as it was."""
    before = get(db, command["npcId"])
    if str(before["role"]).startswith("spawner-") or before["role"] in {"sheep", "cow", "pony", "dog"}:
        raise Refused("npc-job", "Only people can have a job.")
    after = {key: value for key, value in before.items() if key != "job"}
    if command["job"] is not None:
        after["job"] = {"kind": command["job"], "at": list(command["at"])}
    if after == before:
        return {}, {}
    save(db, after)
    return {before["id"]: before}, {before["id"]: after}
