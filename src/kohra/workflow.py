"""AWS Step Functions escalation workflow orchestrator for Kohra.

Produces an auditable state-by-state execution trace (`HarvestVisibility` -> `ComputeSurvivalMath`
-> `CedarSafetyGate` -> `HysteresisTransitionCheck` -> `PreLockFallbacks` / `HoldCalmWatch`).
When deployed on AWS (`KOHRA_STATE_MACHINE_ARN` configured), also starts a real AWS Step Functions
Standard execution so every incident has an immutable Step Functions graph in `ap-south-1`.
"""

from __future__ import annotations

import json
import os
import time
import uuid
from typing import Any

import boto3

from kohra.engine import SurvivalVerdict
from kohra.policy import authorize_action
from kohra.store import KohraStore


def run_escalation_workflow(
    *,
    journey_id: str,
    inp_dict: dict[str, Any],
    verdict: SurvivalVerdict,
    alert_consent: bool,
    store: KohraStore,
) -> dict[str, Any]:
    """Execute the 5-state escalation pipeline with Cedar gates and optional Step Functions execution."""
    steps: list[dict[str, Any]] = []
    t0 = time.perf_counter()

    # State 1: HarvestVisibility
    steps.append(
        {
            "state": "HarvestCorridorVisibility",
            "status": "SUCCEEDED",
            "detail": f"{verdict.junction_code} visibility {verdict.visibility_m}m ({verdict.fog_band}) [{verdict.data_mode}]",
        }
    )

    # State 2: ComputeSurvivalMath
    steps.append(
        {
            "state": "ComputeStalenessAndTransferMath",
            "status": "SUCCEEDED",
            "detail": (
                f"Naive {verdict.naive_app_buffer_min}m - FogDrag {verdict.unreported_fog_drag_min}m "
                f"- FOB {verdict.transfer_walk_min}m = {verdict.expected_usable_margin_min}m "
                f"(survival {verdict.survival_probability * 100:.1f}%, sigma {verdict.uncertainty_sigma_min}m)"
            ),
        }
    )

    # State 3: CedarSafetyGate on Safe Assurance vs Stale Sighting
    safe_gate = authorize_action(
        actor="step-functions",
        action="issue_safe_assurance",
        resource_id=journey_id,
        context={
            "sighting_age_min": round(float(inp_dict["sighting_age_min"])),
            "suggests_track_crossing": False,
        },
        reason_hint=(
            "Sighting fresh enough (<=90m) to evaluate safety band"
            if float(inp_dict["sighting_age_min"]) <= 90
            else "Sighting >90m stale: Cedar denied SAFE assurance (telemetry untrusted)"
        ),
    )
    store.record_cedar_audit(safe_gate.to_dict())
    steps.append(
        {
            "state": "CedarStalenessSafetyGate",
            "status": "SUCCEEDED" if safe_gate.allowed else "CEDAR_GUARD_TRIPPED",
            "cedar_decision": safe_gate.decision,
            "detail": safe_gate.reason,
        }
    )

    # State 4: Hysteresis & Consented Alert Dispatch Gate
    if verdict.state in ("HIGH_MISS_RISK", "MISSED_REROUTE_ACTIVE", "TELEMETRY_UNTRUSTED"):
        alert_dec = authorize_action(
            actor="step-functions",
            action="dispatch_alert",
            resource_id=journey_id,
            context={
                "alert_consent": bool(alert_consent),
                "hysteresis_transition": bool(verdict.hysteresis_transition),
            },
            reason_hint=(
                "SNS alert permitted: passenger consented & hysteresis state transitioned"
                if (alert_consent and verdict.hysteresis_transition)
                else "Alert suppressed by Cedar (either no hysteresis state change or passenger SMS consent off)"
            ),
        )
        store.record_cedar_audit(alert_dec.to_dict())
        steps.append(
            {
                "state": "PrepareFallbackAndAlertGate",
                "status": "ALERT_DISPATCHED" if alert_dec.allowed else "FALLBACK_READY_QUIET",
                "cedar_decision": alert_dec.decision,
                "detail": f"{len(verdict.verified_fallbacks)} verified onward trains staged · {alert_dec.reason}",
            }
        )
    else:
        steps.append(
            {
                "state": "HoldCalmWatch",
                "status": "SUCCEEDED",
                "cedar_decision": "ALLOW",
                "detail": f"State {verdict.state} — zero unnecessary panic notifications sent",
            }
        )

    execution_arn = f"arn:aws:states:ap-south-1:local:execution:KohraEscalation:{journey_id}-{uuid.uuid4().hex[:6]}"
    sfn_arn = os.environ.get("KOHRA_STATE_MACHINE_ARN", "").strip()
    if sfn_arn:
        try:
            sfn = boto3.client("stepfunctions", region_name=os.environ.get("AWS_REGION", "ap-south-1"))
            res = sfn.start_execution(
                stateMachineArn=sfn_arn,
                name=f"kohra-{journey_id[:24]}-{uuid.uuid4().hex[:8]}",
                input=json.dumps(
                    {
                        "journey_id": journey_id,
                        "state": verdict.state,
                        "survival_probability": verdict.survival_probability,
                        "visibility_m": verdict.visibility_m,
                    }
                ),
            )
            execution_arn = res.get("executionArn", execution_arn)
        except Exception as exc:  # noqa: BLE001
            steps.append(
                {
                    "state": "StepFunctionsDispatchNote",
                    "status": "LOCAL_FALLBACK",
                    "detail": f"Step Functions local trace used ({type(exc).__name__})",
                }
            )

    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    return {
        "execution_arn": execution_arn,
        "terminal_state": verdict.state,
        "elapsed_ms": elapsed_ms,
        "steps": steps,
    }
