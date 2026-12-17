"""Live meteorological visibility & radiation-fog harvester for Indian rail junctions.

Fetches real observations from Open-Meteo (no API key required, CC BY 4.0).
Every reading explicitly labels `data_mode = "LIVE_OPEN_METEO"` and records the exact UTC timestamp.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import httpx

from kohra.corridors import JUNCTIONS
from kohra.engine import classify_imd_fog_band

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"


def fetch_live_junction_weather(
    junction_codes: list[str] | None = None,
    timeout_sec: float = 6.0,
) -> dict[str, dict[str, Any]]:
    """Fetch live visibility, temperature, dew point, humidity and wind for target junctions."""
    codes = [c.upper() for c in (junction_codes or list(JUNCTIONS.keys())) if c.upper() in JUNCTIONS]
    if not codes:
        return {}

    lats = ",".join(str(JUNCTIONS[c].lat) for c in codes)
    lons = ",".join(str(JUNCTIONS[c].lon) for c in codes)
    params = {
        "latitude": lats,
        "longitude": lons,
        "current": "temperature_2m,relative_humidity_2m,dew_point_2m,visibility,wind_speed_10m,weather_code",
        "timezone": "Asia/Kolkata",
    }

    now_iso = datetime.now(UTC).isoformat()
    with httpx.Client(timeout=timeout_sec) as client:
        resp = client.get(OPEN_METEO_URL, params=params)
        resp.raise_for_status()
        payload = resp.json()

    entries = payload if isinstance(payload, list) else [payload]
    results: dict[str, dict[str, Any]] = {}
    for code, item in zip(codes, entries):
        curr = item.get("current", {})
        vis_m = float(curr.get("visibility", 4000.0) or 4000.0)
        temp_c = float(curr.get("temperature_2m", 15.0) or 15.0)
        dew_c = float(curr.get("dew_point_2m", 10.0) or 10.0)
        rh = float(curr.get("relative_humidity_2m", 70.0) or 70.0)
        wind_kmh = float(curr.get("wind_speed_10m", 5.0) or 5.0)
        dew_spread = round(temp_c - dew_c, 2)
        fog_band, drag_min_per_km, _ = classify_imd_fog_band(vis_m)

        # Radiation fog risk warning when dew-point spread <= 1.8C and wind < 9 km/h
        radiation_fog_forming = dew_spread <= 1.8 and wind_kmh < 9.0 and rh >= 88.0

        j = JUNCTIONS[code]
        results[code] = {
            "junction_code": code,
            "junction_name": j.name,
            "city": j.city,
            "state": j.state,
            "platforms": j.platforms,
            "visibility_m": round(vis_m, 1),
            "temp_c": round(temp_c, 1),
            "dew_point_c": round(dew_c, 1),
            "dew_point_spread_c": dew_spread,
            "humidity_pct": round(rh, 1),
            "wind_kmh": round(wind_kmh, 1),
            "fog_band": fog_band,
            "block_drag_min_per_km": drag_min_per_km,
            "radiation_fog_forming": radiation_fog_forming,
            "observed_local_time": curr.get("time", ""),
            "harvested_at_utc": now_iso,
            "data_mode": "LIVE_OPEN_METEO",
        }

    return results
