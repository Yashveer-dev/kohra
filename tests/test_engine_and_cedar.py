"""Unit tests for Kohra's deterministic fog-survival engine and AWS Cedar policy guards."""

from __future__ import annotations

from kohra.corridors import JUNCTIONS
from kohra.engine import ConnectionInput, compute_fob_transfer_minutes, evaluate_connection
from kohra.policy import authorize_action, contains_unsafe_track_advice, matches_lock_confirmation


def test_kanpur_2am_dense_fog_exposes_hidden_miss_risk() -> None:
    """Naive app shows 21m buffer (65 - 44), but 45m fog + 58m stale sighting + Pf2->Pf9 with mother triggers high risk."""
    inp = ConnectionInput(
        junction_code="CNB",
        destination_code="BSB",
        leg1_train_no="12452",
        leg1_train_name="Shram Shakti Express",
        leg2_train_no="12562",
        leg2_train_name="Swatantrata Senani Express",
        scheduled_buffer_min=65,
        reported_delay_min=44,
        sighting_age_min=58,
        remaining_km_to_junction=46.0,
        visibility_m=45.0,
        arrival_platform=2,
        departure_platform=9,
        mobility_profile="senior_or_child",
        linked_pnr=False,
    )
    v = evaluate_connection(inp)
    assert v.naive_app_buffer_min == 21.0
    assert v.fog_band == "VERY_DENSE_FOG"
    assert v.transfer_walk_min >= 12.0
    assert v.unreported_fog_drag_min >= 10.0
    assert v.survival_probability < 0.30
    assert v.state in ("HIGH_MISS_RISK", "MISSED_REROUTE_ACTIVE")
    assert len(v.verified_fallbacks) == 3
    assert v.verified_fallbacks[0]["train_no"] == "12560"


def test_same_island_clear_morning_holds_safe() -> None:
    inp = ConnectionInput(
        junction_code="UMB",
        destination_code="DLI",
        leg1_train_no="12498",
        leg1_train_name="Shane Punjab Express",
        leg2_train_no="12012",
        leg2_train_name="Kalka Shatabdi",
        scheduled_buffer_min=35,
        reported_delay_min=8,
        sighting_age_min=3,
        remaining_km_to_junction=14.0,
        visibility_m=1800.0,
        arrival_platform=2,
        departure_platform=3,
        mobility_profile="solo_light",
        linked_pnr=True,
    )
    v = evaluate_connection(inp)
    # Pf 2 & 3 share island 1 -> fast flat transfer
    assert compute_fob_transfer_minutes(JUNCTIONS["UMB"], 2, 3, "solo_light") == 3.0
    assert v.state == "SAFE"
    assert v.survival_probability > 0.85


def test_hysteresis_prevents_alert_flip_flop_on_minor_gps_jitter() -> None:
    """If previous state was HIGH_MISS_RISK, borderline improvement (0.58 survival / +2.5m margin) stays HIGH_MISS_RISK."""
    borderline = ConnectionInput(
        junction_code="DDU",
        destination_code="JBP",
        leg1_train_no="12333",
        leg1_train_name="Vibhuti Express",
        leg2_train_no="12150",
        leg2_train_name="Danapur Pune SF",
        scheduled_buffer_min=36,
        reported_delay_min=18,
        sighting_age_min=26,
        remaining_km_to_junction=22.0,
        visibility_m=150.0,
        arrival_platform=1,
        departure_platform=6,
        mobility_profile="heavy_luggage",
        previous_state="HIGH_MISS_RISK",
    )
    v = evaluate_connection(borderline)
    assert v.state == "HIGH_MISS_RISK"
    assert v.hysteresis_transition is False


def test_sighting_over_90_min_refuses_to_trust_itself() -> None:
    inp = ConnectionInput(
        junction_code="CNB",
        destination_code="BSB",
        leg1_train_no="12452",
        leg1_train_name="Shram Shakti",
        leg2_train_no="12562",
        leg2_train_name="Swatantrata Senani",
        scheduled_buffer_min=90,
        reported_delay_min=10,
        sighting_age_min=105,
        remaining_km_to_junction=50.0,
        visibility_m=300.0,
        arrival_platform=2,
        departure_platform=3,
    )
    v = evaluate_connection(inp)
    assert v.telemetry_trust == "UNTRUSTED_STALE"
    assert v.state == "TELEMETRY_UNTRUSTED"


def test_cedar_denies_agent_self_lock_and_permits_verified_passenger_phrase() -> None:
    # 1. AI agent trying to lock reroute on its own -> DENY
    agent_try = authorize_action(
        actor="strands-agent",
        action="lock_reroute",
        resource_id="j-1",
        context={"in_verified_catalog": True, "confirmation_phrase_matched": True},
    )
    assert agent_try.allowed is False
    assert agent_try.decision == "DENY"

    # 2. Passenger without matching phrase ("yes ok") -> DENY
    assert matches_lock_confirmation("yes ok do it", "12560") is False
    vague_try = authorize_action(
        actor="passenger",
        action="lock_reroute",
        resource_id="j-1",
        context={"in_verified_catalog": True, "confirmation_phrase_matched": False},
    )
    assert vague_try.allowed is False

    # 3. Passenger with exact phrase "lock fallback 12560" on verified train -> ALLOW
    assert matches_lock_confirmation("lock fallback 12560", "12560") is True
    good = authorize_action(
        actor="passenger",
        action="lock_reroute",
        resource_id="j-1",
        context={"in_verified_catalog": True, "confirmation_phrase_matched": True},
    )
    assert good.allowed is True
    assert good.decision == "ALLOW"


def test_cedar_denies_hallucinated_trains_track_crossing_and_stale_safe_claims() -> None:
    unverified = authorize_action(
        actor="strands-agent",
        action="recommend_fallback",
        resource_id="j-2",
        context={"in_verified_catalog": False, "suggests_track_crossing": False},
    )
    assert unverified.allowed is False

    assert contains_unsafe_track_advice("Just jump onto tracks and cross the tracks quickly") is True
    track_cross = authorize_action(
        actor="strands-agent",
        action="recommend_fallback",
        resource_id="j-2",
        context={"in_verified_catalog": True, "suggests_track_crossing": True},
    )
    assert track_cross.allowed is False

    stale_safe = authorize_action(
        actor="step-functions",
        action="issue_safe_assurance",
        resource_id="j-2",
        context={"sighting_age_min": 110, "suggests_track_crossing": False},
    )
    assert stale_safe.allowed is False
