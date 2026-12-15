import { escHtml } from './escape.js';
import { epochDecision } from './epoch.js';
import { validatePlayerLook } from './entities.js';

// T' Shared Moor: one world for everyone, relayed through t' EVO.
// Terrain is deterministic frae t' shared seed; t' server keeps block edits,
// player positions an' a village chat line. (WebSockets can't ride Vercel
// rewrites, so we connect straight to t' tunnel.)
const WS_BASE = location.hostname === 'localhost'
  ? 'wss://moorstead.sovren.xyz'
  : 'wss://moorstead.sovren.xyz';

export class Net {
  constructor(game) {
    this.game = game;
    this.connected = false;
    this.remotes = new Map(); // pid -> {name, mob}
    this.leaving = new Map(); // pid -> timeout: a grace afore we let a dropped soul go
    this.keepTimer = null;    // a steady keepalive that survives a backgrounded tab
    this.reTimer = null;      // the scheduled reconnect
    this.posTimer = 0;
    this.lastSent = null;
    this.reconnectAttempt = 0;
    this.staleAfterMs = 60000; // heard nowt back this long => half-open, force a reconnect
    this.stalls = [];          // t' Tradin' Post's open offers (relay-authoritative)
    this.stallsSynced = false; // true once t' relay's told us (init or a stalls message)
    this.notes = [];           // t' inn notes board (D6) — relay-authoritative in shared worlds
    // ---- connection diagnostics (observability-first, like the Bot Council) ----
    // every lifecycle event is timestamped + classified so we can SEE why the
    // thread drops, not guess. Read it live with `netDiag()` in the console, or
    // frae the Parish Warden panel.
    this.diag = {
      room: null, pid: null, sessionStart: 0,
      events: [],                 // ring buffer of recent lifecycle events
      connects: 0, drops: 0, dropsByKind: {},
      lastDrop: null, lastOpenAt: 0, lastCloseAt: 0, lastMsgAt: 0,
      downtimeMs: 0, lastRtt: null, pingAt: 0, forcedStale: false,
    };
  }

  log(kind, detail) {
    this.diag.events.push({ t: Date.now(), kind, detail: detail ?? null });
    if (this.diag.events.length > 80) this.diag.events.shift();
  }

  // closed-set taxonomy of WHY the socket closed (James's house style) — so a run
  // of drops aggregates into a dominant cause we can act on.
  classifyClose(ev) {
    if (this.diag.forcedStale) { this.diag.forcedStale = false; return 'stale-no-traffic'; }
    const hidden = typeof document !== 'undefined' && document.hidden;
    const ageMs = this.diag.lastMsgAt ? Date.now() - this.diag.lastMsgAt : 0;
    switch (ev.code) {
      case 1000: return 'clean';
      case 1001: return 'server-going-away';
      case 1011: return 'server-error';
      case 1012: case 1013: return 'server-restart';
      case 1006: return hidden ? 'drop-while-hidden' : (ageMs > 45000 ? 'idle-timeout' : 'network-drop');
      default: return ev.code >= 4000 ? `app-${ev.code}` : `code-${ev.code}`;
    }
  }

  // the keepalive beat: prove the line's alive, measure RTT, an' catch a half-open
  // socket (connected in name only) afore the OS takes minutes to notice.
  keepalive() {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    const now = Date.now();
    if (this.diag.lastMsgAt && now - this.diag.lastMsgAt > this.staleAfterMs) {
      this.log('stale', { msgAgeMs: now - this.diag.lastMsgAt });
      this.diag.forcedStale = true;
      try { this.ws.close(4001, 'stale'); } catch { /* gone */ }
      return;
    }
    this.diag.pingAt = now;
    this.send({ type: 'timeq' });
  }

