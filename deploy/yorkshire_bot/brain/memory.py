import json
import os
import re
import time
from . import config

MAX_RECENT = 16
# Trigger is case-insensitive (scoped (?i:...)) so "My name's" matches; the captured
# name stays case-sensitive so we grab a capitalised name, not the next lowercase word.
_NAME_RE = re.compile(r"\b(?i:my name(?:'s| is)|i'?m|call me)\s+([A-Z][a-z]+)")

# What a player name may look like before it enters durable memory: a letter
# first, then letters/space/apostrophe/hyphen, 2-24 chars total. Anything else
# (code, punctuation soup, a pasted paragraph) is simply not captured.
_SANE_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z' -]{1,23}$")


def sane_player_name(s):
    """The trimmed name iff it looks like a real name (2-24 chars, letters plus
    space/'/-, letter first), else None — junk never becomes a memory fact."""
    if not s:
        return None
    name = str(s).strip()
    return name if _SANE_NAME_RE.fullmatch(name) else None


# The item vocabulary the game client can actually send (exported by the client
# repo's scripts/export-items.mjs into brain-sync/items.json, copied here).
# Absent file -> validation off: a missing sync file must never wedge chat.
try:
    with open(os.path.join(os.path.dirname(__file__), "items.json"), encoding="utf-8") as _f:
        _KNOWN_ITEMS = set(json.load(_f))
except Exception:  # noqa: BLE001
    _KNOWN_ITEMS = None


def _item_ok(name):
    if _KNOWN_ITEMS is None:
        return True
    return str(name or "").strip().lower() in _KNOWN_ITEMS


def new_memory():
    return {"recent": [], "summary": "", "facts": {}, "trust": 0}


# Per-player namespacing (additive): game v2 sends a player_id with every call;
# v1 sends none. None preserves the exact legacy layout (MEMORY_DIR/<char>.json);
# a player id routes to MEMORY_DIR/players/<player_id>/<char>.json so each
# player's relationships, facts and standing are their own.
_PLAYER_ID_RE = re.compile(r"[a-z0-9_-]{1,64}")


def sanitise_player_id(player_id):
    """Normalise a player id for use as a directory name. None means legacy
    (un-namespaced). Lowercases, then accepts only [a-z0-9_-]; anything else —
    including any path-traversal attempt — raises ValueError."""
    if player_id is None:
        return None
    pid = str(player_id).strip().lower()
    if not _PLAYER_ID_RE.fullmatch(pid):
        raise ValueError(f"invalid player_id: {player_id!r}")
    return pid


def _path(character_id, player_id=None):
    base = config.MEMORY_DIR
    pid = sanitise_player_id(player_id)
    if pid is not None:
        base = os.path.join(base, "players", pid)
    os.makedirs(base, exist_ok=True)
    return os.path.join(base, f"{character_id}.json")


def load(character_id, player_id=None):
    p = _path(character_id, player_id)
    if os.path.exists(p):
        with open(p, "r", encoding="utf-8") as f:
            return json.load(f)
    return new_memory()


def save(character_id, mem, player_id=None):
    with open(_path(character_id, player_id), "w", encoding="utf-8") as f:
        json.dump(mem, f, indent=2, ensure_ascii=False)


def append_turn(mem, role, content):
    mem["recent"].append({"role": role, "content": content})
    mem["recent"] = mem["recent"][-MAX_RECENT:]
    return mem


def maybe_capture_facts(mem, user_text):
    m = _NAME_RE.search(user_text)
    if m:
        name = sane_player_name(m.group(1))
        if name:
            mem.setdefault("facts", {})["player_name"] = name
    return mem


# Relationship tiers by accumulated trust (built up through conversation).
TRUST_TIERS = [(25, "Close friend"), (15, "Friend"), (8, "Friendly"),
               (3, "Acquaintance"), (0, "Stranger")]

_RELATIONSHIP_HINTS = {
    "Acquaintance": "You have met this visitor a few times before.",
    "Friendly": "You have chatted with this visitor several times now and are warming to them.",
    "Friend": "You count this visitor as a friend and are always glad to see them.",
    "Close friend": "This visitor is a dear friend whom you trust deeply.",
}


def trust_tier(trust):
    for threshold, label in TRUST_TIERS:
        if trust >= threshold:
            return label
    return "Stranger"


def relationship_hint(trust):
    """Auditable relationship note for the prompt, derived from tracked trust
    (the LLM renders the warmth; it never invents the relationship)."""
    return _RELATIONSHIP_HINTS.get(trust_tier(trust), "")


# Overall standing in the village = how much goodwill you've banked across
# everyone (the social-capital core: be known and liked, and the village helps).
VILLAGE_STANDING = [(100, "Treasured"), (50, "Respected"), (20, "Welcomed"),
                    (5, "Known"), (0, "Newcomer")]


def village_standing(total_trust):
    for threshold, label in VILLAGE_STANDING:
        if total_trust >= threshold:
            return label
    return "Newcomer"


def standing_progress(total_trust):
    """Standing label + progress toward the next standing tier (for the HUD meter)."""
    label = village_standing(total_trust)
    cur_thr = 0
    next_thr = None
    for thr, _lbl in sorted(VILLAGE_STANDING):  # ascending by threshold
        if total_trust >= thr:
            cur_thr = thr
        elif next_thr is None:
            next_thr = thr
    if next_thr is None:
        progress = 1.0
    else:
        span = next_thr - cur_thr
        progress = (total_trust - cur_thr) / span if span > 0 else 1.0
        progress = max(0.0, min(1.0, progress))
    return {"standing": label, "next_threshold": next_thr, "progress": round(progress, 3)}


