"""The roster sim: logical NPC state advanced in real time. B.1 decisions are SCRIPTED
(a fixed itinerary per NPC); a later phase replaces the policy with an LLM /act call."""
from dataclasses import dataclass, field

try:
    from . import world          # when imported as brain.roster_sim (server)
    from . import population
    from . import timetable
except ImportError:
    import world                 # when imported flat under pytest (brain/ on sys.path)
    import population
    import timetable

@dataclass
class NPC:
    id: str
    name: str
    role: str
    place: str                       # last known place (where a transit ends / where they stand)
    intent: str = ""
    state: dict = field(default_factory=dict)   # {"kind":"at","place":..} | walk | rail
    itinerary: list = field(default_factory=list)  # scripted steps: ("walk",to) | ("rail",line,to)
    step: int = 0
    home: str = ""                   # the town she lives in (defaults to her starting place)
    away_ticks: int = 0              # consecutive at-rest decisions taken while away from home
    last_errand: float = -1.0        # wall-time she last set off on an errand (seeded staggered on first decide)

    def __post_init__(self):
        if not self.state:
            self.state = {"kind": "at", "place": self.place}
        if not self.home:
            self.home = self.place

# ---- pure executors: (npc, now, ...) -> mutate npc.state/.place; no I/O ----
def start_walk(npc, to, now):
    npc.state = {"kind": "walk", "from": npc.place, "to": to,
                 "started": now, "eta": now + world.WALK_SECONDS}

def start_rail(npc, line, to, now, ledger=None):
    """Book a REAL train call when the timetable knows the line (dep/arr are the
    same call times every client's schedule renders; the seat ledger caps a call
    at 16 so nobody is sent to a train she can't board). Falls back to the legacy
    flat eta when the line is unknown or no ledger is given — old data can never
    wedge the sim."""
    L = timetable.line(line)
    stops = world.LINES.get(line, [])
    if L and ledger is not None and npc.place in stops and to in stops \
            and L["stations"] == stops:
        dep, arr, _dir = ledger.book(line, L, stops.index(npc.place), stops.index(to),
                                     now + timetable.LEAD_SECONDS)
        npc.state = {"kind": "rail", "line": line, "fromStn": npc.place, "toStn": to,
                     "started": now, "dep": dep, "arr": arr, "eta": arr}
        return
    legs = max(1, world.leg_count(line, npc.place, to))
    npc.state = {"kind": "rail", "line": line, "fromStn": npc.place, "toStn": to,
                 "started": now, "eta": now + legs * world.RAIL_SECONDS}

def arrive(npc, now):
    dest = npc.state.get("to") or npc.state.get("toStn") or npc.place
    npc.place = dest
    npc.state = {"kind": "at", "place": dest}

def in_transit(npc):
    return npc.state["kind"] in ("walk", "rail")

def transit_done(npc, now):
    return in_transit(npc) and now >= npc.state["eta"]

def advance_plan(npc, now, ledger=None):
    """Scripted policy: run the next VALID itinerary step (cycling). Skips a step whose
    precondition fails (bad name, or not on the line) and rests if none are valid, so a
    data mismatch can never wedge the sim. A later phase replaces this with the LLM."""
    if not npc.itinerary:
        return
    for _ in range(len(npc.itinerary)):
        kind, *args = npc.itinerary[npc.step % len(npc.itinerary)]
        npc.step += 1
        if kind == "walk":
            (to,) = args
            if to in world.TOWNS:
                npc.intent = f"walking to {to}"
                start_walk(npc, to, now)
                return
        elif kind == "rail":
            line, to = args
            stops = world.LINES.get(line, [])
            if npc.place in stops and to in stops:
                npc.intent = f"taking the {line} train to {to}"
                start_rail(npc, line, to, now, ledger=ledger)
                return
    # nothing runnable from here -> rest in place (safe fallback; never wedges)
    npc.intent = "resting"
    npc.state = {"kind": "at", "place": npc.place}

