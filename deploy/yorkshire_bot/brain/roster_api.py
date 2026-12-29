"""Phase B.1 — HTTP surface for the living roster sim. Kept SEPARATE from app.py so it
imports nothing heavy (no Ollama/personas/config): the brain's chat modules live only on
the production server, but this endpoint needs only roster_sim. app.py wires it in via
include_router, so it deploys the same as any other route.

Slice 4 adds the LLM ActPump: when config.ACT_ENABLED, a capped set of "at" NPCs decide
their own next action via the local LLM each loop, OFF the tick (asyncio.to_thread + a
semaphore) so the tick and /api/roster/state snapshot stay responsive. The world keeps
working with the LLM off (BRAIN_ACT=0) — it falls straight back to the scripted tick."""
import asyncio, time
from contextlib import asynccontextmanager
from fastapi import APIRouter, FastAPI, Request

try:
    from . import roster_sim, act, config       # when imported as brain.roster_api (server)
except ImportError:
    import roster_sim, act, config              # when imported flat under pytest (brain/ on sys.path)

router = APIRouter()


class ActPump:
    """Runs LLM decisions for "at" NPCs as background tasks, off the tick.

    OWNERSHIP (so the scripted tick and the pump never double-drive an NPC): an NPC is
    either in transit (the tick advances it), deciding (this pump owns it — its id is in
    `deciding`), or resting "at" (waiting for the pump to pick it up). The pump only ever
    starts a decision for an "at" NPC that is NOT already deciding, and a slow LLM call is
    bounded by the semaphore so at most ACT_MAX_CONCURRENT run at once — the tick loop and
    the snapshot never block on it.

    While a decision is in flight the NPC simply stays "at" (rests); when the LLM returns,
    its result mutates the NPC. On any LLM failure (down/slow/junk/invalid) act.decide
    returns False and we fall back to the scripted policy (advance_plan), so the sim never
    wedges and never stalls."""

    def __init__(self, sim, max_concurrent):
        self.sim = sim
        self.max_concurrent = max_concurrent
        self.sema = asyncio.Semaphore(max_concurrent)
        self.deciding = set()           # ids of NPCs with a decision currently in flight
        self.tasks = set()              # live background tasks (kept for clean shutdown)
        self._cursor = 0                # round-robin scan position, so every NPC gets a fair turn

    def _candidates(self, limit):
        """The next `limit` "at" NPCs not already deciding, scanned ROUND-ROBIN from a rotating
        cursor so every NPC gets a fair turn. (Scanning from the front each call starves all but
        the first few: most of the cast never decides — no agency, no errands, an empty railway.)"""
        out = []
        npcs = self.sim.npcs
        n = len(npcs)
        if n == 0:
            return out
        for off in range(n):                       # scan each NPC at most once per call
            i = (self._cursor + off) % n
            npc = npcs[i]
            if npc.state.get("kind") == "at" and npc.id not in self.deciding:
                out.append(npc)
                if len(out) >= limit:
                    self._cursor = (i + 1) % n       # resume just past the last one picked
                    break
        return out

    def pump(self):
        """Launch decisions for up to the free-slot count of "at" NPCs. Non-blocking: each
        decision runs as its own task that first acquires the semaphore (so even if we over-
        launch by a hair, the semaphore is the real cap on concurrent LLM calls)."""
        free = self.max_concurrent - len(self.deciding)   # slots not already taken by in-flight
        if free <= 0:
            return
        for npc in self._candidates(free):
            self.deciding.add(npc.id)
            t = asyncio.create_task(self._decide_one(npc))
            self.tasks.add(t)
            t.add_done_callback(self.tasks.discard)

    async def _decide_one(self, npc):
        async with self.sema:
            try:
                # decide() is sync/blocking on httpx; to_thread keeps the event loop free so
                # the tick and the snapshot stay responsive while the LLM is thinking.
                waiting_here = sum(1 for o in self.sim.npcs if o.state.get("kind") == "rail" and o.state.get("fromStn") == npc.place)
                ok = await asyncio.to_thread(act.decide, npc, time.time(), None, self.sim.ledger, waiting_here)
                if not ok:
                    roster_sim.advance_plan(npc, time.time(), ledger=self.sim.ledger)   # scripted fallback
            except Exception:
                # last-ditch: never let a decision crash wedge the NPC — rest it in place.
                try:
                    roster_sim.advance_plan(npc, time.time(), ledger=self.sim.ledger)
                except Exception:
                    npc.state = {"kind": "at", "place": npc.place}
            finally:
                self.deciding.discard(npc.id)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Start the background roster-sim loop; expose the sim on app.state. When ACT is enabled
    the per-loop ActPump owns re-deciding "at" NPCs (the tick only completes transits); when
    disabled the scripted tick drives everyone exactly as before."""
    sim = roster_sim.RosterSim(seed_now=time.time())
    app.state.roster = sim
    act_on = config.ACT_ENABLED
    pump = ActPump(sim, config.ACT_MAX_CONCURRENT) if act_on else None
    app.state.act_pump = pump

    async def _loop():
        last_act = 0.0
        while True:
            now = time.time()
            sim.tick(now, act_enabled=act_on)   # ACT on -> tick only completes transits
            if pump is not None and now - last_act >= config.ACT_INTERVAL:
                pump.pump()                      # capped LLM decisions, PACED so the iGPU idles between batches
                last_act = now
            await asyncio.sleep(1.0)
    task = asyncio.create_task(_loop())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task          # let the cancellation propagate (clean uvicorn shutdown)
        except asyncio.CancelledError:
            pass
        if pump is not None:    # let any in-flight decisions unwind so we don't leak tasks
            for t in list(pump.tasks):
                t.cancel()
            if pump.tasks:
                await asyncio.gather(*pump.tasks, return_exceptions=True)


@router.get("/api/roster/state")
def roster_state(request: Request):
    """Logical state of the living moors roster (Phase B.1)."""
    sim = getattr(request.app.state, "roster", None)
    if sim is None:
        # no-sim guard (router mounted without the lifespan) — not a real seq-0 snapshot
        return {"seq": 0, "now": time.time(), "npcs": []}
    return sim.snapshot(time.time())
