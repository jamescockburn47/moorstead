"""Village gossip: a shared event log other villagers can overhear (spec §14).

Minimal, event-sourced slice: every time the player says something to a villager
we append a factual event (who they spoke to, what they said). When another
villager is approached, the most recent events that *don't* involve them are
injected into their prompt as "village talk you've heard." The LLM renders the
gossip in character; it never invents the underlying facts.

Stored as a single JSON list under the brain's memory dir, so it persists with
the per-character memories and is wiped together.
"""
from __future__ import annotations
import json
import os

from . import config

LOG_NAME = "_village_log.json"
MAX_LOG = 50


def _path() -> str:
    os.makedirs(config.MEMORY_DIR, exist_ok=True)
    return os.path.join(config.MEMORY_DIR, LOG_NAME)


def _load() -> list:
    p = _path()
    if not os.path.exists(p):
        return []
    try:
        with open(p, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def _save(events: list) -> None:
    with open(_path(), "w", encoding="utf-8") as f:
        json.dump(events[-MAX_LOG:], f, indent=2, ensure_ascii=False)


def record(npc_id: str, npc_name: str, speaker: str, player_msg: str) -> None:
    """Append what the player said to a villager to the shared log."""
    msg = " ".join((player_msg or "").split())[:120]
    if not msg:
        return
    events = _load()
    events.append({"npc_id": npc_id, "npc_name": npc_name,
                   "speaker": speaker or "The newcomer", "msg": msg})
    _save(events)


def overheard(exclude_id: str, limit: int = 3) -> list:
    """Recent events not involving `exclude_id`, oldest-first, as rendered lines."""
    out = []
    for e in reversed(_load()):
        if e.get("npc_id") == exclude_id:
            continue
        out.append('%s said to %s: "%s"' % (
            e.get("speaker", "The newcomer"), e.get("npc_name", "someone"), e.get("msg", "")))
        if len(out) >= limit:
            break
    out.reverse()
    return out


def gossip_block(exclude_id: str, limit: int = 3) -> str:
    """A prompt block of overheard village talk, or '' if there's none."""
    lines = overheard(exclude_id, limit)
    if not lines:
        return ""
    return ("Village talk you have ACTUALLY overheard about the newcomer. This is "
            "the ONLY gossip you know - never invent other rumours or events:\n"
            + "\n".join("- " + line for line in lines))
