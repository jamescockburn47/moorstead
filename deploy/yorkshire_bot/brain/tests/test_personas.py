import json
from brain import personas

GRANNY = {
    "id": "c1", "name": "Granny Glinda",
    "prompt": "Granny Glinda is a grumpy 99-year-old who loves knitting.",
    "traits": {"verbosity": 4},
}

GRANNY_FULL = {
    "id": "c1", "name": "Granny Glinda",
    "prompt": "Granny Glinda has lived on the green for a century.",
    "backstory": "Born in this village, buried a husband and most of her friends.",
    "relationships": "Grandmother to Farmer James; wary of the newcomer at first.",
    "speech_style": "Spare and old-fashioned, dry as a bone, never broad.",
    "cares_about": "Her knitting and what's stirring on the green.",
    "open_threads": "Might ask where your people are from.",
    "traits": {"verbosity": 4},
}


def test_get_character_by_id(tmp_path):
    p = tmp_path / "characters.json"
    p.write_text(json.dumps([GRANNY]), encoding="utf-8")
    c = personas.get_character("c1", path=str(p))
    assert c["name"] == "Granny Glinda"
    assert personas.get_character("nope", path=str(p)) is None


def test_persona_block_includes_prompt_and_light_lilt():
    block = personas.build_persona_block(GRANNY)
    assert "Granny Glinda is a grumpy" in block
    # A light, natural lilt — NOT the old forced "broad dialect" + cliche list.
    assert "North Yorkshire lilt" in block
    assert "broad Yorkshire dialect" not in block
    assert "by 'eck" not in block
    assert "ONE short sentence" in block  # verbosity 4 -> terse


def test_persona_block_includes_world_and_behaviour():
    block = personas.build_persona_block(GRANNY)
    assert "Moorstead" in block          # shared grounding
    assert "ask them a real question" in block  # conversational behaviour


def test_persona_block_renders_backstory_and_relationships():
    block = personas.build_persona_block(GRANNY_FULL)
    assert "buried a husband" in block        # backstory surfaced
    assert "Grandmother to Farmer James" in block  # relationships surfaced
    assert "where your people are from" in block   # open threads surfaced
    # An explicit speech_style overrides the default lilt line.
    assert "dry as a bone" in block


def test_num_predict_scales_with_verbosity():
    assert personas.num_predict_for(4) < personas.num_predict_for(50)
    assert personas.num_predict_for(100) == 256
