from brain import reputation


def test_insult_lowers_reputation():
    state = reputation.new_state()
    reputation.apply_event(state, {"type": "insult", "target_id": "c1"})

    assert state["villagers"]["c1"] == -4


def test_compliment_raises_reputation():
    state = reputation.new_state()
    reputation.apply_event(state, {"type": "compliment", "target_id": "c1"})

    assert state["villagers"]["c1"] == 2


def test_promise_is_remembered_without_big_reputation_change():
    state = reputation.new_state()
    reputation.apply_event(state, {"type": "promise", "target_id": "c1"})

    assert state["villagers"]["c1"] == 1


def test_reputation_context_is_specific_to_villager():
    state = reputation.new_state()
    reputation.apply_event(state, {"type": "insult", "target_id": "c1"})

    assert "wary" in reputation.context_block(state, "c1")
    assert reputation.context_block(state, "c2") == ""


def test_apply_and_save_persists_reputation(tmp_path, monkeypatch):
    from brain import config

    monkeypatch.setattr(config, "MEMORY_DIR", str(tmp_path))
    reputation.apply_and_save({"type": "insult", "target_id": "c1"})

    loaded = reputation.load()
    assert loaded["villagers"]["c1"] == -4
