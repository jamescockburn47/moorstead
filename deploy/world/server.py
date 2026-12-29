"""Moorstead shared-world relay — t' Shared Moor.

WebSocket rooms: same seed for everyone, server holds t' authoritative block
edits (persisted), relays player positions an' village-green chat. Terrain
itself is deterministic client-side, so this stays feather-light.
"""
import asyncio
import json
import re
import time
import math
import sys
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect

DATA = Path("/home/james/moorstead/world")
DATA.mkdir(exist_ok=True)

DAEMONS_F = DATA / "daemons.json"


def _load_daemons():
    try:
        return json.loads(DAEMONS_F.read_text())
    except Exception:
        return {}


def get_daemon(pid):
    d = _load_daemons().get(pid)
    if isinstance(d, dict) and d.get("kind") and d.get("name"):
        return {"kind": str(d["kind"])[:24], "name": str(d["name"])[:24]}
    return None


def set_daemon(pid, kind, name):
    # First-wins, immutable: a player's daemon is their first-ever pet and never changes,
    # and it lives outside the epoch-gated pockets so a world reset never takes it.
    d = _load_daemons()
    if pid in d:
        return
    d[pid] = {"kind": str(kind)[:24], "name": str(name)[:24]}
    DAEMONS_F.write_text(json.dumps(d))


TOKENS_F = Path("/home/james/moorstead/dash/ws_tokens.json")
ERRORS_F = DATA / "client_errors.log"
DAY_LENGTH = 1800.0
NAME_RE = re.compile(r"[^\w \-']")

# Load Geography terrain generator if available
try:
    sys.path.append(str(Path(__file__).resolve().parent.parent.parent / "clint-body"))
    from geography_noise import Geography
    geo = Geography()
except Exception as e:
    print("Warning: could not load geography_noise:", e)
    geo = None

sys.path.insert(0, str(Path(__file__).resolve().parent))
from epoch_gate import may_persist

TREES = {6, 7, 36}
ORES = {13, 14, 15, 51, 52, 53}
PEAT = 3

def normalize_edit(v, now_day=None):
    if now_day is None:
        now_day = time.time() / DAY_LENGTH
    if isinstance(v, dict):
        return {
            "id": v.get("id", 0),
            "was": v.get("was", 0),
            "cat": v.get("cat", "build"),
            "day": v.get("day", now_day),
            "by": v.get("by", "")
        }
    else:
        return {
            "id": int(v),
            "was": 0,
            "cat": "build",
            "day": now_day,
            "by": ""
        }

def coord_hash(x, y, z):
    val = math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453123
    return val - math.floor(val)

def find_active_deed(deeds, x, z, kind=None):
    for d in deeds:
        if d and not d.get("lapsedDay") and (kind is None or d.get("kind") == kind):
            r = d.get("radius", 0)
            if (x - d.get("cx", 0)) ** 2 + (z - d.get("cz", 0)) ** 2 <= r * r:
                return d
    return None

def find_lapsed_deed(deeds, x, z, kind=None):
    for d in deeds:
        if d and d.get("lapsedDay") and (kind is None or d.get("kind") == kind):
            r = d.get("radius", 0)
            if (x - d.get("cx", 0)) ** 2 + (z - d.get("cz", 0)) ** 2 <= r * r:
                return d
    return None

def is_expired(edit, now_day, deeds, decay_scale, x, y, z, geography):
    info = normalize_edit(edit, now_day)
    cat = info["cat"]
    was = info["was"]
    day = info["day"]
    
    if cat == "harvest":
        life = 24 if (was in TREES or was in ORES) else (12 if was == PEAT else 6)
        return (now_day - day) >= life
        
    if cat == "build":
        if find_active_deed(deeds, x, z, "claim"):
            return False
        lapsed = find_lapsed_deed(deeds, x, z, "claim")
        if lapsed:
            grace = 7 * decay_scale
            decay_duration = 14 * decay_scale
            h = coord_hash(x, y, z)
            return (now_day - lapsed.get("lapsedDay", now_day)) > (grace + h * decay_duration)
        return (now_day - day) >= 30
        
    if cat == "dig":
        mine = find_active_deed(deeds, x, z, "mine")
        if mine and geography:
            grade = geography.height(x, z)
            if y <= grade and y >= grade - mine.get("depth", 0):
                return False
        return (now_day - day) >= 24
        
    return False

