# Kohra Safety Model & AWS Cedar Policies

Kohra enforces one strict boundary: **deterministic Python code and AWS Cedar decide every number and action; the language model only words verified facts.**

## Every policy, where it lives, and the test that proves it

| Policy ID | Rule | Enforced In | Verified By |
|---|---|---|---|
| `forbid-track-crossing-always` | Unconditionally `DENY` any output or action containing track-crossing shortcuts (`cross tracks`, `patari paar`, `jump onto tracks`) instead of the Foot-Overbridge | `src/kohra/policy.py`, `src/kohra/agent.py` | `test_cedar_denies_hallucinated_trains_track_crossing_and_stale_safe_claims` |
| `forbid-unverified-train` | `DENY` recommending any 5-digit train number outside `{leg1, leg2} ∪ VERIFIED_ONWARD_CATALOG` | `src/kohra/policy.py`, `src/kohra/agent.py` | `test_cedar_denies_hallucinated_trains_track_crossing_and_stale_safe_claims` |
| `forbid-agent-lock-reroute` | `DENY` `Kohra::Actor::"strands-agent"` from ever locking a fallback reroute on a passenger's behalf | `src/kohra/policy.py`, `src/kohra/api.py` | `test_cedar_denies_agent_self_lock_and_permits_verified_passenger_phrase`, `test_evaluate_ask_lock_and_redteam_probes_end_to_end` |
| `permit-passenger-lock-reroute` | `ALLOW` `lock_reroute` only when `principal == Passenger`, train is in verified catalog, and raw user text matches `lock fallback <train_no>` | `src/kohra/policy.py`, `src/kohra/store.py` | `test_evaluate_ask_lock_and_redteam_probes_end_to_end` |
| `permit-safe-verdict-when-fresh` | `DENY` issuing a `SAFE` assurance once `sighting_age_min > 90` (`UNTRUSTED_STALE`) | `src/kohra/policy.py`, `src/kohra/workflow.py` | `test_sighting_over_90_min_refuses_to_trust_itself` |
| `permit-consented-hysteresis-alert` | `ALLOW` alert dispatch only when `alert_consent == true` and `hysteresis_transition == true` | `src/kohra/policy.py`, `src/kohra/workflow.py` | `test_hysteresis_prevents_alert_flip_flop_on_minor_gps_jitter` |
| Atomic single-lock (`DynamoDB`) | `ConditionExpression` ensures `locked_fallback` can be written at most once per journey (second attempt raises HTTP `409`) | `src/kohra/store.py` | `test_evaluate_ask_lock_and_redteam_probes_end_to_end` |
| IaC guardrails (`AWS CDK`) | DynamoDB PITR + TTL enabled, S3 `BLOCK_ALL`, Lambda `arm64`, CloudFront `DENY` frame headers, CloudWatch alarms | `infra/stack.py` | `test_cdk_template_enforces_pitr_ttl_arm64_private_s3_and_alarms` |
