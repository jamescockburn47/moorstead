"""Deterministic dialogue-register backstop (liveliness spec, component 4).

The 3B model does not reliably obey prose bans, so the guarantees live here:
no *stage directions*, no exclamation pile-ups, no phonetic broad dialect,
bounded sentence count. The allowed light lilt (aye, nowt, owt, love, reckon,
grand, now then, happen) passes through untouched. Pure function, no LLM.
"""

from __future__ import annotations

import re

_STAGE_RE = re.compile(r"\*[^*\n]{0,120}\*")

# "yer" means "you" after an auxiliary/question verb, otherwise "your".
_YER_YOU_RE = re.compile(
    r"\b(are|am|is|was|were|do|does|did|will|would|can|could|should|shall|have|has|had)\s+yer\b",
    re.IGNORECASE,
)

# Word-level de-dialecting. Longest/most-specific first. All matched with word
# boundaries, case-insensitively; replacement re-capitalised to match the source.
_WORD_MAP = [
    ("tha's", "you're"),
    ("tha'd", "you'd"),
    ("tha'll", "you'll"),
    ("thee's", "you're"),
    ("thysen", "yourself"),
    ("tha", "you"),
    ("thee", "you"),
    ("thou", "you"),
    ("thy", "your"),
    ("yer", "your"),
    ("fer", "for"),
    ("summat", "something"),
    ("reight", "right"),
    ("deid", "dead"),
    ("nobbut", "only"),
]
_WORD_RES = [(re.compile(r"\b" + re.escape(src) + r"\b", re.IGNORECASE), dst)
             for src, dst in _WORD_MAP]

# "welcome t'X" means "welcome TO X" — handle before the generic t' -> the.
_WELCOME_T_RE = re.compile(r"\b(welcome)\s+t'(?=[A-Za-z])", re.IGNORECASE)
# t'word -> the word (T'kettle -> The kettle). "don't"/"in't" are safe: they have
# no word boundary before the t followed by an apostrophe-then-letter.
_T_PREFIX_RE = re.compile(r"\b(t)'(?=[A-Za-z])", re.IGNORECASE)
# wi' -> with, o' -> of (but never o'clock); only when the apostrophe ends the token.
_WI_RE = re.compile(r"\b(w)i'(?=\s|$)", re.IGNORECASE)
_O_RE = re.compile(r"\b(o)'(?!clock)(?=\s|$)", re.IGNORECASE)
# Leading-apostrophe drops: 'ere -> here, 'ad -> had, 'ouse -> house...
_DROPS = [(re.compile(r"(?<![\w'])'(" + w + r")\b", re.IGNORECASE), pre)
          for w, pre in (("ere", "h"), ("im", "h"), ("appen", "h"),
                         ("ad", "h"), ("ave", "h"), ("ome", "h"), ("ouse", "h"))]

_SENT_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")


def _match_case(repl: str, src: str) -> str:
    if src[:1].isupper():
        return repl[:1].upper() + repl[1:]
    return repl


def _apply_rules(t: str) -> str:
    """Every register rule except edge-trimming and the sentence cap — shared
    by clean() (whole replies) and StreamFilter (incremental chunks, where
    stripping segment edges would eat the spaces between chunks)."""
    t = _STAGE_RE.sub(" ", t or "")
    t = _YER_YOU_RE.sub(lambda m: f"{m.group(1)} you", t)  # before yer->your
    for rx, dst in _WORD_RES:
        t = rx.sub(lambda m, d=dst: _match_case(d, m.group(0)), t)
    t = _WELCOME_T_RE.sub(lambda m: m.group(1) + " to ", t)  # before t'->the
    t = _T_PREFIX_RE.sub(lambda m: _match_case("the ", m.group(1)), t)
    t = _WI_RE.sub(lambda m: _match_case("with", m.group(1)), t)
    t = _O_RE.sub(lambda m: _match_case("of", m.group(1)), t)
    for rx, prefix in _DROPS:
        t = rx.sub(lambda m, p=prefix: p + m.group(1), t)
    t = re.sub(r"!{2,}", "!", t)
    t = re.sub(r"\s+([,.;:!?])", r"\1", t)   # no space left of punctuation
    t = re.sub(r"[ \t]{2,}", " ", t)
    return t


def clean(text: str, max_sentences: int | None = None) -> str:
    t = _apply_rules(text).strip()
    if max_sentences is not None and max_sentences > 0 and t:
        sentences = _SENT_SPLIT_RE.split(t)
        if len(sentences) > max_sentences:
            t = " ".join(sentences[:max_sentences]).strip()
    return t


# Words whose following word can change meaning ("Are yer" -> "Are you"): never
# emit one as the final word of a chunk — hold it until its successor arrives.
_HOLD_AUX = {"are", "am", "is", "was", "were", "do", "does", "did", "will",
             "would", "can", "could", "should", "shall", "have", "has", "had"}
_TOKEN_RE = re.compile(r"\S+\s+")


class StreamFilter:
    """Incremental register filter for token-streamed replies.

    push(delta) returns display-safe filtered text; flush() drains the tail.
    Holds back (a) anything after an unmatched '*' so stage directions can be
    stripped once their closer arrives, (b) the last two complete words so
    word-boundary rules always see whole tokens, and (c) any auxiliary verb
    still awaiting its successor. Counts sentences as they emit and sets
    .capped once max_sentences is reached (the caller stops the upstream
    generation). Mid-stream output is cosmetic: the caller's final clean()
    pass over the full raw text is what persists and replaces the display.
    """

    def __init__(self, max_sentences: int | None = None):
        self.max_sentences = max_sentences
        self.capped = False
        self._buf = ""
        self._sent = 0

    def push(self, delta: str) -> str:
        if self.capped:
            return ""
        self._buf += delta or ""
        safe_end = len(self._buf)
        if self._buf.count("*") % 2 == 1:           # unmatched stage marker
            safe_end = self._buf.rfind("*")
        region = self._buf[:safe_end]
        tokens = list(_TOKEN_RE.finditer(region))
        k = len(tokens) - 2                          # hold the last 2 whole words
        while k > 0 and (
            tokens[k - 1].group().strip().lower() in _HOLD_AUX
            or self._buf[:tokens[k - 1].end()].count("*") % 2 == 1  # never split a *pair*
        ):
            k -= 1
        if k <= 0:
            return ""
        cut = tokens[k - 1].end()
        out_raw = self._buf[:cut]
        self._buf = self._buf[cut:]
        return self._cap(_apply_rules(out_raw))

    def flush(self) -> str:
        if self.capped:
            self._buf = ""
            return ""
        out = self._cap(_apply_rules(self._buf))
        self._buf = ""
        return out

    def _cap(self, text: str) -> str:
        if self.max_sentences is None or self.max_sentences <= 0:
            return text
        for m in re.finditer(r"[.!?]+", text):
            self._sent += 1
            if self._sent >= self.max_sentences:
                self.capped = True
                return text[:m.end()]
        return text


def cap_for(verbosity) -> int:
    """Sentence cap by character verbosity — a backstop, looser than the prompt
    guidance so it only trims real runaways."""
    v = int(verbosity or 50)
    if v <= 20:
        return 2
    if v <= 35:
        return 3
    if v <= 50:
        return 4
    return 6
