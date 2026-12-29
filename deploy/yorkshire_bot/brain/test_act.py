"""Headless tests for the LLM-driven agency (brain/act.py). A MOCK chat_fn stands in for the
local LLM (no real Ollama), so these are deterministic and fast. They assert: a valid goTo /
boardTrain is parsed+executed; junk and invalid actions are rejected (caller falls back); and a
chat_fn that raises (LLM down) returns False."""
from brain import act
from brain import world
from brain import roster_sim
from brain import roster_sim as rs


def _a_station_with_neighbour():
    """Pick a real (place, line, dest) where place is a station with an adjacent stop on line."""
    for line, stops in world.LINES.items():
        if len(stops) >= 2:
            return stops[0], line, stops[1]
    raise AssertionError("no usable line in world data")


def _mock(text):
    """A chat_fn returning fixed text (and empty meta), matching ollama_client.chat's contract."""
    return lambda msgs: (text, {})


NOW = 1_000_000.0   # a fixed wall-time for tests; large enough that last_errand stays clear of the seed sentinel


def _due(npc):
    """Make npc due for an errand at NOW (her last one a full period+ ago) and return NOW, so call
    sites read `act.decide(npc, now=_due(npc), ...)`."""
    npc.last_errand = NOW - act.ERRAND_PERIOD - 1.0
    return NOW


def _not_due(npc):
    """Make npc NOT due at NOW (she's just been on one) and return NOW."""
    npc.last_errand = NOW
    return NOW


def test_decide_goto_walks_there():
    npc = rs.NPC(id="x", name="Amos Burnett", role="jet-cutter", place="Whitby")
    nbr = act._neighbours("Whitby")[0]
    chat = _mock('{"action":"goTo","params":{"place":"%s"},"intent":"to market"}' % nbr)
    # On a travel day (errand window) the model's goTo is honoured.
    assert act.decide(npc, now=_due(npc), chat_fn=chat) is True
    assert npc.state["kind"] == "walk" and npc.state["to"] == nbr
    assert npc.intent == "to market"


def test_decide_boardtrain_boards():
    place, line, dest = _a_station_with_neighbour()
    npc = rs.NPC(id="x", name="Edith Raw", role="postmistress", place=place)
    chat = _mock('{"action":"boardTrain","params":{"line":"%s","dest":"%s"},"intent":"off to deliver the post"}'
                 % (line, dest))
    # On a travel day the model's boardTrain is honoured.
    assert act.decide(npc, now=_due(npc), chat_fn=chat) is True
    assert npc.state["kind"] == "rail"
    assert npc.state["line"] == line and npc.state["toStn"] == dest
    assert npc.intent == "off to deliver the post"


def test_decide_workTrade_rests_in_place():
    npc = rs.NPC(id="x", name="Bess Harland", role="herbwife", place="Lealholm")
    chat = _mock('{"action":"workTrade","params":{},"intent":"drying my herbs"}')
    assert act.decide(npc, now=5.0, chat_fn=chat) is True
    assert npc.state == {"kind": "at", "place": "Lealholm"}
    assert npc.intent == "drying my herbs"


def test_decide_junk_returns_false_and_leaves_npc_unchanged():
    npc = rs.NPC(id="x", name="Mary Agar", role="fishwife", place="Whitby")
    before = dict(npc.state)
    chat = _mock("the weather is nice")
    assert act.decide(npc, now=10.0, chat_fn=chat) is False
    assert npc.state == before            # untouched -> caller falls back to scripted policy


def test_apply_action_rejects_unknown_goto():
    npc = rs.NPC(id="x", name="X", role="r", place="Whitby")
    assert act.apply_action(npc, {"action": "goTo", "params": {"place": "Nowhere"}}, now=0.0) is False
    assert npc.state == {"kind": "at", "place": "Whitby"}


def test_apply_action_rejects_goto_to_current_place():
    npc = rs.NPC(id="x", name="X", role="r", place="Whitby")
    assert act.apply_action(npc, {"action": "goTo", "params": {"place": "Whitby"}}, now=0.0) is False


def test_apply_action_rejects_boardtrain_from_non_station():
    # A town that is NOT on the chosen line -> can't board it there.
    place, line, dest = _a_station_with_neighbour()
    non_station = next(t for t in world.TOWNS if t not in world.LINES[line])
    npc = rs.NPC(id="x", name="X", role="r", place=non_station)
    assert act.apply_action(npc, {"action": "boardTrain", "params": {"line": line, "dest": dest}}, now=0.0) is False


