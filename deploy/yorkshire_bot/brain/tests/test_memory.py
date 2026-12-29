from brain import memory


def test_new_memory_has_defaults():
    mem = memory.new_memory()
    assert mem["recent"] == []
    assert mem["facts"] == {}
    assert mem["trust"] == 0


def test_append_turn_caps_recent():
    mem = memory.new_memory()
    for i in range(20):
        memory.append_turn(mem, "user", f"msg {i}")
    assert len(mem["recent"]) == memory.MAX_RECENT
    assert mem["recent"][-1]["content"] == "msg 19"


def test_capture_player_name():
    mem = memory.new_memory()
    memory.maybe_capture_facts(mem, "My name's James, by the way")
    assert mem["facts"]["player_name"] == "James"


def test_context_block_mentions_known_name():
    mem = memory.new_memory()
    mem["facts"]["player_name"] = "James"
    assert "James" in memory.context_block(mem)


def test_context_block_surfaces_remembered_summary():
    mem = memory.new_memory()
    mem["summary"] = "The visitor moved from Leeds and is doing up the old cottage."
    block = memory.context_block(mem)
    assert "remember about this visitor" in block.lower()
    assert "Leeds" in block


def test_trust_tiers():
    assert memory.trust_tier(0) == "Stranger"
    assert memory.trust_tier(3) == "Acquaintance"
    assert memory.trust_tier(8) == "Friendly"
    assert memory.trust_tier(15) == "Friend"
    assert memory.trust_tier(25) == "Close friend"


def test_bump_trust_caps():
    mem = memory.new_memory()
    for _ in range(5):
        memory.bump_trust(mem)
    assert mem["trust"] == 5
    memory.bump_trust(mem, amount=200)
    assert mem["trust"] == 99


def test_context_block_includes_relationship_at_high_trust():
    mem = memory.new_memory()
    mem["trust"] = 20
    block = memory.context_block(mem)
    assert "friend" in block.lower()


def test_context_block_no_relationship_for_stranger():
    mem = memory.new_memory()
    assert memory.relationship_hint(mem["trust"]) == ""


def test_village_standing_tiers():
    assert memory.village_standing(0) == "Newcomer"
    assert memory.village_standing(5) == "Known"
    assert memory.village_standing(20) == "Welcomed"
    assert memory.village_standing(50) == "Respected"
    assert memory.village_standing(100) == "Treasured"


def test_save_and_load_roundtrip(tmp_path, monkeypatch):
    monkeypatch.setattr(memory.config, "MEMORY_DIR", str(tmp_path))
    mem = memory.new_memory()
    memory.append_turn(mem, "user", "ey up")
    memory.save("c1", mem)
    reloaded = memory.load("c1")
    assert reloaded["recent"][0]["content"] == "ey up"
