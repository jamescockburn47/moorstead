"""Drive a local ComfyUI server to generate one sprite (spec §15).

Mirrors the standalone dev tool (tools/comfy_gen.py) but as an importable,
config-driven client the brain can call at runtime. `build_graph` is pure so it
can be unit-tested without a running server.

Transparent mode wires the ComfyUI-layerdiffuse SD1.5 nodes
(LayeredDiffusionApply + LayeredDiffusionDecodeRGBA); run
tools/patch_layerdiffuse.py once so those nodes are compatible with current
ComfyUI.
"""
from __future__ import annotations
import time
import uuid

import httpx

from . import config


class ComfyError(RuntimeError):
    pass


def build_graph(prompt, *, negative, ckpt, width, height, steps, cfg, seed,
                sampler, scheduler, transparent,
                reference=None, ref_weight=0.8,
                ref_preset="PLUS (high strength)", ref_weight_type="style transfer"):
    """Build a ComfyUI prompt graph (txt2img, optional IP-Adapter ref + LayerDiffuse alpha).

    reference: filename (in ComfyUI's input/ dir) of a photo to condition on via
    IP-Adapter. "style transfer" inherits the reference's materials/palette while
    the text prompt drives the specific subject. Needs ComfyUI_IPAdapter_plus +
    the SD1.5 IP-Adapter models + a CLIP-ViT-H encoder.
    """
    model_src = ["4", 0]
    g = {
        "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt}},
        "5": {"class_type": "EmptyLatentImage",
              "inputs": {"width": width, "height": height, "batch_size": 1}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["4", 1]}},
        "7": {"class_type": "CLIPTextEncode", "inputs": {"text": negative, "clip": ["4", 1]}},
        "3": {"class_type": "KSampler",
              "inputs": {"seed": seed, "steps": steps, "cfg": cfg,
                         "sampler_name": sampler, "scheduler": scheduler, "denoise": 1.0,
                         "model": model_src, "positive": ["6", 0], "negative": ["7", 0],
                         "latent_image": ["5", 0]}},
        "8": {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["4", 2]}},
        "9": {"class_type": "SaveImage", "inputs": {"filename_prefix": "sprite", "images": ["8", 0]}},
    }
    if reference:
        # IP-Adapter: condition the model on a reference photo before any
        # LayerDiffuse attention patch, so the sprite inherits the real
        # village's materials/palette.
        g["30"] = {"class_type": "LoadImage", "inputs": {"image": reference}}
        g["31"] = {"class_type": "IPAdapterUnifiedLoader",
                   "inputs": {"model": model_src, "preset": ref_preset}}
        g["32"] = {"class_type": "IPAdapter",
                   "inputs": {"model": ["31", 0], "ipadapter": ["31", 1],
                              "image": ["30", 0], "weight": ref_weight,
                              "start_at": 0.0, "end_at": 1.0,
                              "weight_type": ref_weight_type}}
        model_src = ["32", 0]
        g["3"]["inputs"]["model"] = model_src
    if transparent:
        g["20"] = {"class_type": "LayeredDiffusionApply",
                   "inputs": {"model": model_src,
                              "config": "SD15, Attention Injection, attn_sharing",
                              "weight": 1.0}}
        g["3"]["inputs"]["model"] = ["20", 0]
        g["21"] = {"class_type": "LayeredDiffusionDecodeRGBA",
                   "inputs": {"samples": ["3", 0], "images": ["8", 0],
                              "sd_version": "SD15", "sub_batch_size": 16}}
        g["9"]["inputs"]["images"] = ["21", 0]
    return g


def _round64(n: int) -> int:
    return ((int(n) + 63) // 64) * 64


def generate(prompt, *, negative=None, ckpt=None, width=None, height=None,
             steps=None, cfg=None, seed=0, sampler=None, scheduler=None,
             transparent=True, timeout=None, reference=None, ref_weight=0.8,
             ref_preset="PLUS (high strength)", ref_weight_type="style transfer"):
    """Generate one image; return raw PNG bytes. Raises ComfyError on failure."""
    negative = config.SPRITE_NEG if negative is None else negative
    ckpt = config.SPRITE_CKPT if ckpt is None else ckpt
    width = config.SPRITE_SIZE if width is None else width
    height = config.SPRITE_SIZE if height is None else height
    steps = config.SPRITE_STEPS if steps is None else steps
    cfg = config.SPRITE_CFG if cfg is None else cfg
    sampler = config.SPRITE_SAMPLER if sampler is None else sampler
    scheduler = config.SPRITE_SCHEDULER if scheduler is None else scheduler
    timeout = config.SPRITE_TIMEOUT_S if timeout is None else timeout
    if transparent:  # transparent VAE decoder needs 64-aligned dims
        width, height = _round64(width), _round64(height)

    graph = build_graph(prompt, negative=negative, ckpt=ckpt, width=width,
                        height=height, steps=steps, cfg=cfg, seed=seed,
                        sampler=sampler, scheduler=scheduler, transparent=transparent,
                        reference=reference, ref_weight=ref_weight,
                        ref_preset=ref_preset, ref_weight_type=ref_weight_type)

    with httpx.Client(base_url=config.COMFY_URL, timeout=30.0) as client:
        try:
            resp = client.post("/prompt", json={"prompt": graph,
                                                "client_id": str(uuid.uuid4())})
            resp.raise_for_status()
            pid = resp.json().get("prompt_id")
        except httpx.HTTPError as e:
            raise ComfyError(f"submit failed: {e}") from e
        if not pid:
            raise ComfyError(f"no prompt_id in response: {resp.text[:200]}")

        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            time.sleep(1.0)
            try:
                hist = client.get(f"/history/{pid}").json()
            except httpx.HTTPError:
                continue
            if pid not in hist:
                continue
            entry = hist[pid]
            status = entry.get("status", {})
            if status.get("status_str") == "error":
                raise ComfyError(f"generation error: {status}")
            for node in entry.get("outputs", {}).values():
                for img in node.get("images", []):
                    return _fetch_image(client, img)
            raise ComfyError("generation finished but produced no image")
    raise ComfyError(f"timed out after {timeout}s waiting for generation")


def _fetch_image(client, img) -> bytes:
    params = {"filename": img["filename"],
              "subfolder": img.get("subfolder", ""),
              "type": img.get("type", "output")}
    try:
        r = client.get("/view", params=params)
        r.raise_for_status()
        return r.content
    except httpx.HTTPError as e:
        raise ComfyError(f"fetch image failed: {e}") from e