  // a plain-object snapshot of the connection's health an' recent history
  report() {
    const now = Date.now(), d = this.diag;
    return {
      state: this.connected ? 'connected' : (this.game.netActive ? 'reconnecting' : 'offline'),
      room: d.room,
      uptimeSec: this.connected && d.lastOpenAt ? Math.round((now - d.lastOpenAt) / 1000) : 0,
      sessionAgeSec: d.sessionStart ? Math.round((now - d.sessionStart) / 1000) : 0,
      connects: d.connects, drops: d.drops, dropsByKind: { ...d.dropsByKind },
      lastDrop: d.lastDrop,
      lastMsgAgeSec: d.lastMsgAt ? Math.round((now - d.lastMsgAt) / 1000) : null,
      lastRttMs: d.lastRtt,
      reconnectAttempt: this.reconnectAttempt,
      totalDowntimeSec: Math.round(d.downtimeMs / 1000),
      remotes: this.remotes.size,
      recent: d.events.slice(-24).map(e => ({ ago: Math.round((now - e.t) / 1000) + 's', kind: e.kind, detail: e.detail })),
    };
  }

  connect(room, pid, name, token) {
    this.diag.room = room; this.diag.pid = pid;
    if (!this.diag.sessionStart) this.diag.sessionStart = Date.now();
    clearTimeout(this.reTimer);
    this.log('connecting', { room, attempt: this.reconnectAttempt });
    return new Promise((resolve, reject) => {
      let url = `${WS_BASE}/ws?room=${encodeURIComponent(room)}&pid=${encodeURIComponent(pid)}&name=${encodeURIComponent(name || 'rambler')}`;
      if (token) url += `&token=${encodeURIComponent(token)}`;
      // tell the relay which world-epoch we last synced, so a stale session (one that
      // rode through a warden reset) can't re-seed the wiped world — see epoch.js
      let seenEpoch = 0;
      try { seenEpoch = +(localStorage.getItem('moorcraft-epoch-' + room) || 0) || 0; } catch { /* private mode */ }
      url += `&epoch=${seenEpoch}`;
      let settled = false;
      this.ws = new WebSocket(url);
      this.ws.onopen = () => {
        const now = Date.now();
        this.connected = true;
        this.lastSent = null; // force a position resend after (re)connect
        if (this.diag.lastCloseAt) this.diag.downtimeMs += now - this.diag.lastCloseAt;
        this.diag.connects++; this.diag.lastOpenAt = now; this.diag.lastMsgAt = now;
        this.log('open', this.diag.connects > 1 ? `reconnected (#${this.diag.connects})` : 'first');
        this.reconnectAttempt = 0;
        // A keepalive on a real timer — NOT the rAF loop, which pauses in a
        // backgrounded tab. ~25s beats the relay's idle cap even when a hidden
        // tab throttles us to ~once a minute, so we stop dropping (an' flapping).
        clearInterval(this.keepTimer);
        this.keepTimer = setInterval(() => this.keepalive(), 25000);
        // Tell peers how we look. The relay may not store it (that's a server
        // change, off-limits here) — so we broadcast our own look on every
        // (re)connect, an' again whenever a fresh soul joins (see handle 'join').
        // That way a peer is dressed correctly within a beat, server-storage or no.
        this.sendLook();
      };
      this.ws.onmessage = e => {
        this.diag.lastMsgAt = Date.now();
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.type === 'time' && this.diag.pingAt) { this.diag.lastRtt = Date.now() - this.diag.pingAt; this.diag.pingAt = 0; }
        if (m.type === 'full') {
          this.game.ui?.toast(`T\u2019 room\u2019s full (${m.max} at once) \u2014 finding thee another patch o\u2019 moor\u2026`, 6000);
          this.game.refreshAuth?.().then(() => {
            const g = this.game;
            if (g.netActive && g.auth?.room && g.auth.room !== this.diag.room) {
              g.netRoom = g.auth.room;
              g.ui?.toast(`Sent to <b>${escHtml(g.auth.room)}</b> where there\u2019s room.`, 5000);
            }
          });
          if (!settled) { settled = true; reject(new Error('room full')); }
          return;
        }
        if (m.type === 'init') { this.onInit(m); if (!settled) { settled = true; resolve(m); } }
        else this.handle(m);
      };
      this.ws.onclose = (ev) => {
        this.connected = false;
        clearInterval(this.keepTimer);
        const now = Date.now();
        const kind = this.classifyClose(ev);
        const rec = {
          kind, code: ev.code, reason: (ev.reason || '').slice(0, 80), wasClean: !!ev.wasClean,
          hidden: !!(typeof document !== 'undefined' && document.hidden),
          msgAgeMs: this.diag.lastMsgAt ? now - this.diag.lastMsgAt : null,
          upMs: this.diag.lastOpenAt ? now - this.diag.lastOpenAt : null,
        };
        this.diag.drops++; this.diag.dropsByKind[kind] = (this.diag.dropsByKind[kind] || 0) + 1;
        this.diag.lastDrop = rec; this.diag.lastCloseAt = now;
        this.log('close', rec);
        if (!settled) { settled = true; reject(new Error('ws closed')); }
        if (ev.code === 4003 && this.game.ui) {
          this.game.ui.toast('Thi session’s expired or isn’t welcome here — log in again wi’ thi invite.', 8000);
          if (this.game.logout) this.game.logout();
        }
        if (this.game.netActive) {
          this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 6);
          const delay = Math.min(30000, 800 * 2 ** (this.reconnectAttempt - 1)) + Math.random() * 700; // backoff + jitter
          this.log('reconnect-scheduled', { inMs: Math.round(delay), attempt: this.reconnectAttempt });
          if (this.reconnectAttempt <= 1 && ev.code !== 4003) this.game.ui.toast('Lost t’ thread to t’ shared moor — reconnecting…', 3500);
          if (ev.code !== 4003) this.reTimer = setTimeout(() => {
            if (this.game.netActive) {
              const t = this.game.auth && this.game.auth.token;
              this.connect(room, pid, name, t).catch(() => {});
            }
          }, delay);
        }
      };
      this.ws.onerror = () => { this.log('error', 'ws error'); if (!settled) { settled = true; reject(new Error('ws failed')); } };
      setTimeout(() => { if (!settled) { settled = true; reject(new Error('ws timeout')); } }, 10000);
    });
  }

  onInit(m) {
    const g = this.game;
    // a fresh socket means the relay forgot our sleep vote (its leave path
    // clears it) — null the client cache so the frame-loop edge trigger
    // re-votes if the player is still abed (review 2026-07-04, reconnect case)
    g._wantSleepVoted = null;
    // ---- world-epoch gate ----
    // A warden factory-reset bumps the room's epoch. If the relay's epoch is newer
    // than the one this browser last synced, our local shared state is stale.
    const room = this.diag.room || 'moor';
    let seen = 0;
    try { seen = +(localStorage.getItem('moorcraft-epoch-' + room) || 0) || 0; } catch { /* private mode */ }
    const dec = epochDecision(seen, m.epoch, this.diag.connects > 1);
    try { localStorage.setItem('moorcraft-epoch-' + room, String(dec.synced)); } catch { /* private mode */ }
    this.send({ type: 'epochack', epoch: dec.synced }); // so the relay accepts our writes
    if (dec.wipe) {
      // a live session that rode through the reset still holds the old world + pocket
      // in memory; the safest drop is a reload into a clean, empty join.
      g.epochWiping = true; // gag autosave + beforeunload so we can't re-seed on the way out
      g.ui?.toast('T’ warden’s started this world afresh — reloading for thee…', 6000);
      setTimeout(() => { try { location.reload(); } catch { /* nowt to do */ } }, 1500);
      return; // don't apply the (now-empty) init — we're going down for a reload
    }
    this.homesEnabled = m.homeVersion === 1 && Number.isFinite(m.serverDay);
    this.serverDay = m.serverDay;
    this.daySince = performance.now();
    this.savedState = m.save || null;
    if (g.world.netEdits) g.world.homeRevision=(g.world.homeRevision || 0)+1;
    this.daemon = m.daemon || null; // thi lifelong first-pet companion — sent every connect, come epoch reset or no
    // t' Tradin' Post's open offers ride t' init when t' relay knows 'em (an owd
    // relay simply omits t' key — stallsSynced stays false an' t' board asks)
    if (Array.isArray(m.stalls)) { this.stalls = m.stalls; this.stallsSynced = true; }
    // t' inn notes board (D6): init carries `notes` when t' relay knows 'em (an
    // owd relay simply omits t' key — this.notes stays whatever it was, i.e. [])
    if (Array.isArray(m.notes)) this.notes = m.notes;
    g.world.netEdits = g.world.netEdits || new Map();
    for (const [x, y, z, id] of m.edits) {
      g.world.netEdits.set(`${x},${y},${z}`, id);
      g.world.setBlock(x, y, z, id, { waterFlow: false }); // replay saved state without re-flowing
    }
    if (m.deeds) {
      g.world.deeds = m.deeds;
    }
    for (const [pid, p] of Object.entries(m.players)) this.addRemote(pid, p.name, p);
    g.sky.time = m.time;
  }

  // Register the player's first-ever pet as their daemon — a lifelong companion the relay keeps
  // for good (first-wins, never overwritten) and returns on every connect, immune to world resets.
  registerDaemon(pet) {
    if (!pet || !pet.kind || !pet.name || this.daemon) return;
    this.daemon = { kind: pet.kind, name: pet.name };
    this.send({ type: 'daemon', pet: this.daemon });
  }

  // Defence-in-depth on relay-borne coordinates: the relay is ours and trusted, but a bad
  // message (bug, compromise, protocol drift) must not smear NaNs or absurd positions
  // through the scene graph. Real-map coords run to tens of thousands; ±200k is generous.
  saneCoord(x, y, z) {
    return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)
      && Math.abs(x) < 200000 && Math.abs(z) < 200000 && y > -256 && y < 4096;
  }

  handle(m) {
    const g = this.game;
    if (m.type === 'edit') {
      if (!this.saneCoord(m.x, m.y, m.z) || !Number.isInteger(m.id) || m.id < 0 || m.id > 4095) return;
      if (g.world.isProtected(m.x, m.z)) return; // an inn's shell — never mutable, ours or another player's
      g.world.netEdits = g.world.netEdits || new Map();
      const key = [m.x,m.y,m.z].join(',');
      if (m.restored) g.world.netEdits.delete(key);
      else g.world.netEdits.set(key,m.id);
      g.world.homeRevision=(g.world.homeRevision || 0)+1;
      g.world.editLedger.delete(key);
      if (g.quests) g.quests.croftDirty = true;
      g.world.setBlock(m.x, m.y, m.z, m.id, { sync: false });
    } else if (m.type === 'deeds') {
      g.world.deeds = m.deeds;
      if (g.state === 'board' || g.ui.boardScreen.className.indexOf('hidden') === -1) {
        g.ui.openBoard(true);
      }
    } else if (m.type === 'pos') {
      if (!this.saneCoord(m.x, m.y, m.z)) return;
      const r = this.remotes.get(m.pid);
      if (r) { r.target = m; }
    } else if (m.type === 'join') {
      // a flap (a backgrounded tab dropping an' coming straight back) cancels its
      // pending leave an' makes no fuss — only a genuinely new soul is announced.
      const pend = this.leaving.get(m.pid);
      if (pend) { clearTimeout(pend); this.leaving.delete(m.pid); }
      const fresh = this.addRemote(m.pid, m.name, { x: 0, y: 40, z: 0 });
      if (fresh) g.ui.toast(`<b>${escHtml(m.name)}</b> has come up onto t’ moor.`, 4000);
      // a newcomer hasn't seen our look yet (the relay doesn't carry it in presence,
      // v1) — re-broadcast so they dress us right. Cheap: a tiny message per join.
      this.sendLook();
    } else if (m.type === 'leave') {
      // hold off — idle tabs drop an' return constantly. Only let her go if she's
      // still away after a grace, so folk don't blink in an' out (nor re-announce).
      if (this.leaving.has(m.pid) || !this.remotes.has(m.pid)) return;
      this.leaving.set(m.pid, setTimeout(() => { this.leaving.delete(m.pid); this.removeRemote(m.pid); }, 25000));
    } else if (m.type === 'chat') {
      if (m.pid && m.pid === this.diag.pid) return; // don't echo our OWN words back (we already showed "Thee:")
      g.ui.toast(`<b>${escHtml(m.name)}:</b> ${escHtml(m.text)}`, 16000);
      const r = this.remotes.get(m.pid);
      if (r && r.mob) g.entities.speak(r.mob, m.text, 18);
    } else if (m.type === 'time') {
      g.sky.time = m.time;
    } else if (m.type === 'sleepers') {
      // who's kipping: t' neet only passes when everybody's abed. A `deadline`
      // field means quorum's just been struck — t' shelter timer's runnin'
      // (D6: worldsvc broadcasts this once, then `wake` ~15s later if quorum holds).
      if (g.onSleepers) g.onSleepers(m.n, m.total, m.deadline);
    } else if (m.type === 'wake') {
      // D6: the room's clock jumped to morning. Apply it to the shared sky clock
      // straight away — don't wait on the next 'time'/timeq round-trip (the keepalive
      // beat is ~25s; a player mid-frame shouldn't sit at 11pm for half a minute
      // after their own parish just turned in). Same day-wrap rule sky.js's own
      // update() uses (time >= 1 wraps and bumps day) — a wake landing just past
      // midnight (m.time ~0.25) is always a NEW day relative to the pre-wake
      // night window, so bump day whenever the applied time is less than what
      // was showing (the wrap already happened relay-side).
      if (typeof m.time === 'number' && g.sky) {
        if (m.time < g.sky.time) g.sky.day = (g.sky.day || 1) + 1;
        g.sky.time = m.time;
      }
      if (g.onWake) g.onWake();
    } else if (m.type === 'notes') {
      // t' inn notes board (D6) — relay-authoritative in shared worlds, same
      // "store + re-render if open" idiom as t' Tradin' Post's `stalls` above.
      this.notes = Array.isArray(m.notes) ? m.notes : [];
      if (g.ui && g.ui.onNotesUpdated) g.ui.onNotesUpdated();
    } else if (m.type === 'noteerr') {
      const NOTE_ERR_MSG = {
        empty: 'Tha can’t pin a blank note.',
        cap: 'Tha’s already got two notices up — pull one down first.',
        boardfull: 'T’ board’s full up — nowt more’ll fit.',
      };
      if (g.ui) g.ui.toast(NOTE_ERR_MSG[m.reason] || 'T’ board wouldn’t tek that.', 5000);
    } else if (m.type === 'where') {
      // warden's map o' who's where (t' relay only answers wardens)
      if (this.onWhere) this.onWhere(m.players || []);
    } else if (m.type === 'gift') {
      // another player is giving us goods — validate an' hand 'em to the game
      const fromName = (m.from && this.remotes.get(m.from)?.name) || m.fromName || 'A generous soul';
      if (g.receiveGift) g.receiveGift(fromName, m.goods);
    } else if (m.type === 'fx') {
      // a flourish frae a warden nearby (landing thump an' t' like)
      if (g.remoteFx) g.remoteFx(m);
    } else if (m.type === 'stalls') {
      // t' Tradin' Post's open offers — a stalllist reply, or a broadcast on change.
      // If t' board's open, re-render it so t' post stays live (t' deeds idiom).
      this.stalls = Array.isArray(m.offers) ? m.offers : [];
      this.stallsSynced = true;
      if (g.state === 'board' || (g.ui && g.ui.boardScreen.className.indexOf('hidden') === -1)) {
        g.ui.openBoard(true);
      }
    } else if (m.type === 'stallreturn') {
      // t' relay confirmed a withdraw (or a self-accept): escrowed goods come home
      if (g.stallReturned) g.stallReturned(m.offer);
    } else if (m.type === 'stalldone') {
      // a swap completed — t' taker's copy carries t' offer payload (see stallDone)
      if (g.stallDone) g.stallDone(m);
    } else if (m.type === 'stallerr') {
      // a refused stall action. A refused POST echoes t' give-stacks back so t'
      // client can undo its immediate escrow — nowt is ever stranded server-side.
      if (Array.isArray(m.give) && g.stallReturned) g.stallReturned({ give: m.give });
      if (m.text) g.ui.toast(escHtml(String(m.text)), 6000);
    } else if (m.type === 'look') {
      // a peer's chosen appearance ("Dress thissen"). Untrusted like all relay data:
      // coerce to a bounded, valid look before we build owt from it. Store it on the
      // remote (so a later respawn keeps it) an' re-dress the mesh now if it's up.
      if (m.pid && m.pid === this.diag.pid) return; // our own look echoed back — ignore
      const look = validatePlayerLook(m.look);
      const r = this.remotes.get(m.pid);
      if (r) { r.look = look; if (r.mob) g.entities.redressRemote(r.mob, look); }
    }
  }

  // Broadcast our own chosen look to the room. Additive message (INVARIANTS rule 3):
  // old clients/relay ignore an unknown `type`. Sent on (re)connect an' on any join.
  sendLook() {
    const look = this.game.player && this.game.player.look;
    if (look) this.send({ type: 'look', look });
  }

  requestWhere(cb) { this.onWhere = cb; this.send({ type: 'where' }); }
  sendFx(kind, x, y, z) { this.send({ type: 'fx', kind, x, y, z }); }

  addRemote(pid, name, p) {
    if (this.remotes.has(pid)) return false;
    // if the relay ever carries a look in presence (init/join payload), honour it at
    // spawn; otherwise the peer's own `look` broadcast dresses them within a beat.
    const look = (p && p.look) ? validatePlayerLook(p.look) : null;
    const mob = this.game.entities.spawnVillager(pid, name || 'rambler', p.x, p.y, p.z, look ? { look } : {});
    mob.isRemotePlayer = true;
    mob.t.speed = 0; // we drive it frae t' network
    this.remotes.set(pid, { name, mob, target: p, mount: null, look });
    return true;
  }

  removeRemote(pid) {
    const r = this.remotes.get(pid);
    if (r) {
      this._clearRemoteMount(r);
      this.game.entities.scene.remove(r.mob.model.group);
      r.mob.dead = true;
      this.remotes.delete(pid);
    }
  }

  // Spawn a pony under a remote rider, or clear one when they dismount.
  // The pony is flagged ridden+rosterMount so the entities AI leaves it alone.
  _clearRemoteMount(r) {
    if (r.mount) {
      this.game.entities.scene.remove(r.mount.model.group);
      r.mount.dead = true;
      r.mount = null;
    }
  }

  update(dt) {
    if (!this.connected) return;
    const g = this.game;
    // smooth remote players toward their last reported spot; manage mount ponies
    for (const r of this.remotes.values()) {
      if (!r.target) continue;
      const m = r.mob;
      const k = Math.min(1, dt * 8);
      m.pos.x += (r.target.x - m.pos.x) * k;
      m.pos.y += (r.target.y - m.pos.y) * k;
      m.pos.z += (r.target.z - m.pos.z) * k;
      // ease the heading round (shortest way) instead of snapping — stops Merlin
      // an' other remotes twitchin' as their reported yaw jumps about
      if (r.target.yaw !== undefined) {
        if (m.yaw === undefined) m.yaw = r.target.yaw;
        else { let dy = r.target.yaw - m.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2; m.yaw += dy * Math.min(1, dt * 6); }
      }
      // mount sync: if the remote player is riding, show a pony under them
      const wantMount = r.target.mount || null; // e.g. 'pony', or null/undefined
      if (wantMount && !r.mount) {
        // spawn a pony mob — mark ridden+rosterMount so AI never touches it
        const pony = g.entities.spawnMob('pony', m.pos.x, m.pos.y - 1.0, m.pos.z);
        if (pony) {
          pony.ridden = true;        // no AI/gravity/despawn
          pony.rosterMount = true;   // not hijackable as a player mount
          if (pony.label) pony.label.material.opacity = 0; // no "right-click to ride" prompt
          r.mount = pony;
        }
      } else if (!wantMount && r.mount) {
        this._clearRemoteMount(r);
      }
      // keep the pony glued under the remote player each frame
      if (r.mount) {
        const SEAT_LIFT = 1.0; // blocks: rider sits this far above the pony's standing pos
        r.mount.pos.x = m.pos.x;
        r.mount.pos.z = m.pos.z;
        r.mount.pos.y = m.pos.y - SEAT_LIFT;
        r.mount.yaw = m.yaw;
        r.mount.model.group.position.set(r.mount.pos.x, r.mount.pos.y, r.mount.pos.z);
        r.mount.model.group.rotation.y = r.mount.yaw;
      }
    }
    // send our position ~5Hz when it's changed; include mount when riding
    this.posTimer -= dt;
    if (this.posTimer <= 0) {
      this.posTimer = 0.2;
      const p = g.player.pos;
      const mountType = g.mount ? 'pony' : null;
      const s = `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)},${g.player.yaw.toFixed(2)},${mountType || ''}`;
      if (s !== this.lastSent) {
        this.lastSent = s;
        const msg = { type: 'pos', x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), yaw: +g.player.yaw.toFixed(2) };
        if (mountType) msg.mount = mountType; // only include when riding (keeps messages small for dismounted players)
        this.send(msg);
      }
    }
    // (the shared clock is kept honest by the keepalive's timeq, on a real timer)
  }

  send(obj) {
    if (this.connected && this.ws.readyState === 1) { this.ws.send(JSON.stringify(obj)); return true; }
    return false;
  }

  sendEdit(x, y, z, id, was = 0, cat = 'build', day = 0, by = '') {
    if (this.send({ type:'edit', x,y,z,id,was,cat,day,by })) {
      const world=this.game.world;
      world.netEdits ||= new Map();
      world.netEdits.set([x,y,z].join(','),id);
    }
  }
  dayNow() { return this.serverDay + (performance.now()-this.daySince)/1800000; }
  sendDeeds(deeds) { this.send({ type: 'deeds', deeds }); }
  // ---- t' Tradin' Post (market stalls v1): offer board, relay-authoritative ----
  sendStallPost(give, want) { return this.send({ type: 'stallpost', give, want }); }
  sendStallList() { this.send({ type: 'stalllist' }); }
  sendStallWithdraw(id) { this.send({ type: 'stallwithdraw', id }); }
  sendStallAccept(id) { return this.send({ type: 'stallaccept', id }); }
  sendChat(text) { this.send({ type: 'chat', text }); }
  sendSleep(on) { this.send({ type: 'sleep', on: !!on }); }
  // ---- t' inn notes board (D6): relay-authoritative in shared worlds ----
  sendNotePost(text) { this.send({ type: 'notepost', text: String(text || '').slice(0, 160) }); }
  sendNoteList() { this.send({ type: 'notelist' }); }
  sendNotePull(id) { this.send({ type: 'notepull', id }); }
  sendSave(data) { this.send({ type: 'save', data }); }

  disconnect() {
    this.connected = false;
    clearInterval(this.keepTimer);
    clearTimeout(this.reTimer);
    for (const t of this.leaving.values()) clearTimeout(t);
    this.leaving.clear();
    this.log('disconnect', 'left the moor');
    if (this.ws) { try { this.ws.close(1000, 'left'); } catch { /* gone */ } }
    for (const pid of [...this.remotes.keys()]) this.removeRemote(pid);
  }
}
