import os

from PIL import Image

from brain import sprites, config


def test_generate_sprite_returns_cached_job(client, tmp_path, monkeypatch):
    monkeypatch.setattr(config, "SPRITES_DIR", str(tmp_path / "gen"))
    sprites._jobs.clear()

    # Pre-seed the on-disk cache so the endpoint resolves without ComfyUI.
    spec = sprites.spec_from_request("a stone cottage")
    key = sprites.cache_key(spec)
    path = sprites.cache_path(key)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.new("RGBA", (30, 40), (1, 2, 3, 255)).save(path)

    r = client.post("/api/generate-sprite", json={"prompt": "a stone cottage"})
    assert r.status_code == 200
    body = r.json()
    assert body["id"] == key
    assert body["status"] == "ready"
    assert (body["width"], body["height"]) == (30, 40)

    r2 = client.get(f"/api/sprite/{key}")
    assert r2.status_code == 200
    assert r2.json()["status"] == "ready"


def test_generate_sprite_rejects_empty_prompt(client):
    r = client.post("/api/generate-sprite", json={"prompt": "   "})
    assert r.status_code == 400


def test_sprite_status_unknown_id_404(client):
    r = client.get("/api/sprite/nope")
    assert r.status_code == 404
