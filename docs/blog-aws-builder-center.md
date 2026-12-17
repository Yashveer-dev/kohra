# Why "+21 Minutes Left" Gets You Stranded at Kanpur Central: Building Kohra on AWS with Strands, Cedar, and DynamoDB

*Ready to paste on `https://builder.aws.com/community/@yvs22` for Winter Hacks.*

---

Anyone who has taken a winter night train home across North India knows the moment a connection quietly dies.

It is 2:14 AM outside Kanpur Central (`CNB`). Your first train (`12452 Shram Shakti Express`) is running late through radiation fog. You check your phone with cold fingers: the railway app subtracts the last reported delay (`44 min`) from your scheduled connection window (`65 min`) and prints **`21 minutes left`**. That sounds safe, so you stay calm—until you step onto Platform 2 at 2:38 AM, look up at two winter Foot-Overbridge spans across ten tracks to Platform 9 with your mother and two bags, and watch your onward train pull out while you are still on the stairs.

For **Winter Hacks**, I built **Kohra (कोहरा)** in `ap-south-1` (Mumbai) to answer that single 2 AM junction decision honestly—and pre-stage the next verified onward train when a transfer is already lost.

## Two physical facts standard subtraction misses

1. **Stale sightings hide active fog crawl.** When visibility drops below 50 meters (IMD *Very Dense Fog*), locomotives operate under Indian Railways Fog Safe Device ceilings (`30–60 km/h` instead of `110–130 km/h`). Between fog-bound block stations, a train's last reported sighting routinely goes **45 to 70 minutes stale**. Naive `scheduled_buffer - reported_delay` treats a 58-minute-old sighting as if the train ran at clear-weather speed after Etawah.
2. **Foot-Overbridge geometry.** Crossing from Platform 2 to Platform 3 on the same island takes 3 minutes. Climbing up the Foot-Overbridge from Platform 2, walking four island spans to Platform 9 through a winter night crowd with a senior family member takes **14 to 16 minutes**.

## The bug unit testing caught on Day 1: symmetric Gaussians lie in fog

In my first version of `src/kohra/engine.py`, I modeled arrival uncertainty with a symmetric normal distribution $\mathcal{N}(\mu, \sigma^2)$ whose standard deviation $\sigma$ grew with sighting age (`58 min`) and fog density (`45 m`).

When I ran `pytest`, `test_kanpur_2am_dense_fog_exposes_hidden_miss_risk` failed immediately: even though the expected usable margin was **`-9.2 minutes`**, the symmetric Gaussian reported a **`34.5%` survival probability** and a `p90` margin of **`+20.4 minutes`**.

Why? Because a symmetric bell curve with $\sigma = 23\text{ min}$ assumes a train crawling through 45-meter fog has an equal chance of suddenly arriving **25 minutes faster** than clear-weather sectional speed! On real tracks under fog speed caps, late-tail drift is heavily right-skewed while early recovery is hard-capped by maximum permissible speed. Bounding the early-recovery tail ($\sigma_{\text{early}} \le 5.5\text{ min}$ under `<200 m` visibility) while keeping full staleness variance on the late tail dropped that false-optimism score from `34.5%` down to **`4.7%`**—matching real winter junction behavior.

## Code and AWS Cedar decide; the model only words

A half-asleep passenger on a dark platform cannot afford hallucinated train numbers or dangerous advice like *"run across the tracks to Platform 9."*

Kohra keeps the LLM out of every calculation and every state change:

- **Live visibility harvest (`Amazon EventBridge` → `AWS Lambda` → `Amazon DynamoDB`):** Every 15 minutes, an EventBridge rule invokes our Python 3.13 Graviton2 (`arm64`) Lambda to pull real visibility, temperature, and dew-point spread across eight fog-belt junctions (`CNB`, `NDLS`, `PRYJ`, `DDU`, `AGC`, `LKO`, `UMB`, `BPL`) from Open-Meteo into a single DynamoDB table with TTL.
- **Deterministic survival & hysteresis (`src/kohra/engine.py`):** Python code computes the unreported fog drag, Foot-Overbridge walk time, IRCTC TDR refund eligibility (linked PNR vs separate PNR rules), and hysteresis band so 2-minute GPS jitter never spams flip-flop alerts. If a sighting is more than **90 minutes old**, Kohra labels it `UNTRUSTED_STALE` and refuses to call the connection safe.
- **Fail-closed guardrails with AWS `Cedar` (`cedarpy`):** Eight Cedar policies sit in front of every tool call, alert gate, and reroute lock. Every `ALLOW` and `DENY` is written to DynamoDB and visible live on the Night-Board's Safety ledger:
  - `forbid-track-crossing-always` blocks any message hinting at crossing tracks instead of the Foot-Overbridge.
  - `forbid-unverified-train` checks every 5-digit number in an answer against the verified junction catalog; if an unverified number appears, Cedar denies it and Kohra serves the deterministic plain-code briefing instead.
  - `forbid-agent-lock-reroute` prevents the **Strands Agents SDK + Amazon Bedrock (`Nova Lite`)** copilot from locking a fallback train on its own. Only a human passenger principal matching the raw transcript phrase `lock fallback <train_no>` passes Cedar, and DynamoDB's `ConditionExpression` (`attribute_not_exists(locked_fallback)`) guarantees atomic single execution.
- **Calm voice readout (`Amazon Polly`):** When your hands are full with luggage in 6°C air, Polly's `Kajal` neural voice reads the 12-second Hindi/English action plan aloud.

## Try it

- **Source & AWS CDK (`ap-south-1`) stack:** `https://github.com/Yashveer-dev/kohra`
- Run locally in 60 seconds with zero AWS credentials (`python -m kohra.local` uses in-process `moto` DynamoDB + live Open-Meteo visibility), click **`▶ Run 2 AM Incident`**, and try breaking the 4 red-team Cedar probes on the Night-Board.
