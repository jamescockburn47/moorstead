"""The shared Free Play day: a twenty-minute clock and the vote to sleep through the night."""
import json
import logging
import math
import os
import time

from freeplay_rules import Refused

log = logging.getLogger("moorstead.freeplay")
DAY_SECONDS = 1200  # must match src/freeplay/day-clock.js
NIGHT_ENDS, NIGHT_STARTS = 0.18, 0.82  # must match src/freeplay/day-clock.js
MORNING = 0.27  # half past six, just after sunrise


class DayClock:
    """Days since the epoch plus a saved offset, so sleep survives a restart.

    Clock news travels inside "pong", which every released client already accepts;
    an unknown message type would make an older open tab drop its connection.
    """

    def __init__(self, hub, path, now=time.time):
        self.hub, self.path, self.now = hub, path, now
        self.sleeping = {}
        self.offset = 0.0
        try:
            offset = float(json.loads(path.read_text())["offset"])
            if math.isfinite(offset) and offset >= 0:
                self.offset = offset
        except FileNotFoundError:
            pass
        except (ValueError, KeyError, TypeError, OSError) as error:
            log.warning("freeplay_clock_unreadable", extra={"error_type": type(error).__name__})

    def total(self):
        return self.now() / DAY_SECONDS + self.offset

    def is_night(self):
        part = self.total() % 1
        return part < NIGHT_ENDS or part >= NIGHT_STARTS

    def pong(self):
        return {"type": "pong", "clock": self.total()}

    def votes(self, **extra):
        return {**self.pong(), "sleepers": list(self.sleeping), "players": len(self.hub.peers), **extra}

    def skip_to(self, part):
        """Move forward, never back, to the next time the day reaches `part`."""
        self.offset += (part - self.total()) % 1
        draft = self.path.with_name(self.path.name + ".tmp")
        try:
            draft.write_text(json.dumps({"offset": self.offset}))
            os.replace(draft, self.path)
        except OSError as error:
            # The morning still comes; only a restart would forget it.
            log.error("freeplay_clock_unsaved", extra={"error_type": type(error).__name__})

    async def handle(self, peer, value):
        if set(value) != {"type", "sleeping"} or type(value["sleeping"]) is not bool:
            raise Refused("shape", "Unexpected or missing sleep fields.")
        async with self.hub.lock:
            if self.hub.peers.get(peer.pid) is not peer:
                raise Refused("session", "This account connected somewhere else.")
            if value["sleeping"] and not self.is_night():
                raise Refused("sleep", "You can only sleep at night.")
            if value["sleeping"] == (self.sleeping.get(peer.pid) is peer):
                return
            if value["sleeping"]:
                self.sleeping[peer.pid] = peer
            else:
                del self.sleeping[peer.pid]
            await self.settle()

    async def left(self, pid):
        """Someone disconnected (hub lock held): their vote goes, and may leave a majority."""
        voted = self.sleeping.pop(pid, None)
        if voted or self.sleeping:
            await self.settle()

    async def settle(self):
        if not self.is_night():
            self.sleeping.clear()
        if len(self.sleeping) * 2 > len(self.hub.peers):
            self.skip_to(MORNING)
            self.sleeping.clear()
            await self.hub.notice(self.votes(woke=True))
        else:
            await self.hub.notice(self.votes())
