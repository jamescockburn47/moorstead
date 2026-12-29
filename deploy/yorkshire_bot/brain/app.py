import json
import logging
import re

from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from . import config, personas, memory, hardening, ollama_client, sprites, gossip, events, reputation
from . import speech_filter
from . import roster_api
from . import gazette

app = FastAPI(title="Village Brain", lifespan=roster_api.lifespan)
logger = logging.getLogger("brain")
app.include_router(roster_api.router)
app.include_router(gazette.router)



VIKING_ERA_GUIDE = (
    "SETTING OVERRIDE — PEAK VIKING AGE (c. 900 AD, DANELAW / KINGDOM OF JORVIK): "
    "You live on the North York Moors around 900 AD under Anglo-Norse Danelaw rule. "
    "Settlements use their Norse names (Hvitrbyr/Whitby, Danabyr/Danby, Stod/Staithes, "
    "Hrossadalr/Rosedale, Piceringas/Pickering, Odinsberg/Roseberry Topping). "
    "Silver is weighed in ore (hacksilver). Travel is by coastal dragon longship, "
    "moorland pony, or foot — NEVER mention steam trains, railways, stations, "
    "Queen Victoria, shillings, or anything after 900 AD. Reply naturally in character "
    "in 1 to 2 brief, atmospheric sentences."
)


class TalkRequest(BaseModel):
    character_id: str
    message: str
    # The player's chosen name (from the game's intro). Stored as an auditable
    # fact and rendered into the prompt, so villagers never invent one.
    player_name: str | None = None
    # Game v2 save-slot namespace. None = v1 legacy (single shared memory).
    player_id: str | None = None
    # Optional game-supplied situational context (quest knowledge, clues the
    # character holds, reputation notes). Injected verbatim into the prompt's
    # context block — auditable like everything else, capped for safety. Not
    # persisted: the game owns this state and resends it each call.
    context: str | None = None
    era: str | None = None


# Hard cap on injected game context so a buggy client can't blow the prompt.
# Generous: the game injects quest truth-state, village news and local lore,
# and the serving models run with plenty of context headroom.
MAX_CONTEXT_CHARS = 2800


class GiftRequest(BaseModel):
    character_id: str
    # Trust value of the gift: 3 for an ordinary present, 5 when it completes a
    # board favour (the game decides; clamped here so a client can't farm trust).
    amount: int | None = None
    # What was given (forage item id, e.g. "heather"). A known item is valued by
    # the character's gift_prefs table (auditable data, not model improv) and
    # recorded as a memory fact so later prompts can reference the real gift.
    item: str | None = None
    # Game v2 save-slot namespace. None = v1 legacy (single shared memory).
    player_id: str | None = None


class TradeRequest(BaseModel):
    character_id: str
    # What was traded (item id) and how many.
    item: str
    qty: int = 1
    # 'sell' = the player sold this TO the character; anything else = bought FROM.
    direction: str = "sell"
    # Game v2 save-slot namespace. None = v1 legacy (single shared memory).
    player_id: str | None = None


def _player_id_or_400(player_id):
    """Validate the optional player namespace at the API edge: a malformed or
    traversal-shaped id dies here as a clean 400, never reaching the filesystem."""
    try:
        return memory.sanitise_player_id(player_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="invalid player_id")


class SpriteRequest(BaseModel):
    prompt: str
    negative: str | None = None
    width: int | None = None
    height: int | None = None
    steps: int | None = None
    cfg: float | None = None
    ckpt: str | None = None
    transparent: bool = True
    seed: int = 0


def _conversation_context(mem, character_id, player_id=None):
    blocks = [
        memory.context_block(mem),
        events.context_block(character_id),
        reputation.context_block(reputation.load(player_id), character_id),
    ]
    return "\n".join(block for block in blocks if block)


# How many exchanges between rolling-summary refreshes. The summary is what gives
# the villagers real cross-session recall; refreshing every few exchanges (rather
# than every turn) keeps the extra LLM call cheap and captures content before the
# recent-turn window (memory.MAX_RECENT) drops it.
SUMMARY_EVERY = 3


