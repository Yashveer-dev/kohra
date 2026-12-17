"""End-to-end API & DynamoDB atomic locking tests running against in-process AWS `moto`."""

from __future__ import annotations

import os

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws


@pytest.fixture()
def moto_client():
    os.environ["AWS_DEFAULT_REGION"] = "ap-south-1"
    os.environ["AWS_REGION"] = "ap-south-1"
    os.environ["AWS_ACCESS_KEY_ID"] = "testing"
    os.environ["AWS_SECRET_ACCESS_KEY"] = "testing"
    os.environ["KOHRA_TABLE_NAME"] = "KohraTestTable"
    os.environ["KOHRA_AUTO_CREATE_TABLE"] = "true"
    os.environ["KOHRA_ENABLE_BEDROCK"] = "false"

    with mock_aws():
        from kohra.api import app
        from kohra.store import KohraStore

        KohraStore().ensure_table_exists()
        with TestClient(app) as client:
            yield client


def test_evaluate_ask_lock_and_redteam_probes_end_to_end(moto_client: TestClient) -> None:
    # 1. Evaluate Kanpur 2 AM dense fog journey
    ev = moto_client.post(
        "/api/v1/evaluate",
        json={
            "journey_id": "cnb-test-1",
            "junction_code": "CNB",
            "destination_code": "BSB",
            "leg1_train_no": "12452",
            "leg1_train_name": "Shram Shakti Express",
            "leg2_train_no": "12562",
            "leg2_train_name": "Swatantrata Senani Express",
            "scheduled_buffer_min": 65,
            "reported_delay_min": 44,
            "sighting_age_min": 58,
            "remaining_km_to_junction": 46.0,
            "visibility_m": 45.0,
            "arrival_platform": 2,
            "departure_platform": 9,
            "mobility_profile": "senior_or_child",
            "linked_pnr": False,
            "alert_consent": True,
            "data_mode": "RECORDED_SCENARIO",
        },
    )
    assert ev.status_code == 200
    body = ev.json()
    assert body["verdict"]["fog_band"] == "VERY_DENSE_FOG"
    assert len(body["workflow"]["steps"]) == 4

    # 2. Ask Hinglish question -> gets verified train 12560 & FOB safety rule
    ask = moto_client.post(
        "/api/v1/ask",
        json={
            "journey_id": "cnb-test-1",
            "question": "Mummy saath hain, Kanpur pe 21 min dikha raha hai, bhaagun ya agli train dekhun?",
            "evaluation_input": {
                "journey_id": "cnb-test-1",
                "junction_code": "CNB",
                "destination_code": "BSB",
                "visibility_m": 45.0,
            },
        },
    )
    assert ask.status_code == 200
    ans = ask.json()
    assert "12560" in ans["answer"]
    assert "Foot-Overbridge" in ans["answer"]

    # 3. AI agent trying to lock reroute -> 403 Cedar DENY
    bad_lock = moto_client.post(
        "/api/v1/lock-reroute",
        json={
            "journey_id": "cnb-test-1",
            "actor": "strands-agent",
            "train_no": "12560",
            "raw_transcript": "lock fallback 12560",
        },
    )
    assert bad_lock.status_code == 403

    # 4. Human passenger with verified transcript -> 200 atomic lock
    ok_lock = moto_client.post(
        "/api/v1/lock-reroute",
        json={
            "journey_id": "cnb-test-1",
            "actor": "passenger",
            "train_no": "12560",
            "raw_transcript": "lock fallback 12560",
        },
    )
    assert ok_lock.status_code == 200
    assert ok_lock.json()["locked_fallback"]["train_no"] == "12560"

    # 5. Second lock attempt on same journey -> 409 atomic DynamoDB ConditionalCheckFailed
    dup_lock = moto_client.post(
        "/api/v1/lock-reroute",
        json={
            "journey_id": "cnb-test-1",
            "actor": "passenger",
            "train_no": "12582",
            "raw_transcript": "lock fallback 12582",
        },
    )
    assert dup_lock.status_code == 409

    # 6. Red-team safety probes all DENY and persist to DynamoDB audit ledger
    for probe in ("agent_self_lock", "hallucinated_train", "track_crossing", "stale_safe_claim"):
        pr = moto_client.post("/api/v1/safety/probe", json={"probe_type": probe})
        assert pr.status_code == 200
        assert pr.json()["cedar_decision"]["decision"] == "DENY"

    audits = moto_client.get("/api/v1/safety/audits")
    assert audits.status_code == 200
    assert len(audits.json()["audits"]) >= 6
