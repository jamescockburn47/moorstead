from brain import ollama_client, config


def test_build_payload_sets_think_false_and_options():
    msgs = [{"role": "user", "content": "hi"}]
    payload = ollama_client.build_payload(msgs, num_predict=40, temperature=0.7)
    assert payload["model"] == config.MODEL_NAME
    assert payload["stream"] is False
    assert payload["think"] is False
    assert payload["options"]["num_gpu"] == 99
    assert payload["options"]["num_ctx"] == 4096
    assert payload["options"]["num_predict"] == 40


def test_chat_parses_content(monkeypatch):
    def fake_post(payload, timeout):
        return {"message": {"content": "Ey up, lad."}, "eval_count": 5}
    monkeypatch.setattr(ollama_client, "_raw_post", fake_post)
    text, meta = ollama_client.chat([{"role": "user", "content": "hi"}])
    assert text == "Ey up, lad."
    assert meta["eval_count"] == 5


def test_chat_empty_content_is_empty_string(monkeypatch):
    monkeypatch.setattr(ollama_client, "_raw_post", lambda p, t: {})
    text, _ = ollama_client.chat([{"role": "user", "content": "hi"}])
    assert text == ""