def test_apply_action_rejects_boardtrain_bad_dest():
    place, line, _ = _a_station_with_neighbour()
    npc = rs.NPC(id="x", name="X", role="r", place=place)
    assert act.apply_action(npc, {"action": "boardTrain", "params": {"line": line, "dest": "Nowhere"}}, now=0.0) is False


def test_decide_llm_down_returns_false():
    npc = rs.NPC(id="x", name="X", role="r", place="Whitby")
    before = dict(npc.state)

    def boom(msgs):
        raise RuntimeError("ollama down")

    assert act.decide(npc, now=0.0, chat_fn=boom) is False
    assert npc.state == before


def test_parse_action_extracts_embedded_json():
    obj = act.parse_action('sure! {"action":"wait","params":{},"intent":"resting"} ok')
    assert obj["action"] == "wait"


def test_parse_action_none_on_garbage():
    assert act.parse_action("no json here") is None
    assert act.parse_action("") is None
    assert act.parse_action('{"no_action_key": 1}') is None


def test_parse_action_recovers_from_two_objects():
    """llama3.2:3b often emits the action and the intent as SEPARATE objects; the greedy
    first-to-last-brace slice is then invalid JSON. The balanced-scan path must recover the
    action and merge the stray intent."""
    text = '{"action":"workTrade","params":{}}\n{"intent":"Collecting herbs for the market."}'
    obj = act.parse_action(text)
    assert obj is not None
    assert obj["action"] == "workTrade"
    assert obj["intent"] == "Collecting herbs for the market."


def test_parse_action_balanced_scan_handles_nested_and_strings():
    # nested params object + a brace inside a string must not confuse the scanner
    text = 'here: {"action":"boardTrain","params":{"line":"A","dest":"B {x}"},"intent":"to B"} done'
    obj = act.parse_action(text)
    assert obj["action"] == "boardTrain" and obj["params"]["dest"] == "B {x}"


def test_build_messages_offers_only_valid_options():
    npc = rs.NPC(id="x", name="X", role="r", place="Whitby")
    # On a travel day the goTo neighbours are offered and every one is a real town.
    msgs = act.build_messages(npc, now=_due(npc))
    sys = msgs[0]["content"]
    assert "Whitby" in sys and "JSON" in sys
    for nbr in act._neighbours("Whitby"):
        assert nbr in world.TOWNS


def test_h_is_stable():
    # Same input -> same output across calls (the whole point: not salted like builtin hash()).
    assert act._h("amos:7") == act._h("amos:7")
    assert act._h("amos:7") != act._h("amos:8")
    assert isinstance(act._h("anything"), int)


def test_errand_due_after_a_period():
    npc = rs.NPC(id="amos", name="A", role="r", place="Whitby")
    npc.last_errand = 1000.0
    assert act._errand_due(npc, 1000.0 + act.ERRAND_PERIOD - 1) is False   # not yet
    assert act._errand_due(npc, 1000.0 + act.ERRAND_PERIOD) is True        # due once a period has passed
    assert act._errand_due(npc, 1000.0 + 5 * act.ERRAND_PERIOD) is True    # and stays due until she goes


def _offered_options(sys_prompt):
    """The bulleted OPTIONS list (the load-bearing 'Only choose from these options:' tail). The
    JSON format spec above it always names goTo/boardTrain, so we only inspect what's offered."""
    return sys_prompt.split("Only choose from these options:", 1)[1]


def test_build_messages_ordinary_day_offers_no_travel():
    """At home, OUTSIDE the errand window: only wait/workTrade are offered (no travel option)."""
    npc = rs.NPC(id="x", name="X", role="r", place="Whitby")   # home defaults to Whitby
    opts = _offered_options(act.build_messages(npc, now=_not_due(npc))[0]["content"])
    assert "goTo" not in opts and "boardTrain" not in opts
    assert "workTrade" in opts and "wait" in opts


def test_build_messages_travel_day_offers_travel():
    """At home, INSIDE the errand window: travel IS offered in the options list."""
    npc = rs.NPC(id="x", name="X", role="r", place="Whitby")
    opts = _offered_options(act.build_messages(npc, now=_due(npc))[0]["content"])
    assert "goTo" in opts or "boardTrain" in opts