def _update_memory_summary(mem, character):
    """Distil the running memory of THIS visitor via one small LLM call, so the
    character genuinely remembers across sessions and has threads to follow up.
    Best-effort: any failure leaves the existing summary untouched."""
    recent = mem.get("recent", [])
    if not recent:
        return
    transcript = "\n".join(
        ("Visitor: " if m["role"] == "user" else f"{character['name']}: ") + m["content"]
        for m in recent[-8:]
    )
    prior = (mem.get("summary") or "").strip() or "(nothing remembered yet)"
    sys_prompt = (
        "You maintain a short, private memory that a village character keeps about "
        "a visitor they keep meeting. Rewrite their memory of the visitor in 2-4 "
        "short, plain sentences, written in the third person about the visitor. "
        "Capture durable facts the visitor actually shared (their name, where they "
        "are from, what they are doing, how they came across) and any loose threads "
        "worth asking about next time. Only include things actually stated. No "
        "dialogue, no dialect, no roleplay, no preamble — output only the memory. "
        "If anything you remember conflicts with a GAME FACTS block in the "
        "conversation, the GAME FACTS are correct — drop the conflicting memory."
    )
    user_prompt = (
        f"Current memory:\n{prior}\n\nRecent conversation:\n{transcript}\n\nUpdated memory:"
    )
    text, _ = ollama_client.chat(
        [{"role": "system", "content": sys_prompt},
         {"role": "user", "content": user_prompt}],
        num_predict=120, temperature=0.3,
    )
    text = text.strip()
    if text and not hardening.is_ooc(text):
        mem["summary"] = text


@app.get("/status")
def status():
    return {"status": "ok", "model": config.MODEL_NAME}


@app.get("/api/characters")
def characters():
    """Roster of villagers (id + name) so the game can spawn them."""
    return {"characters": personas.list_characters()}


@app.get("/api/standing")
def standing(player_id: str | None = None):
    """Overall village standing = goodwill banked across everyone (social capital).
    Optional ?player_id= scopes the aggregation to that player's namespace."""
    pid = _player_id_or_400(player_id)
    total = 0
    villagers = []
    for c in personas.list_characters():
        mem = memory.load(c["id"], player_id=pid)
        t = mem.get("trust", 0)
        total += t
        villagers.append({"id": c["id"], "name": c["name"],
                          "trust": t, "tier": memory.trust_tier(t)})
    prog = memory.standing_progress(total)
    return {"total_trust": total, "standing": prog["standing"],
            "next_threshold": prog["next_threshold"], "progress": prog["progress"],
            "villagers": villagers}


@app.post("/api/gift")
def gift(req: GiftRequest):
    character = personas.get_character(req.character_id)
    if character is None:
        raise HTTPException(status_code=404, detail="unknown character")
    pid = _player_id_or_400(req.player_id)
    mem = memory.load(req.character_id, player_id=pid)
    # Legacy default: the request's amount field, clamped 1..6 (or 3).
    amount = max(1, min(int(req.amount or 3), 6))
    item = (req.item or "").strip().lower()
    if item:
        prefs = character.get("gift_prefs") or {}
        if item in prefs:
            # The preference table is the source of truth for known items,
            # clamped 1..5 so bad data can't farm trust.
            amount = max(1, min(int(prefs[item]), 5))
        memory.record_gift_fact(mem, item)
    memory.gift_trust(mem, amount=amount)
    memory.save(req.character_id, mem, player_id=pid)
    return {"character": character["name"], "trust": mem["trust"], "tier": memory.trust_tier(mem["trust"])}


@app.post("/api/trade")
def trade(req: TradeRequest):
    """Record a trade the player did with this character so they remember the
    specific deal and can bring it up. Mirrors /api/gift; doing business builds a
    little trust."""
    character = personas.get_character(req.character_id)
    if character is None:
        raise HTTPException(status_code=404, detail="unknown character")
    pid = _player_id_or_400(req.player_id)
    mem = memory.load(req.character_id, player_id=pid)
    memory.record_trade_fact(mem, req.item, req.qty, req.direction)
    memory.bump_trust(mem)
    memory.save(req.character_id, mem, player_id=pid)
    return {"character": character["name"], "trust": mem["trust"], "tier": memory.trust_tier(mem["trust"])}