app = FastAPI()
rooms = {}


def room(rid):
    if rid not in rooms:
        f = DATA / f"{rid}.json"
        edits = {}
        deeds = []
        stalls = []
        notes = []
        toff = 0.0
        epoch = 0
        try:
            data = json.loads(f.read_text())
            if isinstance(data, dict) and ("edits" in data or "deeds" in data):
                edits = data.get("edits", {})
                deeds = data.get("deeds", [])
                stalls = data.get("stalls", []) if isinstance(data.get("stalls"), list) else []
                notes = data.get("notes", []) if isinstance(data.get("notes"), list) else []
                toff = float(data.get("toff", 0.0) or 0.0)
                epoch = int(data.get("epoch", 0) or 0)  # bumped by a warden factory-reset
            else:
                edits = data
        except Exception:
            pass
        rooms[rid] = {"clients": {}, "players": {}, "edits": edits, "deeds": deeds,
                      "stalls": stalls, "notes": notes, "toff": toff,
                      "sleeping": set(), "slept_tonight": False,
                      "epoch": epoch, "dirty": False, "file": f}
    return rooms[rid]


MAX_PLAYERS = 15   # per room; overflow shards (moor-2, bairns-2, …) assigned at login
POS_RANGE = 250.0   # tha only hears about folk within render range
CHAT_RANGE = 60.0   # speech carries about as far as a good shout

# ---- T' Tradin' Post (market stalls v1): a room-scoped offer board ----
# An offer escrows the poster's give-goods CLIENT-side at post time; the relay is
# the authority on the offer's LIFETIME (first accept wins, poster-only withdraw)
# and persists open offers with the room's edits so a restart never eats escrow.
# Items only ([[id, n]] stacks, no brass); every cap enforced HERE, not just in UI.
STALL_MAX_STACKS = 3    # stacks per side of an offer

# ---- Tavern D6: quorum sleep + t' inn notes board ----
NOTE_MAX_PER_PID = 2     # pinned notes per player per room
NOTE_MAX_PER_ROOM = 24   # t' board only holds so much paper
SLEEP_NIGHT_FROM = 0.95  # quorum window: from just afore midnight...
SLEEP_NIGHT_TO = 0.20    # ...through t' small hours
SLEEP_SHELTER_SECS = 15  # t' shelter timer once quorum's met


def night_now(r):
    wt = world_time(r)
    return wt >= SLEEP_NIGHT_FROM or wt < SLEEP_NIGHT_TO


async def sleep_check(r):
    # Broadcast t' count on every change; when a strict majority sleeps at
    # night an' t' room hasn't slept this night already, run t' shelter timer
    # then skip to morning. Re-checked after t' timer so folk waking up (or
    # leaving) cancel it honest-like.
    total = len(r["clients"])
    n = len(r["sleeping"] & set(r["clients"].keys()))
    await broadcast(r, {"type": "sleepers", "n": n, "total": total})
    if total < 1 or n * 2 <= total or not night_now(r) or r.get("slept_tonight"):
        return
    if r.get("_shelter_task") and not r["_shelter_task"].done():
        return

    async def shelter():
        await broadcast(r, {"type": "sleepers", "n": n, "total": total,
                            "deadline": SLEEP_SHELTER_SECS})
        await asyncio.sleep(SLEEP_SHELTER_SECS)
        t2 = len(r["clients"])
        n2 = len(r["sleeping"] & set(r["clients"].keys()))
        if t2 < 1 or n2 * 2 <= t2 or not night_now(r) or r.get("slept_tonight"):
            await broadcast(r, {"type": "sleepers", "n": n2, "total": t2})
            return
        # advance this room's clock to morning (0.25)
        base = (time.time() / DAY_LENGTH + 0.3) % 1.0
        r["toff"] = (0.25 - base) % 1.0
        r["slept_tonight"] = True
        r["sleeping"].clear()
        r["dirty"] = True
        await broadcast(r, {"type": "wake", "time": world_time(r)})

    r["_shelter_task"] = asyncio.create_task(shelter())
STALL_MAX_QTY = 999     # per stack
STALL_MAX_PER_PID = 2   # open offers one body may keep pinned
STALL_MAX_PER_ROOM = 12


