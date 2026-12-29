from brain import events


def test_extracts_promise_event_from_player_message():
    found = events.extract_player_events("c1", "Granny Glinda", "I promise I will mend the bridge tomorrow")

    assert found == [{
        "type": "promise",
        "source_id": "player",
        "target_id": "c1",
        "target_name": "Granny Glinda",
        "summary": "Player promised Granny Glinda: I promise I will mend the bridge tomorrow",
        "salience": 0.8,
        "valence": 1,
        "known_by": ["c1"],
    }]


def test_extracts_insult_event_from_player_message():
    found = events.extract_player_events("c1", "Granny Glinda", "Your knitting is rubbish and ugly")

    assert found[0]["type"] == "insult"
    assert found[0]["valence"] == -1
    assert "rubbish" in found[0]["summary"]


def test_rejects_unknown_event_types():
    assert events.validate_event({"type": "invent_dragon"}) is None


def test_context_block_mentions_known_structured_events(tmp_path, monkeypatch):
    from brain import config

    monkeypatch.setattr(config, "MEMORY_DIR", str(tmp_path))
    events.record_event({
        "type": "promise",
        "source_id": "player",
        "target_id": "c1",
        "target_name": "Granny Glinda",
        "summary": "Player promised Granny Glinda: I promise I will mend the bridge tomorrow",
        "salience": 0.8,
        "valence": 1,
    })

    block = events.context_block("c1")

    assert "Known recent events:" in block
    assert "mend the bridge" in block


def test_gossip_propagation_marks_event_as_overheard(tmp_path, monkeypatch):
    from brain import config

    monkeypatch.setattr(config, "MEMORY_DIR", str(tmp_path))
    events.record_event({
        "type": "insult",
        "source_id": "player",
        "target_id": "c1",
        "target_name": "Granny Glinda",
        "summary": "Player insulted Granny Glinda: Your knitting is rubbish",
        "salience": 0.9,
        "valence": -1,
    })

    events.propagate(["c1", "c2"])

    block = events.context_block("c2")
    assert "overheard" in block
    assert "knitting is rubbish" in block


def test_talk_returns_structured_events_and_persists_context(client, monkeypatch):
    from brain import ollama_client, events

    monkeypatch.setattr(ollama_client, "chat", lambda msgs, **k: ("Aye, I'll hold thee to it.", {}))

    r = client.post("/api/talk", json={
        "character_id": "c1",
        "message": "I promise I will bring your wool back",
    })

    assert r.status_code == 200
    body = r.json()
    assert body["events"][0]["type"] == "promise"
    assert "wool" in events.context_block("c1")
