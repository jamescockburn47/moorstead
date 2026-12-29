"""Gift preferences: auditable per-character data drives the trust effect of a
gifted item — never model improv.

Contract:
- "gift_prefs" in characters.json maps item -> trust amount; a known item
  applies that amount (clamped 1..5, so bad data can't farm trust).
- An unknown item (or no item) falls back to the existing behaviour: the
  request's amount field clamped 1..6, default 3.
- A REAL game item (brain/items.json vocabulary) is recorded as a durable
  memory fact ({item, ts} dict, legacy strings still parse), surfaced by
  context_block so later prompts reference real gifts, not invented ones.
  A junk item name still earns its trust but is NOT recorded (memory hygiene).
- Composes with per-player namespacing (player_id).
- The real characters.json gives every villager a gift_prefs table.
"""

import json

import pytest
from fastapi.testclient import TestClient

from brain import memory, personas


def _gift_items(mem):
    """Item names of recorded gifts, whichever shape each entry is."""
    gifts = mem.get("facts", {}).get("gifts_received") or []
    return [g["item"] if isinstance(g, dict) else g for g in gifts]


@pytest.fixture
def prefs_client(tmp_path, monkeypatch):
    """Like the shared client fixture, but the character has a gift_prefs
    table — including out-of-range values to prove server-side clamping."""
    from brain import config, app as app_module
    chars = [{
        "id": "c1", "name": "Granny Glinda",
        "prompt": "Granny Glinda is a grumpy 99-year-old who loves knitting.",
        "traits": {"verbosity": 4},
        "gift_prefs": {"heather": 5, "wildflower": 4, "mud_pie": 99, "thistle": 0},
    }]
    cpath = tmp_path / "characters.json"
    cpath.write_text(json.dumps(chars), encoding="utf-8")
    monkeypatch.setattr(config, "CHARACTERS_FILE", str(cpath))
    monkeypatch.setattr(config, "MEMORY_DIR", str(tmp_path / "mem"))
    return TestClient(app_module.app)


# ── (a) preference table drives the amount ───────────────────────────────────

def test_loved_item_applies_pref_amount(prefs_client):
    r = prefs_client.post("/api/gift", json={"character_id": "c1", "item": "heather"})
    assert r.status_code == 200
    body = r.json()
    assert body["trust"] == 5
    assert body["character"] == "Granny Glinda" and "tier" in body  # shape unchanged


def test_liked_item_applies_pref_amount(prefs_client):
    r = prefs_client.post("/api/gift", json={"character_id": "c1", "item": "wildflower"})
    assert r.json()["trust"] == 4


def test_item_lookup_is_case_insensitive(prefs_client):
    r = prefs_client.post("/api/gift", json={"character_id": "c1", "item": "  Heather "})
    assert r.json()["trust"] == 5


def test_pref_beats_client_sent_amount(prefs_client):
    """The table is the auditable source of truth — a client can't override a
    known item's value with its own amount."""
    r = prefs_client.post("/api/gift",
                          json={"character_id": "c1", "item": "heather", "amount": 1})
    assert r.json()["trust"] == 5


def test_unknown_item_falls_back_to_default_three(prefs_client):
    r = prefs_client.post("/api/gift", json={"character_id": "c1", "item": "pebble"})
    assert r.json()["trust"] == 3


def test_unknown_item_keeps_legacy_amount_behaviour(prefs_client):
    # Explicit amount still applies (clamped 1..6) when the item has no pref.
    r = prefs_client.post("/api/gift",
                          json={"character_id": "c1", "item": "pebble", "amount": 50})
    assert r.json()["trust"] == 6


def test_no_item_is_byte_identical_legacy(prefs_client):
    # Presence of a gift_prefs table must not change item-less gifts.
    r = prefs_client.post("/api/gift", json={"character_id": "c1"})
    assert r.json()["trust"] == 3
    assert memory.load("c1").get("facts", {}).get("gifts_received") is None