def test_decide_ordinary_day_overrides_goto_to_worktrade():
    """An at-home NPC outside its window who 'picks' a goTo is kept local (workTrade)."""
    npc = rs.NPC(id="x", name="X", role="r", place="Whitby")   # home == Whitby
    nbr = act._neighbours("Whitby")[0]
    chat = _mock('{"action":"goTo","params":{"place":"%s"},"intent":"wandering off"}' % nbr)
    assert act.decide(npc, now=_not_due(npc), chat_fn=chat) is True
    assert npc.state == {"kind": "at", "place": "Whitby"}      # she stayed home
    assert npc.place == "Whitby"


def test_decide_errand_day_sets_off_even_if_model_declines():
    """When she's due an errand she sets off on a real trip even if the model just 'works' — so a
    due errand reliably yields a journey (otherwise the train never gets a passenger)."""
    npc = rs.NPC(id="x", name="X", role="drover", place="Whitby")   # home == Whitby, a station
    chat = _mock('{"action":"workTrade","params":{},"intent":"working"}')   # model declines to travel
    assert act.decide(npc, now=_due(npc), chat_fn=chat) is True
    assert npc.state["kind"] in ("walk", "rail")               # she set off on her errand anyway
    assert npc.place == "Whitby"                               # still at the origin (in transit)
    assert npc.last_errand == NOW                              # reset on departure -> not due again immediately


def test_decide_away_first_turn_does_business_then_heads_home():
    """An away NPC sees to business the first turn (workTrade), then is sent home."""
    # place != home: away on an errand at a neighbour of home.
    nbr = act._neighbours("Whitby")[0]
    npc = rs.NPC(id="x", name="X", role="r", place=nbr, home="Whitby")
    chat = _mock('{"action":"goTo","params":{"place":"%s"},"intent":"wandering further"}'
                 % act._neighbours(nbr)[0])
    # First away turn: wander is overridden to workTrade (see to business first).
    assert act.decide(npc, now=1000.0, chat_fn=chat) is True
    assert npc.state == {"kind": "at", "place": nbr}
    assert npc.away_ticks == 1
    # Second away turn: away_ticks hits 2 -> a step home (home is adjacent -> a walk to Whitby).
    assert act.decide(npc, now=1000.0, chat_fn=chat) is True
    assert npc.state["kind"] == "walk" and npc.state["to"] == "Whitby"
    assert npc.away_ticks == 2


def test_decide_resets_away_ticks_at_home():
    """Back home, away_ticks is cleared so the next trip gets two fresh turns."""
    npc = rs.NPC(id="x", name="X", role="r", place="Whitby", home="Whitby")
    npc.away_ticks = 5
    chat = _mock('{"action":"workTrade","params":{},"intent":"home and working"}')
    assert act.decide(npc, now=_not_due(npc), chat_fn=chat) is True
    assert npc.away_ticks == 0


def test_step_home_variants():
    # None when already home.
    npc = rs.NPC(id="x", name="X", role="r", place="Whitby", home="Whitby")
    assert act._step_home(npc) is None
    # Adjacent home -> a direct goTo.
    nbr = act._neighbours("Whitby")[0]
    npc2 = rs.NPC(id="x", name="X", role="r", place=nbr, home="Whitby")
    step = act._step_home(npc2)
    assert step == {"action": "goTo", "params": {"place": "Whitby"}}
    # Both on a line, not adjacent -> boardTrain home.
    line, stops = next((l, s) for l, s in world.LINES.items() if len(s) >= 3)
    npc3 = rs.NPC(id="x", name="X", role="r", place=stops[-1], home=stops[0])
    step3 = act._step_home(npc3)
    assert step3["action"] in ("goTo", "boardTrain")
    if step3["action"] == "boardTrain":
        assert step3["params"]["dest"] == stops[0] and step3["params"]["line"] == line


