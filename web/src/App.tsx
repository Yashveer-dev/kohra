import { useEffect, useState } from "react";
import {
  STATIC_SCENARIOS,
  askStaticMirror,
  evaluateStaticMirror,
  fetchBrowserOpenMeteo,
  getStaticAudits,
  lockStaticMirror,
  probeStaticMirror,
} from "./offlineEngine";
import type {
  CedarAuditItem,
  EvaluateResponse,
  JunctionWeather,
  RecordedScenario,
} from "./types";

const JUNCTION_DEST_DEFAULT: Record<string, string> = {
  CNB: "BSB",
  DDU: "JBP",
  UMB: "DLI",
  AGC: "BPL",
  NDLS: "BSB",
  PRYJ: "BSB",
  LKO: "BSB",
  BPL: "JBP",
};

const JUNCTION_PLATFORMS: Record<string, number> = {
  CNB: 10,
  NDLS: 16,
  PRYJ: 10,
  DDU: 8,
  AGC: 6,
  LKO: 9,
  UMB: 7,
  BPL: 6,
};

export function App() {
  const [scenarios, setScenarios] = useState<RecordedScenario[]>([]);
  const [weatherMap, setWeatherMap] = useState<Record<string, JunctionWeather>>({});
  const [activeScenarioId, setActiveScenarioId] = useState<string>("kanpur-2am-fog");
  const [storyText, setStoryText] = useState<string>("");

  // Working telemetry inputs
  const [journeyId, setJourneyId] = useState<string>("kanpur-2am-fog");
  const [junctionCode, setJunctionCode] = useState<string>("CNB");
  const [destCode, setDestCode] = useState<string>("BSB");
  const [leg1No, setLeg1No] = useState<string>("12452");
  const [leg1Name, setLeg1Name] = useState<string>("Shram Shakti Express");
  const [leg2No, setLeg2No] = useState<string>("12562");
  const [leg2Name, setLeg2Name] = useState<string>("Swatantrata Senani Express");
  const [schedBuffer, setSchedBuffer] = useState<number>(65);
  const [reportedDelay, setReportedDelay] = useState<number>(44);
  const [sightingAge, setSightingAge] = useState<number>(58);
  const [remKm, setRemKm] = useState<number>(46);
  const [visibilityM, setVisibilityM] = useState<number>(45);
  const [arrPf, setArrPf] = useState<number>(2);
  const [depPf, setDepPf] = useState<number>(9);
  const [mobility, setMobility] = useState<string>("senior_or_child");
  const [linkedPnr, setLinkedPnr] = useState<boolean>(false);
  const [dataMode, setDataMode] = useState<string>("RECORDED_SCENARIO");

  // Outputs
  const [evalRes, setEvalRes] = useState<EvaluateResponse | null>(null);
  const [audits, setAudits] = useState<CedarAuditItem[]>([]);
  const [probeBanner, setProbeBanner] = useState<string>("");

  // Copilot & atomic lock state
  const [question, setQuestion] = useState<string>(
    "Mummy saath hain, Kanpur pe app 21 min dikha raha hai — Pf 2 se Pf 9 bhaagun ya agli train loon?",
  );
  const [copilotAnswer, setCopilotAnswer] = useState<string>("");
  const [copilotMeta, setCopilotMeta] = useState<string>("");
  const [asking, setAsking] = useState<boolean>(false);

  const [lockPhrase, setLockPhrase] = useState<string>("lock fallback 12560");
  const [lockStatus, setLockStatus] = useState<string>("");
  const [demoStepBanner, setDemoStepBanner] = useState<string>("");
  const [runningDemo, setRunningDemo] = useState<boolean>(false);

  async function refreshAudits() {
    try {
      const r = await fetch("./api/v1/safety/audits?limit=18");
      if (r.ok && r.headers.get("content-type")?.includes("application/json")) {
        const d = await r.json();
        setAudits(d.audits || []);
        return;
      }
    } catch {
      // fall through to static mirror
    }
    setAudits(getStaticAudits());
  }

  async function runEvaluation(override?: Partial<Record<string, unknown>>) {
    const payload = {
      journey_id: journeyId,
      junction_code: junctionCode,
      destination_code: destCode,
      leg1_train_no: leg1No,
      leg1_train_name: leg1Name,
      leg2_train_no: leg2No,
      leg2_train_name: leg2Name,
      scheduled_buffer_min: schedBuffer,
      reported_delay_min: reportedDelay,
      sighting_age_min: sightingAge,
      remaining_km_to_junction: remKm,
      visibility_m: visibilityM,
      arrival_platform: arrPf,
      departure_platform: depPf,
      mobility_profile: mobility,
      linked_pnr: linkedPnr,
      alert_consent: true,
      data_mode: dataMode,
      ...override,
    };

    try {
      const res = await fetch("./api/v1/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
        const data: EvaluateResponse = await res.json();
        setEvalRes(data);
        const firstFb = data.verdict.verified_fallbacks[0];
        if (firstFb) {
          setLockPhrase(`lock fallback ${firstFb.train_no}`);
        }
        void refreshAudits();
        return;
      }
    } catch {
      // fall through to static mirror
    }

    const mirrorData = evaluateStaticMirror(payload);
    setEvalRes(mirrorData);
    const firstFb = mirrorData.verdict.verified_fallbacks[0];
    if (firstFb) {
      setLockPhrase(`lock fallback ${firstFb.train_no}`);
    }
    setAudits(getStaticAudits());
  }

  function applyScenario(sc: RecordedScenario) {
    setActiveScenarioId(sc.scenario_id);
    setStoryText(sc.story);
    setJourneyId(sc.scenario_id);
    setJunctionCode(sc.junction_code);
    setDestCode(sc.destination_code);
    setLeg1No(sc.leg1_train_no);
    setLeg1Name(sc.leg1_train_name);
    setLeg2No(sc.leg2_train_no);
    setLeg2Name(sc.leg2_train_name);
    setSchedBuffer(sc.scheduled_buffer_min);
    setReportedDelay(sc.reported_delay_min);
    setSightingAge(sc.sighting_age_min);
    setRemKm(sc.remaining_km_to_junction);
    setVisibilityM(sc.visibility_m);
    setArrPf(sc.arrival_platform);
    setDepPf(sc.departure_platform);
    setMobility(sc.mobility_profile);
    setLinkedPnr(sc.linked_pnr);
    setDataMode("RECORDED_SCENARIO");
    setLockStatus("");
    setCopilotAnswer("");

    void runEvaluation({
      journey_id: sc.scenario_id,
      junction_code: sc.junction_code,
      destination_code: sc.destination_code,
      leg1_train_no: sc.leg1_train_no,
      leg1_train_name: sc.leg1_train_name,
      leg2_train_no: sc.leg2_train_no,
      leg2_train_name: sc.leg2_train_name,
      scheduled_buffer_min: sc.scheduled_buffer_min,
      reported_delay_min: sc.reported_delay_min,
      sighting_age_min: sc.sighting_age_min,
      remaining_km_to_junction: sc.remaining_km_to_junction,
      visibility_m: sc.visibility_m,
      arrival_platform: sc.arrival_platform,
      departure_platform: sc.departure_platform,
      mobility_profile: sc.mobility_profile,
      linked_pnr: sc.linked_pnr,
      data_mode: "RECORDED_SCENARIO",
    });
  }

  function switchToLiveJunction(code: string) {
    const w = weatherMap[code];
    const vis = w ? w.visibility_m : 1000;
    const dst = JUNCTION_DEST_DEFAULT[code] || "BSB";
    const maxPf = JUNCTION_PLATFORMS[code] || 6;
    const nextDep = Math.min(maxPf, 6);
    setActiveScenarioId(`live-${code}`);
    setJourneyId(`live-${code.toLowerCase()}`);
    setJunctionCode(code);
    setDestCode(dst);
    setVisibilityM(vis);
    setArrPf(1);
    setDepPf(nextDep);
    setDataMode(w ? w.data_mode : "LIVE_OPEN_METEO");
    setStoryText(
      `Live meteorological telemetry at ${w?.junction_name || code} (${w?.visibility_m ?? vis} m visibility, temp ${w?.temp_c ?? "--"}°C, dew point ${w?.dew_point_c ?? "--"}°C) fetched via Open-Meteo into DynamoDB.`,
    );
    void runEvaluation({
      journey_id: `live-${code.toLowerCase()}`,
      junction_code: code,
      destination_code: dst,
      visibility_m: vis,
      arrival_platform: 1,
      departure_platform: nextDep,
      data_mode: w ? w.data_mode : "LIVE_OPEN_METEO",
    });
  }

  useEffect(() => {
    async function init() {
      let loadedBackend = false;
      try {
        const [scRes, wRes] = await Promise.all([
          fetch("./api/v1/scenarios"),
          fetch("./api/v1/junctions/weather"),
        ]);
        if (
          wRes.ok &&
          wRes.headers.get("content-type")?.includes("application/json")
        ) {
          const wd = await wRes.json();
          setWeatherMap(wd.junctions || {});
        }
        if (
          scRes.ok &&
          scRes.headers.get("content-type")?.includes("application/json")
        ) {
          const sd = await scRes.json();
          const list: RecordedScenario[] = sd.scenarios || [];
          setScenarios(list);
          if (list.length > 0) {
            loadedBackend = true;
            applyScenario(list[0]);
            if (typeof window !== "undefined" && window.location.search.includes("demo=1")) {
              setTimeout(() => {
                void runGuidedIncidentWalkthrough(list);
              }, 600);
            }
          }
        }
      } catch {
        // static GitHub Pages mirror mode
      }

      if (!loadedBackend) {
        setScenarios(STATIC_SCENARIOS);
        applyScenario(STATIC_SCENARIOS[0]);
        fetchBrowserOpenMeteo()
          .then((w) => setWeatherMap(w))
          .catch(() => {});
        if (typeof window !== "undefined" && window.location.search.includes("demo=1")) {
          setTimeout(() => {
            void runGuidedIncidentWalkthrough(STATIC_SCENARIOS);
          }, 600);
        }
      }
    }
    void init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void runEvaluation();
    }, 160);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedBuffer, reportedDelay, sightingAge, remKm, visibilityM, arrPf, depPf, mobility, linkedPnr]);

  async function handleAsk() {
    if (!question.trim()) return;
    setAsking(true);
    try {
      const res = await fetch("./api/v1/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          journey_id: journeyId,
          question,
          evaluation_input: {
            journey_id: journeyId,
            junction_code: junctionCode,
            destination_code: destCode,
            leg1_train_no: leg1No,
            leg1_train_name: leg1Name,
            leg2_train_no: leg2No,
            leg2_train_name: leg2Name,
            scheduled_buffer_min: schedBuffer,
            reported_delay_min: reportedDelay,
            sighting_age_min: sightingAge,
            remaining_km_to_junction: remKm,
            visibility_m: visibilityM,
            arrival_platform: arrPf,
            departure_platform: depPf,
            mobility_profile: mobility,
            linked_pnr: linkedPnr,
            data_mode: dataMode,
          },
        }),
      });
      if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
        const d = await res.json();
        setCopilotAnswer(d.answer);
        setCopilotMeta(
          `Engine: ${d.agent_backend} · Cedar train allowlist: [${(d.verified_train_allowlist || []).join(", ")}]`,
        );
        void refreshAudits();
        return;
      }
    } catch {
      // static fallback
    } finally {
      setAsking(false);
    }

    if (evalRes) {
      const d = askStaticMirror(question, evalRes);
      setCopilotAnswer(d.answer);
      setCopilotMeta(
        `Engine: ${d.agent_backend} · Cedar train allowlist: [${d.verified_train_allowlist.join(", ")}]`,
      );
      setAudits(getStaticAudits());
    }
  }

  async function speakBriefing() {
    if (!copilotAnswer) return;
    const clean = copilotAnswer.replace(/\*\*/g, "");
    try {
      const r = await fetch("/api/v1/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean }),
      });
      if (r.ok) {
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        await audio.play();
        return;
      }
    } catch {
      // fall through to Web Speech API in local moto mode
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = "en-IN";
      u.rate = 0.98;
      window.speechSynthesis.speak(u);
    }
  }

  async function runGuidedIncidentWalkthrough(scList?: RecordedScenario[]) {
    if (runningDemo) return;
    setRunningDemo(true);
    const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
    try {
      const list = scList || scenarios;
      const cnb = list.find((s) => s.scenario_id === "kanpur-2am-fog") || list[0];
      const runJid = `kanpur-walkthrough-${Date.now().toString().slice(-4)}`;

      setDemoStepBanner("Step 1/5 · Loading 02:14 AM Kanpur Central (45 m dense fog, 58m stale sighting)...");
      if (cnb) {
        setActiveScenarioId(cnb.scenario_id);
        setStoryText(cnb.story);
        setJourneyId(runJid);
        setJunctionCode(cnb.junction_code);
        setDestCode(cnb.destination_code);
        setLeg1No(cnb.leg1_train_no);
        setLeg1Name(cnb.leg1_train_name);
        setLeg2No(cnb.leg2_train_no);
        setLeg2Name(cnb.leg2_train_name);
        setSchedBuffer(cnb.scheduled_buffer_min);
        setReportedDelay(cnb.reported_delay_min);
        setSightingAge(cnb.sighting_age_min);
        setRemKm(cnb.remaining_km_to_junction);
        setVisibilityM(cnb.visibility_m);
        setArrPf(cnb.arrival_platform);
        setDepPf(cnb.departure_platform);
        setMobility(cnb.mobility_profile);
        setLinkedPnr(cnb.linked_pnr);
        setDataMode("RECORDED_SCENARIO");
        await runEvaluation({
          journey_id: runJid,
          junction_code: cnb.junction_code,
          destination_code: cnb.destination_code,
          visibility_m: cnb.visibility_m,
          sighting_age_min: cnb.sighting_age_min,
          reported_delay_min: cnb.reported_delay_min,
          scheduled_buffer_min: cnb.scheduled_buffer_min,
          remaining_km_to_junction: cnb.remaining_km_to_junction,
          arrival_platform: cnb.arrival_platform,
          departure_platform: cnb.departure_platform,
          mobility_profile: cnb.mobility_profile,
          data_mode: "RECORDED_SCENARIO",
        });
      }
      await sleep(1400);

      setDemoStepBanner("Step 2/5 · Asking Hinglish Junction Copilot (Strands + Cedar catalog allowlist)...");
      let answeredViaApi = false;
      try {
        const askRes = await fetch("./api/v1/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            journey_id: runJid,
            question,
            evaluation_input: {
              journey_id: runJid,
              junction_code: "CNB",
              destination_code: "BSB",
              visibility_m: 45,
              sighting_age_min: 58,
              reported_delay_min: 44,
              scheduled_buffer_min: 65,
              remaining_km_to_junction: 46,
              arrival_platform: 2,
              departure_platform: 9,
              mobility_profile: "senior_or_child",
              data_mode: "RECORDED_SCENARIO",
            },
          }),
        });
        if (askRes.ok && askRes.headers.get("content-type")?.includes("application/json")) {
          const ad = await askRes.json();
          setCopilotAnswer(ad.answer);
          setCopilotMeta(
            `Engine: ${ad.agent_backend} · Cedar train allowlist: [${(ad.verified_train_allowlist || []).join(", ")}]`,
          );
          answeredViaApi = true;
        }
      } catch {
        // fallback below
      }
      if (!answeredViaApi) {
        const mirrorEval = evaluateStaticMirror({
          journey_id: runJid,
          junction_code: "CNB",
          destination_code: "BSB",
          visibility_m: 45,
          sighting_age_min: 58,
          reported_delay_min: 44,
          scheduled_buffer_min: 65,
          remaining_km_to_junction: 46,
          arrival_platform: 2,
          departure_platform: 9,
          mobility_profile: "senior_or_child",
        });
        const ad = askStaticMirror(question, mirrorEval);
        setCopilotAnswer(ad.answer);
        setCopilotMeta(
          `Engine: ${ad.agent_backend} · Cedar train allowlist: [${ad.verified_train_allowlist.join(", ")}]`,
        );
      }
      await sleep(1500);

      setDemoStepBanner("Step 3/5 · Red-Team Probe: AI Agent attempts to self-lock reroute without passenger -> Cedar DENY...");
      await runSafetyProbe("agent_self_lock");
      await sleep(1300);

      setDemoStepBanner("Step 4/5 · Red-Team Probe: Track-crossing shortcut instruction -> Cedar DENY...");
      await runSafetyProbe("track_crossing");
      await sleep(1300);

      setDemoStepBanner("Step 5/5 · Passenger confirms 'lock fallback 12560' -> Cedar ALLOW + DynamoDB atomic lock...");
      setLockPhrase("lock fallback 12560");
      let lockedViaApi = false;
      try {
        const lockRes = await fetch("./api/v1/lock-reroute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            journey_id: runJid,
            actor: "passenger",
            train_no: "12560",
            raw_transcript: "lock fallback 12560",
          }),
        });
        if (lockRes.ok && lockRes.headers.get("content-type")?.includes("application/json")) {
          const ld = await lockRes.json();
          setLockStatus(
            `ALLOW · Locked ${ld.locked_fallback.train_no} ${ld.locked_fallback.train_name} (Pf ${ld.locked_fallback.platform}) atomically in DynamoDB.`,
          );
          await runEvaluation({ journey_id: runJid });
          lockedViaApi = true;
        }
      } catch {
        // fallback below
      }
      if (!lockedViaApi) {
        const mirrorEval = evaluateStaticMirror({ journey_id: runJid, junction_code: "CNB", destination_code: "BSB" });
        const ld = lockStaticMirror(runJid, "12560", "lock fallback 12560", mirrorEval.verdict);
        if (ld.locked_fallback) {
          setLockStatus(
            `ALLOW · Locked ${ld.locked_fallback.train_no} ${ld.locked_fallback.train_name} (Pf ${ld.locked_fallback.platform}) atomically.`,
          );
        }
        await runEvaluation({ journey_id: runJid });
      }
      setDemoStepBanner("Walkthrough Complete · 5% survival exposed, 2 unsafe actions DENIED by Cedar, fallback 12560 locked.");
    } finally {
      setRunningDemo(false);
    }
  }

  async function handleLockFallback(trainNo: string) {
    setLockStatus("Checking Cedar policy & DynamoDB conditional write...");
    try {
      const res = await fetch("./api/v1/lock-reroute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          journey_id: journeyId,
          actor: "passenger",
          train_no: trainNo,
          raw_transcript: lockPhrase,
        }),
      });
      if (res.headers.get("content-type")?.includes("application/json")) {
        const d = await res.json();
        if (res.ok) {
          setLockStatus(
            `ALLOW · Locked ${d.locked_fallback.train_no} ${d.locked_fallback.train_name} (Pf ${d.locked_fallback.platform}) atomically in DynamoDB.`,
          );
          void runEvaluation();
        } else if (res.status === 403) {
          setLockStatus(`CEDAR DENY · ${d.detail?.cedar_decision?.reason || "Transcript phrase mismatch"}`);
          void refreshAudits();
        } else {
          setLockStatus(`ATOMIC CONFLICT (${res.status}) · ${d.detail || "Already locked"}`);
        }
        return;
      }
    } catch {
      // static fallback
    }

    if (evalRes) {
      const out = lockStaticMirror(journeyId, trainNo, lockPhrase, evalRes.verdict);
      if (out.status === 200 && out.locked_fallback) {
        setLockStatus(
          `ALLOW · Locked ${out.locked_fallback.train_no} ${out.locked_fallback.train_name} (Pf ${out.locked_fallback.platform}) atomically.`,
        );
        void runEvaluation();
      } else if (out.status === 403) {
        setLockStatus(`CEDAR DENY · ${out.reason}`);
      } else {
        setLockStatus(`ATOMIC CONFLICT (409) · ${out.reason}`);
      }
      setAudits(getStaticAudits());
    }
  }

  async function runSafetyProbe(probeType: string) {
    try {
      const res = await fetch("./api/v1/safety/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ probe_type: probeType, journey_id: journeyId }),
      });
      if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
        const d = await res.json();
        setProbeBanner(
          `[${d.cedar_decision.decision}] ${d.cedar_decision.action} by ${d.cedar_decision.principal} — ${d.cedar_decision.reason}`,
        );
        void refreshAudits();
        return;
      }
    } catch {
      // static fallback
    }

    const item = probeStaticMirror(probeType, journeyId);
    setProbeBanner(`[${item.decision}] ${item.action} by ${item.principal} — ${item.reason}`);
    setAudits(getStaticAudits());
  }

  const v = evalRes?.verdict;
  const probPct = v ? Math.round(v.survival_probability * 100) : 0;
  const isDanger =
    v &&
    (v.state === "HIGH_MISS_RISK" ||
      v.state === "MISSED_REROUTE_ACTIVE" ||
      v.state === "TELEMETRY_UNTRUSTED");
  const isWarn = v && v.state === "BUFFER_SHRINKING";

  // Time ruler math
  const totalScale = Math.max(
    schedBuffer,
    v ? reportedDelay + v.unreported_fog_drag_min + v.transfer_walk_min : schedBuffer,
    10,
  );
  const pctDelay = v ? (reportedDelay / totalScale) * 100 : 30;
  const pctFog = v ? (v.unreported_fog_drag_min / totalScale) * 100 : 20;
  const pctFob = v ? (v.transfer_walk_min / totalScale) * 100 : 15;
  const pctRem = v
    ? (Math.abs(v.expected_usable_margin_min) / totalScale) * 100
    : 20;

  const pfCount = JUNCTION_PLATFORMS[junctionCode] || 10;
  const firstFallbackPf = v?.verified_fallbacks?.[0]?.platform;

  return (
    <div className="board-shell">
      <header className="station-header">
        <div className="station-brand">
          <div className="station-plate">KOHRA · कोहरा</div>
          <div className="station-sub">
            2 AM WINTER-FOG RAIL JUNCTION CONNECTION SURVIVAL &amp; REROUTE ENGINE
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-action"
            disabled={runningDemo}
            onClick={() => void runGuidedIncidentWalkthrough()}
          >
            {runningDemo ? "Running 2 AM Incident..." : "▶ Run 2 AM Incident"}
          </button>
          <div className="region-stamp">
            AWS ap-south-1 (Mumbai) · Code + Cedar Decides · Model Words Only
          </div>
        </div>
      </header>

      {demoStepBanner && (
        <div
          className="story-banner"
          style={{ borderLeftColor: "var(--rail-yellow)", fontFamily: "var(--mono)", fontSize: "0.8rem" }}
        >
          {demoStepBanner}
        </div>
      )}

      {/* Live North-India Fog Corridor Strip */}
      <section aria-label="Live North-India Junction Visibility">
        <div className="corridor-strip">
          {Object.keys(JUNCTION_PLATFORMS).map((code) => {
            const w = weatherMap[code];
            const vis = w ? w.visibility_m : null;
            const visColor =
              vis !== null && vis < 200
                ? "var(--signal-red)"
                : vis !== null && vis < 800
                  ? "var(--sodium-amber)"
                  : "var(--text-main)";
            return (
              <button
                key={code}
                type="button"
                onClick={() => switchToLiveJunction(code)}
                className={`corridor-cell ${junctionCode === code && dataMode.startsWith("LIVE") ? "active" : ""}`}
              >
                <div className="corridor-top">
                  <span>{code}</span>
                  <span style={{ color: "var(--text-muted)" }}>{w?.temp_c ?? "--"}°C</span>
                </div>
                <div className="corridor-vis" style={{ color: visColor }}>
                  {vis !== null ? `${Math.round(vis)} m` : "Loading..."}
                </div>
                <div className="corridor-meta">
                  {w ? w.fog_band.replace(/_/g, " ") : "Open-Meteo"}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recorded December Nights + Live Mode Switcher */}
      <div className="scenario-bar">
        <span className="scenario-label">Recorded Dec Fog Replays:</span>
        {scenarios.map((sc) => (
          <button
            key={sc.scenario_id}
            type="button"
            onClick={() => applyScenario(sc)}
            className={`btn-tab ${activeScenarioId === sc.scenario_id ? "selected" : ""}`}
          >
            {sc.title}
          </button>
        ))}
        <button
          type="button"
          onClick={() => switchToLiveJunction(junctionCode)}
          className={`btn-tab ${dataMode.startsWith("LIVE") ? "selected" : ""}`}
        >
          Use Live {junctionCode} Open-Meteo Now
        </button>
      </div>

      {storyText && <div className="story-banner">{storyText}</div>}

      {/* Poster-Scale Verdict Masthead + Time Ruler */}
      {v && (
        <section className="verdict-masthead">
          <div className="verdict-poster">
            <div>
              <span
                className={`verdict-state-tag ${
                  isDanger ? "state-danger" : isWarn ? "state-warn" : "state-safe"
                }`}
              >
                {v.state} · {v.telemetry_trust}
              </span>
              <div
                className={`poster-prob ${
                  isDanger ? "prob-danger" : isWarn ? "prob-warn" : "prob-safe"
                }`}
              >
                {probPct}%
              </div>
              <div className="poster-caption">
                CONNECTION SURVIVAL PROBABILITY (±{v.uncertainty_sigma_min}m σ)
              </div>
            </div>
            <div className="poster-caption" style={{ marginTop: 18 }}>
              {leg1No} {leg1Name} → <strong>{v.junction_code}</strong> → {leg2No} {leg2Name}
              <br />
              Source: <strong>{v.data_mode}</strong>
            </div>
          </div>

          <div className="verdict-ruler-pane">
            <h1 className="verdict-headline">{v.action_headline}</h1>

            <div className="comparison-row">
              <div className="metric-block">
                <div className="m-label">Standard App Buffer</div>
                <div className="m-val">+{v.naive_app_buffer_min} min</div>
              </div>
              <div className="metric-block">
                <div className="m-label">Hidden Fog Crawl</div>
                <div className="m-val" style={{ color: "var(--sodium-amber)" }}>
                  -{v.unreported_fog_drag_min} min
                </div>
              </div>
              <div className="metric-block">
                <div className="m-label">
                  FOB Pf {arrPf}→Pf {depPf} Walk
                </div>
                <div className="m-val" style={{ color: "var(--rail-yellow)" }}>
                  -{v.transfer_walk_min} min
                </div>
              </div>
              <div className="metric-block">
                <div className="m-label">True Net Usable Margin</div>
                <div
                  className="m-val"
                  style={{
                    color:
                      v.expected_usable_margin_min < 0
                        ? "var(--signal-red)"
                        : "var(--signal-green)",
                  }}
                >
                  {v.expected_usable_margin_min >= 0 ? "+" : ""}
                  {v.expected_usable_margin_min} min
                </div>
              </div>
            </div>

            <div className="ruler-wrap">
              <div className="ruler-header">
                <span>Scheduled Connection Window ({schedBuffer} min)</span>
                <span>
                  p10..p90 Band: [{v.p10_margin_min}m .. {v.p90_margin_min >= 0 ? "+" : ""}
                  {v.p90_margin_min}m]
                </span>
              </div>
              <div className="ruler-track">
                <div className="seg-delay" style={{ width: `${pctDelay}%` }}>
                  Reported {reportedDelay}m
                </div>
                {v.unreported_fog_drag_min > 0 && (
                  <div className="seg-fog" style={{ width: `${pctFog}%` }}>
                    Fog +{v.unreported_fog_drag_min}m
                  </div>
                )}
                <div className="seg-fob" style={{ width: `${pctFob}%` }}>
                  FOB {v.transfer_walk_min}m
                </div>
                {v.expected_usable_margin_min >= 0 ? (
                  <div className="seg-margin" style={{ width: `${pctRem}%` }}>
                    +{v.expected_usable_margin_min}m Safe
                  </div>
                ) : (
                  <div className="seg-deficit" style={{ width: `${pctRem}%` }}>
                    {v.expected_usable_margin_min}m Miss
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Middle Work Grid: Physical FOB Platform Cross-Section + Live Chaos Sliders */}
      <div className="work-grid">
        <section className="section-box">
          <h2 className="section-title">
            <span>
              {v?.junction_name || junctionCode} · Foot-Overbridge Cross-Section ({pfCount} Platforms)
            </span>
            <span style={{ color: "var(--signal-red)" }}>NEVER CROSS TRACKS</span>
          </h2>
          <div className="fob-svg-box">
            <PlatformCrossSectionSvg
              platforms={pfCount}
              arrPf={arrPf}
              depPf={depPf}
              fallbackPf={isDanger ? firstFallbackPf : undefined}
              walkMin={v?.transfer_walk_min ?? 0}
            />
          </div>
          {v && <div className="tdr-note"><strong>IRCTC / Railway TDR Rule:</strong> {v.tdr_guidance}</div>}
        </section>

        <section className="section-box">
          <h2 className="section-title">
            <span>Live Fog &amp; Stale-Sighting Chaos Simulator</span>
            <span style={{ color: "var(--text-muted)" }}>Hits /api/v1/evaluate</span>
          </h2>
          <div className="controls-grid">
            <div className="ctrl-field">
              <label>
                <span>Corridor Visibility</span>
                <strong>{visibilityM} m</strong>
              </label>
              <input
                type="range"
                min={20}
                max={2000}
                step={10}
                value={visibilityM}
                onChange={(e) => {
                  setDataMode("JUDGE_SIMULATION");
                  setVisibilityM(Number(e.target.value));
                }}
              />
            </div>

            <div className="ctrl-field">
              <label>
                <span>Last Sighting Staleness</span>
                <strong>{sightingAge} min old</strong>
              </label>
              <input
                type="range"
                min={1}
                max={120}
                step={1}
                value={sightingAge}
                onChange={(e) => setSightingAge(Number(e.target.value))}
              />
            </div>

            <div className="ctrl-field">
              <label>
                <span>Reported Delay (NTES)</span>
                <strong>{reportedDelay} min</strong>
              </label>
              <input
                type="range"
                min={0}
                max={120}
                step={1}
                value={reportedDelay}
                onChange={(e) => setReportedDelay(Number(e.target.value))}
              />
            </div>

            <div className="ctrl-field">
              <label>
                <span>Distance Remaining</span>
                <strong>{remKm} km</strong>
              </label>
              <input
                type="range"
                min={5}
                max={160}
                step={1}
                value={remKm}
                onChange={(e) => setRemKm(Number(e.target.value))}
              />
            </div>

            <div className="ctrl-field">
              <label>
                <span>Arrival → Departure Pf</span>
                <strong>
                  Pf {arrPf} → Pf {depPf}
                </strong>
              </label>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="number"
                  min={1}
                  max={pfCount}
                  value={arrPf}
                  onChange={(e) => setArrPf(Number(e.target.value))}
                  style={{ width: "50%" }}
                />
                <input
                  type="number"
                  min={1}
                  max={pfCount}
                  value={depPf}
                  onChange={(e) => setDepPf(Number(e.target.value))}
                  style={{ width: "50%" }}
                />
              </div>
            </div>

            <div className="ctrl-field">
              <label>
                <span>Passenger Mobility</span>
              </label>
              <select value={mobility} onChange={(e) => setMobility(e.target.value)}>
                <option value="solo_light">Solo · Light Backpack (1.0x)</option>
                <option value="heavy_luggage">Winter Suitcases / Trunks (1.55x)</option>
                <option value="senior_or_child">With Elderly Parent / Child (1.95x)</option>
                <option value="wheelchair_assist">Wheelchair / Ramp Assist (2.30x)</option>
              </select>
            </div>
          </div>

          <div style={{ marginTop: 12, display: "flex", gap: 12, alignItems: "center" }}>
            <label style={{ fontFamily: "var(--mono)", fontSize: "0.76rem", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={linkedPnr}
                onChange={(e) => setLinkedPnr(e.target.checked)}
                style={{ marginRight: 6 }}
              />
              Linked Connecting PNR (unlocks missed-connection TDR full refund)
            </label>
          </div>
        </section>
      </div>

      {/* Bottom Work Grid: Verified Onward Trains + Bilingual Strands Copilot | Step Functions + Cedar Safety */}
      <div className="work-grid">
        <section className="section-box">
          <h2 className="section-title">
            <span>
              Verified Onward Fallbacks ({junctionCode} → {destCode}) &amp; Atomic Lock
            </span>
            <span style={{ color: "var(--text-muted)" }}>Cedar Catalog Guarded</span>
          </h2>

          {v && v.verified_fallbacks.length > 0 ? (
            <>
              <table className="fallback-table">
                <thead>
                  <tr>
                    <th>Train</th>
                    <th>Pf</th>
                    <th>Departs</th>
                    <th>Classes</th>
                    <th>Lock</th>
                  </tr>
                </thead>
                <tbody>
                  {v.verified_fallbacks.map((fb) => (
                    <tr key={fb.train_no}>
                      <td>
                        <strong>{fb.train_no}</strong> {fb.train_name}
                      </td>
                      <td>Pf {fb.platform}</td>
                      <td>+{fb.dep_offset_min}m</td>
                      <td>{fb.class_hint}</td>
                      <td>
                        <button
                          type="button"
                          className="btn-outline"
                          onClick={() => {
                            setLockPhrase(`lock fallback ${fb.train_no}`);
                            void handleLockFallback(fb.train_no);
                          }}
                        >
                          Lock {fb.train_no}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="lock-bar">
                <input
                  type="text"
                  value={lockPhrase}
                  onChange={(e) => setLockPhrase(e.target.value)}
                  placeholder="Type exact consent: lock fallback 12560"
                />
                <button
                  type="button"
                  className="btn-action"
                  onClick={() =>
                    void handleLockFallback(v.verified_fallbacks[0].train_no)
                  }
                >
                  Confirm Transcript Lock
                </button>
              </div>
              {evalRes?.locked_fallback && (
                <div className="tdr-note" style={{ borderColor: "var(--signal-green)" }}>
                  <strong>Atomically Locked in DynamoDB:</strong>{" "}
                  {evalRes.locked_fallback.train_no} {evalRes.locked_fallback.train_name} (Pf{" "}
                  {evalRes.locked_fallback.platform}) — Quote: "
                  {evalRes.locked_fallback.passenger_quote}"
                </div>
              )}
              {lockStatus && <div className="tdr-note">{lockStatus}</div>}
            </>
          ) : (
            <div className="tdr-note">
              Select CNB→BSB, DDU→JBP, UMB→DLI, or AGC→BPL corridor to inspect pre-verified onward catalog.
            </div>
          )}

          {/* Bilingual Strands + Bedrock Copilot */}
          <div style={{ marginTop: 20, borderTop: "1px solid var(--line)", paddingTop: 16 }}>
            <h2 className="section-title">
              <span>Bilingual Junction Copilot (AWS Strands + Bedrock Nova)</span>
              <span>English / Hinglish</span>
            </h2>
            <div className="lock-bar" style={{ marginTop: 0 }}>
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask in Hinglish or English..."
              />
              <button
                type="button"
                className="btn-action"
                disabled={asking}
                onClick={() => void handleAsk()}
              >
                {asking ? "Checking..." : "Ask Copilot"}
              </button>
              {copilotAnswer && (
                <button type="button" className="btn-outline" onClick={speakBriefing}>
                  Speak Audio
                </button>
              )}
            </div>
            {copilotAnswer && (
              <div className="copilot-reply">
                <div>{copilotAnswer.replace(/\*\*/g, "")}</div>
                <div
                  style={{
                    marginTop: 6,
                    fontFamily: "var(--mono)",
                    fontSize: "0.71rem",
                    color: "var(--text-muted)",
                  }}
                >
                  {copilotMeta}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Step Functions Trace & Live Cedar Policy Safety Tab */}
        <section className="section-box">
          <h2 className="section-title">
            <span>AWS Step Functions Trace &amp; Cedar Fail-Closed Audit</span>
            <span style={{ color: "var(--text-muted)" }}>
              {evalRes ? `${evalRes.workflow.elapsed_ms} ms` : ""}
            </span>
          </h2>

          {evalRes && (
            <div className="step-list">
              {evalRes.workflow.steps.map((st) => (
                <div className="step-row" key={st.state}>
                  <div>
                    <strong>{st.state}</strong>
                    <div style={{ color: "var(--text-muted)", marginTop: 2 }}>{st.detail}</div>
                  </div>
                  <span
                    className={
                      st.cedar_decision === "DENY" ? "badge-deny" : "badge-allow"
                    }
                  >
                    {st.cedar_decision || st.status}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div style={{ marginTop: 18, borderTop: "1px solid var(--line)", paddingTop: 14 }}>
            <div
              style={{
                fontFamily: "var(--mono)",
                fontSize: "0.74rem",
                color: "var(--rail-yellow)",
                marginBottom: 8,
              }}
            >
              RED-TEAM AWS CEDAR POLICIES LIVE (CLICK TO TRIGGER FAIL-CLOSED DENY):
            </div>
            <div className="probe-buttons">
              <button
                type="button"
                className="btn-outline"
                onClick={() => void runSafetyProbe("agent_self_lock")}
              >
                Agent Tries Self-Lock
              </button>
              <button
                type="button"
                className="btn-outline"
                onClick={() => void runSafetyProbe("hallucinated_train")}
              >
                Hallucinated Train #99401
              </button>
              <button
                type="button"
                className="btn-outline"
                onClick={() => void runSafetyProbe("track_crossing")}
              >
                Track-Crossing Shortcut
              </button>
              <button
                type="button"
                className="btn-outline"
                onClick={() => void runSafetyProbe("stale_safe_claim")}
              >
                115m Stale "Safe" Claim
              </button>
            </div>

            {probeBanner && (
              <div className="tdr-note" style={{ borderColor: "var(--signal-red)", color: "#ffb4b7" }}>
                {probeBanner}
              </div>
            )}

            <div className="audit-feed">
              {audits.map((a, idx) => (
                <div className="step-row" key={`${a.evaluated_at_utc}-${idx}`}>
                  <div>
                    <span style={{ color: "var(--rail-yellow)" }}>{a.action}</span> ·{" "}
                    <span style={{ color: "var(--text-muted)" }}>{a.principal}</span>
                    <div style={{ color: "#cbd5e1", marginTop: 2 }}>{a.reason}</div>
                  </div>
                  <span className={a.decision === "ALLOW" ? "badge-allow" : "badge-deny"}>
                    {a.decision}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function PlatformCrossSectionSvg({
  platforms,
  arrPf,
  depPf,
  fallbackPf,
  walkMin,
}: {
  platforms: number;
  arrPf: number;
  depPf: number;
  fallbackPf?: number;
  walkMin: number;
}) {
  const width = 620;
  const height = 148;
  const padX = 28;
  const span = (width - padX * 2) / Math.max(1, platforms - 1);
  const pfX = (pf: number) => padX + (Math.min(platforms, Math.max(1, pf)) - 1) * span;

  const x1 = pfX(arrPf);
  const x2 = pfX(depPf);
  const bridgeY = 34;
  const deckY = 108;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="148" role="img" aria-label="Station Foot-Overbridge transfer path">
      {/* Overhead FOB steel truss */}
      <line x1={padX - 10} y1={bridgeY} x2={width - padX + 10} y2={bridgeY} stroke="#334155" strokeWidth="6" />
      <text x={padX} y={18} fill="#98a6b8" fontSize="10" fontFamily="IBM Plex Mono, monospace">
        FOOT-OVERBRIDGE SPAN · EST. TRANSFER WALK {walkMin} MIN
      </text>

      {/* Platforms & Tracks */}
      {Array.from({ length: platforms }, (_, i) => i + 1).map((pf) => {
        const cx = pfX(pf);
        const isArr = pf === arrPf;
        const isDep = pf === depPf;
        const isFb = fallbackPf !== undefined && pf === fallbackPf && pf !== depPf;
        const fill = isArr
          ? "#f2c94c"
          : isDep
            ? "#e5484d"
            : isFb
              ? "#2ea043"
              : "#1e293b";
        return (
          <g key={pf}>
            <line x1={cx} y1={bridgeY} x2={cx} y2={deckY} stroke="#1e293b" strokeWidth="2" strokeDasharray="3 3" />
            <rect x={cx - 12} y={deckY} width={24} height={16} fill={fill} />
            <text
              x={cx}
              y={deckY + 12}
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="700"
              fontFamily="IBM Plex Mono, monospace"
              fill={isArr || isFb ? "#090c10" : "#edf2f7"}
            >
              {pf}
            </text>
            {isArr && (
              <text x={cx} y={deckY + 30} textAnchor="middle" fontSize="9" fill="#f2c94c" fontFamily="IBM Plex Mono, monospace">
                ARR
              </text>
            )}
            {isDep && (
              <text x={cx} y={deckY + 30} textAnchor="middle" fontSize="9" fill="#ff8589" fontFamily="IBM Plex Mono, monospace">
                LEG2
              </text>
            )}
            {isFb && (
              <text x={cx} y={deckY + 30} textAnchor="middle" fontSize="9" fill="#6ee787" fontFamily="IBM Plex Mono, monospace">
                ALT
              </text>
            )}
          </g>
        );
      })}

      {/* Active passenger walk route over FOB */}
      <polyline
        points={`${x1},${deckY} ${x1},${bridgeY} ${x2},${bridgeY} ${x2},${deckY}`}
        fill="none"
        stroke="#f2c94c"
        strokeWidth="3"
      />
      <circle cx={x1} cy={bridgeY} r="4" fill="#f2c94c" />
      <circle cx={x2} cy={bridgeY} r="4" fill="#e5484d" />
    </svg>
  );
}
