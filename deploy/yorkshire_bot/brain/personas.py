import json
from . import config

# Shared, grounded world facts every villager knows — so they speak from one
# consistent place rather than generic fantasy.
WORLD_TAIL = (
    " The Moors Railway runs steam trains between Pickering, Levisham, Moorstead, "
    "Goathland, Grosmont and Whitby — a good ten minutes end to end, fares paid in "
    "coal. The person you are talking to is a visitor walking the moors; you are "
    "still getting to know them."
)

WORLD_BLOCKS = {
    "Moorstead": (
        "Where you are: Moorstead, a small village high on the North York Moors — "
        "honey-coloured stone cottages with red pantile roofs round a hummocky green, "
        "a beck crossed by little footbridges, sheep on the lanes and heather moor all "
        "around. The other villagers here are your own family."
    ),
    "Goathland": (
        "Where you are: Goathland, a moor-top village strung along a long "
        "sheep-cropped green, with its own station on the railway. Heather tops all round."
    ),
    "Rosedale Abbey": (
        "Where you are: Rosedale Abbey, a dale-bottom village among walled pastures, "
        "below the old ironstone workings and kilns on the moor edges."
    ),
    "Staithes": (
        "Where you are: Staithes, a huddle of fishing cottages on the cliff tops "
        "above the North Sea — cobles drawn up, nets drying, gulls arguing."
    ),
    "Pickering": (
        "Where you are: Pickering, the market town at the southern foot of the moors — "
        "market square, shops and the minster — where the railway sets off north."
    ),
    "Grosmont": (
        "Where you are: Grosmont, the little railway hamlet in the Esk valley — "
        "engine sheds, coal smoke and the clank of the yard."
    ),
    "Whitby": (
        "Where you are: Whitby, the harbour town below the abbey cliffs at the sea end "
        "of the line — quay, fishing boats, jet workshops, salt and frying in the air."
    ),
}


def world_block(character=None):
    v = (character or {}).get("village", "Moorstead")
    return WORLD_BLOCKS.get(v, WORLD_BLOCKS["Moorstead"]) + WORLD_TAIL


WORLD_BLOCK = world_block()  # legacy alias (tests, art pipeline)

# Default speech guidance when a character has no explicit speech_style. Broad,
# warm Yorkshire, calibrated by character, not laid on thick. (Re-broadened
# 2026-06-18: the prior "light lilt only" rule was written for a weak 3B model
# and watered the voice down on the capable 26B brain.)
DEFAULT_SPEECH = (
    "Speak in authentic, warm North York Moors Yorkshire, broad but natural and "
    "never laid on thick. Use real dialect (aye, nowt, owt, tha, thi, sithee, "
    "reckon, grand, now then, love, owd) where it falls right, not in every line."
)

# Dialect calibration. The capable brain can do broad-but-tasteful Yorkshire, so
# allow it; the old hard ban was for a weak 3B that went phonetic-cheesy.
STYLE_RULES = (
    "Dialect (important): speak broad, natural Yorkshire pitched to who you are: "
    "broader for old country folk, lighter for children and incomers. Use 'tha', "
    "'thi', 'thee', the dropped 't'' ('on t' moor', 'wi' thee', 'afore'), and "
    "ordinary dialect words (nowt, owt, aye, sithee, reckon, grand, owd, summat, "
    "mardy) where they sound right. Keep it genuine and readable, never pantomime "
    "nor phonetic overkill; a real moors person, not a postcard."
)

# How to actually hold a conversation: be specific, curious and persistent.
BEHAVIOUR_BLOCK = (
    "Be real and specific: talk about your own life, your family and the village, "
    "not empty pleasantries or vague flattery. Take a genuine interest in the "
    "visitor — every so often ask them a real question, and remember and follow "
    "up on what they have told you before. Don't monologue or repeat yourself, "
    "and never narrate your actions in asterisks. If you do not know the "
    "visitor's name, never invent one — just ask them for it."
)

# Few-shot register anchor: a small model imitates examples far better than it
# obeys "don't" rules. Generic exchanges (no names, no invented facts), plain
# English with the allowed light lilt only.
VOICE_EXEMPLARS = (
    "Examples of your voice (match this register, broad but natural):\n"
    "Visitor: Morning. Cold one, isn't it?\n"
    "You: Aye, bitter. I had t' stove lit afore six. Come in a minute if tha's "
    "passing.\n"
    "Visitor: What's worth seeing round here?\n"
    "You: T' standing stones up on t' moor, on a clear day. An' t' green gets "
    "lively about midday. Tek decent boots, mind."
)


