# Winter Hacks Submission Form Answers — Kohra (कोहरा)

*(Ready to copy-paste into `wemakedevs.org/aws/winter` before Sunday, Dec 20 Midnight IST)*

---

## Project Name
**Kohra — 2 AM Winter-Fog Rail Junction Survival & Reroute Engine**

## Tagline (One line)
Exposes hidden winter-fog connection misses across Indian rail junctions using live corridor visibility, stale-sighting decay, Foot-Overbridge walk math, and fail-closed AWS Cedar guardrails.

## GitHub Repository URL
`https://github.com/Yashveer-dev/kohra`

## Live Interactive Night-Board URL (Zero-Login Browser Mirror)
`https://yashveer-dev.github.io/kohra/`

## Demo Video URL (YouTube · Unlisted · 2m 48s · Verified Signed-Out Playback)
`https://youtu.be/IQ8didPixwU`
*(Full URL: `https://www.youtube.com/watch?v=IQ8didPixwU`)*

## AWS Builder Center Profile & Article
- Profile: `https://builder.aws.com/community/@yvs22`
- Technical Write-up: *(paste published URL of `docs/blog-aws-builder-center.md`)*

## Short Writeup (The Problem, The Build, and Where AWS Fits)

### Who it is for & the winter problem
Every December across North India (`CNB` Kanpur Central, `NDLS`, `PRYJ`, `DDU`, `AGC`, `UMB`), dense radiation fog (`<50 m` visibility) breaks two-leg train journeys home. Standard train status apps subtract the last reported delay from the scheduled buffer and print `+21 min left` — stranding passengers at 2 AM for two reasons:
1. **Silent stale sightings:** Between fog-bound block stations, train sightings go 45–75 minutes stale while the locomotive crawls under Fog Safe Device ceilings (`30–60 km/h`).
2. **Foot-Overbridge transfer reality:** Climbing two Foot-Overbridge spans from Platform 2 to Platform 9 at Kanpur Central at 2:14 AM with luggage or an elderly parent takes 14–16 minutes.

### How it is built ("Code and AWS Cedar decide; the model only words")
- **Deterministic survival & hysteresis engine (`Python 3.13`):** Computes unreported fog block drag, asymmetric FSD fog-variance (`σ`), island-aware Foot-Overbridge walk minutes, hysteresis anti-jitter transitions, and honest IRCTC linked-vs-unlinked PNR TDR refund rules. Once a sighting exceeds 90 minutes old, Kohra marks it `UNTRUSTED_STALE` and refuses to issue a `SAFE` verdict.
- **8 Fail-closed AWS Cedar policies (`cedarpy`):** Checks every tool call and action — unconditionally blocking track-crossing shortcuts (`forbid-track-crossing-always`), hallucinated train numbers outside the verified junction catalog (`forbid-unverified-train`), stale `SAFE` assurances, and AI-initiated ticket locks (`forbid-agent-lock-reroute`). Every `ALLOW` and `DENY` is written to DynamoDB and testable via 4 live Red-Team buttons on the Night-Board.
- **Zero-login Night-Board (`React 19 + TypeScript`):** Includes a live Open-Meteo visibility strip across 8 Indian junctions, a proportional Time-Budget Ruler, a dynamic `1..N` Platform & Foot-Overbridge SVG cross-section, 3 recorded December fog night replays, a `▶ Run 2 AM Incident` guided walkthrough, and live chaos sliders.

### Where AWS fits (`ap-south-1` Mumbai — provisioned via AWS CDK v2)
- **Amazon EventBridge + AWS Lambda (`Python 3.13`, Graviton2 `arm64`) + Function URL:** Refreshes live Open-Meteo visibility every 15 minutes and serves the `/api/v1/*` evaluation, copilot, and Cedar red-team endpoints.
- **Amazon DynamoDB (Single-Table, PITR, TTL):** Caches junction weather, tracks hysteresis state, records the Cedar `ALLOW`/`DENY` audit ledger, and enforces atomic single-lock reroute confirmation via `ConditionExpression`.
- **AWS Step Functions (Standard):** Runs an auditable state-by-state escalation workflow (`HarvestCorridorVisibility` → `BranchBySurvivalState`).
- **AWS Strands Agents SDK + Amazon Bedrock (`Nova Lite`) + Amazon Polly (`Kajal`):** Powers the bilingual (English / Hinglish) junction copilot and spoken platform audio readout, strictly bounded by Cedar tool allowlists.
- **Amazon CloudFront + Private Amazon S3 (`BLOCK_ALL`) + Amazon CloudWatch / SNS:** Serves the HTTPS Night-Board with HSTS/`nosniff`/`DENY` headers and operational error alarms.
- **AI Coding Tools Used:** OpenCode used during development; all architecture, deterministic math, Cedar rules, and `pytest`/`moto`/`CDK` tests verified locally.
