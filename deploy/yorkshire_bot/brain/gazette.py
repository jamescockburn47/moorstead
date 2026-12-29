"""The Moorstead Gazette — a weekly parish newspaper, written by the LLM from REAL
world state (the living-roster snapshot + anonymous aggregates of recent village
events) in a Victorian 1900 North-Yorkshire country-paper voice.

Design (mirrors the codebase's patterns):
  - Router module like roster_api.py, wired into app.py via include_router.
  - One modest LLM completion per real-time week (the model is shared with live
    NPC chat): generated lazily on the first stale hit, guarded by a threading
    lock so concurrent requests never double-generate. Between failed attempts a
    retry throttle stops every hit paying an LLM timeout.
  - Cached to a JSON file under config.MEMORY_DIR so restarts don't regenerate.
  - NEVER 500s for want of prose: on any LLM/parse/validation failure it serves
    the previous cached issue, else the hand-written seed issue #0.

Player privacy / kid-safety: no player names and no raw player text ever reach
the prompt. Recent player events are aggregated to COUNTS of positive-valence
types only ("three kindnesses were shown"); NPC intents are short, scrubbed and
capped before use. Generated output is schema-validated, length-clamped and
profanity-screened; anything that fails falls back to the previous issue.
"""
import json
import logging
import os
import re
import threading
import time

from fastapi import APIRouter, Request

try:
    from . import config, ollama_client          # when imported as brain.gazette (server)
except ImportError:
    import config, ollama_client                 # flat import under pytest (brain/ on sys.path)

logger = logging.getLogger("brain.gazette")
router = APIRouter()

# ---------------------------------------------------------------------------
# Issue clock: real-time weekly. Epoch is midnight UTC 25 June 1926+100 (i.e.
# 2026-06-25), so the first live week is issue 1 and the seed issue is 0. The
# brain has no game clock, so epoch weeks are the honest choice.
# ---------------------------------------------------------------------------
GAZETTE_EPOCH = 1782345600            # 2026-06-25 00:00 UTC (a whole day: 20629 * 86400)
GAZETTE_PERIOD = int(os.environ.get("BRAIN_GAZETTE_PERIOD", 7 * 86400))
GAZETTE_RETRY_SECONDS = int(os.environ.get("BRAIN_GAZETTE_RETRY", 300))
GAZETTE_NUM_PREDICT = int(os.environ.get("BRAIN_GAZETTE_TOKENS", 800))

_lock = threading.Lock()
_cache = None                         # in-memory copy of the last good issue dict
_last_fail = 0.0                      # wall time of the last failed generation attempt


