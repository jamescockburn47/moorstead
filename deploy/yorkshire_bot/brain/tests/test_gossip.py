import pytest

from brain import gossip, config, hardening


@pytest.fixture(autouse=True)
def _isolate(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MEMORY_DIR", str(tmp_path / "mem"))


def test_overheard_excludes_self_and_orders():
    gossip.record("A", "Granny", "James", "hello granny")
    gossip.record("B", "Harry", "James", "you smell of sheep")
    lines = gossip.overheard("B")  # Harry shouldn't overhear what was said to Harry
    assert any("Granny" in l and "hello granny" in l for l in lines)
    assert all("Harry" not in l for l in lines)


def test_gossip_block_empty_when_nothing():
    assert gossip.gossip_block("X") == ""


def test_gossip_block_renders_lines():
    gossip.record("A", "Granny", "James", "lovely day for it")
    block = gossip.gossip_block("B")
    assert "Village talk" in block
    assert "Granny" in block and "lovely day for it" in block


def test_record_ignores_empty_message():
    gossip.record("A", "Granny", "James", "   ")
    assert gossip.overheard("Z") == []


def test_overheard_limit():
    for i in range(6):
        gossip.record("A%d" % i, "N%d" % i, "James", "msg %d" % i)
    assert len(gossip.overheard("other", limit=3)) == 3


def test_build_system_prompt_includes_gossip():
    out = hardening.build_system_prompt("PERSONA", "MEM", "GOSSIP BLOCK")
    assert "PERSONA" in out and "GOSSIP BLOCK" in out


def test_build_system_prompt_without_gossip_is_unchanged():
    out = hardening.build_system_prompt("PERSONA", "MEM")
    assert "PERSONA" in out and "MEM" in out
