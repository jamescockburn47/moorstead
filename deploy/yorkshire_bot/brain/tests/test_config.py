from brain import config


def test_model_is_llama32():
    assert config.MODEL_NAME == "llama3.2:3b"


def test_inference_defaults():
    assert config.THINK is False
    assert config.NUM_GPU == 99
    assert config.NUM_CTX == 4096
