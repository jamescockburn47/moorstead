"""LLM-driven agency: an active NPC decides its next action via the local LLM, chosen from a
whitelist, validated, and executed against the logical world. Falls back to the scripted policy
(advance_plan) or a safe rest whenever the LLM is slow/down/invalid, so the sim never wedges.
This slice wires goTo/boardTrain/workTrade/wait; sell/buy/say/giveParcel are deferred (they need
a server-side economy/chat model)."""
import json

try:
    from . import world, roster_sim, ollama_client
except ImportError:                                  # flat import under pytest (brain/ on sys.path)
    import world, roster_sim, ollama_client


def _h(s):
    """A STABLE FNV-1a hash. Python's builtin hash() is salted per process, which would make
    the errand cadence jitter on every restart; this is reproducible run-to-run."""
    h = 2166136261
    for c in s:
        h = ((h ^ ord(c)) * 16777619) & 0xFFFFFFFF
    return h


ERRAND_PERIOD = 1800  # ~seconds between an NPC's errands, staggered per NPC; tune for how many travel at once


def _errand_due(npc, now):
    """She's due an errand once it's been ERRAND_PERIOD since her last one. last_errand is seeded
    staggered per id on her first decision (so the cast doesn't all set off together) and reset to
    `now` when she departs — so each NPC travels about once a period. Unlike a fixed time-window it
    never 'expires' before the slow, capped ActPump gets round to her, so errands reliably fire."""
    return (now - npc.last_errand) >= ERRAND_PERIOD


def _neighbours(place, k=3):
    """Up to k nearest *known towns* by x,z (for goTo options). Only towns that resolve in
    world.TOWNS are offered, so every suggestion is a valid goTo target."""
    meta = {t["name"]: t for t in world._DATA["towns"]}
    if place not in meta:
        return []
    a = meta[place]
    others = sorted((o for o in meta if o != place and o in set(world.TOWNS)),
                    key=lambda o: (meta[o]["x"] - a["x"]) ** 2 + (meta[o]["z"] - a["z"]) ** 2)
    return others[:k]


def _rail_options(place, to_market=False):
    """(line, dest) pairs the NPC could board from `place`: always the adjacent stations on its
    lines; when to_market, also each line's two TERMINI (the market/port ends worth a day's
    trip), so a travel day can reach somewhere worth going, not just the next halt."""
    out = []
    for line, stops in world.LINES.items():
        if place in stops:
            i = stops.index(place)
            for j in (i - 1, i + 1):
                if 0 <= j < len(stops):
                    out.append((line, stops[j]))
            if to_market:
                for term in (stops[0], stops[-1]):
                    if term != place and (line, term) not in out:
                        out.append((line, term))
    return out


def _valid_travel(npc, act):
    """Would this goTo/boardTrain actually apply from npc.place? (mirrors apply_action's checks)."""
    a = act.get("action")
    p = act.get("params") or {}
    if a == "goTo":
        return p.get("place") in world.TOWNS and p.get("place") != npc.place
    if a == "boardTrain":
        line, dest = p.get("line"), p.get("dest")
        stops = world.LINES.get(line, [])
        return line in world.LINES and npc.place in stops and dest in stops and dest != npc.place
    return False


def _errand_destinations(place):
    """(line, dest) pairs worth an errand from `place`: every other stop on each line through
    `place`. Spreads trips across the line's stops instead of always the two termini."""
    out = []
    for line, stops in world.LINES.items():
        if place in stops:
            for st in stops:
                if st != place:
                    out.append((line, st))
    return out


MOUNTED_ROLES = {
    "drover", "farmer", "gentry", "doctor", "parson", "carrier", "squire",
    "ostler", "carter", "shepherd", "gamekeeper", "constable", "rambler",
}
MAX_STATION_WAITERS = 2   # max NPCs booked to depart by rail from one station at once


