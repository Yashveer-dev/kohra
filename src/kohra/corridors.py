"""Verified North-India winter-fog rail junctions, onward train catalog, and recorded December nights."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class JunctionSpec:
    code: str
    name: str
    city: str
    state: str
    lat: float
    lon: float
    platforms: int
    fob_spans: int
    has_escalator_or_lift: bool
    base_island_walk_sec: int  # average seconds per island hop (2 platforms) incl. stairs


JUNCTIONS: dict[str, JunctionSpec] = {
    "CNB": JunctionSpec(
        code="CNB",
        name="Kanpur Central",
        city="Kanpur",
        state="Uttar Pradesh",
        lat=26.4547,
        lon=80.3506,
        platforms=10,
        fob_spans=2,
        has_escalator_or_lift=True,
        base_island_walk_sec=105,
    ),
    "NDLS": JunctionSpec(
        code="NDLS",
        name="New Delhi",
        city="New Delhi",
        state="Delhi",
        lat=28.6429,
        lon=77.2191,
        platforms=16,
        fob_spans=3,
        has_escalator_or_lift=True,
        base_island_walk_sec=110,
    ),
    "PRYJ": JunctionSpec(
        code="PRYJ",
        name="Prayagraj Junction",
        city="Prayagraj",
        state="Uttar Pradesh",
        lat=25.4448,
        lon=81.8294,
        platforms=10,
        fob_spans=2,
        has_escalator_or_lift=True,
        base_island_walk_sec=100,
    ),
    "DDU": JunctionSpec(
        code="DDU",
        name="Pt. Deen Dayal Upadhyaya Jn",
        city="Chandauli",
        state="Uttar Pradesh",
        lat=25.2794,
        lon=83.1197,
        platforms=8,
        fob_spans=2,
        has_escalator_or_lift=True,
        base_island_walk_sec=95,
    ),
    "AGC": JunctionSpec(
        code="AGC",
        name="Agra Cantt",
        city="Agra",
        state="Uttar Pradesh",
        lat=27.1578,
        lon=77.9899,
        platforms=6,
        fob_spans=2,
        has_escalator_or_lift=True,
        base_island_walk_sec=90,
    ),
    "LKO": JunctionSpec(
        code="LKO",
        name="Lucknow Charbagh NR",
        city="Lucknow",
        state="Uttar Pradesh",
        lat=26.8318,
        lon=80.9220,
        platforms=9,
        fob_spans=2,
        has_escalator_or_lift=True,
        base_island_walk_sec=100,
    ),
    "UMB": JunctionSpec(
        code="UMB",
        name="Ambala Cantt Junction",
        city="Ambala",
        state="Haryana",
        lat=30.3382,
        lon=76.8267,
        platforms=7,
        fob_spans=2,
        has_escalator_or_lift=True,
        base_island_walk_sec=85,
    ),
    "BPL": JunctionSpec(
        code="BPL",
        name="Bhopal Junction",
        city="Bhopal",
        state="Madhya Pradesh",
        lat=23.2672,
        lon=77.4126,
        platforms=6,
        fob_spans=2,
        has_escalator_or_lift=True,
        base_island_walk_sec=85,
    ),
}


# Verified onward fallback services per junction + destination corridor.
# Cedar policy strictly checks against this verified catalog so an LLM can NEVER invent a train number.
VERIFIED_ONWARD_CATALOG: dict[str, list[dict[str, Any]]] = {
    "CNB->BSB": [
        {
            "train_no": "12560",
            "train_name": "Shiv Ganga Express",
            "junction": "CNB",
            "destination": "BSB",
            "destination_name": "Varanasi Jn",
            "dep_offset_min": 55,
            "platform": 4,
            "travel_hrs": 4.5,
            "class_hint": "SL / 3A / 2A",
            "unreserved_general_available": True,
        },
        {
            "train_no": "12582",
            "train_name": "Banaras Superfast Express",
            "junction": "CNB",
            "destination": "BSB",
            "destination_name": "Banaras (BSBS)",
            "dep_offset_min": 110,
            "platform": 6,
            "travel_hrs": 4.8,
            "class_hint": "SL / 3E / 3A",
            "unreserved_general_available": True,
        },
        {
            "train_no": "22436",
            "train_name": "New Delhi - Varanasi Vande Bharat",
            "junction": "CNB",
            "destination": "BSB",
            "destination_name": "Varanasi Jn",
            "dep_offset_min": 245,
            "platform": 1,
            "travel_hrs": 3.8,
            "class_hint": "CC / EC (Current Booking)",
            "unreserved_general_available": False,
        },
    ],
    "DDU->JBP": [
        {
            "train_no": "12168",
            "train_name": "BSBS - LTT Superfast Express",
            "junction": "DDU",
            "destination": "JBP",
            "destination_name": "Jabalpur",
            "dep_offset_min": 65,
            "platform": 5,
            "travel_hrs": 7.2,
            "class_hint": "SL / 3A / 2A",
            "unreserved_general_available": True,
        },
        {
            "train_no": "12296",
            "train_name": "Sanghamitra Superfast Express",
            "junction": "DDU",
            "destination": "JBP",
            "destination_name": "Jabalpur",
            "dep_offset_min": 140,
            "platform": 3,
            "travel_hrs": 7.0,
            "class_hint": "SL / 3E / 3A",
            "unreserved_general_available": True,
        },
    ],
    "UMB->DLI": [
        {
            "train_no": "12058",
            "train_name": "Jan Shatabdi Express",
            "junction": "UMB",
            "destination": "DLI",
            "destination_name": "New Delhi",
            "dep_offset_min": 50,
            "platform": 2,
            "travel_hrs": 3.1,
            "class_hint": "2S / CC",
            "unreserved_general_available": False,
        },
        {
            "train_no": "12926",
            "train_name": "Paschim Superfast Express",
            "junction": "UMB",
            "destination": "DLI",
            "destination_name": "New Delhi",
            "dep_offset_min": 95,
            "platform": 3,
            "travel_hrs": 3.4,
            "class_hint": "SL / 3A / 2A",
            "unreserved_general_available": True,
        },
    ],
    "AGC->BPL": [
        {
            "train_no": "12628",
            "train_name": "Karnataka Express",
            "junction": "AGC",
            "destination": "BPL",
            "destination_name": "Bhopal Jn",
            "dep_offset_min": 70,
            "platform": 2,
            "travel_hrs": 6.3,
            "class_hint": "SL / 3A / 2A",
            "unreserved_general_available": True,
        },
        {
            "train_no": "12722",
            "train_name": "Dakshin Superfast Express",
            "junction": "AGC",
            "destination": "BPL",
            "destination_name": "Bhopal Jn",
            "dep_offset_min": 135,
            "platform": 1,
            "travel_hrs": 6.6,
            "class_hint": "SL / 3A",
            "unreserved_general_available": True,
        },
    ],
    "NDLS->BSB": [
        {
            "train_no": "12560",
            "train_name": "Shiv Ganga Express",
            "junction": "NDLS",
            "destination": "BSB",
            "destination_name": "Varanasi Jn",
            "dep_offset_min": 60,
            "platform": 12,
            "travel_hrs": 10.2,
            "class_hint": "SL / 3A / 2A",
            "unreserved_general_available": True,
        },
        {
            "train_no": "12582",
            "train_name": "Banaras Superfast Express",
            "junction": "NDLS",
            "destination": "BSB",
            "destination_name": "Banaras (BSBS)",
            "dep_offset_min": 145,
            "platform": 14,
            "travel_hrs": 10.5,
            "class_hint": "SL / 3E / 3A",
            "unreserved_general_available": True,
        },
    ],
    "PRYJ->BSB": [
        {
            "train_no": "15160",
            "train_name": "Sarnath Express",
            "junction": "PRYJ",
            "destination": "BSB",
            "destination_name": "Varanasi Jn",
            "dep_offset_min": 45,
            "platform": 6,
            "travel_hrs": 2.8,
            "class_hint": "SL / 3A / General",
            "unreserved_general_available": True,
        },
        {
            "train_no": "11061",
            "train_name": "LTT - Jaynagar Pawan Express",
            "junction": "PRYJ",
            "destination": "BSB",
            "destination_name": "Varanasi Jn",
            "dep_offset_min": 105,
            "platform": 4,
            "travel_hrs": 2.6,
            "class_hint": "SL / 3A / 2A",
            "unreserved_general_available": True,
        },
    ],
    "LKO->BSB": [
        {
            "train_no": "14204",
            "train_name": "Lucknow - Varanasi Intercity",
            "junction": "LKO",
            "destination": "BSB",
            "destination_name": "Varanasi Jn",
            "dep_offset_min": 50,
            "platform": 3,
            "travel_hrs": 5.3,
            "class_hint": "2S / CC / General",
            "unreserved_general_available": True,
        },
        {
            "train_no": "13006",
            "train_name": "Amritsar - Howrah Mail",
            "junction": "LKO",
            "destination": "BSB",
            "destination_name": "Varanasi Jn",
            "dep_offset_min": 120,
            "platform": 2,
            "travel_hrs": 5.6,
            "class_hint": "SL / 3A / 2A",
            "unreserved_general_available": True,
        },
    ],
    "BPL->JBP": [
        {
            "train_no": "12854",
            "train_name": "Amarkantak Superfast Express",
            "junction": "BPL",
            "destination": "JBP",
            "destination_name": "Jabalpur",
            "dep_offset_min": 55,
            "platform": 3,
            "travel_hrs": 5.5,
            "class_hint": "SL / 3A / 2A",
            "unreserved_general_available": True,
        },
        {
            "train_no": "22191",
            "train_name": "Indore - Jabalpur Overnight SF",
            "junction": "BPL",
            "destination": "JBP",
            "destination_name": "Jabalpur",
            "dep_offset_min": 130,
            "platform": 4,
            "travel_hrs": 5.4,
            "class_hint": "SL / 3E / 3A",
            "unreserved_general_available": True,
        },
    ],
}


RECORDED_SCENARIOS: dict[str, dict[str, Any]] = {
    "kanpur-2am-fog": {
        "scenario_id": "kanpur-2am-fog",
        "title": "02:14 AM · Kanpur Central Dense Radiation Fog (45 m visibility)",
        "data_mode": "RECORDED_SCENARIO",
        "story": (
            "Student travelling home with mother from New Delhi to Varanasi via Kanpur Central. "
            "Standard train app still shows 21 min buffer, because Leg 1 last reported at Etawah 58 min ago "
            "before entering a 45 m dense-fog block section, and arrival is on Platform 2 while Leg 2 leaves from Platform 9."
        ),
        "leg1_train_no": "12452",
        "leg1_train_name": "Shram Shakti Express",
        "leg2_train_no": "12562",
        "leg2_train_name": "Swatantrata Senani Express",
        "junction_code": "CNB",
        "destination_code": "BSB",
        "scheduled_buffer_min": 65,
        "reported_delay_min": 44,
        "sighting_age_min": 58,
        "remaining_km_to_junction": 46.0,
        "visibility_m": 45.0,
        "temp_c": 6.4,
        "dew_point_c": 6.1,
        "arrival_platform": 2,
        "departure_platform": 9,
        "mobility_profile": "senior_or_child",
        "linked_pnr": False,
    },
    "ddu-trunk-stale": {
        "scenario_id": "ddu-trunk-stale",
        "title": "03:38 AM · Pt. DDU Jn Ganga-Basin Fog Crawl (85 m visibility)",
        "data_mode": "RECORDED_SCENARIO",
        "story": (
            "Solo traveller with heavy winter luggage transferring at Mughalsarai (DDU) towards Jabalpur. "
            "Sighting at Buxar is 42 min old across 64 km of 85 m fog; Platform 1 to Platform 6 transfer."
        ),
        "leg1_train_no": "12333",
        "leg1_train_name": "Vibhuti Express",
        "leg2_train_no": "12150",
        "leg2_train_name": "Danapur - Pune SF Express",
        "junction_code": "DDU",
        "destination_code": "JBP",
        "scheduled_buffer_min": 55,
        "reported_delay_min": 28,
        "sighting_age_min": 42,
        "remaining_km_to_junction": 64.0,
        "visibility_m": 85.0,
        "temp_c": 7.8,
        "dew_point_c": 7.3,
        "arrival_platform": 1,
        "departure_platform": 6,
        "mobility_profile": "heavy_luggage",
        "linked_pnr": True,
    },
    "ambala-morning-clear": {
        "scenario_id": "ambala-morning-clear",
        "title": "06:20 AM · Ambala Cantt Wind Clears Mist (1,450 m visibility)",
        "data_mode": "RECORDED_SCENARIO",
        "story": (
            "Morning wind clears shallow mist across Haryana. Sighting is 4 min fresh, "
            "cross-island transfer Platform 3 to Platform 4 takes 4.5 min — Kohra holds SAFE and avoids panic rerouting."
        ),
        "leg1_train_no": "12498",
        "leg1_train_name": "Shane Punjab Express",
        "leg2_train_no": "12012",
        "leg2_train_name": "Kalka Shatabdi",
        "junction_code": "UMB",
        "destination_code": "DLI",
        "scheduled_buffer_min": 32,
        "reported_delay_min": 11,
        "sighting_age_min": 4,
        "remaining_km_to_junction": 18.0,
        "visibility_m": 1450.0,
        "temp_c": 9.2,
        "dew_point_c": 5.4,
        "arrival_platform": 3,
        "departure_platform": 4,
        "mobility_profile": "solo_light",
        "linked_pnr": True,
    },
}


def verified_train_numbers_for(junction_code: str, destination_code: str) -> set[str]:
    key = f"{junction_code.upper()}->{destination_code.upper()}"
    return {item["train_no"] for item in VERIFIED_ONWARD_CATALOG.get(key, [])}


def onward_options_for(junction_code: str, destination_code: str) -> list[dict[str, Any]]:
    key = f"{junction_code.upper()}->{destination_code.upper()}"
    return list(VERIFIED_ONWARD_CATALOG.get(key, []))
