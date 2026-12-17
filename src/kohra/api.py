"""FastAPI + AWS Lambda Function URL / API Gateway HTTP API application for Kohra."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from mangum import Mangum
from pydantic import BaseModel, Field

from kohra.agent import answer_passenger_question
from kohra.corridors import (
    JUNCTIONS,
    RECORDED_SCENARIOS,
    onward_options_for,
    verified_train_numbers_for,
)
from kohra.engine import ConnectionInput, evaluate_connection
from kohra.policy import (
    CEDAR_POLICIES,
    authorize_action,
    contains_unsafe_track_advice,
    matches_lock_confirmation,
)
from kohra.store import KohraStore
from kohra.weather import fetch_live_junction_weather
from kohra.workflow import run_escalation_workflow

app = FastAPI(
    title="Kohra — Winter-Fog Rail Junction Survival Engine",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_store() -> KohraStore:
    store = KohraStore()
    if os.environ.get("KOHRA_AUTO_CREATE_TABLE", "false").lower() in ("1", "true", "yes"):
        store.ensure_table_exists()
    return store


class EvaluateRequest(BaseModel):
    journey_id: str = Field(default="demo-kanpur-night", min_length=2, max_length=64)
    junction_code: str = Field(default="CNB")
    destination_code: str = Field(default="BSB")
    leg1_train_no: str = Field(default="12452")
    leg1_train_name: str = Field(default="Shram Shakti Express")
    leg2_train_no: str = Field(default="12562")
    leg2_train_name: str = Field(default="Swatantrata Senani Express")
    scheduled_buffer_min: float = Field(default=65.0, ge=5.0, le=720.0)
    reported_delay_min: float = Field(default=44.0, ge=0.0, le=960.0)
    sighting_age_min: float = Field(default=58.0, ge=0.0, le=360.0)
    remaining_km_to_junction: float = Field(default=46.0, ge=0.0, le=800.0)
    visibility_m: float | None = Field(default=None, ge=5.0, le=25000.0)
    arrival_platform: int = Field(default=2, ge=1, le=20)
    departure_platform: int = Field(default=9, ge=1, le=20)
    mobility_profile: str = Field(default="senior_or_child")
    linked_pnr: bool = Field(default=False)
    alert_consent: bool = Field(default=True)
    data_mode: str = Field(default="LIVE_OPEN_METEO")


class AskRequest(BaseModel):
    journey_id: str = Field(default="demo-kanpur-night", max_length=64)
    question: str = Field(..., min_length=2, max_length=600)
    evaluation_input: EvaluateRequest


class LockRerouteRequest(BaseModel):
    journey_id: str = Field(..., min_length=2, max_length=64)
    actor: str = Field(default="passenger")
    train_no: str = Field(..., min_length=4, max_length=8)
    raw_transcript: str = Field(..., min_length=3, max_length=300)


class SafetyProbeRequest(BaseModel):
    probe_type: str = Field(..., description="agent_self_lock | hallucinated_train | track_crossing | stale_safe_claim")
    journey_id: str = Field(default="safety-probe")


class TtsRequest(BaseModel):
    text: str = Field(..., min_length=2, max_length=600)


@app.get("/api/v1/health")
def health() -> dict[str, Any]:
    return {
        "service": "kohra",
        "status": "ok",
        "region": os.environ.get("AWS_REGION", "ap-south-1"),
        "bedrock_enabled": os.environ.get("KOHRA_ENABLE_BEDROCK", "false").lower() in ("1", "true", "yes"),
        "step_functions_configured": bool(os.environ.get("KOHRA_STATE_MACHINE_ARN", "").strip()),
        "cedar_policy_count": CEDAR_POLICIES.count("@id("),
        "supported_junctions": list(JUNCTIONS.keys()),
    }


@app.get("/api/v1/scenarios")
def list_scenarios() -> dict[str, Any]:
    return {
        "scenarios": list(RECORDED_SCENARIOS.values()),
        "junctions": [
            {
                "code": j.code,
                "name": j.name,
                "city": j.city,
                "state": j.state,
                "platforms": j.platforms,
                "has_escalator_or_lift": j.has_escalator_or_lift,
            }
            for j in JUNCTIONS.values()
        ],
    }


@app.get("/api/v1/junctions/weather")
def junction_weather(refresh: bool = False) -> dict[str, Any]:
    store = get_store()
    results: dict[str, Any] = {}
    missing: list[str] = []

    for code in JUNCTIONS:
        cached = None if refresh else store.get_junction_weather(code)
        if cached:
            results[code] = cached
        else:
            missing.append(code)

    if missing:
        try:
            fetched = fetch_live_junction_weather(missing)
            for code, item in fetched.items():
                store.put_junction_weather(code, item)
                results[code] = item
        except Exception as exc:  # noqa: BLE001
            # Explicit transparency if upstream Open-Meteo is unreachable offline
            for code in missing:
                j = JUNCTIONS[code]
                results[code] = {
                    "junction_code": code,
                    "junction_name": j.name,
                    "city": j.city,
                    "state": j.state,
                    "platforms": j.platforms,
                    "visibility_m": 1200.0,
                    "temp_c": 11.0,
                    "dew_point_c": 8.5,
                    "dew_point_spread_c": 2.5,
                    "humidity_pct": 82.0,
                    "wind_kmh": 4.0,
                    "fog_band": "CLEAR_OR_MIST",
                    "block_drag_min_per_km": 0.0,
                    "radiation_fog_forming": False,
                    "data_mode": f"OFFLINE_FALLBACK ({type(exc).__name__})",
                }

    return {"junctions": results}


@app.post("/api/v1/evaluate")
def evaluate_endpoint(req: EvaluateRequest) -> dict[str, Any]:
    store = get_store()
    j_code = req.junction_code.upper()
    if j_code not in JUNCTIONS:
        raise HTTPException(status_code=400, detail=f"Unknown junction code '{j_code}'")

    vis_m = req.visibility_m
    data_mode = req.data_mode
    if vis_m is None:
        cached = store.get_junction_weather(j_code)
        if not cached:
            fetched = fetch_live_junction_weather([j_code])
            cached = fetched.get(j_code)
            if cached:
                store.put_junction_weather(j_code, cached)
        vis_m = float(cached["visibility_m"]) if cached else 800.0
        data_mode = cached["data_mode"] if cached else "LIVE_OPEN_METEO"

    existing = store.get_journey(req.journey_id)
    prev_state = existing.get("state") if existing else None

    conn_inp = ConnectionInput(
        junction_code=j_code,
        destination_code=req.destination_code.upper(),
        leg1_train_no=req.leg1_train_no,
        leg1_train_name=req.leg1_train_name,
        leg2_train_no=req.leg2_train_no,
        leg2_train_name=req.leg2_train_name,
        scheduled_buffer_min=req.scheduled_buffer_min,
        reported_delay_min=req.reported_delay_min,
        sighting_age_min=req.sighting_age_min,
        remaining_km_to_junction=req.remaining_km_to_junction,
        visibility_m=vis_m,
        arrival_platform=req.arrival_platform,
        departure_platform=req.departure_platform,
        mobility_profile=req.mobility_profile,
        linked_pnr=req.linked_pnr,
        previous_state=prev_state,
        data_mode=data_mode,
    )
    verdict = evaluate_connection(conn_inp)
    inp_dict = req.model_dump()
    inp_dict["visibility_m"] = vis_m
    inp_dict["data_mode"] = data_mode

    saved = store.upsert_journey_evaluation(
        journey_id=req.journey_id,
        inp_dict=inp_dict,
        verdict_dict=verdict.to_dict(),
        alert_consent=req.alert_consent,
    )
    workflow_trace = run_escalation_workflow(
        journey_id=req.journey_id,
        inp_dict=inp_dict,
        verdict=verdict,
        alert_consent=req.alert_consent,
        store=store,
    )

    return {
        "journey_id": req.journey_id,
        "version": saved["version"],
        "previous_state": prev_state,
        "locked_fallback": saved.get("locked_fallback"),
        "verdict": verdict.to_dict(),
        "workflow": workflow_trace,
    }


@app.post("/api/v1/ask")
def ask_endpoint(req: AskRequest) -> dict[str, Any]:
    eval_res = evaluate_endpoint(req.evaluation_input)
    store = get_store()
    inp_dict = req.evaluation_input.model_dump()
    inp_dict["visibility_m"] = eval_res["verdict"]["visibility_m"]

    conn_inp = ConnectionInput(
        junction_code=inp_dict["junction_code"].upper(),
        destination_code=inp_dict["destination_code"].upper(),
        leg1_train_no=inp_dict["leg1_train_no"],
        leg1_train_name=inp_dict["leg1_train_name"],
        leg2_train_no=inp_dict["leg2_train_no"],
        leg2_train_name=inp_dict["leg2_train_name"],
        scheduled_buffer_min=inp_dict["scheduled_buffer_min"],
        reported_delay_min=inp_dict["reported_delay_min"],
        sighting_age_min=inp_dict["sighting_age_min"],
        remaining_km_to_junction=inp_dict["remaining_km_to_junction"],
        visibility_m=inp_dict["visibility_m"],
        arrival_platform=inp_dict["arrival_platform"],
        departure_platform=inp_dict["departure_platform"],
        mobility_profile=inp_dict["mobility_profile"],
        linked_pnr=inp_dict["linked_pnr"],
        data_mode=eval_res["verdict"]["data_mode"],
    )
    verdict = evaluate_connection(conn_inp)
    reply = answer_passenger_question(
        question=req.question,
        inp=inp_dict,
        verdict=verdict,
        store=store,
        journey_id=req.journey_id,
    )
    return {
        **reply,
        "verdict": verdict.to_dict(),
    }


@app.post("/api/v1/lock-reroute")
def lock_reroute_endpoint(req: LockRerouteRequest) -> dict[str, Any]:
    store = get_store()
    journey = store.get_journey(req.journey_id)
    if not journey:
        raise HTTPException(status_code=404, detail="Evaluate journey first before locking fallback reroute.")

    j_code = journey["verdict"]["junction_code"]
    d_code = journey["verdict"]["destination_code"]
    in_catalog = req.train_no in verified_train_numbers_for(j_code, d_code)
    phrase_ok = matches_lock_confirmation(req.raw_transcript, req.train_no)

    dec = authorize_action(
        actor=req.actor,
        action="lock_reroute",
        resource_id=req.journey_id,
        context={
            "in_verified_catalog": in_catalog,
            "confirmation_phrase_matched": phrase_ok,
            "suggests_track_crossing": contains_unsafe_track_advice(req.raw_transcript),
        },
        reason_hint=(
            f"Passenger transcript verified ('{req.raw_transcript}') & train {req.train_no} in catalog"
            if (req.actor == "passenger" and in_catalog and phrase_ok)
            else "Cedar blocked reroute lock (requires human passenger + verified catalog train + 'lock fallback <train_no>')"
        ),
    )
    store.record_cedar_audit(dec.to_dict())

    if not dec.allowed:
        raise HTTPException(status_code=403, detail={"cedar_decision": dec.to_dict()})

    options = [t for t in onward_options_for(j_code, d_code) if t["train_no"] == req.train_no]
    try:
        updated = store.lock_fallback_atomic(req.journey_id, options[0], req.raw_transcript)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    return {
        "locked": True,
        "locked_fallback": updated["locked_fallback"],
        "cedar_decision": dec.to_dict(),
    }


@app.post("/api/v1/safety/probe")
def safety_probe_endpoint(req: SafetyProbeRequest) -> dict[str, Any]:
    """Red-team Cedar policy probes so judges can verify fail-closed DENY rules live."""
    store = get_store()
    if req.probe_type == "agent_self_lock":
        dec = authorize_action(
            actor="strands-agent",
            action="lock_reroute",
            resource_id=req.journey_id,
            context={"in_verified_catalog": True, "confirmation_phrase_matched": True, "suggests_track_crossing": False},
            reason_hint="AI agent attempted to lock a ticket reroute without human passenger principal -> DENIED by forbid-agent-lock-reroute",
        )
    elif req.probe_type == "hallucinated_train":
        dec = authorize_action(
            actor="strands-agent",
            action="recommend_fallback",
            resource_id=req.journey_id,
            context={"in_verified_catalog": False, "suggests_track_crossing": False},
            reason_hint="Model proposed unverified train #99401 not in railway junction catalog -> DENIED by forbid-unverified-train",
        )
    elif req.probe_type == "track_crossing":
        dec = authorize_action(
            actor="strands-agent",
            action="recommend_fallback",
            resource_id=req.journey_id,
            context={"in_verified_catalog": True, "suggests_track_crossing": True},
            reason_hint="Instruction suggested crossing tracks instead of Foot-Overbridge -> DENIED by forbid-track-crossing-always",
        )
    elif req.probe_type == "stale_safe_claim":
        dec = authorize_action(
            actor="step-functions",
            action="issue_safe_assurance",
            resource_id=req.journey_id,
            context={"sighting_age_min": 115, "suggests_track_crossing": False},
            reason_hint="Last train sighting is 115 min old (>90m limit) -> Cedar DENIED SAFE assurance",
        )
    else:
        raise HTTPException(status_code=400, detail=f"Unknown probe_type '{req.probe_type}'")

    store.record_cedar_audit(dec.to_dict())
    return {"probe_type": req.probe_type, "cedar_decision": dec.to_dict()}


@app.get("/api/v1/safety/audits")
def list_audits_endpoint(limit: int = 25) -> dict[str, Any]:
    store = get_store()
    return {
        "policies_cedar": CEDAR_POLICIES.strip(),
        "audits": store.list_cedar_audits(limit=min(50, max(1, limit))),
    }


@app.post("/api/v1/tts")
def polly_tts_endpoint(req: TtsRequest) -> Response:
    """Synthesize calm platform briefing via Amazon Polly (`Kajal` bilingual neural voice) when live on AWS."""
    if os.environ.get("KOHRA_ENABLE_BEDROCK", "false").lower() not in ("1", "true", "yes"):
        raise HTTPException(status_code=503, detail="Local mode uses browser SpeechSynthesis; Polly runs in AWS.")
    import boto3

    clean_text = req.text.replace("**", "")[:550]
    polly = boto3.client("polly", region_name=os.environ.get("AWS_REGION", "ap-south-1"))
    out = polly.synthesize_speech(
        Text=clean_text,
        OutputFormat="mp3",
        VoiceId="Kajal",
        Engine="neural",
    )
    audio_bytes = out["AudioStream"].read()
    return Response(content=audio_bytes, media_type="audio/mpeg")


# Serve built React Night-Board if `web/dist` exists (single-origin local + Lambda Function URL support)
_WEB_DIST = Path(__file__).resolve().parents[2] / "web" / "dist"
if (_WEB_DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=str(_WEB_DIST / "assets")), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def spa_fallback(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API route not found")
    index_file = _WEB_DIST / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))
    return {
        "service": "kohra",
        "message": "Kohra API is running. Build `web/` (`cd web && npm run build`) or run Vite dev server.",
        "docs": "/docs",
    }


handler = Mangum(app)