def _prepare_talk(req: TalkRequest):
    """Shared setup for both talk endpoints: load character + memory, capture
    facts (incl. the game-provided player name), assemble the prompt. Raises
    404 for an unknown character."""
    character = personas.get_character(req.character_id)
    if character is None:
        raise HTTPException(status_code=404, detail="unknown character")

    pid = _player_id_or_400(req.player_id)
    mem = memory.load(req.character_id, player_id=pid)
    memory.maybe_capture_facts(mem, req.message)
    if req.player_name:
        name = req.player_name.strip()[:40]
        if name:
            mem.setdefault("facts", {})["player_name"] = name

    persona_block = personas.build_persona_block(character, era=req.era or "1900")
    # Gossip: what the player said to *other* villagers, overheard (spec §14).
    # Gated off by default (see config.GOSSIP_ENABLED). Defensive either way: a
    # gossip failure must never break a conversation.
    gossip_block = ""
    if config.GOSSIP_ENABLED:
        try:
            gossip_block = gossip.gossip_block(req.character_id)
        except Exception:  # noqa: BLE001
            gossip_block = ""
    convo_context = _conversation_context(mem, req.character_id, player_id=pid)
    # Game-supplied situational context (quests, clues this character holds).
    if req.context:
        game_ctx = req.context.strip()[:MAX_CONTEXT_CHARS]
        if game_ctx:
            convo_context = (convo_context + "\n" if convo_context else "") + game_ctx
    if (req.era or "").lower() == "viking":
        convo_context = (VIKING_ERA_GUIDE + "\n" + convo_context).strip()
    system_prompt = hardening.build_system_prompt(
        persona_block, convo_context, gossip_block)
    messages = (
        [{"role": "system", "content": system_prompt}]
        + memory.recent_messages(mem)
        + [{"role": "user", "content": req.message}]
    )
    verbosity = (character.get("traits") or {}).get("verbosity", 50)
    n_predict = personas.num_predict_for(verbosity)
    # Auditability (spec §7): the exact assembled prompt is inspectable at DEBUG.
    logger.debug("talk character=%s assembled_prompt=%s", req.character_id, system_prompt)
    return character, mem, messages, n_predict, verbosity


def _finalize_talk(req: TalkRequest, character, mem, raw_reply, verbosity):
    """Filter the raw model text and run every post-reply effect (memory,
    trust, rolling summary, gossip, structured events). Returns the response
    dict — identical shape for blocking and streaming clients."""
    reply = speech_filter.clean(raw_reply, max_sentences=speech_filter.cap_for(verbosity))
    if not reply:
        reply = f"({character['name']} smiles and says nowt.)"

    memory.append_turn(mem, "user", req.message)
    memory.append_turn(mem, "assistant", reply)
    memory.bump_trust(mem)  # conversation builds the relationship (social capital)

    # Refresh the rolling memory summary every few exchanges (best-effort, never
    # fatal to the reply already produced).
    mem["exchanges"] = int(mem.get("exchanges", 0)) + 1
    # Summarise eagerly: the first couple of exchanges (so even a brief chat leaves
    # a durable memory) and then every SUMMARY_EVERY thereafter.
    if mem["exchanges"] <= 2 or mem["exchanges"] % SUMMARY_EVERY == 0:
        try:
            _update_memory_summary(mem, character)
        except Exception:  # noqa: BLE001
            pass

    # player_id was validated in _prepare_talk; save() re-sanitises to the
    # identical namespaced path (or the legacy path when None).
    memory.save(req.character_id, mem, player_id=req.player_id)

    # Durable, append-only transcript: the PERMANENT record of this conversation
    # (the 'recent' window above scrolls; this never drops a turn), so a parent can
    # review the whole chat — kids' worlds included. Fail-safe inside.
    memory.append_transcript(req.character_id, req.player_id,
                             [("user", req.message), ("assistant", reply)])

    # Record what the player said here so other villagers can overhear it.
    try:
        speaker = (mem.get("facts") or {}).get("player_name") or "The newcomer"
        gossip.record(character["id"], character["name"], speaker, req.message)
    except Exception:  # noqa: BLE001
        pass

    structured_events = []
    for event in events.extract_player_events(req.character_id, character["name"], req.message):
        recorded = events.record_event(event)
        if recorded is not None:
            # player_id was validated in _prepare_talk; namespacing here keeps
            # one player's insults from colouring another player's welcome.
            reputation.apply_and_save(recorded, player_id=req.player_id)
            structured_events.append(recorded)
    if structured_events:
        events.propagate([c["id"] for c in personas.list_characters()])

    return {
        "reply": reply,
        "character": character["name"],
        "trust": mem["trust"],
        "tier": memory.trust_tier(mem["trust"]),
        "events": structured_events,
    }


def _in_character_retry(character, messages, n_predict):
    """The OOC fallback path shared by both endpoints."""
    try:
        reply2, _ = ollama_client.chat(
            messages + [hardening.reassert_message(character["name"])],
            num_predict=n_predict,
        )
    except ollama_client.OllamaError:
        reply2 = ""
    if reply2 and not hardening.is_ooc(reply2):
        return reply2
    return f"({character['name']} gives you a look and says nowt about that.)"


@app.post("/api/talk")
def talk(req: TalkRequest):
    character, mem, messages, n_predict, verbosity = _prepare_talk(req)
    try:
        reply, _ = ollama_client.chat(messages, num_predict=n_predict)
        if hardening.is_ooc(reply):
            reply = _in_character_retry(character, messages, n_predict)
    except ollama_client.OllamaError as e:
        raise HTTPException(status_code=503, detail=f"model unavailable: {e}")
    return _finalize_talk(req, character, mem, reply, verbosity)