def load_characters(path=None):
    with open(path or config.CHARACTERS_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def get_character(character_id, path=None):
    for c in load_characters(path):
        if c.get("id") == character_id:
            return c
    return None


def list_characters(path=None):
    """Lightweight roster (id + name) for the game to populate villagers."""
    return [
        {"id": c["id"], "name": c.get("name", ""), "village": c.get("village", "Moorstead")}
        for c in load_characters(path)
        if c.get("id")
    ]


def num_predict_for(verbosity):
    # Floors raised so a short, curious reply (often a sentence plus a follow-up
    # question) finishes cleanly instead of being clipped mid-word.
    if verbosity <= 20:
        return 72
    if verbosity <= 35:
        return 110
    if verbosity <= 50:
        return 150
    if verbosity <= 75:
        return 210
    return 256



VIKING_WORLD_BLOCK = (
    "Where you live: the North York Moors around 900 AD, in the Norse Danelaw "
    "under the Kingdom of Jorvik. Timber longhouses and thatched mead halls stand "
    "in the wooded dales; dragon-prowed longships sail the North Sea off Hvitrbyr "
    "(Whitby) and Stod (Staithes); smiths smelt bog-iron in clay bloomeries in "
    "Hrossadalr; carved runestones mark the high heather ridges. Silver is weighed "
    "in ore as hacksilver. There are NO trains, NO railways, NO modern towns, and "
    "nothing after 900 AD."
)

VIKING_STYLE_RULES = (
    "Voice & Register (CRITICAL): Speak in spare, direct, earthy Early Medieval "
    "Saga-English (like the Icelandic sagas or Anglo-Norse Northumbria in 900 AD). "
    "NEVER use modern or Victorian Yorkshire dialect words — strictly FORBID: "
    "'tha', 'thi', 'thee', 'thissen', 't\'', 'nowt', 'owt', 'summat', 'sithee', "
    "'reckon', 'mardy', 'by \'eck', 'love', 'lad', 'lass', or dropped-h slang. "
    "Use clean, plain, weathered English with occasional Norse words (Skal, Jarl, "
    "ore, longship, mead, hearth, Thing-moot, runes, Jorvik) where natural. "
    "NEVER narrate actions in asterisks. NEVER invent a different name for yourself."
)

VIKING_VOICE_EXEMPLARS = (
    "Examples of your 900 AD Danelaw voice (match this clean, saga-like register — NO Yorkshire slang):\n"
    "Visitor: Hail! Cold morning, isn't it?\n"
    "You: A sharp wind off the North Sea indeed. Come by the hearth fire if the frost bites your hands.\n"
    "Visitor: Who are you and what is worth seeing here?\n"
    "You: I am Astrid Halfdansdottir, weaver of Hvitrbyr. Walk east to the burned stones of Streoneshalh cliff, or watch the longships come in on the tide.\n"
    "Visitor: What do you trade with?\n"
    "You: Hacksilver weighed out in ore, or good bog-iron and wool if you have no silver."
)


def build_persona_block(character, era="1900"):
    traits = character.get("traits") or {}
    lines = [character.get("prompt", "").strip()]

    # Grounding facts from the character sheet (skipped cleanly if absent).
    for label, key in (
        ("About you:", "backstory"),
        ("Your family and the visitor:", "relationships"),
        ("On your mind lately:", "cares_about"),
        ("Things you might bring up or gently ask about:", "open_threads"),
    ):
        val = (character.get(key) or "").strip()
        if val:
            lines.append(f"{label} {val}")

    if str(era or "1900").lower() == "viking":
        cname = (character.get("name") or "a Danelaw settler").strip()
        lines += [
            f"IDENTITY LOCK: Your exact name is {cname}. Always give your name as {cname} if asked — never invent or claim any other name.",
            "",
            VIKING_WORLD_BLOCK,
            "",
            VIKING_STYLE_RULES,
            VIKING_VOICE_EXEMPLARS,
        ]
    else:
        lines += ["", world_block(character), ""]
        speech = (character.get("speech_style") or "").strip() or DEFAULT_SPEECH
        lines.append("How you talk: " + speech)
        # Babies/toddlers don't speak dialect at all — the accent ban is irrelevant
        # and could confuse the model, so only apply it to ages that actually talk.
        if float(traits.get("age", 99) or 99) >= 6:
            lines.append(STYLE_RULES)
            lines.append(VOICE_EXEMPLARS)
    lines.append(BEHAVIOUR_BLOCK)

    v = traits.get("verbosity", 50)
    if v <= 20:
        lines.append("Keep replies to ONE short sentence.")
    elif v <= 35:
        lines.append("Keep replies to 1-2 short sentences.")
    elif v <= 50:
        lines.append("Keep replies to 2-3 sentences.")
    return "\n".join(line for line in lines if line is not None)