def current_issue(now):
    return max(0, int((int(now) - GAZETTE_EPOCH) // GAZETTE_PERIOD))


_ORDINAL = {1: "st", 2: "nd", 3: "rd", 21: "st", 22: "nd", 23: "rd", 31: "st"}


def masthead_date(now):
    """The real date rendered as the in-world masthead: same day and month, year 1900."""
    t = time.gmtime(now)
    weekday = time.strftime("%A", t)
    month = time.strftime("%B", t)
    suffix = _ORDINAL.get(t.tm_mday, "th")
    return f"{weekday}, the {t.tm_mday}{suffix} of {month}, 1900"


def _cache_path():
    os.makedirs(config.MEMORY_DIR, exist_ok=True)
    return os.path.join(config.MEMORY_DIR, "_gazette.json")


def _load_cache():
    """Disk -> memory, once. Any unreadable file is treated as no cache."""
    global _cache
    if _cache is not None:
        return _cache
    try:
        with open(_cache_path(), "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict) and "issue" in data and "stories" in data:
            _cache = data
    except Exception:  # noqa: BLE001 - missing/corrupt cache just means regenerate
        _cache = None
    return _cache


def _save_cache(issue_dict):
    """Atomic write (tmp + replace) so a crash mid-write can't corrupt the cache."""
    path = _cache_path()
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(issue_dict, f, indent=2, ensure_ascii=False)
    os.replace(tmp, path)


# ---------------------------------------------------------------------------
# Hand-written seed: issue #0, served before the first successful generation.
# Names used are the canonical curated cast (safe, period-true).
# ---------------------------------------------------------------------------
SEED_ISSUE = {
    "issue": 0,
    "date": "Midsummer week, 1900",
    "headline": "GAZETTE COMES TO T' MOORS — PARISH TO HAVE ITS OWN PAPER",
    "stories": [
        {
            "title": "A Newspaper for Moorstead",
            "body": ("After much talk in the pub and not a little argument at the notice board, "
                     "the parish is to have its own weekly paper. All the doings of the dale — "
                     "markets, trains, sheep and strange lights on the tops — shall be set down "
                     "here for any soul who can read, and read aloud for any who cannot."),
        },
        {
            "title": "Jet Trade Steady at Whitby",
            "body": ("Mr Amos Burnett, jet-cutter of Whitby, reports the jet trade steady and the "
                     "workshops busy. Fine black stone from the cliffs is wanted in every great "
                     "town, and a polished piece fetches a handsome price at the coast."),
        },
        {
            "title": "Fish Dear Inland, as Ever",
            "body": ("Mrs Mary Agar, fishwife, was seen setting out along the Esk with her creel "
                     "full. Sea fish is worth more the further it travels from the tide, and them "
                     "that carry it inland by train do very nicely, thank you."),
        },
        {
            "title": "Platelayers Busy on the High Line",
            "body": ("Mr Tom Pennock and the platelaying gang have been out on the Whitby and "
                     "Pickering line seeing to the rails over the moor. Passengers are asked to "
                     "mind the timetable and to be stood ON the platform when she calls, not "
                     "running down the bank waving their hat."),
        },
    ],
    "notices": [
        "LOST: one ewe, answers to nowt, last seen heading for the high moor with purpose. Reward of a kind word.",
        "The evening train will call at all stations, weather and sheep permitting.",
        "Mrs Harland, herbwife of Lealholm, advises all bairns to wear a muffler on the tops, fog or no fog.",
    ],
    "generatedAt": GAZETTE_EPOCH,
}


# ---------------------------------------------------------------------------
# Fact digest: REAL world state -> short plain-text facts for the prompt.
# ---------------------------------------------------------------------------
_BANNED = re.compile(
    r"\b(fuck\w*|shit\w*|bitch\w*|bastard\w*|cunt\w*|piss\w*|wank\w*|twat\w*|"
    r"bugger\w*|arsehole\w*|asshole\w*|dick\w*|prick\w*|slut\w*|whore\w*|"
    r"kill(?:ed|ing)?|murder\w*|blood(?:y|ied)?|corpse\w*|sex\w*|drugs?)\b",
    re.IGNORECASE,
)


def _clean_fragment(text, cap=90):
    """A short, screened fragment safe to place in the prompt (NPC intents are raw
    small-model output; screen them the same as everything else)."""
    text = re.sub(r"\s+", " ", str(text or "")).strip()[:cap]
    if not text or _BANNED.search(text):
        return ""
    return text


def _roster_facts(snapshot, issue_no):
    """Digest the live roster snapshot into a handful of true, printable facts."""
    npcs = (snapshot or {}).get("npcs") or []
    facts = []
    if not npcs:
        return facts
    at = [n for n in npcs if (n.get("state") or {}).get("kind") == "at"]
    walking = [n for n in npcs if (n.get("state") or {}).get("kind") == "walk"]
    riding = [n for n in npcs if (n.get("state") or {}).get("kind") == "rail"]
    facts.append(f"The parish counts {len(npcs)} souls; this hour {len(riding)} are riding "
                 f"the trains, {len(walking)} are walking between villages, and the rest are "
                 f"at their work or their rest.")
    towns = {}
    for n in at:
        p = (n.get("state") or {}).get("place") or ""
        if p:
            towns[p] = towns.get(p, 0) + 1
    if towns:
        busiest = max(towns, key=towns.get)
        facts.append(f"The busiest spot this week is {busiest}, with {towns[busiest]} folk about.")
    for n in riding[:3]:
        st = n.get("state") or {}
        name, role = _clean_fragment(n.get("name"), 40), _clean_fragment(n.get("role"), 30)
        if name and st.get("line") and st.get("toStn"):
            facts.append(f'{name}, {role}, is riding the {st["line"]} train to {st["toStn"]}.')
    for n in walking[:3]:
        st = n.get("state") or {}
        name, role = _clean_fragment(n.get("name"), 40), _clean_fragment(n.get("role"), 30)
        if name and st.get("to"):
            facts.append(f'{name}, {role}, is on the road from {st.get("from", "home")} to {st["to"]}.')
    # A rotating sample of workers-at-home with something to say for themselves.
    busy = [n for n in at if _clean_fragment(n.get("intent")) and
            (n.get("intent") or "").strip().lower() not in ("resting", "")]
    if busy:
        start = issue_no % max(1, len(busy))
        picked = (busy + busy)[start:start + 6]
        for n in picked:
            name = _clean_fragment(n.get("name"), 40)
            role = _clean_fragment(n.get("role"), 30)
            place = _clean_fragment((n.get("state") or {}).get("place"), 30)
            intent = _clean_fragment(n.get("intent"))
            if name and intent:
                facts.append(f"{name}, {role} at {place}: '{intent}'.")
    return facts


# Positive-valence event types only; aggregated to a COUNT (no names, no text).
_KIND_TYPES = {"gift_given", "compliment", "promise", "task_complete"}


def _events_facts(now):
    try:
        path = os.path.join(config.MEMORY_DIR, "_events.json")
        with open(path, "r", encoding="utf-8") as f:
            rows = json.load(f)
    except Exception:  # noqa: BLE001
        return []
    week_ago = int(now) - GAZETTE_PERIOD
    kind = sum(1 for r in rows
               if r.get("type") in _KIND_TYPES
               and int(r.get("valence", 0)) >= 0
               and int(r.get("ts", 0)) >= week_ago)
    if kind <= 0:
        return []
    return [f"Visitors to the parish showed {kind} kindnesses to villagers this week "
            f"(gifts given, kind words said, promises made). No names — the Gazette "
            f"respects a good deed done quietly."]


# Standing period colour: true trade facts of the world (matches the client's
# game-facts corpus) so the market column is grounded, not invented.
_TRADE_COLOUR = [
    "Coal is cheap at the pit villages and dearer at the coast.",
    "Sea fish is worth more the further inland it travels.",
    "Wool sells well at Whitby and Pickering.",
    "Whitby jet, ammonites and ironstone fetch good prices with the right buyer.",
    "One steam train works each line; the wagon brass arrives with the train.",
]


def build_messages(snapshot, now, issue_no):
    facts = _roster_facts(snapshot, issue_no) + _events_facts(now)
    facts_block = "\n".join(f"- {f}" for f in facts) if facts else "- A quiet week on the moors."
    colour_block = "\n".join(f"- {c}" for c in _TRADE_COLOUR)
    sys = (
        "You write THE MOORSTEAD GAZETTE, the weekly parish newspaper of a village on the "
        "North York Moors in the year 1900. Voice: a Victorian country weekly — warm, dry, "
        "gently comic, proud of small doings. Headlines in CAPITAL LETTERS like a period "
        "paper. You may weave in local folklore (hobs, boggles, the odd strange light on "
        "the tops) as playful speculation, never as fright. STRICT RULES: kid-safe and "
        "gentle; nothing from after 1900 (no motor cars, telephones, electric light, or "
        "modern words); no real-world people or places beyond the moors and their market "
        "towns; base every story on the FACTS provided, embellished in voice but never "
        "contradicted. Reply with ONE JSON object and NOTHING else (no prose before or "
        "after, no code fences):\n"
        '{"headline":"...","stories":[{"title":"...","body":"..."}],"notices":["..."]}\n'
        "Exactly 4 stories (each body 2-4 sentences) and 3 short notices (one line each, "
        "the small-ads kind: lost sheep, train times, church teas, a polite complaint)."
    )
    user = (
        f"Facts from the parish this week (true; use them):\n{facts_block}\n\n"
        f"Standing truths of trade on the moors (for the market column):\n{colour_block}\n\n"
        "Write this week's Gazette now, as ONE JSON object."
    )
    return [{"role": "system", "content": sys}, {"role": "user", "content": user}]


# ---------------------------------------------------------------------------
# Parse + validate: tolerant of small-model quirks, strict on the schema.
# ---------------------------------------------------------------------------
def _extract_json(text):
    """First balanced top-level {...} that parses. Greedy slice first (usual case),
    then a string-aware brace scan (models sometimes append stray prose/objects)."""
    if not text:
        return None
    text = re.sub(r"```(?:json)?", "", text)
    i, j = text.find("{"), text.rfind("}")
    if i < 0 or j <= i:
        return None
    try:
        obj = json.loads(text[i:j + 1])
        if isinstance(obj, dict):
            return obj
    except Exception:  # noqa: BLE001
        pass
    depth, start, in_str, esc = 0, -1, False, False
    for k, ch in enumerate(text):
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            if depth == 0:
                start = k
            depth += 1
        elif ch == "}" and depth > 0:
            depth -= 1
            if depth == 0 and start >= 0:
                try:
                    obj = json.loads(text[start:k + 1])
                    if isinstance(obj, dict):
                        return obj
                except Exception:  # noqa: BLE001
                    continue
    return None


def _clean_line(text, cap):
    text = re.sub(r"\s+", " ", str(text or "")).strip()[:cap]
    return "" if _BANNED.search(text) else text


def validate_issue(obj, issue_no, now):
    """Coerce the model's object into the response schema, or None if it can't
    honestly be made to fit (caller falls back — the reader never sees junk)."""
    if not isinstance(obj, dict):
        return None
    headline = _clean_line(obj.get("headline"), 140)
    if not headline:
        return None
    stories = []
    for s in obj.get("stories") or []:
        if not isinstance(s, dict):
            continue
        title = _clean_line(s.get("title"), 120)
        body = _clean_line(s.get("body"), 900)
        if title and body:
            stories.append({"title": title, "body": body})
        if len(stories) >= 5:
            break
    if len(stories) < 3:
        return None
    notices = []
    for n in obj.get("notices") or []:
        line = _clean_line(n, 300)
        if line:
            notices.append(line)
        if len(notices) >= 4:
            break
    if len(notices) < 2:
        return None
    return {
        "issue": issue_no,
        "date": masthead_date(now),
        "headline": headline,
        "stories": stories,
        "notices": notices,
        "generatedAt": int(now),
    }


def generate_issue(snapshot, now):
    """One modest completion -> validated issue dict, or None on any failure."""
    issue_no = current_issue(now)
    try:
        text, _ = ollama_client.chat(
            build_messages(snapshot, now, issue_no),
            num_predict=GAZETTE_NUM_PREDICT, temperature=0.85, timeout=90.0,
        )
    except Exception as e:  # noqa: BLE001 - includes OllamaError; any failure -> fallback
        logger.warning("gazette generation failed: %s", e)
        return None
    issue = validate_issue(_extract_json(text), issue_no, now)
    if issue is None:
        logger.warning("gazette reply failed validation (len=%d)", len(text or ""))
    return issue


def get_gazette(snapshot, now=None):
    """The endpoint's brain: serve the cached issue if current; otherwise generate
    under the lock (concurrent hits wait, re-check, and reuse — never a double
    generation); on failure serve the previous issue or the seed. Never raises."""
    global _cache, _last_fail
    now = now or time.time()
    cur = current_issue(now)
    cached = _load_cache()
    if cached and cached.get("issue") == cur:
        return cached
    with _lock:
        cached = _load_cache()                      # re-check: another request may have won
        if cached and cached.get("issue") == cur:
            return cached
        if now - _last_fail >= GAZETTE_RETRY_SECONDS:   # throttle: don't pay an LLM timeout per hit
            issue = generate_issue(snapshot, now)
            if issue is not None:
                _cache = issue
                try:
                    _save_cache(issue)
                except Exception as e:  # noqa: BLE001 - disk trouble mustn't kill the reply
                    logger.warning("gazette cache write failed: %s", e)
                return issue
            _last_fail = now
        return cached or SEED_ISSUE


@router.get("/api/gazette")
def gazette(request: Request):
    """This week's Moorstead Gazette. Cached weekly; never 500s for want of prose."""
    sim = getattr(request.app.state, "roster", None)
    snapshot = sim.snapshot(time.time()) if sim is not None else None
    return get_gazette(snapshot)