@app.post("/api/talk/stream")
def talk_stream(req: TalkRequest):
    """Streamed talk: NDJSON lines. {"d": text} deltas arrive as the model
    speaks (progressively register-filtered for display); a {"event":"retract"}
    tells the client to clear shown text (OOC caught mid-stream); the final
    {"event":"done", ...} carries the authoritative filtered reply plus the
    same fields as /api/talk — that is what memory persisted, and the client
    replaces its display with it.
    """
    character, mem, messages, n_predict, verbosity = _prepare_talk(req)

    def gen():
        sf = speech_filter.StreamFilter(max_sentences=speech_filter.cap_for(verbosity))
        raw_parts = []
        try:
            for delta in ollama_client.chat_stream(messages, num_predict=n_predict):
                raw_parts.append(delta)
                if hardening.is_ooc("".join(raw_parts)):
                    yield json.dumps({"event": "retract"}) + "\n"
                    raw_parts = [_in_character_retry(character, messages, n_predict)]
                    break
                out = sf.push(delta)
                if out:
                    yield json.dumps({"d": out}) + "\n"
                if sf.capped:
                    break   # sentence cap reached -> stop generating upstream
        except ollama_client.OllamaError as e:
            if not raw_parts:
                yield json.dumps({"event": "error", "detail": f"model unavailable: {e}"}) + "\n"
                return
            # Partial reply then a dropped stream: keep what was said.
        resp = _finalize_talk(req, character, mem, "".join(raw_parts), verbosity)
        yield json.dumps({"event": "done", **resp}) + "\n"

    return StreamingResponse(gen(), media_type="application/x-ndjson")


@app.post("/api/generate-sprite")
def generate_sprite(req: SpriteRequest):
    """Request a sprite for a text description (spec §15).

    Returns a job: {id, status, path?, width, height}. If the sprite is already
    cached, status is "ready" immediately; otherwise it's "pending" and the
    caller polls GET /api/sprite/{id} until ready.
    """
    if not req.prompt.strip():
        raise HTTPException(status_code=400, detail="prompt required")
    spec = sprites.spec_from_request(
        req.prompt, negative=req.negative, width=req.width, height=req.height,
        steps=req.steps, cfg=req.cfg, ckpt=req.ckpt,
        transparent=req.transparent, seed=req.seed,
    )
    return sprites.request_sprite(spec).public()


@app.get("/api/sprite/{sprite_id}")
def sprite_status(sprite_id: str):
    job = sprites.get_job(sprite_id)
    if job is None:
        raise HTTPException(status_code=404, detail="unknown sprite id")
    return job.public()


# ---------------------------------------------------------------------------
# Generic passer-by talk: every soul on the moor can have a proper AI voice,
# not just the named cast. Stateless — no stored memory or trust. The game
# owns who they are and resends persona + context each call.
# ---------------------------------------------------------------------------
class GenericTalkRequest(BaseModel):
    name: str
    role: str | None = None
    village: str | None = None
    mood: str | None = None
    message: str
    player_name: str | None = None
    context: str | None = None
    era: str | None = None


def _generic_character(req: 'GenericTalkRequest'):
    name = (req.name or 'a passer-by').strip()[:40] or 'a passer-by'
    role = (req.role or 'moor folk').strip()[:40]
    village = (req.village or 'the moors').strip()[:48]
    mood = (req.mood or '').strip()[:24]
    if (req.era or '').lower() == 'viking':
        prompt = (
            f'You are {name}, a {role} living in {village} in the Norse Danelaw (c. 900 AD). '
            + (f'Your mood today is {mood}. ' if mood else '')
            + 'You are grounded, watchful, and proud of your hall and craft, curious about travellers upon the moor.'
        )
    else:
        prompt = (
            f'{name.title()} is {role}, of {village} on the North York Moors. '
            + (f'Their humour today is {mood}. ' if mood else '')
            + 'A working country soul — plain-spoken and neighbourly, but nosy with it: '
            'quick to ask a passing stranger their business, what they are building, where they are bound.'
        )
    return {
        'id': '__generic__',
        'name': name,
        'prompt': prompt,
        'speech_style': ('Vigorous Anglo-Norse Danelaw voice (c. 900 AD); warm, salt-weathered, vivid.' if (req.era or '').lower() == 'viking' else 'Broad, warm Yorkshire dialect; plain, friendly and a bit nosy.'),
        'traits': {'age': 30, 'verbosity': 35},
    }