# ── (b) pref amounts clamp to 1..5 ───────────────────────────────────────────

def test_pref_amount_clamps_high_to_five(prefs_client):
    r = prefs_client.post("/api/gift", json={"character_id": "c1", "item": "mud_pie"})
    assert r.json()["trust"] == 5


def test_pref_amount_clamps_low_to_one(prefs_client):
    r = prefs_client.post("/api/gift", json={"character_id": "c1", "item": "thistle"})
    assert r.json()["trust"] == 1


# ── (c) durable, prompt-visible fact ─────────────────────────────────────────

def test_gift_recorded_as_memory_fact(prefs_client):
    prefs_client.post("/api/gift", json={"character_id": "c1", "item": "heather"})
    mem = memory.load("c1")
    assert _gift_items(mem) == ["heather"]
    # Surfaced to the prompt so the character can genuinely reference it.
    assert "heather" in memory.context_block(mem)


def test_gift_facts_accumulate_most_recent_last_no_dupes(prefs_client):
    prefs_client.post("/api/gift", json={"character_id": "c1", "item": "heather"})
    prefs_client.post("/api/gift", json={"character_id": "c1", "item": "coal"})
    prefs_client.post("/api/gift", json={"character_id": "c1", "item": "heather"})
    assert _gift_items(memory.load("c1")) == ["coal", "heather"]


def test_junk_item_not_recorded_as_fact(prefs_client):
    # The gift still earns goodwill (trust applied above), but a name that is
    # not a real game item never enters durable memory — hygiene over recall.
    prefs_client.post("/api/gift", json={"character_id": "c1", "item": "pebble"})
    assert _gift_items(memory.load("c1")) == []


# ── (d) composes with player_id namespacing ──────────────────────────────────

def test_gift_prefs_with_player_id(prefs_client):
    r = prefs_client.post("/api/gift",
                          json={"character_id": "c1", "item": "heather", "player_id": "p1"})
    assert r.status_code == 200
    assert r.json()["trust"] == 5
    p1 = memory.load("c1", player_id="p1")
    assert p1["trust"] == 5
    assert _gift_items(p1) == ["heather"]
    assert memory.load("c1", player_id="p2")["trust"] == 0
    assert memory.load("c1")["trust"] == 0  # legacy store untouched


# ── (e) the shipped characters.json carries the data ─────────────────────────

# Merlin is the warden, not a villager — no gift table by design.
NO_PREFS_OK = {"merlin"}


def test_real_characters_all_have_gift_prefs():
    chars = personas.load_characters()  # the real characters.json
    assert len(chars) >= 6
    for c in chars:
        if c["id"] in NO_PREFS_OK:
            continue
        prefs = c.get("gift_prefs")
        assert isinstance(prefs, dict) and prefs, f"{c.get('name')} missing gift_prefs"
        for item, val in prefs.items():
            assert item == item.strip().lower(), f"{c.get('name')}: item keys are lowercase ids"
            # Negative = "dislikes it": the server clamps to 1..5 on apply, so a
            # disliked gift earns the minimum, never a loss.
            assert isinstance(val, int) and -5 <= val <= 5, f"{c.get('name')}: {item}={val!r}"


def test_gift_pref_keys_match_client_item_vocabulary():
    """Every gift_prefs key must be a name the client can actually send — the
    exact normalised display names frozen in brain/items.json. The gift path is
    an exact lookup (app.py), so an off-vocabulary key is dead data: the bonus
    silently never fires. This is the drift guard."""
    assert memory._KNOWN_ITEMS, "brain/items.json missing — vocabulary check impossible"
    for c in personas.load_characters():
        for item in (c.get("gift_prefs") or {}):
            assert item in memory._KNOWN_ITEMS, (
                f"{c.get('name')}: gift_prefs key {item!r} is not in brain/items.json — "
                "the client can never send it, so this preference never fires. "
                "Re-key it to the exact item name (see scripts/export-items.mjs "
                "in the client repo for how names are normalised).")
