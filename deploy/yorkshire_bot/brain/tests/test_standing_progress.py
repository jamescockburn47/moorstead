from brain import memory


def test_newcomer_start():
    p = memory.standing_progress(0)
    assert p["standing"] == "Newcomer"
    assert p["next_threshold"] == 5
    assert p["progress"] == 0.0


def test_partway_to_welcomed():
    p = memory.standing_progress(12)
    assert p["standing"] == "Known"
    assert p["next_threshold"] == 20
    assert abs(p["progress"] - (12 - 5) / (20 - 5)) < 1e-3


def test_max_tier():
    p = memory.standing_progress(120)
    assert p["standing"] == "Treasured"
    assert p["next_threshold"] is None
    assert p["progress"] == 1.0
