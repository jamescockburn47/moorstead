import json

import httpx
from . import config


class OllamaError(RuntimeError):
    pass


def build_payload(messages, num_predict, temperature, stream=False):
    return {
        "model": config.MODEL_NAME,
        "messages": messages,
        "stream": stream,
        "think": config.THINK,
        "options": {
            "temperature": temperature,
            "num_ctx": config.NUM_CTX,
            "num_gpu": config.NUM_GPU,
            "num_predict": num_predict,
        },
    }


def _raw_post(payload, timeout):
    with httpx.Client(timeout=timeout) as client:
        r = client.post(f"{config.OLLAMA_URL}/api/chat", json=payload)
        r.raise_for_status()
        return r.json()


def chat(messages, *, num_predict=config.DEFAULT_NUM_PREDICT,
         temperature=config.TEMPERATURE, timeout=120.0):
    """Call the LLM backend (non-streamed). Returns (text, meta)."""
    if config.BACKEND == "openai":
        return _openai_chat(messages, num_predict, temperature, timeout)
    payload = build_payload(messages, num_predict, temperature)
    try:
        data = _raw_post(payload, timeout)
    except httpx.HTTPError as e:  # network/HTTP failure -> typed error
        raise OllamaError(str(e)) from e
    text = (data.get("message") or {}).get("content", "") or ""
    return text, {"eval_count": data.get("eval_count", 0)}


# ---------------- OpenAI-compatible backend (llama.cpp server etc.) ----------
def _openai_payload(messages, num_predict, temperature, stream=False):
    return {
        "model": config.MODEL_NAME,
        "messages": messages,
        "max_tokens": num_predict,
        "temperature": temperature,
        "stream": stream,
    }


def _openai_chat(messages, num_predict, temperature, timeout):
    try:
        with httpx.Client(timeout=timeout) as client:
            r = client.post(f"{config.OPENAI_URL}/chat/completions",
                            json=_openai_payload(messages, num_predict, temperature))
            r.raise_for_status()
            data = r.json()
    except httpx.HTTPError as e:
        raise OllamaError(str(e)) from e
    choices = data.get("choices") or [{}]
    text = ((choices[0].get("message") or {}).get("content", "")) or ""
    usage = data.get("usage") or {}
    return text, {"eval_count": usage.get("completion_tokens", 0)}


def _openai_chat_stream(messages, num_predict, temperature, timeout):
    payload = _openai_payload(messages, num_predict, temperature, stream=True)
    try:
        with httpx.Client(timeout=timeout) as client:
            with client.stream("POST", f"{config.OPENAI_URL}/chat/completions", json=payload) as r:
                r.raise_for_status()
                for line in r.iter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    chunk = line[5:].strip()
                    if chunk == "[DONE]":
                        return
                    data = json.loads(chunk)
                    choices = data.get("choices") or [{}]
                    piece = ((choices[0].get("delta") or {}).get("content", "")) or ""
                    if piece:
                        yield piece
    except httpx.HTTPError as e:
        raise OllamaError(str(e)) from e


def _raw_stream(payload, timeout):
    """Yield parsed NDJSON dicts from a streaming /api/chat call."""
    with httpx.Client(timeout=timeout) as client:
        with client.stream("POST", f"{config.OLLAMA_URL}/api/chat", json=payload) as r:
            r.raise_for_status()
            for line in r.iter_lines():
                if line:
                    yield json.loads(line)


def chat_stream(messages, *, num_predict=config.DEFAULT_NUM_PREDICT,
                temperature=config.TEMPERATURE, timeout=120.0):
    """Stream from the LLM backend. Yields text deltas as the model produces
    them.

    Stops at the server's done marker. Abandoning the generator early closes
    the HTTP stream, which makes the server stop generating — used by the talk
    endpoint when the sentence cap is hit.
    """
    if config.BACKEND == "openai":
        yield from _openai_chat_stream(messages, num_predict, temperature, timeout)
        return
    payload = build_payload(messages, num_predict, temperature, stream=True)
    try:
        for data in _raw_stream(payload, timeout):
            piece = (data.get("message") or {}).get("content", "") or ""
            if piece:
                yield piece
            if data.get("done"):
                return
    except httpx.HTTPError as e:
        raise OllamaError(str(e)) from e
