"""On-demand sprite generation with disk caching (spec §15).

A request maps deterministically to a cache id (same description -> same sprite),
so a villager keeps the same look across sessions. Cache hits return instantly;
misses are queued to a single background worker (one diffusion at a time, to
stay within the 8GB VRAM budget alongside the LLM) and the caller polls for the
result.

Generated transparent sprites are auto-cropped to their alpha bounding box so
the game can anchor them by footprint (bottom-centre) without per-asset tuning.
"""
from __future__ import annotations
import hashlib
import io
import json
import os
import queue
import threading
from dataclasses import dataclass, asdict
from typing import Optional

from PIL import Image

from . import config, comfy_client


@dataclass(frozen=True)
class SpriteSpec:
    prompt: str
    negative: str
    width: int
    height: int
    steps: int
    cfg: float
    ckpt: str
    transparent: bool
    seed: int  # 0 => derive a stable seed from the spec (deterministic look)


@dataclass
class Job:
    id: str
    status: str            # "pending" | "ready" | "error"
    path: Optional[str] = None
    width: int = 0
    height: int = 0
    error: Optional[str] = None

    def public(self) -> dict:
        return asdict(self)


def spec_from_request(prompt: str, **over) -> SpriteSpec:
    """Build a SpriteSpec, filling unset fields from config defaults."""
    return SpriteSpec(
        prompt=prompt.strip(),
        negative=over.get("negative") or config.SPRITE_NEG,
        width=int(over.get("width") or config.SPRITE_SIZE),
        height=int(over.get("height") or config.SPRITE_SIZE),
        steps=int(over.get("steps") or config.SPRITE_STEPS),
        cfg=float(over.get("cfg") if over.get("cfg") is not None else config.SPRITE_CFG),
        ckpt=over.get("ckpt") or config.SPRITE_CKPT,
        transparent=bool(over.get("transparent", True)),
        seed=int(over.get("seed") or 0),
    )


def _base_digest(spec: SpriteSpec) -> str:
    payload = json.dumps({
        "prompt": spec.prompt, "negative": spec.negative,
        "width": spec.width, "height": spec.height,
        "steps": spec.steps, "cfg": spec.cfg,
        "ckpt": spec.ckpt, "transparent": spec.transparent,
    }, sort_keys=True)
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()


def effective_seed(spec: SpriteSpec) -> int:
    """The seed actually used: explicit if given, else stable from the spec."""
    if spec.seed:
        return spec.seed
    return int(_base_digest(spec)[:8], 16) % (2 ** 31)


def cache_key(spec: SpriteSpec) -> str:
    """Stable 16-char id; same spec (incl. derived seed) -> same id."""
    raw = f"{_base_digest(spec)}:{effective_seed(spec)}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def cache_path(key: str) -> str:
    return os.path.join(config.SPRITES_DIR, f"{key}.png")


def postprocess(png_bytes: bytes, transparent: bool, pad: int = 6) -> tuple[bytes, int, int]:
    """Crop a transparent PNG to its alpha bbox. Returns (bytes, width, height)."""
    im = Image.open(io.BytesIO(png_bytes))
    if transparent:
        im = im.convert("RGBA")
        bbox = im.getchannel("A").getbbox()  # tightest box of non-zero alpha
        if bbox:
            x0, y0, x1, y1 = bbox
            x0 = max(0, x0 - pad); y0 = max(0, y0 - pad)
            x1 = min(im.width, x1 + pad); y1 = min(im.height, y1 + pad)
            im = im.crop((x0, y0, x1, y1))
    out = io.BytesIO()
    im.save(out, format="PNG")
    return out.getvalue(), im.width, im.height


# --- job registry + single background worker ---------------------------------
_jobs: dict[str, Job] = {}
_lock = threading.Lock()
_q: "queue.Queue[SpriteSpec]" = queue.Queue()
_worker: Optional[threading.Thread] = None


def _ensure_worker() -> None:
    global _worker
    if _worker is None or not _worker.is_alive():
        _worker = threading.Thread(target=_run_worker, name="sprite-worker", daemon=True)
        _worker.start()


def _run_worker() -> None:
    while True:
        spec = _q.get()
        try:
            _produce(spec)
        except Exception as e:  # noqa: BLE001 - record any failure on the job
            key = cache_key(spec)
            with _lock:
                job = _jobs.get(key)
                if job:
                    job.status, job.error = "error", str(e)
        finally:
            _q.task_done()


def _produce(spec: SpriteSpec) -> None:
    key = cache_key(spec)
    png = comfy_client.generate(
        spec.prompt, negative=spec.negative, ckpt=spec.ckpt,
        width=spec.width, height=spec.height, steps=spec.steps, cfg=spec.cfg,
        seed=effective_seed(spec), transparent=spec.transparent,
    )
    png, w, h = postprocess(png, spec.transparent)
    path = cache_path(key)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(png)
    with _lock:
        job = _jobs.get(key) or Job(id=key, status="pending")
        job.status, job.path, job.width, job.height, job.error = "ready", path, w, h, None
        _jobs[key] = job


def request_sprite(spec: SpriteSpec) -> Job:
    """Return the Job for this spec, starting generation if needed.

    Cache resolution order: in-memory job -> existing file on disk -> enqueue.
    """
    key = cache_key(spec)
    path = cache_path(key)
    with _lock:
        existing = _jobs.get(key)
        if existing and existing.status != "error":
            return existing
        if os.path.exists(path):
            try:
                with Image.open(path) as im:
                    w, h = im.width, im.height
            except Exception:
                w, h = 0, 0
            job = Job(id=key, status="ready", path=path, width=w, height=h)
            _jobs[key] = job
            return job
        job = Job(id=key, status="pending")
        _jobs[key] = job
    _ensure_worker()
    _q.put(spec)
    return job


def get_job(key: str) -> Optional[Job]:
    with _lock:
        return _jobs.get(key)
