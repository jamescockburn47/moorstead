from brain import hardening


def test_detects_ai_leak():
    assert hardening.is_ooc("I'm a large language model trained on data.")
    assert hardening.is_ooc("As an AI, I cannot do that.")


def test_in_character_is_not_flagged():
    assert not hardening.is_ooc("Ey up, lad. Not my concern, by 'eck.")
    assert not hardening.is_ooc("Can't be bothered wi' all that!")


def test_system_prompt_contains_guard_and_persona():
    sp = hardening.build_system_prompt("PERSONA-BLOCK", "MEMORY-BLOCK")
    assert "PERSONA-BLOCK" in sp
    assert "MEMORY-BLOCK" in sp
    assert "not an ai" in sp.lower()


def test_reassert_message_names_character():
    m = hardening.reassert_message("Granny Glinda")
    assert m["role"] == "system"
    assert "Granny Glinda" in m["content"]
