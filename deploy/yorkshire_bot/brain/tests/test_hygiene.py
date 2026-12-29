"""Memory hygiene: NPC memory only ever holds REAL things.

- Trade/gift facts validate the item against brain/items.json (the client's
  exported vocabulary — the exact normalised names main.js sends to
  npc.trade()/npc.gift()); junk names are silently dropped, never an error.
- Trade facts carry a unix-seconds ts; NEW gift facts are {item, ts} dicts
  while old plain-string gifts still parse everywhere they are read.
- Player names captured from chat must look like names (sane_player_name).
- Reputation is namespaced per player (players/<pid>/_reputation.json),
  legacy single file when player_id is None.
- The rolling-summary prompt tells the model GAME FACTS beat its memories.
"""

from brain import memory


def test_trade_fact_validates_item_and_stamps_ts():
    m = memory.new_memory()
    memory.record_trade_fact(m, "swaledale wool", 3, "sell")   # real item
    memory.record_trade_fact(m, "xx_junk_zz", 1, "sell")       # junk — rejected
    trades = m["facts"]["trades"]
    assert any(t.get("item") == "swaledale wool" for t in trades)
    assert not any(t.get("item") == "xx_junk_zz" for t in trades)
    assert all(isinstance(t.get("ts"), int) for t in trades)


def test_trade_fact_accumulate_keeps_ts_fresh():
    m = memory.new_memory()
    memory.record_trade_fact(m, "coal", 1, "sell")
    memory.record_trade_fact(m, "coal", 4, "sell")
    trades = m["facts"]["trades"]
    assert len(trades) == 1 and trades[0]["qty"] == 5 and "ts" in trades[0]


def test_gift_fact_validates_and_stamps():
    m = memory.new_memory()
    memory.record_gift_fact(m, "heather")
    memory.record_gift_fact(m, "totally made up thing")
    gifts = m["facts"]["gifts_received"]
    assert any((g.get("item") if isinstance(g, dict) else g) == "heather" for g in gifts)
    assert not any("made up" in str(g) for g in gifts)
    # new-shape gifts carry a timestamp
    assert all(isinstance(g, dict) and isinstance(g.get("ts"), int) for g in gifts)


def test_context_block_reads_both_gift_shapes():
    # Old saves hold plain strings; new records are {item, ts}. Both must render.
    m = memory.new_memory()
    m["facts"]["gifts_received"] = ["posy", {"item": "heather", "ts": 1234567890}]
    block = memory.context_block(m)
    assert "posy" in block and "heather" in block


def test_gift_dedupe_spans_both_shapes():
    m = memory.new_memory()
    m["facts"]["gifts_received"] = ["heather"]          # legacy entry
    memory.record_gift_fact(m, "heather")               # re-gifted, new shape
    gifts = m["facts"]["gifts_received"]
    assert len(gifts) == 1 and gifts[0]["item"] == "heather"


def test_sane_player_name():
    assert memory.sane_player_name("Bess") == "Bess"
    assert memory.sane_player_name("Mary Jane") == "Mary Jane"
    assert memory.sane_player_name("  Bess  ") == "Bess"        # trimmed
    assert memory.sane_player_name("Supercalifragilisticexpialidocious" * 3) is None
    assert memory.sane_player_name("x") is None
    assert memory.sane_player_name("DROP TABLE;--") is None
    assert memory.sane_player_name("") is None
    assert memory.sane_player_name(None) is None


def test_insane_chat_name_not_captured():
    m = memory.new_memory()
    memory.maybe_capture_facts(m, "call me " + "A" + "a" * 40)  # 41 chars — not a name
    assert "player_name" not in m["facts"]
    memory.maybe_capture_facts(m, "My name's Bess, by the way")
    assert m["facts"]["player_name"] == "Bess"


def test_reputation_is_per_player(tmp_path, monkeypatch):
    from brain import config, reputation
    monkeypatch.setattr(config, "MEMORY_DIR", str(tmp_path))
    # two players act on the same character; scores must not bleed
    reputation.apply_and_save({"type": "insult", "target_id": "amos"}, player_id="p1")
    reputation.apply_and_save({"type": "compliment", "target_id": "amos"}, player_id="p2")
    assert reputation.score("amos", player_id="p1") < 0
    assert reputation.score("amos", player_id="p2") > 0
    assert reputation.score("amos") == 0                # legacy store untouched
    # and the legacy (no-player) path still works as before
    reputation.apply_and_save({"type": "insult", "target_id": "amos"})
    assert reputation.score("amos") < 0
    assert reputation.score("amos", player_id="p2") > 0  # unaffected


def test_summary_prompt_defers_to_game_facts(monkeypatch):
    from brain import app as app_module

    captured = {}

    def fake_chat(messages, **kwargs):
        captured["sys"] = messages[0]["content"]
        return "A short memory.", {}

    monkeypatch.setattr(app_module.ollama_client, "chat", fake_chat)
    m = memory.new_memory()
    memory.append_turn(m, "user", "ey up")
    app_module._update_memory_summary(m, {"name": "Glinda"})
    assert "GAME FACTS" in captured["sys"]
