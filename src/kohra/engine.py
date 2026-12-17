"""Deterministic winter-fog connection survival, sighting-staleness decay & hysteresis engine.

Rule: Code decides every number, risk band, transfer time, and TDR rule.
The LLM may only explain facts produced by this module.
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass
from typing import Any

from kohra.corridors import JUNCTIONS, JunctionSpec, onward_options_for

MOBILITY_MULTIPLIERS: dict[str, float] = {
    "solo_light": 1.00,
    "heavy_luggage": 1.55,
    "senior_or_child": 1.95,
    "wheelchair_assist": 2.30,
}

# Maximum sighting age before Kohra refuses to issue a "SAFE" verdict ("says when not to trust itself").
MAX_TRUSTED_SIGHTING_AGE_MIN = 90


@dataclass(frozen=True)
class ConnectionInput:
    junction_code: str
    destination_code: str
    leg1_train_no: str
    leg1_train_name: str
    leg2_train_no: str
    leg2_train_name: str
    scheduled_buffer_min: float
    reported_delay_min: float
    sighting_age_min: float
    remaining_km_to_junction: float
    visibility_m: float
    arrival_platform: int
    departure_platform: int
    mobility_profile: str = "solo_light"
    linked_pnr: bool = False
    previous_state: str | None = None
    data_mode: str = "LIVE_OPEN_METEO"


@dataclass(frozen=True)
class SurvivalVerdict:
    junction_code: str
    junction_name: str
    destination_code: str
    fog_band: str
    visibility_m: float
    naive_app_buffer_min: float
    unreported_fog_drag_min: float
    transfer_walk_min: float
    expected_usable_margin_min: float
    p10_margin_min: float
    p90_margin_min: float
    uncertainty_sigma_min: float
    survival_probability: float
    telemetry_trust: str
    state: str
    hysteresis_transition: bool
    action_headline: str
    tdr_guidance: str
    verified_fallbacks: list[dict[str, Any]]
    data_mode: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def classify_imd_fog_band(visibility_m: float) -> tuple[str, float, float]:
    """Return (IMD fog category, extra min/km fog crawl drag, uncertainty multiplier).

    Grounded in Indian Railways Fog Safe Device (FSD) winter operating speed ceilings:
    <50m Very Dense Fog (30-50 km/h cap vs 110-130 km/h sectional speed),
    50-200m Dense Fog (60-75 km/h cap), 200-500m Moderate Fog, 500-1000m Shallow Fog.
    """
    v = max(5.0, float(visibility_m))
    if v < 50.0:
        return ("VERY_DENSE_FOG", 0.36, 1.85)
    if v < 200.0:
        return ("DENSE_FOG", 0.21, 1.45)
    if v < 500.0:
        return ("MODERATE_FOG", 0.09, 1.18)
    if v < 1000.0:
        return ("SHALLOW_FOG", 0.03, 1.05)
    return ("CLEAR_OR_MIST", 0.0, 1.00)


def compute_fob_transfer_minutes(
    junction: JunctionSpec,
    arrival_platform: int,
    departure_platform: int,
    mobility_profile: str,
) -> float:
    """Compute realistic door-to-door foot-overbridge transfer time in minutes.

    Same-island cross-platform transfers (e.g. Pf 2 & 3 on shared island, or same Pf) skip stairs.
    Cross-island transfers climb up FOB stairs, traverse island spans, and descend on crowded winter platforms.
    """
    p_arr = max(1, min(junction.platforms, int(arrival_platform)))
    p_dep = max(1, min(junction.platforms, int(departure_platform)))
    mult = MOBILITY_MULTIPLIERS.get(mobility_profile, 1.25)

    if p_arr == p_dep:
        return round(2.5 * mult, 1)

    # Indian stations typically pair platforms (1 alone, 2-3 island, 4-5 island, 6-7 island...)
    island_arr = 0 if p_arr == 1 else (p_arr // 2)
    island_dep = 0 if p_dep == 1 else (p_dep // 2)
    island_hops = abs(island_dep - island_arr)

    if island_hops == 0:
        # Across the same island platform — no stairs
        return round(3.0 * mult, 1)

    disembark_crowd_sec = 165.0  # winter coach doorway + luggage aisle bottleneck
    fob_climb_and_walk_sec = (95.0 + island_hops * junction.base_island_walk_sec) * mult
    if mobility_profile == "wheelchair_assist" and not junction.has_escalator_or_lift:
        fob_climb_and_walk_sec += 240.0

    return round((disembark_crowd_sec + fob_climb_and_walk_sec) / 60.0, 1)


def _normal_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def evaluate_connection(inp: ConnectionInput) -> SurvivalVerdict:
    """Deterministically evaluate connection survival probability, hysteresis state & fallbacks."""
    j_code = inp.junction_code.upper()
    if j_code not in JUNCTIONS:
        raise ValueError(f"Unsupported junction '{inp.junction_code}'. Supported: {sorted(JUNCTIONS)}")
    junction = JUNCTIONS[j_code]

    fog_band, drag_min_per_km, fog_sigma_mult = classify_imd_fog_band(inp.visibility_m)
    transfer_min = compute_fob_transfer_minutes(
        junction=junction,
        arrival_platform=inp.arrival_platform,
        departure_platform=inp.departure_platform,
        mobility_profile=inp.mobility_profile,
    )

    # What naive railway status apps show: scheduled buffer minus last reported delay.
    naive_buffer = round(inp.scheduled_buffer_min - inp.reported_delay_min, 1)

    # Unreported fog crawl accumulated since last station sighting + remaining fog-bound block section.
    sighting_age = max(0.0, float(inp.sighting_age_min))
    rem_km = max(0.0, float(inp.remaining_km_to_junction))

    # A stale sighting in dense fog hides delay already accruing between block stations
    stale_crawl_factor = min(1.0, 0.35 + (sighting_age / 75.0) * 0.65)
    unreported_fog_drag = round(rem_km * drag_min_per_km * stale_crawl_factor, 1)

    # Uncertainty widens with sighting staleness & fog severity, and is asymmetric in dense fog:
    # under Indian Railways Fog Safe Device (FSD) speed caps, a train cannot recover 25m faster than
    # clear-weather sectional speed, whereas late-tail variance grows strongly with stale sightings.
    base_sigma = 3.2 + 0.045 * rem_km
    staleness_sigma = 0.21 * sighting_age * fog_sigma_mult
    late_tail_sigma = round(math.sqrt(base_sigma**2 + staleness_sigma**2), 1)
    early_recovery_sigma = round(min(late_tail_sigma, 5.5 if inp.visibility_m < 200 else 8.5), 1)
    sigma = late_tail_sigma

    # Expected usable margin after accounting for unreported fog crawl AND FOB platform walk
    usable_margin = round(naive_buffer - unreported_fog_drag - transfer_min, 1)
    p10_margin = round(usable_margin - 1.2816 * late_tail_sigma, 1)
    p90_margin = round(usable_margin + 1.2816 * early_recovery_sigma, 1)

    # Asymmetric survival probability: when expected margin < 0, recovery requires early-side tail
    denom_sigma = early_recovery_sigma if usable_margin < 0 else late_tail_sigma
    survival_prob = round(_normal_cdf(usable_margin / max(1.0, denom_sigma)), 3)

    if sighting_age > MAX_TRUSTED_SIGHTING_AGE_MIN:
        telemetry_trust = "UNTRUSTED_STALE"
    elif sighting_age >= 35:
        telemetry_trust = "DEGRADED_STALE"
    else:
        telemetry_trust = "FRESH"

    # Raw state before hysteresis
    if telemetry_trust == "UNTRUSTED_STALE":
        raw_state = "TELEMETRY_UNTRUSTED"
    elif usable_margin < -5.0 or survival_prob < 0.20:
        raw_state = "MISSED_REROUTE_ACTIVE"
    elif survival_prob < 0.55 or p10_margin < -4.0:
        raw_state = "HIGH_MISS_RISK"
    elif survival_prob < 0.82 or p10_margin < 3.0:
        raw_state = "BUFFER_SHRINKING"
    else:
        raw_state = "SAFE"

    # Hysteresis band: prevent 2 AM alert flip-flopping when GPS jitter moves survival from 0.54 -> 0.57
    state = raw_state
    prev = inp.previous_state
    if prev == "HIGH_MISS_RISK" and raw_state == "BUFFER_SHRINKING":
        if survival_prob < 0.63 or usable_margin < 6.0:
            state = "HIGH_MISS_RISK"
    elif (
        prev == "MISSED_REROUTE_ACTIVE"
        and raw_state == "HIGH_MISS_RISK"
        and (survival_prob < 0.30 or usable_margin < 0.0)
    ):
        state = "MISSED_REROUTE_ACTIVE"

    hysteresis_transition = prev is not None and prev != state

    fallbacks = onward_options_for(j_code, inp.destination_code)

    # Honest Indian Railways TDR / refund rule calculation (deterministic, never LLM-invented)
    estimated_total_delay = inp.reported_delay_min + unreported_fog_drag
    if inp.linked_pnr:
        tdr_guidance = (
            "Linked connecting-PNR ticket: file TDR on IRCTC / station counter within 3 hours of "
            f"actual arrival of {inp.leg1_train_no} at {j_code} for full unused-leg refund due to missed connection."
        )
    elif estimated_total_delay >= 180.0:
        tdr_guidance = (
            f"Separate PNRs, but {inp.leg1_train_no} projected delay exceeds 3 hours ({estimated_total_delay:.0f}m): "
            "eligible for 3h+ late-running TDR only BEFORE boarding; for separate Leg-2 PNR, cancel before chart/4h window."
        )
    else:
        tdr_guidance = (
            "Separate (unlinked) PNRs: Indian Railways missed-connection full TDR refund applies ONLY to "
            f"linked connecting PNRs. If abandoning {inp.leg2_train_no}, cancel on IRCTC immediately to minimize clerkage loss."
        )

    if state == "TELEMETRY_STALE" or telemetry_trust == "UNTRUSTED_STALE":
        headline = (
            f"Do NOT rely on {naive_buffer:.0f}m app buffer — last sighting is {sighting_age:.0f}m old. "
            f"Keep fallback options at {junction.name} ready via Foot-Overbridge only."
        )
    elif state in ("MISSED_REROUTE_ACTIVE", "HIGH_MISS_RISK"):
        fb_label = (
            f"Next verified onward: {fallbacks[0]['train_no']} {fallbacks[0]['train_name']} (Pf {fallbacks[0]['platform']})"
            if fallbacks
            else "Check enquiry counter on Platform 1"
        )
        headline = (
            f"High miss risk ({round((1.0 - survival_prob) * 100)}%) at {junction.name} — "
            f"Pf {inp.arrival_platform}→Pf {inp.departure_platform} FOB walk needs {transfer_min:.0f}m plus "
            f"{unreported_fog_drag:.0f}m fog drag. Do NOT rush stairs or cross tracks. {fb_label}."
        )
    elif state == "BUFFER_SHRINKING":
        headline = (
            f"Tight transfer ({survival_prob * 100:.0f}% survival) at {junction.name} — "
            f"position near coach door before arrival and use Foot-Overbridge Pf {inp.arrival_platform}→Pf {inp.departure_platform} ({transfer_min:.0f}m walk)."
        )
    else:
        headline = (
            f"Connection holds ({survival_prob * 100:.0f}% survival, +{usable_margin:.0f}m net margin after "
            f"{transfer_min:.0f}m Pf {inp.arrival_platform}→Pf {inp.departure_platform} walk)."
        )

    return SurvivalVerdict(
        junction_code=j_code,
        junction_name=junction.name,
        destination_code=inp.destination_code.upper(),
        fog_band=fog_band,
        visibility_m=round(float(inp.visibility_m), 1),
        naive_app_buffer_min=naive_buffer,
        unreported_fog_drag_min=unreported_fog_drag,
        transfer_walk_min=transfer_min,
        expected_usable_margin_min=usable_margin,
        p10_margin_min=p10_margin,
        p90_margin_min=p90_margin,
        uncertainty_sigma_min=sigma,
        survival_probability=survival_prob,
        telemetry_trust=telemetry_trust,
        state=state,
        hysteresis_transition=hysteresis_transition,
        action_headline=headline,
        tdr_guidance=tdr_guidance,
        verified_fallbacks=fallbacks,
        data_mode=inp.data_mode,
    )