@app.post('/api/talk/generic')
def talk_generic(req: GenericTalkRequest):
    character = _generic_character(req)
    persona_block = personas.build_persona_block(character, era=req.era or "1900")
    convo_context = ''
    if req.player_name:
        pn = req.player_name.strip()[:40]
        if pn:
            convo_context = f'The visitor is called {pn}.'
    if req.context:
        ctx = req.context.strip()[:MAX_CONTEXT_CHARS]
        if ctx:
            convo_context = (convo_context + '\n' + ctx).strip()
    if (req.era or '').lower() == 'viking':
        convo_context = (VIKING_ERA_GUIDE + '\n' + convo_context).strip()
    system_prompt = hardening.build_system_prompt(persona_block, convo_context, '')
    messages = [
        {'role': 'system', 'content': system_prompt},
        {'role': 'user', 'content': req.message},
    ]
    n_predict = personas.num_predict_for(35)
    try:
        reply, _ = ollama_client.chat(messages, num_predict=n_predict)
        if hardening.is_ooc(reply):
            reply = _in_character_retry(character, messages, n_predict)
    except ollama_client.OllamaError as e:
        raise HTTPException(status_code=503, detail=f'model unavailable: {e}')
    reply = speech_filter.clean(reply, max_sentences=speech_filter.cap_for(35))
    if not reply:
        reply = f"({character['name']} gives a nod an' says nowt.)"
    return {'reply': reply, 'name': character['name']}


# ---------------------------------------------------------------------------
# Autonomous Free Play NPC decision endpoint powered by the small local LLM.
# Chooses one real action from the villager's sensed environment options +
# returns a short in-character speech bubble thought and facial mood.
# ---------------------------------------------------------------------------
class NpcDecideRequest(BaseModel):
    name: str
    role: str = 'villager'
    age_group: str = 'adult'
    age: int = 30
    personality: str = ''
    hobby: str = ''
    dream: str = ''
    routine: str = ''
    mood: str = 'neutral'
    indoors: bool = False
    options: list[str]
    nearby: str = ''


@app.post('/api/npc/decide')
def npc_decide(req: NpcDecideRequest):
    opts = [str(o).strip()[:48] for o in (req.options or []) if str(o).strip()][:12]
    if not opts:
        return {'action': 'explore_village', 'thought': '', 'mood': 'neutral', 'source': 'fallback'}
    sys_prompt = (
        'You control a villager living in a family-friendly voxel village game. '
        'Choose ONE action from the allowed options list based on their personality, routine, '
        'mood, and whether they are indoors or outdoors. Sometimes be playful or go off-routine! '
        'Reply ONLY with strict JSON: {"action":"<exact option>","thought":"<optional 4-9 word speech bubble>","mood":"smile|frown|laugh|surprised|neutral"}. '
        'No markdown, no code fences, no extra text.'
    )
    user_prompt = (
        f'Villager: {req.name[:32]} ({req.age_group}, age {req.age}, {req.role[:24]})\n'
        f'Personality: {req.personality[:140] or "friendly"}\n'
        f'Hobby: {req.hobby[:60] or "strolling"}\n'
        f'Routine: {req.routine[:80] or "free time"}\n'
        f'Mood: {req.mood[:20]} | Currently: {"indoors" if req.indoors else "outdoors"}\n'
        f'Nearby: {req.nearby[:220]}\n'
        f'Allowed options: {json.dumps(opts)}'
    )
    try:
        raw, _ = ollama_client.chat(
            [{'role': 'system', 'content': sys_prompt}, {'role': 'user', 'content': user_prompt}],
            num_predict=72,
        )
    except ollama_client.OllamaError as e:
        raise HTTPException(status_code=503, detail=f'model unavailable: {e}')

    chosen, thought, mood = opts[0], '', 'neutral'
    try:
        m = re.search(r'\{[\s\S]*\}', raw or '')
        data = json.loads(m.group(0) if m else (raw or '{}'))
        cand = str(data.get('action', '')).strip()
        if cand in opts:
            chosen = cand
        else:
            low = cand.lower()
            for o in opts:
                if o.lower() == low or low in o.lower() or o.lower() in low:
                    chosen = o
                    break
        t = str(data.get('thought', '')).replace('*', '').strip()[:90]
        thought = t
        md = str(data.get('mood', 'neutral')).lower().strip()
        if md in {'smile', 'frown', 'laugh', 'surprised', 'neutral'}:
            mood = md
    except Exception:
        low_raw = (raw or '').lower()
        for o in opts:
            if o.lower() in low_raw:
                chosen = o
                break
    return {'action': chosen, 'thought': thought, 'mood': mood, 'source': 'ai'}

