# Kohra Architecture (`ap-south-1` Mumbai)

## System flow

```mermaid
flowchart LR
  OM["Open-Meteo API<br/>visibility · temp · dew point"] -->|15 min| EB["Amazon EventBridge<br/>Scheduled Rule"]
  EB --> L["AWS Lambda<br/>Python 3.13 · arm64 Graviton2"]
  CF["Amazon CloudFront<br/>HTTPS + HSTS/nosniff/DENY"] -->|"/"| S3["Private Amazon S3<br/>BlockPublicAccess.BLOCK_ALL"]
  CF -->|"/api/*"| FURL["Lambda Function URL"]
  FURL --> L
  L --> ENG["Deterministic Engine<br/>FSD fog drag + FOB walk + asymmetric σ"]
  L --> CED["AWS Cedar (cedarpy)<br/>8 fail-closed policies"]
  L --> STR["AWS Strands Agents SDK<br/>+ Amazon Bedrock Nova Lite"]
  L --> POL["Amazon Polly<br/>Kajal Neural Voice"]
  L --> SFN["AWS Step Functions<br/>Escalation State Machine"]
  L <--> DDB["Amazon DynamoDB<br/>Single-Table · PITR · TTL"]
  CW["Amazon CloudWatch<br/>Errors + Failed Alarms"] --> SNS["Amazon SNS<br/>Alerts Topic"]
```

## Single-table DynamoDB layout (`KohraStateTable`)

| Partition Key (`pk`) | Sort Key (`sk`) | TTL | Purpose |
|---|---|---|---|
| `WEATHER#<JUNCTION>` | `LATEST` | `15 min` | Live Open-Meteo visibility, dew-point spread & IMD fog band |
| `JOURNEY#<ID>` | `STATE` | `7 days` | Hysteresis state memory, evaluation version & atomic `locked_fallback` |
| `AUDIT#CEDAR` | `<EPOCH_MS>#<UUID>` | `14 days` | Immutable `ALLOW` / `DENY` Cedar evaluation ledger shown on the Night-Board |

## AWS Well-Architected notes

- **Reliability & Hysteresis:** Train delay feeds jitter by 2–3 minutes between sightings. `evaluate_connection` enforces an asymmetric recovery band (`+6 min` / `0.63` survival threshold) before clearing `HIGH_MISS_RISK`, preventing repeated 2 AM alert oscillations.
- **Security:** `KohraConsoleBucket` blocks all public ACLs/policies (`BLOCK_ALL`) and requires TLS (`enforce_ssl=True`), served solely via CloudFront Origin Access Control (OAC). Lambda IAM permissions scope `bedrock:InvokeModel` strictly to `amazon.nova-*` models and `KohraStateTable` ARN.
- **Performance & Cost:** Graviton2 (`arm64`) Python 3.13 Lambda cold-starts in `<450 ms` and evaluates deterministic math + Cedar policies in `<6 ms` warm. Keeping everything in `ap-south-1` (Mumbai) gives `<35 ms` round-trip latency from Indian mobile networks.
