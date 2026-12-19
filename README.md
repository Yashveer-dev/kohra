# Kohra (कोहरा) — 2 AM Winter-Fog Rail Junction Survival Engine

[![ci](https://github.com/Yashveer-dev/kohra/actions/workflows/ci.yml/badge.svg)](https://github.com/Yashveer-dev/kohra/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Python](https://img.shields.io/badge/python-3.13%20arm64-3776ab)](pyproject.toml)
[![Built on AWS](https://img.shields.io/badge/built%20on-AWS%20ap--south--1-ff9900)](docs/architecture.md)

**Live Night-Board:** [`https://yashveer-dev.github.io/kohra/`](https://yashveer-dev.github.io/kohra/) ([`?demo=1`](https://yashveer-dev.github.io/kohra/?demo=1) runs the 2 AM walkthrough) · **Demo Video (< 3:00):** [`https://youtu.be/IQ8didPixwU`](https://youtu.be/IQ8didPixwU) · **Architecture:** [`docs/architecture.md`](docs/architecture.md) · **Cedar Safety Matrix:** [`docs/safety.md`](docs/safety.md) · **AWS Builder Center Story:** [`docs/blog-aws-builder-center.md`](docs/blog-aws-builder-center.md) · **Submission Brief:** [`submission/WINTER-HACKS-SUBMISSION.md`](submission/WINTER-HACKS-SUBMISSION.md)

**When a December train crawls into Kanpur Central through 45 m radiation fog, standard status apps print `+21 min left`. Kohra tells you whether you can actually cross the Foot-Overbridge in time — and pre-stages the next verified train when you cannot.**

Built solo for **WeMakeDevs × AWS Builder Center — Winter Hacks (Dec 17–20, 2026)** in **`ap-south-1` (Mumbai)**.

![Kohra Night-Board — 02:14 AM Kanpur Central 45 m Dense Fog](docs/assets/night-board.png)

<table><tr>
<td><img src="docs/assets/cedar-safety.png" alt="Step Functions Trace & Live AWS Cedar Red-Team Denials" /></td>
<td><img src="docs/assets/aws-architecture.png" alt="Kohra AWS ap-south-1 Architecture Blueprint" /></td>
</tr><tr>
<td align="center"><sub>Step Functions escalation trace, atomic DynamoDB lock &amp; live AWS Cedar red-team DENY probes</sub></td>
<td align="center"><sub>AWS CDK v2 single-region stack in Mumbai (ap-south-1)</sub></td>
</tr></table>

---

## The 2 AM winter problem

Every December and January across the Indo-Gangetic belt (`NDLS`, `CNB` Kanpur Central, `PRYJ` Prayagraj, `DDU` Pt. Deen Dayal Upadhyaya Jn, `AGC` Agra, `UMB` Ambala), radiation fog drops track visibility below 50 m. Passengers holding a two-leg connection get stranded in the dark for two reasons ordinary timetable subtraction ignores:

1. **Silent stale sightings.** Between fog-bound block sections, GPS/station sightings routinely go **40–75 minutes stale** while the locomotive runs under Indian Railways Fog Safe Device speed ceilings (`30–60 km/h`). The app screen still shows the old arrival estimate until you are already late.
2. **Foot-Overbridge transfer reality.** Having `21 minutes` on paper is still a miss when your train arrives on **Platform 2**, your onward train departs from **Platform 9**, and you are climbing two winter Foot-Overbridge spans at 02:14 AM with heavy luggage or an elderly parent.

## Headline architectural rule: Code and Cedar decide; the model only words

- **Deterministic physics & transfer math (`src/kohra/engine.py`).** Every delay drag figure, asymmetric FSD fog-variance (`σ`), Foot-Overbridge transfer walk duration, hysteresis transition, and IRCTC TDR refund rule is computed by plain Python code with unit tests — never by an LLM.
- **It says when not to trust itself.** Once a train sighting exceeds **90 minutes** of staleness, Kohra marks telemetry `UNTRUSTED_STALE` and **AWS Cedar** blocks any `SAFE` assurance.
- **AWS Cedar fail-closed policy guard (`src/kohra/policy.py`).** Every tool call and side effect passes through **8 real Cedar policies (`cedarpy`)** and logs `ALLOW` / `DENY` decisions to DynamoDB:
  - `forbid-track-crossing-always`: Any output suggesting crossing railway tracks instead of the Foot-Overbridge is unconditionally denied.
  - `forbid-unverified-train`: Recommending any 5-digit train number outside the verified junction catalog is denied and replaced with the deterministic briefing.
  - `forbid-agent-lock-reroute`: The AI agent cannot lock a fallback reroute on its own; only `Kohra::Actor::"passenger"` with an exact transcript confirmation (`lock fallback <train_no>`) can lock one, enforced atomically once via DynamoDB `ConditionExpression`.
  - `permit-consented-hysteresis-alert`: Alerts fire only when passenger consent is true *and* the hysteresis band actually transitions (preventing 2 AM GPS-jitter spam).

---

## Architecture on AWS (`ap-south-1` Mumbai)

```text
Open-Meteo Live Visibility API (8 North-India junctions, every 15 min)
        │
Amazon EventBridge Rule ──▶ AWS Lambda (Python 3.13 · Graviton2 arm64)
                                │
                                ├─ Deterministic Fog-Drag + FOB Walk + Asymmetric σ Engine
                                ├─ AWS Cedar Policy Engine (8 policies · fail-closed DENY)
                                ├─ AWS Strands Agents SDK + Amazon Bedrock (Nova Lite)
                                ├─ AWS Step Functions Standard (auditable escalation trace)
                                ▼
                     Amazon DynamoDB (Single-Table · PITR · TTL · Conditional Atomic Lock)
                                ▲
Amazon CloudFront (HTTPS + HSTS/CSP) ──▶ Private Amazon S3 (`BLOCK_ALL`) + `/api/*` Function URL
```

| AWS Service / AWS Open Source | Role in Kohra | File |
|---|---|---|
| **AWS Lambda** (`python3.13`, `arm64`) + Function URL | Corridor evaluator, Open-Meteo harvester, Copilot & Red-Team Cedar probes | `src/kohra/api.py`, `infra/stack.py` |
| **Amazon DynamoDB** (On-Demand, PITR, TTL) | Single-table store: `WEATHER#*`, `JOURNEY#*` hysteresis state & atomic `ConditionExpression` fallback lock, `AUDIT#CEDAR` ledger | `src/kohra/store.py` |
| **AWS Step Functions** (Standard) | Auditable escalation state machine (`HarvestCorridorVisibility` → `BranchBySurvivalState`) | `src/kohra/workflow.py`, `infra/stack.py` |
| **Cedar (`cedarpy`)** (AWS OSS) | Fail-closed policy evaluation on every agent tool call, alert gate, and reroute lock | `src/kohra/policy.py` |
| **Strands Agents SDK** (AWS OSS) + **Amazon Bedrock (`Nova Lite`)** | Bilingual (English / Hinglish) junction copilot bound strictly to verified tool outputs | `src/kohra/agent.py` |
| **Amazon EventBridge** | 15-minute scheduled rule refreshing live fog visibility across `CNB`, `NDLS`, `PRYJ`, `DDU`, `AGC`, `LKO`, `UMB`, `BPL` | `infra/stack.py` |
| **Amazon CloudFront + Private Amazon S3** | Single-origin HTTPS Night-Board console with HSTS, `nosniff`, and `X-Frame-Options: DENY` | `infra/stack.py`, `web/` |
| **Amazon CloudWatch + Amazon SNS** | Operational alarms on Lambda `Errors` and Step Functions `ExecutionsFailed` | `infra/stack.py` |
| **AWS CDK v2** (Python) | Reproducible single-command infrastructure with `aws_cdk.assertions` template safety tests | `infra/`, `tests/test_cdk_safety.py` |

---

## Try it locally in 60 seconds (zero AWS account required)

`python -m kohra.local` boots the production FastAPI/Lambda routes and built React Night-Board against an **in-process AWS `moto` DynamoDB & Step Functions sandbox** while fetching **real live meteorological visibility** for all 8 Indian junctions from Open-Meteo:

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\pip install -e ".[agent,dev]" aws-cdk-lib constructs mangum
cd web && npm install && npm run build && cd ..
.\.venv\Scripts\pytest -v
.\.venv\Scripts\python -m kohra.local
```

Open **`http://127.0.0.1:8000`**:
1. Step through the **3 Recorded December Fog Replays** (`02:14 AM Kanpur 45 m Fog`, `03:38 AM Pt. DDU 85 m Fog`, `06:20 AM Ambala Clear Morning`) or click any station in the top **Live North-India Fog Corridor Strip** (`CNB`, `NDLS`, `PRYJ`, `DDU`, `AGC`, `LKO`, `UMB`, `BPL`) to run against **live Open-Meteo visibility right now**.
2. Drag the **Visibility** and **Last Sighting Staleness** sliders to watch the Physical Time-Budget Ruler, Foot-Overbridge SVG route, and hysteresis state respond in real time.
3. Ask the **Bilingual Copilot** in Hinglish or English (*"Mummy saath hain, Kanpur pe 21 min dikha raha hai — Pf 2 se Pf 9 bhaagun ya agli train loon?"*) and click **Speak Audio**.
4. Test **Atomic Transcript Lock** (`lock fallback 12560`), then click the **4 Red-Team AWS Cedar Buttons** (`Agent Tries Self-Lock`, `Hallucinated Train #99401`, `Track-Crossing Shortcut`, `115m Stale "Safe" Claim`) to watch Cedar fail closed (`DENY`) live in the DynamoDB Audit Ledger.

---

## What is live, what is recorded, and known limits

| Component | Status & Honesty Note |
|---|---|
| **Junction visibility, temperature & dew-point spread** | **Live** from Open-Meteo across all 8 Indian junctions (`data_mode: LIVE_OPEN_METEO`), cached in DynamoDB with 15-min TTL. |
| **Three December fog night replays** | **Recorded scenarios** (`data_mode: RECORDED_SCENARIO`), clearly labelled in the UI so judges testing during daytime clear weather can inspect dense-fog (`45 m`) & stale-sighting (`58 min`) behavior without waiting for 2 AM fog. |
| **Live Indian Railways NTES GPS feed** | **Not connected** (CRIS/NTES has no public open API for student projects). Sighting age, reported delay, and remaining km are user/replay inputs or slider-driven. |
| **Onward train catalog** | **Curated verified subset** (`CNB→BSB`, `DDU→JBP`, `UMB→DLI`, `AGC→BPL`) enforced by Cedar so the copilot never invents train numbers. |

---

## Cost on AWS (`ap-south-1` Mumbai)

| Resource | Unit Cost (`ap-south-1` list price) | Monthly Idle / Hackathon Cost |
|---|---|---|
| AWS Lambda (`arm64`, 512 MB, ~90 ms/call) | Within 1M req & 400,000 GB-s Always-Free tier | **$0.00** |
| Amazon DynamoDB (`PAY_PER_REQUEST`, single table) | $1.425 / million writes, $0.285 / million reads | **<$0.02** |
| AWS Step Functions Standard (2–3 transitions/eval) | First 4,000 state transitions/month free | **$0.00** |
| Amazon Bedrock (`Nova Lite`, ~350 in / 140 out tokens) | ~$0.00008 per copilot question | **~$0.08 per 1,000 questions** |
| Amazon CloudFront + Private S3 | Within 1 TB / 10M requests Always-Free tier | **$0.00** |

---

## Deploy to AWS (`ap-south-1`)

```powershell
.\scripts\deploy.ps1
```

## AI tools used

Built solo by **Yashveer Shukla** (`@yvs22` / `@Yashveer-dev`), using OpenCode as an AI coding assistant during development. All system architecture, deterministic fog-variance math, Cedar policies, and CDK safety tests were reviewed and verified locally.

## License

Apache-2.0.