def _pick_errand(npc, now=0.0, allow_rail=True):
    """A purposeful errand from npc.place balanced across parish lanes (horse/foot) and rail.
    Mounted trades and shorter village hops take the lanes; longer inter-dale trips take the train,
    preventing stations from crowding up while bringing horse and foot traffic alive on the roads."""
    nbrs = _neighbours(npc.place, k=3)
    dests = _errand_destinations(npc.place) if allow_rail else []
    slot = _h(npc.id + "|errand") + int(now // ERRAND_PERIOD)
    role = (getattr(npc, "role", "") or "").lower()
    # Mounted/rural roles travel mostly by lane/pony (75%); general townsfolk ~55% lane / 45% rail
    road_bias = 75 if role in MOUNTED_ROLES else 55
    prefer_road = (slot % 100) < road_bias
    if (prefer_road or not dests) and nbrs:
        return {"action": "goTo", "params": {"place": nbrs[slot % len(nbrs)]}}
    if dests:
        # Prefer stops at least 2 halts away when possible so trains serve real journeys
        far = []
        for line, dest in dests:
            stops = world.LINES.get(line, [])
            if npc.place in stops and dest in stops and abs(stops.index(dest) - stops.index(npc.place)) >= 2:
                far.append((line, dest))
        pool = far or dests
        line, dest = pool[slot % len(pool)]
        return {"action": "boardTrain", "params": {"line": line, "dest": dest}}
    if nbrs:
        return {"action": "goTo", "params": {"place": nbrs[0]}}
    return None


def build_messages(npc, now, time_of_day="day"):
    """Build the system+user chat messages. The OFFERED options encode a home-anchored rhythm:
    most days she only works her trade; she travels only when away (heading home) or on a
    staggered 'errand window' (a market day / delivery / kin to see)."""
    place = npc.place
    home = npc.home
    opts = ["wait (rest where you are)", "workTrade (work your trade here)"]
    if place != home:
        # Away on an errand: offer the way home (and the rails, market ends included).
        nbrs = _neighbours(place)
        if home in nbrs:
            opts.append(f"goTo {home} (home)")
        else:
            if nbrs:
                opts.append("goTo one of: " + ", ".join(nbrs))
        for line, dest in _rail_options(place, to_market=True):
            opts.append(f'boardTrain on "{line}" to {dest}')
        situation = (f"You are away from home at {place}. See to your errand, then make your way "
                     f"home to {home}.")
    elif _errand_due(npc, now):
        # An errand day: she MAY set off (neighbours + rails, market ends included) or stay.
        nbrs = _neighbours(place)
        if nbrs:
            opts.append("goTo one of: " + ", ".join(nbrs))
        for line, dest in _rail_options(place, to_market=True):
            opts.append(f'boardTrain on "{line}" to {dest}')
        situation = ("Today you have a reason to travel — market day, a delivery, or kin to see. "
                     "You may set off, or stay and work.")
    else:
        # An ordinary working day: only wait / workTrade are offered.
        situation = "An ordinary working day at home — you work your trade in your town."
    sys = (f"You are {npc.name}, a {npc.role} in the North York Moors, around 1900. You live at "
           f"{home}. You are at {place}. It is {time_of_day}. {situation} Most days you simply "
           f"work your trade; you only travel when there is a real reason. Choose ONE next action. "
           f"Reply with ONE single JSON object and NOTHING else (no prose, no second object). It "
           f"MUST have all three keys action, params, intent:\n"
           '{"action":"wait|workTrade|goTo|boardTrain","params":{...},"intent":"<a few words in your own voice>"}\n'
           "params: goTo needs {\"place\":<town>}; boardTrain needs {\"line\":<line>,\"dest\":<station>}; "
           "wait/workTrade need {}.\n"
           f'Example: {{"action":"workTrade","params":{{}},"intent":"seeing to my work for the day"}}\n'
           "Only choose from these options:\n- " + "\n- ".join(opts))
    return [{"role": "system", "content": sys},
            {"role": "user", "content": "What do you do next? Reply with ONE JSON object including an intent."}]


def _iter_json_objects(text):
    """Yield top-level {...} substrings by brace-balancing (string-aware). Small models often
    emit several objects (e.g. {"action":..}\\n{"intent":..}); the greedy first-to-last-brace
    slice would be invalid JSON, so we scan each balanced object in turn."""
    depth = 0
    start = -1
    in_str = False
    esc = False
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
        elif ch == "}":
            if depth > 0:
                depth -= 1
                if depth == 0 and start >= 0:
                    yield text[start:k + 1]


def parse_action(text):
    """Extract an action object from the model's reply; return dict or None.

    Tolerant of small-model quirks: tries the greedy first-to-last-brace slice, then each
    balanced top-level object. The first object carrying an "action" wins; if a *separate*
    object carries "intent" (a common llama3.2:3b shape), that intent is merged in."""
    if not text:
        return None
    i, j = text.find("{"), text.rfind("}")
    if i < 0 or j <= i:
        return None
    # 1) fast path: the whole {...} span is a single valid object.
    try:
        obj = json.loads(text[i:j + 1])
        if isinstance(obj, dict) and "action" in obj:
            return obj
    except Exception:
        pass
    # 2) robust path: scan balanced objects; take the first with "action", merge a stray intent.
    action_obj = None
    stray_intent = None
    for chunk in _iter_json_objects(text):
        try:
            o = json.loads(chunk)
        except Exception:
            continue
        if not isinstance(o, dict):
            continue
        if "action" in o and action_obj is None:
            action_obj = o
        elif "intent" in o and stray_intent is None:
            stray_intent = o.get("intent")
    if action_obj is None:
        return None
    if stray_intent and not action_obj.get("intent"):
        action_obj["intent"] = stray_intent
    return action_obj


def apply_action(npc, act, now, ledger=None):
    """Validate + execute. Returns True if a valid action was applied, else False (caller falls back)."""
    a = act.get("action")
    p = act.get("params") or {}
    intent = str(act.get("intent") or "")[:80]
    if a == "wait":
        npc.intent = intent or "resting"
        npc.state = {"kind": "at", "place": npc.place}
        return True
    if a == "workTrade":
        npc.intent = intent or f"working as a {npc.role}"
        npc.state = {"kind": "at", "place": npc.place}
        return True
    if a == "goTo":
        to = p.get("place")
        if to in world.TOWNS and to != npc.place:
            npc.intent = intent or f"off to {to}"
            roster_sim.start_walk(npc, to, now)
            return True
        return False
    if a == "boardTrain":
        line, dest = p.get("line"), p.get("dest")
        stops = world.LINES.get(line, [])
        if line in world.LINES and npc.place in stops and dest in stops and dest != npc.place:
            npc.intent = intent or f"taking the {line} train to {dest}"
            roster_sim.start_rail(npc, line, dest, now, ledger=ledger)
            return True
        return False
    return False


def _step_home(npc):
    """An action dict that takes ONE step toward home, or None if already home. Prefers a direct
    walk (home adjacent), else a train on a line carrying both ends, else a walk toward the
    neighbour nearest home — so a multi-stop trip unwinds a step at a time."""
    place, home = npc.place, npc.home
    if home == place:
        return None
    if home in _neighbours(place, k=6):
        return {"action": "goTo", "params": {"place": home}}
    for line, stops in world.LINES.items():
        if place in stops and home in stops:
            return {"action": "boardTrain", "params": {"line": line, "dest": home}}
    # No single hop home: walk toward whichever neighbour is nearest home (by x,z).
    meta = {t["name"]: t for t in world._DATA["towns"]}
    nbrs = _neighbours(place, k=6)
    if home in meta and nbrs:
        h = meta[home]
        nbrs = [n for n in nbrs if n in meta]
        if nbrs:
            nearest = min(nbrs, key=lambda o: (meta[o]["x"] - h["x"]) ** 2 + (meta[o]["z"] - h["z"]) ** 2)
            return {"action": "goTo", "params": {"place": nearest}}
    return None


def decide(npc, now, chat_fn=None, ledger=None, station_waiting=None):
    """One LLM decision for npc, with the home-anchored rhythm ENFORCED regardless of the model's
    pick. Returns True if an action was applied; False on any failure (LLM down, unparseable, or
    invalid) so the caller can fall back to the scripted policy.

    chat_fn is INJECTABLE for headless unit tests (pass a mock returning (text, meta)); in
    production it defaults to a short, time-bounded ollama_client.chat call."""
    chat = chat_fn or (lambda msgs: ollama_client.chat(msgs, num_predict=80, temperature=0.7, timeout=30.0))
    if npc.last_errand < 0:
        npc.last_errand = now - (_h(npc.id) % (ERRAND_PERIOD + 450))   # stagger so ~20% start errands straight away
    if npc.place == npc.home:
        npc.away_ticks = 0
    try:
        text, _ = chat(build_messages(npc, now))
    except Exception:
        return False
    act = parse_action(text)
    if not act:
        return False
    a = act.get("action")
    if npc.place != npc.home:
        # Away: do business the first turn, then make for home (don't wander further out).
        npc.away_ticks += 1
        if npc.away_ticks >= 2:
            step = _step_home(npc)
            if step:
                step["intent"] = act.get("intent") or f"heading home to {npc.home}"
                act = step
        elif a in ("goTo", "boardTrain"):
            act = {"action": "workTrade", "params": {}, "intent": "see to business first, don't wander further"}
    elif _errand_due(npc, now):
        # She's due an errand: SET OFF. Cap simultaneous rail departures per station so
        # platforms stay natural (<= MAX_STATION_WAITERS) and send overflow folk by lane/horse.
        rail_full = station_waiting is not None and station_waiting >= MAX_STATION_WAITERS
        if not _valid_travel(npc, act) or (rail_full and act.get("action") == "boardTrain"):
            errand = _pick_errand(npc, now, allow_rail=not rail_full)
            if errand:
                errand["intent"] = act.get("intent") or ("riding down the lane" if errand["action"] == "goTo" else "off on an errand")
                act = errand
        if act.get("action") in ("goTo", "boardTrain"):
            npc.last_errand = now   # she's set off — not due again for a period
    elif a in ("goTo", "boardTrain"):
        # An ordinary day at home: keep her local even if the model wandered off-script.
        act = {"action": "workTrade", "params": {}, "intent": "an ordinary day's work at home"}
    return apply_action(npc, act, now, ledger=ledger)
