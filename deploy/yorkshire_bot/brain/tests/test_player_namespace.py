"""Per-player memory namespacing (additive, legacy-default).

Game v2 sends a player_id with every call; v1 sends none. Contract:
- player_id=None is byte-identical legacy behaviour (MEMORY_DIR/<char>.json);
  a pre-existing legacy file must be picked up unchanged.
- player_id="p1" routes to MEMORY_DIR/players/p1/<char>.json, isolating trust,
  turns, facts and village standing per player.
- Player ids are sanitised (lowercased, [a-z0-9_-] only); traversal attempts
  are rejected — ValueError at the memory API, 400 at the HTTP edge.
"""

import json
import os

import pytest

from brain import config, memory, ollama_client


# ── unit: path resolution + isolation ────────────────────────────────────────

def test_players_isolate_trust_and_turns(tmp_path, monkeypatch):
    monkeypatch.setattr(memory.config, "MEMORY_DIR", str(tmp_path))
    m1 = memory.new_memory()
    memory.append_turn(m1, "user", "ey up from p1")
    memory.bump_trust(m1, amount=7)
    memory.save("c1", m1, player_id="p1")

    m2 = memory.new_memory()
    memory.append_turn(m2, "user", "how do from p2")
    memory.save("c1", m2, player_id="p2")

    r1 = memory.load("c1", player_id="p1")
    r2 = memory.load("c1", player_id="p2")
    assert r1["trust"] == 7
    assert r2["trust"] == 0
    assert r1["recent"][0]["content"] == "ey up from p1"
    assert r2["recent"][0]["content"] == "how do from p2"


def test_no_player_id_uses_exact_legacy_path(tmp_path, monkeypatch):
    """v1 callers must hit MEMORY_DIR/<char_id>.json — prove an existing legacy
    file is read as-is and written back to the same place."""
    monkeypatch.setattr(memory.config, "MEMORY_DIR", str(tmp_path))
    legacy = tmp_path / "c1.json"
    legacy.write_text(json.dumps({
        "recent": [], "summary": "", "facts": {"player_name": "James"}, "trust": 42,
    }), encoding="utf-8")

    mem = memory.load("c1")
    assert mem["trust"] == 42                       # legacy file picked up
    assert mem["facts"]["player_name"] == "James"   # contents unchanged

    memory.bump_trust(mem)
    memory.save("c1", mem)
    on_disk = json.loads(legacy.read_text(encoding="utf-8"))
    assert on_disk["trust"] == 43                   # same file written back
    assert not (tmp_path / "players").exists()      # no namespaced dirs created


def test_player_id_is_sanitised_to_lowercase(tmp_path, monkeypatch):
    monkeypatch.setattr(memory.config, "MEMORY_DIR", str(tmp_path))
    memory.save("c1", memory.new_memory(), player_id="Player-One")
    assert (tmp_path / "players" / "player-one" / "c1.json").exists()
    # Same id in any case resolves to the same store.
    mem = memory.load("c1", player_id="PLAYER-ONE")
    assert mem["trust"] == 0 and mem["recent"] == []


@pytest.mark.parametrize("bad", ["../evil", "..", "a/b", "a\\b", "p.1", "", "   ", "p p"])
def test_traversal_and_junk_player_ids_rejected(tmp_path, monkeypatch, bad):
    monkeypatch.setattr(memory.config, "MEMORY_DIR", str(tmp_path))
    with pytest.raises(ValueError):
        memory.load("c1", player_id=bad)
    with pytest.raises(ValueError):
        memory.save("c1", memory.new_memory(), player_id=bad)


# ── integration: endpoints route memory per player ───────────────────────────

def test_talk_with_player_id_routes_to_player_path(client, monkeypatch):
    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Aye.", {}))
    r = client.post("/api/talk",
                    json={"character_id": "c1", "message": "hello", "player_id": "p1"})
    assert r.status_code == 200
    assert os.path.exists(os.path.join(config.MEMORY_DIR, "players", "p1", "c1.json"))
    assert not os.path.exists(os.path.join(config.MEMORY_DIR, "c1.json"))  # legacy untouched
    assert memory.load("c1", player_id="p1")["trust"] == 1
    assert memory.load("c1")["trust"] == 0


def test_talk_without_player_id_stays_legacy(client, monkeypatch):
    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Aye.", {}))
    r = client.post("/api/talk", json={"character_id": "c1", "message": "hello"})
    assert r.status_code == 200
    assert os.path.exists(os.path.join(config.MEMORY_DIR, "c1.json"))
    assert not os.path.exists(os.path.join(config.MEMORY_DIR, "players"))


def test_talk_stream_with_player_id_routes_memory(client, monkeypatch):
    def fake_stream(msgs, **k):
        yield "Now then."

    monkeypatch.setattr(ollama_client, "chat_stream", fake_stream)
    r = client.post("/api/talk/stream",
                    json={"character_id": "c1", "message": "hello", "player_id": "p7"})
    assert r.status_code == 200
    mem = memory.load("c1", player_id="p7")
    assert mem["recent"][-1]["content"] == "Now then."
    assert memory.load("c1")["trust"] == 0


def test_gift_with_player_id_bumps_only_that_player(client):
    r = client.post("/api/gift", json={"character_id": "c1", "player_id": "p1"})
    assert r.status_code == 200
    assert r.json()["trust"] == 3
    assert memory.load("c1", player_id="p1")["trust"] == 3
    assert memory.load("c1", player_id="p2")["trust"] == 0
    assert memory.load("c1")["trust"] == 0


def test_standing_is_computed_per_player(client):
    """Two players' village standings diverge: p1 banks 10 trust (Known),
    p2 banks 3 (Newcomer), and the legacy (no-id) view stays at 0."""
    for _ in range(2):
        client.post("/api/gift",
                    json={"character_id": "c1", "amount": 5, "player_id": "p1"})
    client.post("/api/gift", json={"character_id": "c1", "player_id": "p2"})

    s1 = client.get("/api/standing", params={"player_id": "p1"}).json()
    s2 = client.get("/api/standing", params={"player_id": "p2"}).json()
    assert s1["total_trust"] == 10
    assert s2["total_trust"] == 3
    assert s1["standing"] != s2["standing"]

    legacy = client.get("/api/standing").json()
    assert legacy["total_trust"] == 0


def test_endpoints_reject_bad_player_id_with_400(client):
    r = client.post("/api/gift", json={"character_id": "c1", "player_id": "../evil"})
    assert r.status_code == 400
    r = client.post("/api/talk",
                    json={"character_id": "c1", "message": "hi", "player_id": "../evil"})
    assert r.status_code == 400
    r = client.get("/api/standing", params={"player_id": "../evil"})
    assert r.status_code == 400