def build_cast():
    """The curated B.1 deep cast PLUS the procedural crowd (population.generate_population).
    Names/places/lines must exist in world.* (a CLIENT-side contract test asserts every
    emitted name resolves; keep these in step with moors-data). Deterministic: the curated
    six are hand-written and the crowd is seeded, so the order/ids are stable across runs."""
    cast = [
        NPC(id="amos",  name="Amos Burnett",  role="jet-cutter", place="Whitby",
            itinerary=[("walk", "Ruswarp"), ("walk", "Whitby"),
                       ("rail", "Whitby & Pickering", "Pickering"),
                       ("rail", "Whitby & Pickering", "Whitby")]),
        NPC(id="mary",  name="Mary Agar",     role="fishwife",   place="Whitby",
            itinerary=[("walk", "Sleights"), ("walk", "Whitby")]),
        NPC(id="jonty", name="Jonty Featherstone", role="drover", place="Grosmont",
            itinerary=[("rail", "Esk Valley", "Glaisdale"), ("rail", "Esk Valley", "Grosmont")]),
        NPC(id="edith", name="Edith Raw",     role="postmistress", place="Pickering",
            itinerary=[("rail", "Whitby & Pickering", "Goathland"),
                       ("rail", "Whitby & Pickering", "Pickering")]),
        NPC(id="tom",   name="Tom Pennock",   role="platelayer", place="Goathland",
            itinerary=[("walk", "Grosmont"), ("walk", "Goathland")]),
        NPC(id="bess",  name="Bess Harland",  role="herbwife",   place="Lealholm",
            itinerary=[("rail", "Esk Valley", "Danby"), ("rail", "Esk Valley", "Lealholm")]),
    ]
    # The procedural crowd fills the towns around the curated cast (dicts -> NPC dataclasses).
    seen_ids = {n.id for n in cast}
    for d in population.generate_population():
        if d["id"] in seen_ids:
            continue                                    # keep ids unique (curated win)
        seen_ids.add(d["id"])
        cast.append(NPC(id=d["id"], name=d["name"], role=d["role"], place=d["place"],
                        itinerary=d.get("itinerary", [])))
    # Drop any NPC whose itinerary references an unknown line/station, so the sim never wedges.
    out = []
    for n in cast:
        ok = n.place in world.TOWNS
        for kind, *args in n.itinerary:
            if kind == "rail":
                line, to = args
                ok = ok and line in world.LINES and to in world.LINES[line]
            else:
                ok = ok and args[0] in world.TOWNS
        if ok:
            out.append(n)
    return out

class RosterSim:
    def __init__(self, seed_now=0.0):
        self.npcs = build_cast()
        self.seq = 0
        self._launched = False
        self.ledger = timetable.SeatLedger()

    def tick(self, now, act_enabled=False):
        """Advance the world by one tick.

        Ownership of each NPC is exactly one of three, so the scripted tick and the LLM
        ActPump never double-drive the same NPC:
          - in transit (walk/rail)  -> the tick owns it (transit_done -> arrive);
          - "at" (resting/deciding) -> when act_enabled, the ActPump owns re-deciding it;
          - "at"                    -> when NOT act_enabled, the tick scripts its next step.
        So with ACT on, the tick ONLY completes transits and leaves arrived NPCs "at" for
        the pump to pick up; with ACT off it behaves exactly as before (pure scripted)."""
        self.ledger.prune(now)
        for npc in self.npcs:
            if transit_done(npc, now):
                arrive(npc, now)                # always: a finished transit becomes "at"
                if not act_enabled:
                    advance_plan(npc, now, ledger=self.ledger)      # scripted: immediately pick the next errand
            elif not act_enabled and not self._launched and npc.state["kind"] == "at":
                advance_plan(npc, now, ledger=self.ledger)          # scripted: kick everyone off on the first tick
        self._launched = True
        self.seq += 1

    def snapshot(self, now):
        return {
            "seq": self.seq,
            "now": now,
            "npcs": [
                {"id": n.id, "name": n.name, "role": n.role, "intent": n.intent,
                 "state": n.state, "home": n.home}
                for n in self.npcs
            ],
        }
