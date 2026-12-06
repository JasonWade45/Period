"""اختبارات وضع الحمل (pregnancy mode) للتنبؤ."""
from __future__ import annotations

import pytest


def test_no_profile_user_predictions_ok(client):
    r = client.get("/v1/predictions?user_key=preg-no-profile")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data.get("status") != "disabled_pregnancy"


def test_switch_goal_to_pregnant_and_back(client):
    ukey = "preg-switch"
    # track (default) → not disabled
    r0 = client.get(f"/v1/predictions?user_key={ukey}")
    assert r0.status_code == 200
    assert r0.json().get("status") != "disabled_pregnancy"

    # switching to pregnant → disabled, no window dates
    r1 = client.put(f"/v1/profile?user_key={ukey}", json={"goal": "pregnant"})
    assert r1.status_code == 200, r1.text
    r2 = client.get(f"/v1/predictions?user_key={ukey}")
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["status"] == "disabled_pregnancy"
    assert d2["window_start"] is None and d2["window_end"] is None
    assert d2.get("contraception_Run_warning") is True

    # switching back to track → not disabled
    r3 = client.put(f"/v1/profile?user_key={ukey}", json={"goal": "track"})
    assert r3.status_code == 200, r3.text
    r4 = client.get(f"/v1/predictions?user_key={ukey}")
    assert r4.status_code == 200
    assert r4.json().get("status") != "disabled_pregnancy"