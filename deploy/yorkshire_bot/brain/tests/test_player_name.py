"""The game can pass the player's chosen name on /api/talk. The brain stores it
as an auditable fact and renders it into the prompt, so villagers stop inventing
names for the visitor (live test 2026-06-10: Glinda called the player "Henry").
"""

from brain import ollama_client, memory


def test_talk_accepts_player_name_and_persists_fact(client, monkeypatch):
    seen = {}

    def fake_chat(msgs, **k):
        seen["system"] = msgs[0]["content"]
        return ("Nice to meet you.", {})

    monkeypatch.setattr(ollama_client, "chat", fake_chat)
    r = client.post("/api/talk", json={
        "character_id": "c1", "message": "Hello!", "player_name": "Arthur"})
    assert r.status_code == 200
    assert memory.load("c1")["facts"]["player_name"] == "Arthur"
    assert "Arthur" in seen["system"]


def test_talk_without_player_name_still_works(client, monkeypatch):
    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Now then.", {}))
    r = client.post("/api/talk", json={"character_id": "c1", "message": "Hello"})
    assert r.status_code == 200
    assert r.json()["reply"] == "Now then."


def test_reply_is_register_filtered(client, monkeypatch):
    monkeypatch.setattr(
        ollama_client, "chat",
        lambda msgs, **k: ("*laughs* Tha's reight!!! T'whole village agrees.", {}))
    r = client.post("/api/talk", json={"character_id": "c1", "message": "hi"})
    assert r.json()["reply"] == "You're right! The whole village agrees."


def test_persona_includes_voice_exemplars(client, monkeypatch):
    """Few-shot beats 'don't' rules on a 3B: the prompt must carry example
    exchanges in the target register."""
    seen = {}

    def fake_chat(msgs, **k):
        seen["system"] = msgs[0]["content"]
        return ("Aye.", {})

    monkeypatch.setattr(ollama_client, "chat", fake_chat)
    client.post("/api/talk", json={"character_id": "c1", "message": "hi"})
    assert "Examples of your voice" in seen["system"]