def bump_trust(mem, amount=1, cap=99):
    mem["trust"] = min(mem.get("trust", 0) + amount, cap)
    return mem


def gift_trust(mem, amount=3, cap=99):
    """A small gift builds the relationship faster than a chat (which is +1)."""
    mem["trust"] = min(mem.get("trust", 0) + amount, cap)
    return mem


# Bound on remembered gift items: enough for the prompt to feel specific,
# bounded so the fact list can't grow without limit.
MAX_GIFT_FACTS = 12


def _gift_item(g):
    """Item name of a stored gift, whichever shape it is: new records are
    {item, ts} dicts, legacy saves hold plain strings."""
    return g.get("item") if isinstance(g, dict) else g


def record_gift_fact(mem, item):
    """Durable, auditable record of a gift received (most recent last, no
    duplicates) so later prompts reference real gifts, never invented ones.
    Only REAL game items (brain/items.json) are recorded — a junk name is
    silently dropped, never an error (chat must not break over a bad item).
    New records are {item, ts} dicts; dedupe spans legacy string entries."""
    item = str(item or "").strip().lower()
    if not item or not _item_ok(item):
        return mem
    gifts = mem.setdefault("facts", {}).setdefault("gifts_received", [])
    gifts[:] = [g for g in gifts if _gift_item(g) != item]
    gifts.append({"item": item, "ts": int(time.time())})
    del gifts[:-MAX_GIFT_FACTS]
    return mem


# Bound on remembered trades, like gifts: specific enough to feel known, bounded.
MAX_TRADE_FACTS = 12


def record_trade_fact(mem, item, qty=1, direction="sell"):
    """Durable, auditable record of trades done with this character so later
    prompts reference real deals. direction 'sell' = the visitor sold TO this
    character; anything else = bought FROM them. Repeat trades of the same good
    accumulate (so a stack sold one click at a time reads as the real total).
    Only REAL game items (brain/items.json) are recorded — junk is silently
    dropped. Every record carries a unix-seconds ts (refreshed on accumulate:
    it marks the LAST time this deal happened)."""
    item = str(item or "").strip().lower()
    if not item or not _item_ok(item):
        return mem
    try:
        qty = max(1, int(qty))
    except (TypeError, ValueError):
        qty = 1
    d = "sell" if direction == "sell" else "buy"
    now = int(time.time())
    trades = mem.setdefault("facts", {}).setdefault("trades", [])
    for t in trades:
        if isinstance(t, dict) and t.get("dir") == d and t.get("item") == item:
            t["qty"] = int(t.get("qty", 0)) + qty
            t["ts"] = now
            trades.remove(t)
            trades.append(t)  # most-recent last
            del trades[:-MAX_TRADE_FACTS]
            return mem
    trades.append({"dir": d, "item": item, "qty": qty, "ts": now})
    del trades[:-MAX_TRADE_FACTS]
    return mem


def _format_trade(t):
    """Render a stored trade for the prompt. Tolerates any legacy string entries."""
    if not isinstance(t, dict):
        return str(t)
    verb = "sold you" if t.get("dir") == "sell" else "bought from you"
    item = t.get("item", "")
    qty = int(t.get("qty", 1))
    return f"{verb} {qty} {item}" if qty > 1 else f"{verb} {item}"


def append_transcript(character_id, player_id, turns):
    """Append turns to a durable, append-only transcript for this (player,
    character) pair — the PERMANENT record (the 'recent' window is capped for
    prompting and scrolls; this never drops anything, so a parent can review the
    whole conversation). turns: iterable of (role, text). Fail-safe: never raises."""
    try:
        base = config.MEMORY_DIR
        pid = sanitise_player_id(player_id)
        if pid is not None:
            base = os.path.join(base, "players", pid)
        os.makedirs(base, exist_ok=True)
        path = os.path.join(base, f"{character_id}.log.jsonl")
        ts = time.time()
        with open(path, "a", encoding="utf-8") as f:
            for role, text in turns:
                f.write(json.dumps({"ts": ts, "role": role, "text": text},
                                   ensure_ascii=False) + "\n")
    except Exception:
        pass


def context_block(mem):
    bits = []
    if mem.get("summary"):
        bits.append(f"What you remember about this visitor: {mem['summary']}")
    name = (mem.get("facts") or {}).get("player_name")
    if name:
        bits.append(
            f"The visitor you are talking to is called {name}. When you address "
            f"them by name, use \"{name}\" — no other name, even if an old "
            f"conversation used a different one.")
    gifts = (mem.get("facts") or {}).get("gifts_received")
    if gifts:
        bits.append("Gifts this visitor has brought you before: "
                    + ", ".join(str(_gift_item(g)) for g in gifts) + ".")
    trades = (mem.get("facts") or {}).get("trades")
    if trades:
        bits.append("Trades this visitor has made with you before: "
                    + "; ".join(_format_trade(t) for t in trades) + ".")
    hint = relationship_hint(mem.get("trust", 0))
    if hint:
        bits.append(hint)
    return "\n".join(bits)


def recent_messages(mem):
    return [{"role": m["role"], "content": m["content"]} for m in mem.get("recent", [])]
