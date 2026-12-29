from brain import memory


# ── unit: gift_trust helper ──────────────────────────────────────────────────

def test_gift_trust_raises_by_three():
    mem = memory.new_memory()
    memory.gift_trust(mem)
    assert mem["trust"] == 3


def test_gift_trust_respects_cap():
    mem = memory.new_memory()
    mem["trust"] = 98
    memory.gift_trust(mem)
    assert mem["trust"] == 99  # cap, not 101


def test_gift_trust_more_than_bump():
    """A gift (+3) should always beat a single chat bump (+1)."""
    gifted = memory.new_memory()
    chatted = memory.new_memory()
    memory.gift_trust(gifted)
    memory.bump_trust(chatted)
    assert gifted["trust"] > chatted["trust"]


# ── integration: /api/gift endpoint ─────────────────────────────────────────

def test_gift_endpoint_200_and_raises_trust(client):
    r = client.post("/api/gift", json={"character_id": "c1"})
    assert r.status_code == 200
    body = r.json()
    assert body["trust"] == 3
    assert "tier" in body
    assert body["character"] == "Granny Glinda"


def test_gift_higher_trust_than_single_talk(client, monkeypatch):
    from brain import ollama_client
    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Aye.", {}))
    # One talk → trust 1; one gift → trust 3.
    client.post("/api/talk", json={"character_id": "c1", "message": "hello"})
    trust_after_talk = memory.load("c1")["trust"]

    # Reset and gift.
    mem = memory.new_memory()
    memory.save("c1", mem)
    client.post("/api/gift", json={"character_id": "c1"})
    trust_after_gift = memory.load("c1")["trust"]

    assert trust_after_gift > trust_after_talk


def test_gift_unknown_character_404(client):
    r = client.post("/api/gift", json={"character_id": "ghost"})
    assert r.status_code == 404


def test_gift_persists_to_memory(client):
    client.post("/api/gift", json={"character_id": "c1"})
    mem = memory.load("c1")
    assert mem["trust"] == 3


def test_gift_cumulative(client):
    client.post("/api/gift", json={"character_id": "c1"})
    client.post("/api/gift", json={"character_id": "c1"})
    mem = memory.load("c1")
    assert mem["trust"] == 6
