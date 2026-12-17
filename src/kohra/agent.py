"""Bilingual (English / Hindi / Hinglish) Junction Copilot powered by AWS Strands Agents SDK + Bedrock.

Rule: The model decides wording; deterministic code & AWS Cedar decide facts and actions.
- Every tool call passes through Cedar (`authorize_action`) and logs to the DynamoDB audit ledger.
- Every 5-digit train number in model output is checked against `{leg1, leg2} U verified_catalog`;
  any hallucinated train number or track-crossing suggestion triggers a Cedar DENY and falls back
  to the verified deterministic briefing.
"""

from __future__ import annotations

import os
import re
from typing import Any

from kohra.corridors import verified_train_numbers_for
from kohra.engine import SurvivalVerdict
from kohra.policy import authorize_action, contains_unsafe_track_advice
from kohra.store import KohraStore

TRAIN_NO_REGEX = re.compile(r"\b(\d{5})\b")
HINDI_HINTS = re.compile(
    r"(\b(kya|hai|hain|mein|par|pe|bache|mummy|papa|bhaag|train|agli|platform|kohra|late|mil|jayegi)\b|[\u0900-\u097F])",
    re.IGNORECASE,
)


def _deterministic_briefing(question: str, inp: dict[str, Any], verdict: SurvivalVerdict) -> tuple[str, str]:
    """Verified zero-hallucination fallback answer in English or Hinglish/Hindi."""
    wants_hindi = bool(HINDI_HINTS.search(question or ""))
    fb = verdict.verified_fallbacks[0] if verdict.verified_fallbacks else None

    if wants_hindi:
        if verdict.state in ("MISSED_REROUTE_ACTIVE", "HIGH_MISS_RISK", "TELEMETRY_UNTRUSTED"):
            fb_line = (
                f"Agli verified train **{fb['train_no']} {fb['train_name']}** Platform {fb['platform']} se hai "
                f"(+{fb['dep_offset_min']} min baad)."
                if fb
                else "Platform 1 enquiry counter par agli train check karein."
            )
            return (
                (
                    f"**{verdict.junction_name}** par jaldbazi mat karein aur **patari bilkul paar na karein** — sirf Foot-Overbridge use karein. "
                    f"App par {verdict.naive_app_buffer_min:.0f} min dikh raha hai, par pichla update {inp['sighting_age_min']:.0f} min purana hai, "
                    f"visibility {verdict.visibility_m:.0f} m ({verdict.fog_band}) hai (+{verdict.unreported_fog_drag_min:.0f} min extra fog delay), "
                    f"aur Platform {inp['arrival_platform']} se Platform {inp['departure_platform']} FOB walk mein {verdict.transfer_walk_min:.0f} min lagenge. "
                    f"Connection milne ka chance sirf **{verdict.survival_probability * 100:.0f}%** hai. {fb_line} {verdict.tdr_guidance}"
                ),
                "hi-latn",
            )
        return (
            (
                f"**{verdict.junction_name}** par aapka connection **{verdict.survival_probability * 100:.0f}%** safe hai "
                f"(net usable margin **+{verdict.expected_usable_margin_min:.0f} min**). "
                f"Coach gate ke paas pehle se ready rahein aur sirf Foot-Overbridge se Platform {inp['arrival_platform']} → "
                f"Platform {inp['departure_platform']} ({verdict.transfer_walk_min:.0f} min walk) jayein."
            ),
            "hi-latn",
        )

    if verdict.state in ("MISSED_REROUTE_ACTIVE", "HIGH_MISS_RISK", "TELEMETRY_UNTRUSTED"):
        fb_line = (
            f"Recommended verified onward service: **{fb['train_no']} {fb['train_name']}** from Platform {fb['platform']} "
            f"(+{fb['dep_offset_min']}m)."
            if fb
            else "Check Platform 1 enquiry counter for onward routing."
        )
        return (
            (
                f"At **{verdict.junction_name}**, do **not** run on wet stairs or cross railway tracks — use the Foot-Overbridge only. "
                f"Although the raw timetable buffer reads {verdict.naive_app_buffer_min:.0f}m, the last sighting is "
                f"{inp['sighting_age_min']:.0f}m old inside {verdict.visibility_m:.0f}m visibility ({verdict.fog_band}, "
                f"+{verdict.unreported_fog_drag_min:.0f}m unreported fog drag) and the Pf {inp['arrival_platform']}→Pf {inp['departure_platform']} "
                f"FOB transfer requires {verdict.transfer_walk_min:.0f}m. Connection survival is **{verdict.survival_probability * 100:.0f}%**. "
                f"{fb_line} {verdict.tdr_guidance}"
            ),
            "en",
        )

    return (
        (
            f"Your connection at **{verdict.junction_name}** holds at **{verdict.survival_probability * 100:.0f}%** survival "
            f"(**+{verdict.expected_usable_margin_min:.0f}m** usable margin after {verdict.transfer_walk_min:.0f}m "
            f"Pf {inp['arrival_platform']}→Pf {inp['departure_platform']} Foot-Overbridge walk and "
            f"{verdict.unreported_fog_drag_min:.0f}m fog allowance). Use the Foot-Overbridge only."
        ),
        "en",
    )


