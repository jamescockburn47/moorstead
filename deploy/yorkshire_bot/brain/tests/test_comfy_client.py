from brain import comfy_client


def _graph(transparent, **over):
    args = dict(negative="bad", ckpt="m.safetensors", width=768, height=768,
                steps=28, cfg=7.0, seed=123, sampler="dpmpp_2m",
                scheduler="karras", transparent=transparent)
    args.update(over)
    return comfy_client.build_graph("a cosy cottage", **args)


def test_build_graph_basic_wiring():
    g = _graph(transparent=False, width=512, height=512, steps=20, seed=7)
    assert g["4"]["class_type"] == "CheckpointLoaderSimple"
    assert g["4"]["inputs"]["ckpt_name"] == "m.safetensors"
    assert g["6"]["inputs"]["text"] == "a cosy cottage"
    assert g["3"]["inputs"]["model"] == ["4", 0]
    assert g["3"]["inputs"]["seed"] == 7
    assert g["9"]["inputs"]["images"] == ["8", 0]
    assert "20" not in g and "21" not in g


def test_build_graph_transparent_inserts_layerdiffuse():
    g = _graph(transparent=True)
    # foreground patch sits between checkpoint and sampler
    assert g["20"]["class_type"] == "LayeredDiffusionApply"
    assert g["20"]["inputs"]["model"] == ["4", 0]
    assert g["20"]["inputs"]["config"] == "SD15, Attention Injection, attn_sharing"
    assert g["3"]["inputs"]["model"] == ["20", 0]
    # RGBA decode consumes the latent + the RGB decode, and feeds SaveImage
    assert g["21"]["class_type"] == "LayeredDiffusionDecodeRGBA"
    assert g["21"]["inputs"]["samples"] == ["3", 0]
    assert g["21"]["inputs"]["images"] == ["8", 0]
    assert g["21"]["inputs"]["sd_version"] == "SD15"
    assert g["9"]["inputs"]["images"] == ["21", 0]


def test_build_graph_reference_inserts_ipadapter():
    g = _graph(transparent=True, reference="ref.jpg", ref_weight=0.5)
    assert g["30"]["class_type"] == "LoadImage"
    assert g["30"]["inputs"]["image"] == "ref.jpg"
    assert g["31"]["class_type"] == "IPAdapterUnifiedLoader"
    assert g["31"]["inputs"]["model"] == ["4", 0]
    assert g["32"]["class_type"] == "IPAdapter"
    assert g["32"]["inputs"]["image"] == ["30", 0]
    assert g["32"]["inputs"]["weight"] == 0.5
    # IP-Adapter feeds LayerDiffuse, which feeds the sampler.
    assert g["20"]["inputs"]["model"] == ["32", 0]
    assert g["3"]["inputs"]["model"] == ["20", 0]


def test_build_graph_no_reference_has_no_ipadapter():
    g = _graph(transparent=True)
    assert "30" not in g and "31" not in g and "32" not in g


def test_round64():
    assert comfy_client._round64(768) == 768
    assert comfy_client._round64(700) == 704
    assert comfy_client._round64(513) == 576
