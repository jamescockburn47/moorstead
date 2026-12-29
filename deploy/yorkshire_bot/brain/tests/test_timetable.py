import json, os
from brain import timetable

HERE = os.path.join(os.path.dirname(__file__), "..")

def _fixture():
    with open(os.path.join(HERE, "timetable-fixture.json"), encoding="utf-8") as f:
        return json.load(f)

def test_fixture_parity_exact():
    """Every sampled departure matches the client's doubles EXACTLY — same maths,
    same IEEE754, same wall clock => the brain books the train the client renders."""
    for s in _fixture():
        line = timetable.line(s["line"])
        dep, arr, dirn = timetable.next_departure(line, s["from"], s["to"], s["tMin"])
        assert dep == s["dep"] and arr == s["arr"] and dirn == s["dir"], s

def test_booking_caps_at_16():
    line = timetable.line_names()[0]
    L = timetable.line(line)
    t0 = 1751500800.0
    ledger = timetable.SeatLedger()
    deps = [ledger.book(line, L, 0, len(L["stations"]) - 1, t0)[0] for _ in range(40)]
    from collections import Counter
    counts = Counter(deps)
    assert max(counts.values()) <= 16, counts        # never oversold
    assert len(counts) >= 3, counts                  # overflow rolls to later calls
    assert deps == sorted(deps), "bookings never travel back in time"

def test_ledger_prunes_past_calls():
    ledger = timetable.SeatLedger()
    ledger.seats[("x", 0, 100.0)] = 16
    ledger.prune(now=100.0 + 3601)
    assert not ledger.seats

def test_ledger_thread_safe_never_oversells():
    """Bookings run from ActPump worker threads + the tick thread. book() must be
    atomic (read-modify-write under a lock) or a call over-books past 16."""
    import threading
    line = timetable.line_names()[0]
    L = timetable.line(line)
    ledger = timetable.SeatLedger()
    t0 = 1751500800.0
    barrier = threading.Barrier(20)
    def worker():
        barrier.wait()                       # maximise contention on the same call
        for _ in range(5):
            ledger.book(line, L, 0, len(L["stations"]) - 1, t0)
    threads = [threading.Thread(target=worker) for _ in range(20)]
    for t in threads: t.start()
    for t in threads: t.join()
    assert all(v <= timetable.SEATS_PER_CALL for v in ledger.seats.values()), ledger.seats
    assert sum(ledger.seats.values()) == 100, "every booking landed somewhere exactly once"