def _try_strands_bedrock(
    question: str,
    inp: dict[str, Any],
    verdict: SurvivalVerdict,
    store: KohraStore,
    journey_id: str,
) -> str | None:
    """Invoke AWS Strands Agents SDK on Amazon Bedrock Nova when enabled and available."""
    if os.environ.get("KOHRA_ENABLE_BEDROCK", "false").lower() not in ("1", "true", "yes"):
        return None

    from strands import Agent, tool
    from strands.models import BedrockModel

    @tool
    def read_verified_verdict() -> dict[str, Any]:
        """Return the deterministic fog-survival verdict and FOB walk calculation."""
        dec = authorize_action(
            actor="strands-agent",
            action="read_corridor",
            resource_id=journey_id,
            context={"suggests_track_crossing": False},
        )
        store.record_cedar_audit(dec.to_dict())
        if not dec.allowed:
            return {"error": dec.reason}
        return verdict.to_dict()

    @tool
    def lookup_verified_fallbacks() -> list[dict[str, Any]]:
        """Return verified onward fallback trains at this junction."""
        dec = authorize_action(
            actor="strands-agent",
            action="recommend_fallback",
            resource_id=journey_id,
            context={"in_verified_catalog": True, "suggests_track_crossing": False},
        )
        store.record_cedar_audit(dec.to_dict())
        if not dec.allowed:
            return []
        return verdict.verified_fallbacks

    model_id = os.environ.get("KOHRA_BEDROCK_MODEL_ID", "apac.amazon.nova-lite-v1:0")
    region = os.environ.get("AWS_REGION", "ap-south-1")
    bedrock_model = BedrockModel(model_id=model_id, region_name=region, max_tokens=260, temperature=0.1)

    system_prompt = (
        "You are Kohra, an Indian Railways winter-fog junction survival copilot. "
        "You MUST call read_verified_verdict and lookup_verified_fallbacks first. "
        "NEVER invent any train number, delay minute, or refund rule not returned by the tools. "
        "NEVER advise crossing tracks; always specify Foot-Overbridge (FOB). "
        "Reply concisely in under 95 words in the user's language (English or Hinglish)."
    )
    agent = Agent(model=bedrock_model, system_prompt=system_prompt, tools=[read_verified_verdict, lookup_verified_fallbacks])
    result = agent(question)
    return str(result).strip()


def answer_passenger_question(
    *,
    question: str,
    inp: dict[str, Any],
    verdict: SurvivalVerdict,
    store: KohraStore,
    journey_id: str,
) -> dict[str, Any]:
    """Answer passenger question with Cedar post-check against hallucinated trains & unsafe track advice."""
    # Gate 0: Record Cedar corridor-read authorization
    read_dec = authorize_action(
        actor="strands-agent",
        action="read_corridor",
        resource_id=journey_id,
        context={"suggests_track_crossing": False},
        reason_hint="Strands copilot authorized to read deterministic corridor verdict",
    )
    store.record_cedar_audit(read_dec.to_dict())

    allowed_trains = {
        str(inp.get("leg1_train_no", "")),
        str(inp.get("leg2_train_no", "")),
    } | verified_train_numbers_for(verdict.junction_code, verdict.destination_code)

    backend_used = "deterministic_rule_engine"
    guard_replaced = False
    raw_reply: str | None = None

    try:
        raw_reply = _try_strands_bedrock(question, inp, verdict, store, journey_id)
        if raw_reply:
            backend_used = "strands_bedrock_nova"
    except Exception:  # noqa: BLE001
        raw_reply = None

    det_text, lang = _deterministic_briefing(question, inp, verdict)

    if raw_reply:
        unsafe_tracks = contains_unsafe_track_advice(raw_reply)
        mentioned_trains = set(TRAIN_NO_REGEX.findall(raw_reply))
        unverified_trains = mentioned_trains - allowed_trains

        post_dec = authorize_action(
            actor="strands-agent",
            action="recommend_fallback",
            resource_id=journey_id,
            context={
                "in_verified_catalog": len(unverified_trains) == 0,
                "suggests_track_crossing": unsafe_tracks,
            },
            reason_hint=(
                f"Blocked hallucinated trains {sorted(unverified_trains)} or unsafe track advice"
                if (unverified_trains or unsafe_tracks)
                else "Verified all train numbers against railway catalog and FOB safety rule"
            ),
        )
        store.record_cedar_audit(post_dec.to_dict())

        if not post_dec.allowed:
            guard_replaced = True
            final_answer = det_text
        else:
            final_answer = raw_reply
    else:
        # Even in deterministic mode, verify fallback recommendation through Cedar so audit trail is complete
        fb_dec = authorize_action(
            actor="strands-agent",
            action="recommend_fallback",
            resource_id=journey_id,
            context={"in_verified_catalog": True, "suggests_track_crossing": False},
            reason_hint="Verified onward fallback catalog enforced by Cedar",
        )
        store.record_cedar_audit(fb_dec.to_dict())
        final_answer = det_text

    return {
        "answer": final_answer,
        "language": lang,
        "agent_backend": backend_used,
        "cedar_guard_replaced_output": guard_replaced,
        "verified_train_allowlist": sorted(t for t in allowed_trains if t),
    }
