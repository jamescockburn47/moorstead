import json
import os
import time

from . import config

ALLOWED_TYPES = {
    "promise",
    "request_help",
    "insult",
    "compliment",
    "gift_given",
    "task_offer",
    "task_complete",
    "secret_shared",
    "world_change_request",
}

_INSULT_WORDS = ("rubbish", "ugly", "stupid", "hate", "awful", "useless")
_COMPLIMENT_WORDS = ("thank", "thanks", "kind", "lovely", "brilliant", "good job")


def _events_path():
    os.makedirs(config.MEMORY_DIR, exist_ok=True)
    return os.path.join(config.MEMORY_DIR, "_events.json")


def _load_events():
    path = _events_path()
    if not os.path.exists(path):
        return []
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def _save_events(rows):
    with open(_events_path(), "w", encoding="utf-8") as f:
        json.dump(rows, f, indent=2, ensure_ascii=False)


def validate_event(event):
    etype = event.get("type")
    if etype not in ALLOWED_TYPES:
        return None
    if not event.get("target_id") or not event.get("summary"):
        return None
    clean = {
        "type": etype,
        "source_id": event.get("source_id", "player"),
        "target_id": event["target_id"],
        "target_name": event.get("target_name", event["target_id"]),
        "summary": event["summary"],
        "salience": float(event.get("salience", 0.5)),
        "valence": int(event.get("valence", 0)),
        "known_by": list(event.get("known_by", [event["target_id"]])),
    }
    if "ts" in event:
        clean["ts"] = event["ts"]
    return clean


def _player_event(event_type, target_id, target_name, summary, salience, valence):
    return {
        "type": event_type,
        "source_id": "player",
        "target_id": target_id,
        "target_name": target_name,
        "summary": summary,
        "salience": salience,
        "valence": valence,
    }


def extract_player_events(target_id, target_name, message):
    text = message.strip()
    low = text.lower()
    found = []
    if "promise" in low or "i will" in low or "i'll" in low:
        found.append(_player_event(
            "promise", target_id, target_name,
            f"Player promised {target_name}: {text}", 0.8, 1,
        ))
    elif any(word in low for word in _INSULT_WORDS):
        found.append(_player_event(
            "insult", target_id, target_name,
            f"Player insulted {target_name}: {text}", 0.9, -1,
        ))
    elif any(word in low for word in _COMPLIMENT_WORDS):
        found.append(_player_event(
            "compliment", target_id, target_name,
            f"Player was kind to {target_name}: {text}", 0.55, 1,
        ))
    return [e for e in (validate_event(e) for e in found) if e is not None]


def record_event(event):
    clean = validate_event(event)
    if clean is None:
        return None
    clean.setdefault("ts", int(time.time()))
    rows = _load_events()
    rows.append(clean)
    _save_events(rows[-200:])
    return clean


def propagate(character_ids):
    rows = _load_events()
    changed = False
    for row in rows:
        known = set(row.get("known_by", [row.get("target_id")]))
        if float(row.get("salience", 0.0)) < 0.5:
            continue
        for cid in character_ids:
            if cid not in known:
                known.add(cid)
                changed = True
        row["known_by"] = sorted(known)
    if changed:
        _save_events(rows)


def context_block(character_id, limit=4):
    rows = [
        e for e in _load_events()
        if character_id in e.get("known_by", [e.get("target_id")])
    ]
    rows = sorted(rows, key=lambda e: (float(e.get("salience", 0)), int(e.get("ts", 0))), reverse=True)
    if not rows:
        return ""
    bits = []
    for e in rows[:limit]:
        prefix = "overheard: " if e.get("target_id") != character_id else ""
        bits.append(f"- {prefix}{e['summary']}")
    return "Known recent events:\n" + "\n".join(bits)