# ---- ActPump async integration (mock decide, no live LLM): proves no double-drive + fallback ----
def test_actpump_decides_at_npcs_and_caps_concurrency(monkeypatch):
    """The pump only starts decisions for "at" NPCs, never exceeds the concurrency cap, owns
    each NPC while deciding (id in self.deciding), and falls back to advance_plan when decide
    returns False. Driven with a mock act.decide so it needs no live LLM."""
    import asyncio
    from brain import roster_api

    async def run():
        sim = rs.RosterSim(seed_now=0.0)
        # Force a known, all-"at" world so the pump has clear candidates.
        for n in sim.npcs:
            n.state = {"kind": "at", "place": n.place}
        pump = roster_api.ActPump(sim, max_concurrent=3)

        peak = {"v": 0}
        lock = asyncio.Lock()
        in_flight = {"v": 0}
        decided = []

        async def fake_decide_async(npc, now):
            # Stand in for act.decide run via to_thread. Observe concurrency while "working":
            # the count can only rise to the semaphore cap because _decide_one holds the sema.
            async with lock:
                in_flight["v"] += 1
                peak["v"] = max(peak["v"], in_flight["v"])
            await asyncio.sleep(0)       # hold the slot across a scheduling point
            async with lock:
                in_flight["v"] -= 1
                decided.append(npc.id)
            return False                 # force the scripted fallback path

        # Patch _decide_one's worker: to_thread(act.decide, npc, now, chat_fn, ledger) is awaited,
        # so a coroutine works. *args absorbs the trailing chat_fn/ledger the pump now threads through.
        async def patched_to_thread(fn, npc, now, *args):
            return await fake_decide_async(npc, now)

        fb = []

        def fake_fallback(npc, now, **kwargs):
            # Mirror the real scripted fallback leaving "at": move the NPC into transit so it
            # exits the candidate pool (otherwise a resting NPC is re-decided every loop, which
            # is correct pump behaviour but never terminates this one-shot test).
            fb.append(npc.id)
            npc.state = {"kind": "walk", "from": npc.place, "to": npc.place, "started": now, "eta": now + 1}

        monkeypatch.setattr(roster_api.asyncio, "to_thread", patched_to_thread)
        monkeypatch.setattr(roster_sim, "advance_plan", fake_fallback)

        total = len(sim.npcs)
        # Pump repeatedly; each loop launches up to the free-slot count, then we yield so the
        # in-flight tasks can finish and free their slots for the next batch.
        for _ in range(total * 4 + 50):
            pump.pump()
            if pump.tasks:
                await asyncio.wait(set(pump.tasks), return_when=asyncio.FIRST_COMPLETED)
            if len(decided) >= total and not pump.tasks:
                break
        if pump.tasks:                   # drain any final stragglers
            await asyncio.gather(*list(pump.tasks), return_exceptions=True)

        assert peak["v"] <= 3, f"concurrency cap breached: {peak['v']}"
        assert set(decided) == {n.id for n in sim.npcs}, "every at-NPC got a decision"
        assert set(fb) == {n.id for n in sim.npcs}, "False decision -> scripted fallback for each"
        assert pump.deciding == set(), "no NPC left marked deciding"

    asyncio.run(run())


def test_actpump_round_robin_reaches_every_npc():
    """Decisions that leave an NPC resting "at" (the COMMON case: workTrade) must not starve the
    rest of the cast. Scanning from the front each call would only ever serve the first few NPCs
    (no agency/errands/passengers for anyone else); the round-robin cursor must reach every NPC
    over successive calls. NPCs are left "at" here so they never exit the candidate pool."""
    from brain import roster_api
    sim = rs.RosterSim(seed_now=1_000_000.0)
    for n in sim.npcs:
        n.state = {"kind": "at", "place": n.place}     # everyone resting AND staying resting
    pump = roster_api.ActPump(sim, max_concurrent=3)
    seen = set()
    for _ in range(len(sim.npcs)):                       # n calls of 3 is ample to sweep the ring
        for npc in pump._candidates(3):
            seen.add(npc.id)                            # "decide" but leave them "at" (no pool exit)
    assert len(seen) == len(sim.npcs), f"starvation: only {len(seen)}/{len(sim.npcs)} ever selected"


def test_pick_errand_spreads_off_the_termini():
    """A due errand no longer always funnels to a line terminus: across NPCs and across errand
    periods the destinations fan out over the line's stops, so the market ends don't mob."""
    line = next(l for l, s in world.LINES.items() if len(s) >= 4)
    stops = world.LINES[line]
    termini = {stops[0], stops[-1]}
    place = stops[len(stops) // 2]                       # a mid-line station on `line`
    dests = set()
    for i in range(40):
        npc = rs.NPC(id=f"e{i}", name="E", role="drover", place=place)
        e = act._pick_errand(npc, now=float(act.ERRAND_PERIOD * i))
        if e and e["action"] == "boardTrain":
            dests.add(e["params"]["dest"])
    assert dests - termini, f"every errand still funnels to a terminus: {dests}"
    assert len(dests) >= 3, f"destinations not spread enough: {dests}"


def test_pick_errand_is_deterministic():
    """Same npc + same errand period -> same destination (reproducible run-to-run)."""
    npc = rs.NPC(id="amos", name="Amos", role="jet-cutter", place=world.LINES[next(iter(world.LINES))][0])
    a = act._pick_errand(npc, now=5000.0)
    b = act._pick_errand(npc, now=5000.0)
    assert a == b
