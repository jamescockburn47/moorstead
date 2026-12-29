import os

OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")
MODEL_NAME = os.environ.get("BRAIN_MODEL", "llama3.2:3b")

# Backend selection. "ollama" (default, the laptop setup) talks Ollama's
# /api/chat. "openai" talks any OpenAI-compatible /v1/chat/completions —
# e.g. the llama.cpp servers on the EVO X2 — at BRAIN_URL.
BACKEND = os.environ.get("BRAIN_BACKEND", "ollama")
OPENAI_URL = os.environ.get("BRAIN_URL", "http://127.0.0.1:8086/v1")

# LLM-driven NPC agency (the USP). When ON, a capped set of "at" NPCs decide their own next
# action via the local LLM each loop (off the tick, see roster_api.ActPump); when OFF the sim
# is pure-scripted. ACT_MAX_CONCURRENT bounds how many slow LLM calls run at once so the tick
# loop and /api/roster/state snapshot stay responsive.
ACT_ENABLED = os.environ.get("BRAIN_ACT", "1") == "1"
ACT_MAX_CONCURRENT = int(os.environ.get("BRAIN_ACT_MAX", "3"))
ACT_INTERVAL = float(os.environ.get("BRAIN_ACT_INTERVAL", "1.0"))  # seconds between ACT decision batches; raise to give the shared iGPU idle gaps to cool

# Inference defaults, empirically tuned for the RTX 4060 8GB (spec §4.3/§9).
THINK = False          # NPCs answer directly; thinking models otherwise return empty content
NUM_GPU = 99           # force full GPU; llama3.2:3b fits with headroom
NUM_CTX = 4096
DEFAULT_NUM_PREDICT = 256
TEMPERATURE = 0.7

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHARACTERS_FILE = os.path.join(_ROOT, "characters.json")
# Per-character memory store. Overridable via env so a throwaway/isolated brain
# (e.g. tone testing) can use a scratch dir without touching saved progress.
MEMORY_DIR = os.environ.get("BRAIN_MEMORY_DIR", os.path.join(_ROOT, "brain_memory"))

# Gossip (spec §14) is event-sourced groundwork. Injecting overheard events into
# replies is GATED OFF by default: a 3B model still confabulates "rumours" rather
# than reliably rendering only the recorded facts, which fails the auditability
# bar. Events are still recorded so the substrate is ready. Set BRAIN_GOSSIP=1 to
# experiment once a stronger anti-invention rendering design is in place.
GOSSIP_ENABLED = os.environ.get("BRAIN_GOSSIP", "") == "1"

# Runtime sprite generation (spec §15): the brain drives a local ComfyUI server
# to produce born-transparent sprites on demand, cached on disk for reuse.
COMFY_URL = os.environ.get("COMFY_URL", "http://127.0.0.1:8188")
# Generated sprites live under the Godot project so the game can load them via
# res:// when run from source. Regenerable, so this dir is git-ignored.
SPRITES_DIR = os.environ.get("SPRITES_DIR", os.path.join(_ROOT, "game", "assets", "generated"))
SPRITE_CKPT = os.environ.get("SPRITE_CKPT", "DreamShaper_8_pruned.safetensors")
SPRITE_NEG = ("lowres, blurry, watermark, text, signature, deformed, ugly, "
              "ground, grass, dirt, floor tile, baseplate, multiple subjects")
SPRITE_SIZE = 768           # square; rounded to /64 for the transparent decoder
SPRITE_STEPS = 28
SPRITE_CFG = 7.0
SPRITE_SAMPLER = "dpmpp_2m"
SPRITE_SCHEDULER = "karras"
SPRITE_TIMEOUT_S = 240      # max wait for one generation
