"""The deterministic train timetable, ported bit-for-bit from the client's
src/railtime.js and frozen into timetable.json by scripts/export-timetable.mjs.
Both ends compute call times from the unix wall clock, so a booking here is the
train every client renders. test_timetable.py proves parity against a fixture
of client-computed departures."""
import json, os, math, threading

with open(os.path.join(os.path.dirname(__file__), "timetable.json"), encoding="utf-8") as _f:
    _TT = json.load(_f)
_LINES = {l["name"]: l for l in _TT["lines"]}

SEATS_PER_CALL = 16          # two coaches' worth — the client renders 16 slots
LEAD_SECONDS = 120           # a body needs a couple of minutes to reach the platform

def line_names():
    return list(_LINES.keys())

def line(name):
    return _LINES.get(name)

def _call_offset(leg_t, n, dwell, dirn, k):
    off = k * dwell
    for j in range(k):
        off += leg_t[j if dirn == 0 else n - 2 - j]
    return off

def _station_call_k(n, dirn, idx):
    return idx if dirn == 0 else n - 1 - idx

def next_departure(L, from_idx, to_idx, t_min):
    """Next bookable departure with dep >= t_min. Returns (dep, arr, dir) —
    dwell-START times; a passenger boards during [dep, dep + dwell]."""
    leg_t, dwell = L["legT"], L["dwell"]
    n = len(L["stations"])
    # Plain left fold from 0.0 — matches the client's `legT.reduce((a,b)=>a+b, 0)`
    # bit-for-bit. NOT Python's sum(): CPython 3.12+ uses compensated (Neumaier)
    # summation for floats, which is more accurate but differs from JS's naive
    # fold by one ULP — and p*oneway (p ~ 2.6M) amplifies that ULP past exact parity.
    oneway = 0.0
    for _t in leg_t:
        oneway += _t
    oneway += n * dwell
    dirn = 0 if to_idx > from_idx else 1
    off_f = _call_offset(leg_t, n, dwell, dirn, _station_call_k(n, dirn, from_idx))
    off_t = _call_offset(leg_t, n, dwell, dirn, _station_call_k(n, dirn, to_idx))
    p = max(0, math.floor((t_min - off_f) / oneway) - 2)
    while True:
        if p % 2 == dirn:
            dep = p * oneway + off_f
            if dep >= t_min:
                return dep, p * oneway + off_t, dirn
        p += 1

class SeatLedger:
    """16 seats per (line, dir, dep). book() rolls an overfull call forward to the
    next service, so nobody is ever dispatched to a train they cannot board.

    Thread-safe: bookings arrive from ActPump worker threads (asyncio.to_thread, up to
    ACT_MAX_CONCURRENT of them) AND the main tick thread, so the read-modify-write in
    book() and the mutation in prune() are guarded by a lock — without it, two racing
    bookings both pass the < 16 check and over-fill."""
    def __init__(self):
        self.seats = {}
        self._lock = threading.Lock()

    def book(self, line_name, L, from_idx, to_idx, t_min):
        with self._lock:
            t = t_min
            while True:
                dep, arr, dirn = next_departure(L, from_idx, to_idx, t)
                key = (line_name, dirn, dep)
                if self.seats.get(key, 0) < SEATS_PER_CALL:
                    self.seats[key] = self.seats.get(key, 0) + 1
                    return dep, arr, dirn
                t = dep + 1

    def prune(self, now):
        with self._lock:
            stale = [k for k in self.seats if k[2] < now - 3600]
            for k in stale:
                del self.seats[k]