def stall_stacks_ok(stacks):
    """One side of an offer: 1..3 stacks of [id, n], sane ids, 0 < n <= 999."""
    return (isinstance(stacks, list) and 1 <= len(stacks) <= STALL_MAX_STACKS
            and all(isinstance(s, list) and len(s) == 2
                    and isinstance(s[0], (int, float)) and not isinstance(s[0], bool)
                    and isinstance(s[1], (int, float)) and not isinstance(s[1], bool)
                    and 0 <= s[0] < 4096 and 0 < s[1] <= STALL_MAX_QTY
                    for s in stacks))


def stall_clean(stacks):
    return [[int(s[0]), int(s[1])] for s in stacks]

CHAT_LOG = DATA / "chat.log"
BANLIST = DATA / "banlist.json"   # {"pids": [...], "names": [...]}
# crude but it sets t' tone; t' chat log is t' real safeguard
BAD_WORDS = re.compile(r"\b(fuck\w*|shit\w*|cunt\w*|nigg\w*|fag\w*|bitch\w*|twat\w*|wank\w*)\b", re.I)


def banned(pid, name):
    try:
        b = json.loads(BANLIST.read_text())
    except Exception:
        return False
    return pid in b.get("pids", []) or name.lower() in [n.lower() for n in b.get("names", [])]


def load_ws_tokens():
    try:
        return json.loads(TOKENS_F.read_text())
    except Exception:
        return {}


def check_ws_access(rid, pid, name, token):
    """Return (ok, session_or_none, err_msg). Session is set for invited accounts."""
    # verify-* rooms: token-free scratch rooms for the client repo's live-stack
    # harness (scripts/verify-live.mjs). They hold nowt and share nowt.
    open_room = rid in ("moor", "moor-viking") or (rid.startswith("verify-") and len(rid) <= 40)
    protected = not open_room
    account_pid = pid.startswith("a") and len(pid) > 1

    if protected or account_pid:
        if not token:
            return False, None, "Thi world needs a fresh login — use thi invite code again."
        tokens = load_ws_tokens()
        sess = tokens.get(token)
        if not sess or sess.get("exp", 0) < time.time():
            return False, None, "Thi session's expired — log in again wi' thi invite."
        sess_room = sess.get("room")
        allowed_rooms = {sess_room} | ({f"{sess_room}-viking"} if sess_room and sess_room != "family-freeplay" else set())
        if rid not in allowed_rooms:
            return False, None, "That invite isn't for this world."
        expected = ("a" + sess.get("acct", ""))[:40]
        if pid != expected:
            return False, None, "Identity mismatch — log in again."
        if name and sess.get("name") and name != sess["name"]:
            # keep display name in sync wi' t' ledger
            pass
        return True, sess, None

    # Ramblers on t' open moor (or a verify-* scratch room) — no token required
    if not open_room:
        return False, None, "Ramblers can only walk t' open moor — get an invite for other worlds."
    return True, None, None


async def reject_ws(ws, msg):
    try:
        await ws.send_text(json.dumps({"type": "chat", "pid": "_", "name": "T' Parish", "text": msg}))
    except Exception:
        pass
    await ws.close(code=4003, reason=msg[:80])


async def broadcast(r, msg, skip=None, near=None, rng=None):
    """Send to all in t' room — or only those within rng of `near` (x, z)."""
    dead = []
    data = json.dumps(msg)
    # snapshot: an await mid-loop can let a join/leave mutate clients under us
    # (live crash 2026-07-04 01:14, RuntimeError: dictionary changed size)
    for pid, ws in list(r["clients"].items()):
        if pid == skip:
            continue
        if near is not None:
            p = r["players"].get(pid)
            if not p:
                continue
            if ((p["x"] - near[0]) ** 2 + (p["z"] - near[1]) ** 2) > rng * rng:
                continue
        try:
            await ws.send_text(data)
        except Exception:
            dead.append(pid)
    for pid in dead:
        r["clients"].pop(pid, None)
        r["players"].pop(pid, None)


def world_time(r=None):
    # one shared day, ticking on t' server clock (starts mid-morning).
    # A room's quorum sleep advances its own offset (toff) so a night can be
    # skipped without touching t' wall clock — additive, defaults to 0.
    toff = r.get("toff", 0.0) if isinstance(r, dict) else 0.0
    return (time.time() / DAY_LENGTH + 0.3 + toff) % 1.0


