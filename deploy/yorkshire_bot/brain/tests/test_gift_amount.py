"""Gifts can carry a trust amount (forage loop): ordinary gift 3, favour 5.
Clamped server-side so a client can't farm trust."""


def test_gift_default_amount_is_three(client):
    r = client.post("/api/gift", json={"character_id": "c1"})
    assert r.status_code == 200
    assert r.json()["trust"] == 3


def test_gift_with_amount(client):
    r = client.post("/api/gift", json={"character_id": "c1", "amount": 5})
    assert r.json()["trust"] == 5


def test_gift_amount_is_clamped(client):
    r = client.post("/api/gift", json={"character_id": "c1", "amount": 50})
    assert r.json()["trust"] == 6
    r2 = client.post("/api/gift", json={"character_id": "c1", "amount": -2})
    assert r2.json()["trust"] == 7  # 6 + clamped minimum 1
