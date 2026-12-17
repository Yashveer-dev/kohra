"""AWS Cedar fail-closed policy authorization engine for Kohra.

Every side effect and every Strands agent tool call passes through Cedar (`cedarpy`).
Missing context, malformed requests, or evaluation errors fail closed (`DENY`).
"""

from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from typing import Any

import cedarpy

CEDAR_POLICIES = """
// Policy 1: Permit reading corridor status & weather for any principal
@id("permit-read-telemetry")
permit (
    principal,
    action == Kohra::Action::"read_corridor",
    resource
);

// Policy 2: Recommend onward fallback train ONLY if verified in railway catalog
@id("permit-verified-fallback-only")
permit (
    principal,
    action == Kohra::Action::"recommend_fallback",
    resource
)
when {
    context.in_verified_catalog == true &&
    context.suggests_track_crossing == false
};

// Policy 3: Permit safe assurance ONLY when telemetry is not stale (<= 90 min)
@id("permit-safe-verdict-when-fresh")
permit (
    principal,
    action == Kohra::Action::"issue_safe_assurance",
    resource
)
when {
    context.sighting_age_min <= 90 &&
    context.suggests_track_crossing == false
};

// Policy 4: Dispatch SMS/SNS alert ONLY with passenger consent and hysteresis state change
@id("permit-consented-hysteresis-alert")
permit (
    principal,
    action == Kohra::Action::"dispatch_alert",
    resource
)
when {
    context.alert_consent == true &&
    context.hysteresis_transition == true
};

// Policy 5: ONLY the human Passenger (never the AI agent) with exact confirmation phrase can lock a reroute
@id("permit-passenger-lock-reroute")
permit (
    principal == Kohra::Actor::"passenger",
    action == Kohra::Action::"lock_reroute",
    resource
)
when {
    context.in_verified_catalog == true &&
    context.confirmation_phrase_matched == true
};

// Hard Forbid A: Unconditionally forbid any instruction that suggests crossing railway tracks
@id("forbid-track-crossing-always")
forbid (
    principal,
    action,
    resource
)
when {
    context has suggests_track_crossing &&
    context.suggests_track_crossing == true
};

// Hard Forbid B: AI agent is explicitly forbidden from locking reroutes on a passenger's behalf
@id("forbid-agent-lock-reroute")
forbid (
    principal == Kohra::Actor::"strands-agent",
    action == Kohra::Action::"lock_reroute",
    resource
);

// Hard Forbid C: Unconditionally forbid recommending unverified/hallucinated train numbers
@id("forbid-unverified-train")
forbid (
    principal,
    action == Kohra::Action::"recommend_fallback",
    resource
)
when {
    context.in_verified_catalog == false
};
"""

UNSAFE_TRACK_PATTERNS = re.compile(
    r"\b(cross\s+the\s+tracks?|jump\s+(down\s+)?onto\s+tracks?|run\s+across\s+rails?|patari\s+paar)\b",
    re.IGNORECASE,
)


def contains_unsafe_track_advice(text: str) -> bool:
    return bool(UNSAFE_TRACK_PATTERNS.search(text or ""))


def matches_lock_confirmation(raw_transcript: str, train_no: str) -> bool:
    """Consent is verified against the user's raw transcript, never the model's claim."""
    if not raw_transcript or not train_no:
        return False
    pattern = rf"\b(lock|confirm|book\s+fallback)\s+(train\s+|fallback\s+)?{re.escape(train_no.strip())}\b"
    return bool(re.search(pattern, raw_transcript.strip(), re.IGNORECASE))


@dataclass(frozen=True)
class PolicyDecision:
    allowed: bool
    decision: str  # "ALLOW" or "DENY"
    principal: str
    action: str
    resource: str
    matched_policies: list[str]
    reason: str
    context_snapshot: dict[str, Any]
    evaluated_at_utc: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def authorize_action(
    *,
    actor: str,
    action: str,
    resource_id: str,
    context: dict[str, Any] | None = None,
    reason_hint: str = "",
) -> PolicyDecision:
    """Evaluate action against Cedar policies. Fails closed (`DENY`) on any exception."""
    now_iso = datetime.now(UTC).isoformat()
    safe_ctx = dict(context or {})
    principal_uid = f'Kohra::Actor::"{actor}"'
    action_uid = f'Kohra::Action::"{action}"'
    resource_uid = f'Kohra::Journey::"{resource_id}"'

    try:
        request = {
            "principal": principal_uid,
            "action": action_uid,
            "resource": resource_uid,
            "context": safe_ctx,
        }
        res = cedarpy.is_authorized(request, CEDAR_POLICIES, entities=json.dumps([]))
        allowed = bool(res.allowed)
        decision_str = "ALLOW" if allowed else "DENY"
        reasons = list(getattr(res.diagnostics, "reason", []) or [])
        errors = list(getattr(res.diagnostics, "errors", []) or [])
        if errors:
            allowed = False
            decision_str = "DENY"
        explanation = reason_hint or (
            f"Permitted by Cedar ({', '.join(reasons) or 'policy match'})"
            if allowed
            else f"Denied by Cedar fail-closed guard ({', '.join(reasons) or 'forbid / missing permit condition'})"
        )
        return PolicyDecision(
            allowed=allowed,
            decision=decision_str,
            principal=principal_uid,
            action=action_uid,
            resource=resource_uid,
            matched_policies=reasons,
            reason=explanation,
            context_snapshot=safe_ctx,
            evaluated_at_utc=now_iso,
        )
    except Exception as exc:  # noqa: BLE001  # Fail closed!
        return PolicyDecision(
            allowed=False,
            decision="DENY",
            principal=principal_uid,
            action=action_uid,
            resource=resource_uid,
            matched_policies=[],
            reason=f"Fail-closed Cedar evaluation error: {exc}",
            context_snapshot=safe_ctx,
            evaluated_at_utc=now_iso,
        )