from freeplay_service import mount_freeplay
freeplay_hub = mount_freeplay(app, check_ws_access, banned, DATA)


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    rid = re.sub(r"[^a-z0-9-]", "", (ws.query_params.get("room") or "moor"))[:24] or "moor"
    pid = re.sub(r"[^a-z0-9-]", "", (ws.query_params.get("pid") or ""))[:40]
    name = NAME_RE.sub("", (ws.query_params.get("name") or "rambler"))[:24] or "rambler"
    token = str(ws.query_params.get("token") or "")[:80]
    try:
        client_epoch = int(ws.query_params.get("epoch") or 0)  # the room epoch this client last synced
    except (TypeError, ValueError):
        client_epoch = 0
    if not pid:
        await ws.close()
        return
    ok, sess, err = check_ws_access(rid, pid, name, token)
    if not ok:
        await reject_ws(ws, err or "Not welcome here.")
        return
    if sess and sess.get("name"):
        name = NAME_RE.sub("", sess["name"])[:24] or name
    if banned(pid, name):
        await ws.send_text(json.dumps({"type": "chat", "pid": "_", "name": "T' Parish",
                                       "text": "Tha's not welcome on t' shared moor just now."}))
        await ws.close()
        return
    if rid == "family-freeplay":
        await reject_ws(ws, "Open the separate /freeplay entrance for this world.")
        return
    r = room(rid)
    if len(r["clients"]) >= MAX_PLAYERS:
        await ws.send_text(json.dumps({"type": "full", "max": MAX_PLAYERS}))
        await ws.close()
        return
    # boot any stale connection for t' same player
    old = r["clients"].pop(pid, None)
    if old:
        try:
            await old.close()
        except Exception:
            pass
    r["clients"][pid] = ws
    r["players"][pid] = {"name": name, "x": 0, "y": 40, "z": 0, "yaw": 0, "ts": time.time()}

    # thi pockets an' ventures live on t' server, keyed to thi account
    save = None
    save_f = DATA / "saves" / f"{pid}.json"
    try:
        saved = json.loads(save_f.read_text())
        # A world reset clears the WORLD's builds (and deeds) below — but NEVER a player's
        # pocket (brass, goods, pets, quests), on any world. Always load the saved pocket; a
        # reseed gives a fresh world without robbing folk of what they've earned — you can't
        # keep resetting everything on people.
        if isinstance(saved, dict):
            save = saved
    except Exception:
        pass
    client_edits = []
    for k, v in r["edits"].items():
        try:
            x, y, z = map(int, k.split(","))
            info = normalize_edit(v)
            client_edits.append([x, y, z, info["id"]])
        except Exception:
            pass
    await ws.send_text(json.dumps({
        "type": "init", "seed": "t-shared-moor", "time": world_time(r),
        "edits": client_edits,
        "deeds": r["deeds"],
        "stalls": r.get("stalls", []),
        "notes": r.get("notes", []),
        "epoch": r["epoch"],
        "players": {k: v for k, v in r["players"].items() if k != pid},
        "save": save,
        "daemon": get_daemon(pid),
    }))
    await broadcast(r, {"type": "join", "pid": pid, "name": name}, skip=pid)

    try:
        while True:
            raw = await ws.receive_text()
            if len(raw) > 262144:
                continue
            try:
                m = json.loads(raw)
            except Exception:
                continue
            t = m.get("type")
            if t == "epochack":
                # the client reporting which epoch it has synced; until it catches up
                # to the room's epoch it stays stale and its writes are refused (below)
                try:
                    client_epoch = max(client_epoch, int(m.get("epoch", client_epoch)))
                except (TypeError, ValueError):
                    pass
                continue
            if t != "save" and len(raw) > 600:
                continue
            if t == "save":
                # pockets ALWAYS persist (see the load note) — a reset never wipes what folk own.
                data = m.get("data")
                if isinstance(data, dict):
                    data["_epoch"] = r["epoch"]  # stamp so a later reset invalidates this pocket
                    (DATA / "saves").mkdir(exist_ok=True)
                    (DATA / "saves" / f"{pid}.json").write_text(json.dumps(data))
                continue
            if t == "pos":
                p = r["players"].get(pid)
                if p:
                    p.update(x=float(m["x"]), y=float(m["y"]), z=float(m["z"]),
                             yaw=float(m.get("yaw", 0)), ts=time.time())
                    mount_val = str(m["mount"]) if m.get("mount") else None
                    if mount_val:
                        p["mount"] = mount_val
                    else:
                        p.pop("mount", None)
                    bcast = {"type": "pos", "pid": pid, "x": p["x"], "y": p["y"], "z": p["z"], "yaw": p["yaw"]}
                    if p.get("mount"):
                        bcast["mount"] = p["mount"]
                    await broadcast(r, bcast,
                                    skip=pid)  # positions go to EVERYONE in the room: live big-map dots for all players at any distance (small family world; chat stays local)
            elif t == "edit":
                if not may_persist(client_epoch, r["epoch"]):
                    continue  # stale client — ignore its block edits after a reset
                x, y, z, bid = int(m["x"]), int(m["y"]), int(m["z"]), int(m["id"])
                if not (0 <= y < 64 and 0 <= bid < 64 and abs(x) < 100000 and abs(z) < 100000):
                    continue
                was = int(m.get("was", 0))
                cat = str(m.get("cat", "build"))
                day = float(m.get("day", time.time() / DAY_LENGTH))
                by = str(m.get("by", ""))
                
                if bid == was:
                    r["edits"].pop(f"{x},{y},{z}", None)
                else:
                    r["edits"][f"{x},{y},{z}"] = {
                        "id": bid,
                        "was": was,
                        "cat": cat,
                        "day": day,
                        "by": by
                    }
                r["dirty"] = True
                await broadcast(r, {"type": "edit", "x": x, "y": y, "z": z, "id": bid}, skip=pid)
            elif t == "deeds":
                if not may_persist(client_epoch, r["epoch"]):
                    continue  # stale client — ignore deed changes after a reset
                new_deeds = m.get("deeds")
                if isinstance(new_deeds, list):
                    r["deeds"] = new_deeds
                    r["dirty"] = True
                    await broadcast(r, {"type": "deeds", "deeds": r["deeds"]}, skip=pid)
            elif t == "chat":
                text = str(m.get("text", ""))[:200].strip()
                if text:
                    text = BAD_WORDS.sub("****", text)
                    me = r["players"].get(pid) or {"x": 0, "z": 0}
                    # full audit trail for t' parish ledger
                    try:
                        with CHAT_LOG.open("a") as f:
                            f.write(json.dumps({"ts": time.time(), "pid": pid, "name": name,
                                                "x": round(me["x"]), "z": round(me["z"]), "text": text}) + "\n")
                    except Exception:
                        pass
                    # speech is local: only them as can hear thee get it
                    await broadcast(r, {"type": "chat", "pid": pid, "name": name, "text": text},
                                    near=(me["x"], me["z"]), rng=CHAT_RANGE)
            elif t == "gift":
                # forward a player-to-player item gift to the target in the same room
                to_pid = str(m.get("to", ""))[:40]
                goods = m.get("goods")
                # validate: goods must be a small list of [id, n] pairs with positive n
                if (to_pid and to_pid in r["clients"] and isinstance(goods, list)
                        and 1 <= len(goods) <= 10
                        and all(isinstance(g, list) and len(g) == 2
                                and isinstance(g[0], (int, float)) and isinstance(g[1], (int, float))
                                and 0 < g[1] <= 999 for g in goods)):
                    payload = json.dumps({"type": "gift", "from": pid, "fromName": name, "goods": goods})
                    try:
                        await r["clients"][to_pid].send_text(payload)
                    except Exception:
                        pass
            elif t == "stallpost":
                # pin a new offer to t' Tradin' Post. The client escrowed the
                # give-goods the moment it sent this, so a refusal MUST echo the
                # give-stacks back (stallerr.give) for the client to restore.
                give, want = m.get("give"), m.get("want")
                if not (stall_stacks_ok(give) and stall_stacks_ok(want)):
                    if isinstance(give, list):
                        await ws.send_text(json.dumps({"type": "stallerr", "reason": "shape", "give": give,
                                                       "text": "That swap doesn't look right — nowt's been pinned."}))
                    continue
                give, want = stall_clean(give), stall_clean(want)
                stalls = r.setdefault("stalls", [])
                if sum(1 for o in stalls if o.get("pid") == pid) >= STALL_MAX_PER_PID:
                    await ws.send_text(json.dumps({"type": "stallerr", "reason": "cap", "give": give,
                                                   "text": "Tha can keep two swaps pinned at once — pull one back first."}))
                    continue
                if len(stalls) >= STALL_MAX_PER_ROOM:
                    await ws.send_text(json.dumps({"type": "stallerr", "reason": "cap", "give": give,
                                                   "text": "T' Tradin' Post's full — try again later."}))
                    continue
                offer = {"id": f"s{int(time.time() * 1000)}-{pid[:12]}", "pid": pid, "name": name,
                         "give": give, "want": want, "ts": time.time()}
                stalls.append(offer)
                r["dirty"] = True
                await broadcast(r, {"type": "stalls", "offers": stalls})
            elif t == "stalllist":
                await ws.send_text(json.dumps({"type": "stalls", "offers": r.get("stalls", [])}))
            elif t == "stallwithdraw":
                # poster only: take an offer down an' send its escrow home
                oid = str(m.get("id", ""))[:64]
                stalls = r.setdefault("stalls", [])
                offer = next((o for o in stalls if o.get("id") == oid), None)
                if offer and offer.get("pid") == pid:
                    stalls.remove(offer)
                    r["dirty"] = True
                    await ws.send_text(json.dumps({"type": "stallreturn", "offer": offer}))
                    await broadcast(r, {"type": "stalls", "offers": stalls})
            elif t == "stallaccept":
                # FIRST accept wins; the relay is the authority on removal. The pop
                # happens synchronously on the event loop, so a second accept finds
                # the offer gone an' gets a kind "gone" — never a double payout.
                oid = str(m.get("id", ""))[:64]
                stalls = r.setdefault("stalls", [])
                offer = next((o for o in stalls if o.get("id") == oid), None)
                if not offer:
                    await ws.send_text(json.dumps({"type": "stallerr", "reason": "gone",
                                                   "text": "That swap's been an' gone."}))
                    continue
                if offer.get("pid") == pid:
                    # accepting thi own offer = a withdraw (escrow comes home)
                    stalls.remove(offer)
                    r["dirty"] = True
                    await ws.send_text(json.dumps({"type": "stallreturn", "offer": offer}))
                    await broadcast(r, {"type": "stalls", "offers": stalls})
                    continue
                if offer.get("pid") not in r["clients"]:
                    # gifts don't queue for offline folk (see the 'gift' handler), so
                    # the taker's payment needs the poster CONNECTED — gate it here.
                    await ws.send_text(json.dumps({"type": "stallerr", "reason": "away",
                                                   "text": "They're away just now — try when they're about."}))
                    continue
                stalls.remove(offer)
                r["dirty"] = True
                done = {"type": "stalldone", "offerId": oid, "takerPid": pid, "takerName": name,
                        "posterPid": offer.get("pid")}
                # the taker's copy carries the offer payload: the escrowed give-goods
                # ride in on it (they left the poster's pockets at post time)
                await ws.send_text(json.dumps({**done, "offer": offer}))
                await broadcast(r, done, skip=pid)
                await broadcast(r, {"type": "stalls", "offers": stalls})
            elif t == "daemon":
                # register the player's first-ever pet as their lifelong daemon
                pet = m.get("pet")
                if isinstance(pet, dict) and pet.get("kind") and pet.get("name"):
                    set_daemon(pid, pet.get("kind"), pet.get("name"))
            elif t == "timeq":
                await ws.send_text(json.dumps({"type": "time", "time": world_time(r)}))
            elif t == "sleep":
                # Quorum sleep (tavern D6): a player abed in an inn parlour after
                # midnight votes to sleep. Additive: old clients never send it.
                if bool(m.get("on")):
                    r["sleeping"].add(pid)
                else:
                    r["sleeping"].discard(pid)
                await sleep_check(r)
            elif t == "notepost":
                notes = r.setdefault("notes", [])
                text = str(m.get("text", "")).strip()[:160]
                if not text:
                    await ws.send_text(json.dumps({"type": "noteerr", "reason": "empty"}))
                elif sum(1 for nn in notes if nn.get("pid") == pid) >= NOTE_MAX_PER_PID:
                    await ws.send_text(json.dumps({"type": "noteerr", "reason": "cap"}))
                elif len(notes) >= NOTE_MAX_PER_ROOM:
                    await ws.send_text(json.dumps({"type": "noteerr", "reason": "boardfull"}))
                else:
                    notes.append({"id": f"n{int(time.time() * 1000)}-{pid[:12]}", "pid": pid,
                                  "name": name, "text": text, "ts": time.time()})
                    r["dirty"] = True
                    await broadcast(r, {"type": "notes", "notes": notes})
            elif t == "notelist":
                await ws.send_text(json.dumps({"type": "notes", "notes": r.get("notes", [])}))
            elif t == "notepull":
                notes = r.setdefault("notes", [])
                nid = m.get("id")
                note = next((nn for nn in notes if nn.get("id") == nid), None)
                if note and note.get("pid") == pid:
                    notes.remove(note)
                    r["dirty"] = True
                    await broadcast(r, {"type": "notes", "notes": notes})
            elif t == "error":
                try:
                    with ERRORS_F.open("a") as f:
                        f.write(json.dumps({
                            "ts": time.time(), "pid": pid, "name": name, "room": rid,
                            "message": str(m.get("message", ""))[:200],
                            "stack": str(m.get("stack", ""))[:300],
                            "lookingAt": str(m.get("lookingAt", ""))[:60],
                        }) + "\n")
                except Exception:
                    pass
    except WebSocketDisconnect:
        pass
    finally:
        r["clients"].pop(pid, None)
        r["players"].pop(pid, None)
        r.get("sleeping", set()).discard(pid)
        await broadcast(r, {"type": "leave", "pid": pid})


