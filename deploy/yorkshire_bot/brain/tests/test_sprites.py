import io
import os
import threading

import pytest
from PIL import Image

from brain import sprites, comfy_client, config


def _png(w=64, h=64, rgba=True):
    """Transparent PNG with a centred opaque box (exercises alpha cropping)."""
    mode = "RGBA" if rgba else "RGB"
    bg = (0, 0, 0, 0) if rgba else (0, 0, 0)
    im = Image.new(mode, (w, h), bg)
    fg = (200, 100, 50, 255) if rgba else (200, 100, 50)
    box = Image.new(mode, (w // 2, h // 2), fg)
    im.paste(box, (w // 4, h // 4))
    b = io.BytesIO()
    im.save(b, format="PNG")
    return b.getvalue()


def _png_solid(w, h):
    """Fully opaque PNG, so alpha cropping is a no-op."""
    b = io.BytesIO()
    Image.new("RGBA", (w, h), (200, 100, 50, 255)).save(b, format="PNG")
    return b.getvalue()


@pytest.fixture(autouse=True)
def _isolate(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "SPRITES_DIR", str(tmp_path / "gen"))
    sprites._jobs.clear()
    yield
    sprites._jobs.clear()


def _spec(prompt="granny knitting", **k):
    return sprites.spec_from_request(prompt, **k)


def test_cache_key_deterministic_and_sensitive():
    assert sprites.cache_key(_spec()) == sprites.cache_key(_spec())
    assert sprites.cache_key(_spec()) != sprites.cache_key(_spec("blacksmith"))


def test_effective_seed_stable_and_nonzero_when_unset():
    s = _spec()
    assert s.seed == 0
    seed = sprites.effective_seed(s)
    assert seed != 0
    assert seed == sprites.effective_seed(_spec())  # same prompt -> same seed


def test_explicit_seed_changes_key():
    assert sprites.cache_key(_spec(seed=5)) != sprites.cache_key(_spec(seed=6))


def test_postprocess_crops_to_alpha_bbox():
    out, w, h = sprites.postprocess(_png(128, 128), transparent=True, pad=2)
    # opaque box is 64x64; with 2px pad it crops to ~68x68
    assert 64 <= w <= 72 and 64 <= h <= 72
    assert Image.open(io.BytesIO(out)).mode == "RGBA"


def test_postprocess_noop_when_opaque():
    out, w, h = sprites.postprocess(_png(100, 80, rgba=False), transparent=False)
    assert (w, h) == (100, 80)


def test_request_sprite_cache_hit_from_disk():
    spec = _spec("from disk")
    path = sprites.cache_path(sprites.cache_key(spec))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.open(io.BytesIO(_png(40, 50))).save(path)

    job = sprites.request_sprite(spec)
    assert job.status == "ready"
    assert job.path == path
    assert (job.width, job.height) == (40, 50)


def test_request_sprite_generates_via_worker(monkeypatch):
    calls = {"n": 0}
    release = threading.Event()

    def fake_generate(prompt, **k):
        calls["n"] += 1
        release.wait(2.0)  # hold so we can observe the pending state
        return _png_solid(120, 120)

    monkeypatch.setattr(comfy_client, "generate", fake_generate)
    spec = _spec("worker path")

    job = sprites.request_sprite(spec)
    assert job.status == "pending"      # deterministic: worker is blocked
    release.set()
    sprites._q.join()                   # wait for generation to finish

    done = sprites.get_job(job.id)
    assert done.status == "ready"
    assert os.path.exists(done.path)
    assert (done.width, done.height) == (120, 120)
    assert calls["n"] == 1

    # identical request is served from cache, no second generation
    again = sprites.request_sprite(spec)
    assert again.status == "ready"
    assert calls["n"] == 1


def test_worker_records_error(monkeypatch):
    def boom(prompt, **k):
        raise comfy_client.ComfyError("kaboom")

    monkeypatch.setattr(comfy_client, "generate", boom)
    job = sprites.request_sprite(_spec("doomed"))
    sprites._q.join()
    done = sprites.get_job(job.id)
    assert done.status == "error"
    assert "kaboom" in done.error
