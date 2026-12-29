from brain import roster_sim, timetable, world

def _line_and_stops():
    name = next(n for n in timetable.line_names() if n in world.LINES and len(world.LINES[n]) >= 2)
    return name, world.LINES[name]

def test_start_rail_books_dep_arr():
    line, stops = _line_and_stops()
    sim = roster_sim.RosterSim()
    npc = roster_sim.NPC(id="t1", name="t", role="farmer", place=stops[0])
    now = 1751500800.0
    roster_sim.start_rail(npc, line, stops[-1], now, ledger=sim.ledger)
    s = npc.state
    assert s["kind"] == "rail" and s["dep"] >= now + timetable.LEAD_SECONDS
    assert s["arr"] > s["dep"] and s["eta"] == s["arr"]

def test_forty_travellers_spread_across_calls():
    line, stops = _line_and_stops()
    sim = roster_sim.RosterSim()
    now = 1751500800.0
    deps = []
    for i in range(40):
        npc = roster_sim.NPC(id=f"t{i}", name="t", role="farmer", place=stops[0])
        roster_sim.start_rail(npc, line, stops[-1], now, ledger=sim.ledger)
        deps.append(npc.state["dep"])
    from collections import Counter
    assert max(Counter(deps).values()) <= 16

def test_unknown_line_falls_back_to_legacy_eta():
    npc = roster_sim.NPC(id="t", name="t", role="farmer", place="Whitby")
    roster_sim.start_rail(npc, "No Such Line", "Pickering", 1000.0, ledger=None)
    assert npc.state["kind"] == "rail" and "dep" not in npc.state