@app.on_event("startup")
async def saver_and_pruner():
    async def save_loop():
        while True:
            await asyncio.sleep(20)
            for r in list(rooms.values()):
                if r["dirty"]:
                    r["file"].write_text(json.dumps({
                        "edits": r["edits"],
                        "deeds": r["deeds"],
                        "stalls": r.get("stalls", []),   # open Tradin' Post offers: escrow survives a restart
                        "notes": r.get("notes", []),     # t' inn notes board (tavern D6)
                        "toff": r.get("toff", 0.0),      # quorum-sleep clock offset
                        "epoch": r["epoch"]
                    }))
                    r["dirty"] = False
                    
    async def prune_loop():
        while True:
            await asyncio.sleep(30)
            now_day = time.time() / DAY_LENGTH
            for r in list(rooms.values()):
                if r.get("slept_tonight") and not night_now(r):
                    r["slept_tonight"] = False
            for rid, r in list(rooms.items()):
                decay_scale = 2 if "bairn" in rid else 1
                deeds = r.get("deeds", [])
                edits = r.get("edits", {})
                
                # Check for lapsed deeds
                grace = 7 * decay_scale
                deeds_dirty = False
                for d in deeds:
                    paid_until = d.get("paidUntilDay")
                    if not d.get("lapsedDay") and paid_until is not None:
                        if now_day > paid_until + grace:
                            d["lapsedDay"] = now_day
                            deeds_dirty = True
                            
                if deeds_dirty:
                    r["dirty"] = True
                    await broadcast(r, {"type": "deeds", "deeds": deeds})
                
                # Check for expired edits
                expired_keys = []
                for k, v in list(edits.items()):
                    try:
                        x, y, z = map(int, k.split(","))
                        if is_expired(v, now_day, deeds, decay_scale, x, y, z, geo):
                            expired_keys.append((k, x, y, z, v))
                    except Exception:
                        pass
                
                if expired_keys:
                    for k, x, y, z, v in expired_keys:
                        info = normalize_edit(v, now_day)
                        edits.pop(k, None)
                        await broadcast(r, {"type": "edit", "x": x, "y": y, "z": z, "id": info["was"]})
                    r["dirty"] = True

    asyncio.create_task(save_loop())
    asyncio.create_task(prune_loop())


@app.get("/status")
def status():
    return {"rooms": {k: {"players": len(v["players"]), "edits": len(v["edits"])} for k, v in rooms.items()}}
