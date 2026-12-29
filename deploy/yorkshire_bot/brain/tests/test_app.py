from brain import ollama_client, memory


def test_talk_returns_reply_and_persists_memory(client, monkeypatch):
    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Ey up, lad.", {}))
    r = client.post("/api/talk", json={"character_id": "c1", "message": "Hello"})
    assert r.status_code == 200
    assert r.json()["reply"] == "Ey up, lad."
    mem = memory.load("c1")
    assert mem["recent"][-1]["content"] == "Ey up, lad."
    assert mem["recent"][-2]["content"] == "Hello"


def test_talk_unknown_character_404(client):
    r = client.post("/api/talk", json={"character_id": "ghost", "message": "hi"})
    assert r.status_code == 404


def test_talk_returns_and_grows_trust(client, monkeypatch):
    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Aye.", {}))
    r1 = client.post("/api/talk", json={"character_id": "c1", "message": "hello"})
    assert r1.json()["trust"] == 1
    assert r1.json()["tier"] == "Stranger"
    r2 = client.post("/api/talk", json={"character_id": "c1", "message": "again"})
    assert r2.json()["trust"] == 2


def test_characters_returns_roster(client):
    r = client.get("/api/characters")
    assert r.status_code == 200
    roster = r.json()["characters"]
    assert {"id": "c1", "name": "Granny Glinda"} in roster


def test_standing_aggregates_trust(client, monkeypatch):
    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Aye.", {}))
    for _ in range(3):
        client.post("/api/talk", json={"character_id": "c1", "message": "hi"})
    r = client.get("/api/standing")
    assert r.status_code == 200
    body = r.json()
    assert body["total_trust"] >= 3
    assert any(v["id"] == "c1" for v in body["villagers"])


def test_standing_response_contract(client, monkeypatch):
    """Lock the /api/standing shape the game depends on: the meter reads
    standing/next_threshold/progress; the per-villager support beat and
    relationship rows read each villager's name/trust/tier. A brain refactor
    that drops any of these would silently degrade the game, so assert them."""
    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Aye.", {}))
    for _ in range(3):
        client.post("/api/talk", json={"character_id": "c1", "message": "hi"})
    body = client.get("/api/standing").json()
    assert isinstance(body["total_trust"], int)
    assert isinstance(body["standing"], str)
    assert isinstance(body["progress"], (int, float))
    assert "next_threshold" in body  # int, or None at the top tier
    glinda = next(v for v in body["villagers"] if v["id"] == "c1")
    assert glinda["name"] == "Granny Glinda"   # the support toast names the villager
    assert glinda["trust"] == 3
    assert glinda["tier"] == "Acquaintance"    # trust 3 == Acquaintance threshold


def test_talk_records_gossip(client, monkeypatch):
    from brain import gossip
    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Aye.", {}))
    client.post("/api/talk", json={"character_id": "c1", "message": "ey up granny"})
    # Another villager would overhear what was said to c1.
    heard = gossip.overheard("someone_else")
    assert any("ey up granny" in line for line in heard)


def test_talk_captures_name_into_memory(client, monkeypatch):
    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Aye.", {}))
    client.post("/api/talk", json={"character_id": "c1", "message": "My name's James"})
    assert memory.load("c1")["facts"]["player_name"] == "James"


def test_talk_reasserts_on_ooc(client, monkeypatch):
    calls = {"n": 0}

    def fake_chat(msgs, **k):
        calls["n"] += 1
        return ("I am an AI language model.", {}) if calls["n"] == 1 else ("Nowt to say on that, lad.", {})

    monkeypatch.setattr(ollama_client, "chat", fake_chat)
    r = client.post("/api/talk", json={"character_id": "c1", "message": "are you an AI?"})
    assert calls["n"] == 2
    assert "Nowt to say" in r.json()["reply"]
