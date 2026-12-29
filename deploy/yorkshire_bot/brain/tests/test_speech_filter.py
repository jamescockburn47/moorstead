"""TDD for brain/speech_filter.py — the deterministic dialogue-register backstop.

The 3B model ignores prose bans (live test 2026-06-10: "Tha'd get on wi'
everyone", "fer thee", "Deid good"), so correctness cannot depend on the prompt.
This filter guarantees: no stage directions, no exclamation pile-ups, no phonetic
broad dialect, bounded length — while leaving the allowed light lilt (aye, nowt,
love, reckon, grand) untouched.
"""

from brain.speech_filter import clean


def test_strips_stage_directions():
    assert clean("*chuckles warmly* Aye, grand.") == "Aye, grand."
    assert clean("Well now. *wipes hands on apron* What brings you?") == \
        "Well now. What brings you?"


def test_collapses_exclamation_runs():
    assert clean("Grand!!! Really!!") == "Grand! Really!"


def test_dedialects_tha_forms():
    assert clean("Tha'd get on wi' everyone.") == "You'd get on with everyone."
    assert clean("Tha's a good lad.") == "You're a good lad."
    assert clean("I reckon tha'll manage, if tha can.") == \
        "I reckon you'll manage, if you can."
    assert clean("Are yer stopping for tea?") == "Are you stopping for tea?"


def test_dedialects_t_prefix_and_small_words():
    assert clean("T'kettle's on fer thee.") == "The kettle's on for you."
    assert clean("A drop o' milk wi' it, summat warm.") == \
        "A drop of milk with it, something warm."
    assert clean("Up on t'moor by 'ere.") == "Up on the moor by here."


def test_oclock_and_dont_are_safe():
    assert clean("It's three o'clock, don't be late.") == \
        "It's three o'clock, don't be late."


def test_welcome_t_means_to():
    # "Welcome t'Hutton-le-Hole" is "welcome TO", not "welcome the" (live
    # failure 2026-06-10).
    assert clean("Welcome t'Hutton-le-Hole, lad!") == "Welcome to Hutton-le-Hole, lad!"
    assert clean("T'kettle's on.") == "The kettle's on."


def test_dropped_h_words():
    assert clean("Been a minute since we 'ad a new face in our 'ouse.") == \
        "Been a minute since we had a new face in our house."
    assert clean("We 'ave room at 'ome.") == "We have room at home."


def test_keeps_allowed_light_lilt():
    s = "Aye, nowt wrong with that, love. It's a grand day, I reckon. Now then."
    assert clean(s) == s


def test_fixes_stray_scots_and_yer():
    assert clean("Deid good, that. Mind yer step.") == \
        "Dead good, that. Mind your step."
    assert clean("It'll freeze yer buns off!") == "It'll freeze your buns off!"
    assert clean("We're a reight friendly bunch.") == \
        "We're a right friendly bunch."


def test_sentence_cap():
    text = "One here. Two here. Three here. Four here. Five here."
    assert clean(text, max_sentences=2) == "One here. Two here."


def test_sentence_cap_keeps_questions():
    text = "It rained all week. How are you settling in? More rain tomorrow. And more after."
    assert clean(text, max_sentences=2) == \
        "It rained all week. How are you settling in?"


def test_clean_text_passes_through():
    s = "The chapel roof needs looking at before winter. Are you any good with your hands?"
    assert clean(s) == s


def test_empty_and_whitespace():
    assert clean("") == ""
    assert clean("   ") == ""
    assert clean("*sighs*") == ""
