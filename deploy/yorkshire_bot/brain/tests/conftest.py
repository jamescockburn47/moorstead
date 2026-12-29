import json
import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    # Isolate characters + memory to a temp dir.
    from brain import config, app as app_module
    chars = [{
        "id": "c1", "name": "Granny Glinda",
        "prompt": "Granny Glinda is a grumpy 99-year-old who loves knitting.",
        "traits": {"verbosity": 4},
    }]
    cpath = tmp_path / "characters.json"
    cpath.write_text(json.dumps(chars), encoding="utf-8")
    monkeypatch.setattr(config, "CHARACTERS_FILE", str(cpath))
    monkeypatch.setattr(config, "MEMORY_DIR", str(tmp_path / "mem"))
    return TestClient(app_module.app)
