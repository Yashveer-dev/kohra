import { useEffect, useRef, useState } from "react";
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

type Lang = "en" | "hi";
type MobileTab = "guide" | "ticket" | "ask";

const STATION_META: Record<
  string,
  { en: string; hi: string; platforms: number; dest: string; destEn: string; destHi: string }
> = {
  CNB: { en: "Kanpur Central", hi: "कानपुर सेंट्रल", platforms: 10, dest: "BSB", destEn: "Varanasi", destHi: "वाराणसी" },
  NDLS: { en: "New Delhi", hi: "नई दिल्ली", platforms: 16, dest: "BSB", destEn: "Varanasi", destHi: "वाराणसी" },
  PRYJ: { en: "Prayagraj Jn", hi: "प्रयागराज जं", platforms: 10, dest: "BSB", destEn: "Varanasi", destHi: "वाराणसी" },
  DDU: { en: "Mughalsarai (DDU)", hi: "दीन दयाल उपाध्याय जं", platforms: 8, dest: "JBP", destEn: "Jabalpur", destHi: "जबलपुर" },
  AGC: { en: "Agra Cantt", hi: "आगरा कैंट", platforms: 6, dest: "BPL", destEn: "Bhopal", destHi: "भोपाल" },
  LKO: { en: "Lucknow Charbagh", hi: "लखनऊ चारबाग", platforms: 9, dest: "BSB", destEn: "Varanasi", destHi: "वाराणसी" },
  UMB: { en: "Ambala Cantt", hi: "अंबाला कैंट", platforms: 7, dest: "DLI", destEn: "Delhi", destHi: "दिल्ली" },
  BPL: { en: "Bhopal Jn", hi: "भोपाल जंक्शन", platforms: 6, dest: "JBP", destEn: "Jabalpur", destHi: "जबलपुर" },
};

const QUICK_TRIPS: Record<string, { en: string; hi: string }> = {
  "kanpur-2am-fog": { en: "Kanpur · 2 AM Fog", hi: "कानपुर · रात 2 बजे कोहरा" },
  "ddu-trunk-stale": { en: "Mughalsarai · Heavy Bags", hi: "मुगलसराय · भारी सामान" },
  "ambala-morning-clear": { en: "Ambala · Clear Morning", hi: "अंबाला · साफ सुबह" },
};

export function App() {
  const [lang, setLang] = useState<Lang>("en");
  const [mobileTab, setMobileTab] = useState<MobileTab>("guide");
  const [scenarios, setScenarios] = useState<RecordedScenario[]>([]);
  const [weatherMap, setWeatherMap] = useState<Record<string, JunctionWeather>>({});
  const [activeTripId, setActiveTripId] = useState<string>("kanpur-2am-fog");

  // Journey state
  const [journeyId, setJourneyId] = useState<string>("kanpur-2am-fog");
  const [junctionCode, setJunctionCode] = useState<string>("CNB");
  const [destCode, setDestCode] = useState<string>("BSB");
  const [leg1No, setLeg1No] = useState<string>("12452");
  const [leg1Name, setLeg1Name] = useState<string>("Shram Shakti Express");
  const [leg2No, setLeg2No] = useState<string>("12562");
  const [leg2Name, setLeg2Name] = useState<string>("Swatantrata Senani Exp");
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

  // Verdict & passenger actions
  const [evalRes, setEvalRes] = useState<EvaluateResponse | null>(null);
  const [savedTrainNo, setSavedTrainNo] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState<boolean>(false);

  // Voice & question helper
  const [question, setQuestion] = useState<string>("");
  const [replyText, setReplyText] = useState<string>("");
  const [asking, setAsking] = useState<boolean>(false);
  const [listeningMic, setListeningMic] = useState<boolean>(false);

  // Discreet judge modal (hidden from everyday passengers)
  const [judgeModalOpen, setJudgeModalOpen] = useState<boolean>(false);
  const [audits, setAudits] = useState<CedarAuditItem[]>([]);
  const [probeBanner, setProbeBanner] = useState<string>("");
  const hasBackendRef = useRef<boolean | null>(null);

  async function refreshAudits() {
    if (hasBackendRef.current !== false) {
      try {
        const r = await fetch("./api/v1/safety/audits?limit=10");
        if (r.ok && r.headers.get("content-type")?.includes("application/json")) {
          const d = await r.json();
          setAudits(d.audits || []);
          return;
        }
      } catch {
        // static mirror
      }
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

    if (hasBackendRef.current === true) {
      try {
        const res = await fetch("./api/v1/evaluate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
          const data: EvaluateResponse = await res.json();
          setEvalRes(data);
          if (data.locked_fallback) setSavedTrainNo(data.locked_fallback.train_no);
          void refreshAudits();
          return;
        }
      } catch {
        // static mirror
      }
    }

    const mirrorData = evaluateStaticMirror(payload);
    setEvalRes(mirrorData);
    if (mirrorData.locked_fallback) setSavedTrainNo(mirrorData.locked_fallback.train_no);
    setAudits(getStaticAudits());
  }

  function applyScenario(sc: RecordedScenario) {
    const freshJid = `${sc.scenario_id}-${Date.now().toString().slice(-4)}`;
    setActiveTripId(sc.scenario_id);
    setJourneyId(freshJid);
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
    setSavedTrainNo(null);
    setReplyText("");

    void runEvaluation({
      journey_id: freshJid,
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

  function selectStationLive(code: string) {
    const meta = STATION_META[code] || STATION_META.CNB;
    const w = weatherMap[code];
    const vis = w ? w.visibility_m : 1200;
    const nextArr = Math.min(arrPf, meta.platforms);
    const nextDep = Math.min(depPf > meta.platforms ? meta.platforms : depPf, meta.platforms);
    const jid = `live-${code.toLowerCase()}-${Date.now().toString().slice(-3)}`;

    setActiveTripId(`live-${code}`);
    setJourneyId(jid);
    setJunctionCode(code);
    setDestCode(meta.dest);
    setVisibilityM(vis);
    setSightingAge(10);
    setArrPf(nextArr);
    setDepPf(nextDep === nextArr ? Math.min(meta.platforms, nextArr + 2) : nextDep);
    setDataMode("LIVE_OPEN_METEO");
    setSavedTrainNo(null);

    void runEvaluation({
      journey_id: jid,
      junction_code: code,
      destination_code: meta.dest,
      visibility_m: vis,
      sighting_age_min: 10,
      arrival_platform: nextArr,
      departure_platform: nextDep === nextArr ? Math.min(meta.platforms, nextArr + 2) : nextDep,
      data_mode: "LIVE_OPEN_METEO",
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
        if (wRes.ok && wRes.headers.get("content-type")?.includes("application/json")) {
          const wd = await wRes.json();
          setWeatherMap(wd.junctions || {});
        }
        if (scRes.ok && scRes.headers.get("content-type")?.includes("application/json")) {
          const sd = await scRes.json();
          const list: RecordedScenario[] = sd.scenarios || [];
          if (list.length > 0) {
            loadedBackend = true;
            hasBackendRef.current = true;
            setScenarios(list);
            applyScenario(list[0]);
          }
        }
      } catch {
        // static mirror
      }
      if (!loadedBackend) {
        hasBackendRef.current = false;
        setScenarios(STATIC_SCENARIOS);
        applyScenario(STATIC_SCENARIOS[0]);
        fetchBrowserOpenMeteo()
          .then((w) => setWeatherMap(w))
          .catch(() => {});
      }

      if (typeof window !== "undefined") {
        if (window.location.search.includes("judge=1") || window.location.search.includes("demo=1")) {
          setJudgeModalOpen(true);
        }
      }
    }
    void init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void runEvaluation();
    }, 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedBuffer, reportedDelay, sightingAge, remKm, visibilityM, arrPf, depPf, mobility, linkedPnr]);

  const v = evalRes?.verdict;
  const stationInfo = STATION_META[junctionCode] || STATION_META.CNB;
  const maxPf = stationInfo.platforms;

  const tone: "danger" | "warn" | "safe" = !v
    ? "safe"
    : v.state === "HIGH_MISS_RISK" ||
        v.state === "MISSED_REROUTE_ACTIVE" ||
        v.state === "TELEMETRY_UNTRUSTED"
      ? "danger"
      : v.state === "BUFFER_SHRINKING"
        ? "warn"
        : "safe";

  const activeBackup =
    v?.verified_fallbacks.find((f) => f.train_no === savedTrainNo) ||
    v?.verified_fallbacks[0];

  const humanCopy = (() => {
    if (!v) return { pill: "", headline: "", sub: "" };

    if (v.state === "TELEMETRY_UNTRUSTED") {
      return lang === "hi"
        ? {
            pill: "सावधान · पुराना लोकेशन अपडेट",
            headline: "ऐप के समय पर भरोसा न करें — ट्रेन अपडेट पुराना है",
            sub: `पिछली लोकेशन ${sightingAge} मिनट पहले मिली थी। सीढ़ियों पर न दौड़ें और अगली ट्रेन तैयार रखें।`,
          }
        : {
            pill: "Old train location",
            headline: "Do not trust the app timer — location update is too old",
            sub: `Last station sighting was ${sightingAge} min ago. Walk safely on the bridge and keep a backup train ready.`,
          };
    }

    if (tone === "danger") {
      const shortBy = Math.max(1, Math.abs(Math.round(v.expected_usable_margin_min)));
      return lang === "hi"
        ? {
            pill: "दौड़िए मत · छूटने का खतरा",
            headline: "सीढ़ियों पर दौड़िए मत — यह ट्रेन छूट सकती है",
            sub: activeBackup
              ? `कोहरे और पुल से चलने में ज्यादा समय लगेगा (${shortBy} मिनट कम पड़ेंगे)। आराम से प्लेटफॉर्म ${activeBackup.platform} पर अगली ट्रेन ${activeBackup.train_no} ${activeBackup.train_name} पकड़ें।`
              : `कोहरे और पुल पार करने में ${shortBy} मिनट कम पड़ेंगे। प्लेटफॉर्म 1 पूछताछ खिड़की से अगली ट्रेन देखें।`,
          }
        : {
            pill: "Do not run · High miss risk",
            headline: "Do not rush the stairs — this train will likely leave",
            sub: activeBackup
              ? `Fog slowdown and the bridge walk leave you ${shortBy} min short. Walk calmly to Platform ${activeBackup.platform} for ${activeBackup.train_no} ${activeBackup.train_name}.`
              : `Fog slowdown and the bridge walk leave you ${shortBy} min short. Check Platform 1 enquiry for the next train.`,
          };
    }

    if (tone === "warn") {
      return lang === "hi"
        ? {
            pill: "समय कम है · तैयार रहें",
            headline: "ट्रेन मिल सकती है — अभी कोच के गेट के पास आ जाएँ",
            sub: `स्टेशन आने से पहले सामान लेकर गेट पर तैयार रहें और सीधे पुल (FOB) से प्लेटफॉर्म ${depPf} पर जाएँ।`,
          }
        : {
            pill: "Tight transfer · Get ready",
            headline: "You can catch it — move near the coach door now",
            sub: `Stand ready with your bags before arrival and take the overhead bridge straight to Platform ${depPf}.`,
          };
    }

    const spare = Math.max(1, Math.round(v.expected_usable_margin_min));
    return lang === "hi"
      ? {
          pill: "आराम से मिलेगी",
          headline: "पर्याप्त समय है — बिना दौड़े पुल से जाएँ",
          sub: `पुल पार करने के बाद भी आपके पास लगभग ${spare} मिनट का अतिरिक्त समय बचेगा।`,
        }
      : {
          pill: "Safe connection",
          headline: "Plenty of time — walk calmly across the bridge",
          sub: `Even after walking across the overhead bridge to Platform ${depPf}, you have about ${spare} min to spare.`,
        };
  })();

  async function speakText(text: string) {
    if (typeof window === "undefined") return;
    setSpeaking(true);
    try {
      const r = await fetch("./api/v1/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (r.ok && r.headers.get("content-type")?.includes("audio")) {
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => setSpeaking(false);
        await audio.play();
        return;
      }
    } catch {
      // browser speech synthesis fallback
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang === "hi" ? "hi-IN" : "en-IN";
      u.rate = 0.95;
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(u);
    } else {
      setSpeaking(false);
    }
  }

  async function chooseBackupTrain(trainNo: string) {
    const phrase = `lock fallback ${trainNo}`;
    try {
      const res = await fetch("./api/v1/lock-reroute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          journey_id: journeyId,
          actor: "passenger",
          train_no: trainNo,
          raw_transcript: phrase,
        }),
      });
      if (res.headers.get("content-type")?.includes("application/json") && (res.ok || res.status === 409)) {
        setSavedTrainNo(trainNo);
        void runEvaluation();
        return;
      }
    } catch {
      // static fallback
    }
    if (v) {
      lockStaticMirror(journeyId, trainNo, phrase, v);
      setSavedTrainNo(trainNo);
      setAudits(getStaticAudits());
    }
  }

  async function submitQuestion(qRaw: string) {
    const q = qRaw.trim();
    if (!q) return;
    setQuestion(q);
    setAsking(true);
    try {
      const res = await fetch("./api/v1/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          journey_id: journeyId,
          question: q,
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
        setReplyText(String(d.answer || "").replace(/\*\*/g, ""));
        void refreshAudits();
        return;
      }
    } catch {
      // static fallback
    } finally {
      setAsking(false);
    }

    if (evalRes) {
      const d = askStaticMirror(q, evalRes);
      setReplyText(d.answer.replace(/\*\*/g, ""));
      setAudits(getStaticAudits());
    }
  }

  function startVoiceMic() {
    if (typeof window === "undefined") return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLite }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLite }).webkitSpeechRecognition;
    if (!SpeechRec) {
      void submitQuestion(
        lang === "hi"
          ? "Mummy saath hain, Pf 2 se Pf 9 bhaagun ya agli train loon?"
          : "Should I run across the bridge or take the next safe train?",
      );
      return;
    }
    const rec = new SpeechRec();
    rec.lang = lang === "hi" ? "hi-IN" : "en-IN";
    rec.interimResults = false;
    setListeningMic(true);
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || "";
      setListeningMic(false);
      if (transcript) void submitQuestion(transcript);
    };
    rec.onerror = () => setListeningMic(false);
    rec.onend = () => setListeningMic(false);
    rec.start();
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
        setProbeBanner(`${d.cedar_decision.decision}: ${d.cedar_decision.reason}`);
        void refreshAudits();
        return;
      }
    } catch {
      // static fallback
    }
    const item = probeStaticMirror(probeType, journeyId);
    setProbeBanner(`${item.decision}: ${item.reason}`);
    setAudits(getStaticAudits());
  }

  // Time comparison bar ratios
  const appBufferMin = Math.max(0, Math.round(v?.naive_app_buffer_min ?? 21));
  const fogMin = Math.max(0, Math.round(v?.unreported_fog_drag_min ?? 12));
  const walkMin = Math.max(1, Math.round(v?.transfer_walk_min ?? 11));
  const totalNeedMin = fogMin + walkMin;
  const maxBarScale = Math.max(appBufferMin, totalNeedMin, 20);
  const appBarRatio = Math.min(1, appBufferMin / maxBarScale);
  const fogWidthPct = Math.min(100, Math.round((fogMin / maxBarScale) * 100));
  const walkWidthPct = Math.min(100 - fogWidthPct, Math.round((walkMin / maxBarScale) * 100));

  const targetGuidePf = tone === "danger" && activeBackup ? activeBackup.platform : depPf;

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-row">
            <div className="brand-mark">
              <TrainIcon />
              <span>Kohra · कोहरा</span>
            </div>

            <nav className="route-switcher" aria-label="Sample trips">
              {scenarios.map((sc) => {
                const label = QUICK_TRIPS[sc.scenario_id];
                return (
                  <button
                    key={sc.scenario_id}
                    type="button"
                    className={`route-chip ${activeTripId === sc.scenario_id ? "active" : ""}`}
                    onClick={() => applyScenario(sc)}
                  >
                    {label ? (lang === "hi" ? label.hi : label.en) : sc.junction_code}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="topbar-actions">
            <div className="lang-toggle" role="group" aria-label="Language">
              <button
                type="button"
                className={`lang-opt ${lang === "en" ? "active" : ""}`}
                onClick={() => setLang("en")}
              >
                English
              </button>
              <button
                type="button"
                className={`lang-opt ${lang === "hi" ? "active" : ""}`}
                onClick={() => setLang("hi")}
              >
                हिन्दी
              </button>
            </div>

            <button
              type="button"
              className="judge-link"
              onClick={() => setJudgeModalOpen(true)}
            >
              <SlidersIcon />
              <span>{lang === "hi" ? "सिस्टम विवरण" : "System proof"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main 2-Pane Interactive App Workspace */}
      <main className="workspace">
        {/* LEFT PANE: Big Signal Answer + Editable Train Ticket */}
        <div className="left-pane">
          {/* 1. Big Traffic-Light Signal Answer (Always visible first on mobile & desktop) */}
          {v && (
            <section className={`signal-card ${tone}`} aria-live="polite">
              <div className="signal-head">
                <span className="signal-badge">
                  <span className="status-dot" />
                  {humanCopy.pill}
                </span>

                <button
                  type="button"
                  className="speak-btn"
                  onClick={() => void speakText(`${humanCopy.headline}. ${humanCopy.sub}`)}
                >
                  <SpeakerIcon />
                  <span>
                    {speaking
                      ? lang === "hi"
                        ? "बोल रहा है..."
                        : "Speaking..."
                      : lang === "hi"
                        ? "बोलकर सुनें"
                        : "Listen"}
                  </span>
                </button>
              </div>

              <h1 className="signal-headline">{humanCopy.headline}</h1>
              <p className="signal-action-line">{humanCopy.sub}</p>

              {/* 1-Second Visual Time Bar */}
              <div className="time-meter">
                <div className="meter-row">
                  <span className="meter-label">
                    {lang === "hi" ? "ऐप में बचा समय" : "App time left"}
                  </span>
                  <div className="meter-track">
                    <div
                      className="meter-fill-app"
                      style={{ transform: `scaleX(${appBarRatio})` }}
                    />
                  </div>
                  <span className="meter-val">{appBufferMin}m</span>
                </div>

                <div className="meter-row">
                  <span className="meter-label">
                    {lang === "hi" ? "असली ज़रूरत" : "Time needed"}
                  </span>
                  <div className="meter-track">
                    <div className="meter-fill-fog" style={{ width: `${fogWidthPct}%` }} />
                    <div className="meter-fill-walk" style={{ width: `${walkWidthPct}%` }} />
                  </div>
                  <span className="meter-val">{totalNeedMin}m</span>
                </div>

                <div className="meter-legend">
                  <div className="legend-items">
                    <span className="legend-Swatch">
                      <span className="swatch-box" style={{ background: "#d9822b" }} />
                      {lang === "hi" ? `कोहरा ${fogMin}m` : `Fog ${fogMin}m`}
                    </span>
                    <span className="legend-Swatch">
                      <span className="swatch-box" style={{ background: "#dc3e42" }} />
                      {lang === "hi" ? `पुल चलना ${walkMin}m` : `Bridge walk ${walkMin}m`}
                    </span>
                  </div>
                  <strong
                    className="tabular"
                    style={{
                      color:
                        v.expected_usable_margin_min < 0
                          ? "var(--danger-ink)"
                          : "var(--safe-ink)",
                    }}
                  >
                    {v.expected_usable_margin_min < 0
                      ? lang === "hi"
                        ? `${Math.abs(Math.round(v.expected_usable_margin_min))} मिनट कम`
                        : `${Math.abs(Math.round(v.expected_usable_margin_min))}m short`
                      : lang === "hi"
                        ? `+${Math.round(v.expected_usable_margin_min)} मिनट अतिरिक्त`
                        : `+${Math.round(v.expected_usable_margin_min)}m spare`}
                  </strong>
                </div>
              </div>
            </section>
          )}

          {/* Mobile Segmented App Bar — zero scrolling document feel on phones */}
          <div className="mobile-tabs" role="tablist">
            <button
              type="button"
              className={`m-tab ${mobileTab === "guide" ? "active" : ""}`}
              onClick={() => setMobileTab("guide")}
            >
              {lang === "hi" ? "पुल और अगली ट्रेन" : "Bridge & Trains"}
            </button>
            <button
              type="button"
              className={`m-tab ${mobileTab === "ticket" ? "active" : ""}`}
              onClick={() => setMobileTab("ticket")}
            >
              {lang === "hi" ? "मेरी ट्रेन बदलें" : "My Ticket"}
            </button>
            <button
              type="button"
              className={`m-tab ${mobileTab === "ask" ? "active" : ""}`}
              onClick={() => setMobileTab("ask")}
            >
              {lang === "hi" ? "सवाल पूछें" : "Ask Help"}
            </button>
          </div>

          {/* 2. Physical Perforated Train Connection Ticket */}
          <section
            className={`ticket-surface ${mobileTab !== "ticket" ? "hide-on-mobile" : ""}`}
          >
            {/* Arriving Train 1 */}
            <div className="ticket-section">
              <div className="ticket-kicker">
                <span>{lang === "hi" ? "पहली ट्रेन (आ रही है)" : "Arriving train"}</span>
                <span>{lang === "hi" ? "प्लेटफॉर्म और देरी बदलें" : "Tap to adjust"}</span>
              </div>
              <div className="train-title-row">
                <span className="train-num-tag">{leg1No}</span>
                <span className="train-name-text">{leg1Name}</span>
              </div>

              <div className="ticket-controls-row">
                <div className="control-pill">
                  <span className="control-label">
                    {lang === "hi" ? "आगमन" : "Arrives"}
                  </span>
                  <select
                    aria-label="Arrival platform"
                    className="pf-select"
                    value={arrPf}
                    onChange={(e) => setArrPf(Number(e.target.value))}
                  >
                    {Array.from({ length: maxPf }, (_, i) => i + 1).map((p) => (
                      <option key={p} value={p}>
                        {lang === "hi" ? `प्लेटफॉर्म ${p}` : `Pf ${p}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="control-pill">
                  <span className="control-label">
                    {lang === "hi" ? "लेट" : "Late"}
                  </span>
                  <div className="stepper">
                    <button
                      type="button"
                      className="step-btn"
                      aria-label="Decrease delay"
                      onClick={() => setReportedDelay((d) => Math.max(0, d - 5))}
                    >
                      -
                    </button>
                    <span className="step-val">{reportedDelay}m</span>
                    <button
                      type="button"
                      className="step-btn"
                      aria-label="Increase delay"
                      onClick={() => setReportedDelay((d) => Math.min(180, d + 5))}
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Signature Indian Railways Yellow Station Board Fold */}
            <div className="ticket-divider">
              <div className="station-board-pill">
                <select
                  aria-label="Transfer junction"
                  className="station-board-select"
                  value={junctionCode}
                  onChange={(e) => selectStationLive(e.target.value)}
                >
                  {Object.entries(STATION_META).map(([code, m]) => (
                    <option key={code} value={code}>
                      {lang === "hi" ? `${m.hi} (${code})` : `${m.en} (${code})`}
                    </option>
                  ))}
                </select>
              </div>

              <span className="fog-chip tabular">
                {visibilityM < 200
                  ? lang === "hi"
                    ? `घना कोहरा · ${visibilityM}m`
                    : `Heavy fog · ${visibilityM}m`
                  : lang === "hi"
                    ? `साफ मौसम · ${visibilityM}m`
                    : `Clear · ${visibilityM}m`}
              </span>
            </div>

            {/* Connecting Train 2 */}
            <div className="ticket-section">
              <div className="ticket-kicker">
                <span>{lang === "hi" ? "दूसरी ट्रेन (पकड़नी है)" : "Connecting train"}</span>
                <span>
                  {lang === "hi"
                    ? `${stationInfo.destHi} की ओर`
                    : `Towards ${stationInfo.destEn}`}
                </span>
              </div>
              <div className="train-title-row">
                <span className="train-num-tag">{leg2No}</span>
                <span className="train-name-text">{leg2Name}</span>
              </div>

              <div className="ticket-controls-row">
                <div className="control-pill">
                  <span className="control-label">
                    {lang === "hi" ? "प्रस्थान" : "Leaves"}
                  </span>
                  <select
                    aria-label="Departure platform"
                    className="pf-select"
                    value={depPf}
                    onChange={(e) => setDepPf(Number(e.target.value))}
                  >
                    {Array.from({ length: maxPf }, (_, i) => i + 1).map((p) => (
                      <option key={p} value={p}>
                        {lang === "hi" ? `प्लेटफॉर्म ${p}` : `Pf ${p}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="control-pill">
                  <span className="control-label">
                    {lang === "hi" ? "अंतर" : "Ticket gap"}
                  </span>
                  <div className="stepper">
                    <button
                      type="button"
                      className="step-btn"
                      aria-label="Decrease ticket gap"
                      onClick={() => setSchedBuffer((g) => Math.max(15, g - 5))}
                    >
                      -
                    </button>
                    <span className="step-val">{schedBuffer}m</span>
                    <button
                      type="button"
                      className="step-btn"
                      aria-label="Increase ticket gap"
                      onClick={() => setSchedBuffer((g) => Math.min(180, g + 5))}
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Who is walking? */}
            <div className="traveller-strip">
              <div className="ticket-kicker">
                <span>
                  {lang === "hi" ? "आपके साथ कौन चल रहा है?" : "Who is walking with you?"}
                </span>
              </div>
              <div className="traveller-grid">
                <button
                  type="button"
                  className={`trav-tile ${mobility === "solo_light" ? "active" : ""}`}
                  onClick={() => setMobility("solo_light")}
                >
                  <PersonIcon />
                  <span>{lang === "hi" ? "अकेले" : "Solo"}</span>
                </button>

                <button
                  type="button"
                  className={`trav-tile ${mobility === "heavy_luggage" ? "active" : ""}`}
                  onClick={() => setMobility("heavy_luggage")}
                >
                  <LuggageIcon />
                  <span>{lang === "hi" ? "भारी सामान" : "Heavy bags"}</span>
                </button>

                <button
                  type="button"
                  className={`trav-tile ${mobility === "senior_or_child" ? "active" : ""}`}
                  onClick={() => setMobility("senior_or_child")}
                >
                  <FamilyIcon />
                  <span>{lang === "hi" ? "बुजुर्ग / बच्चे" : "Elders / kids"}</span>
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT PANE: Station Bridge Diagram + Next Trains + Voice/Question Helper */}
        <div className="right-pane">
          {/* 1. Interactive Overhead Station Platform & Bridge Diagram */}
          <section
            className={`panel-card ${mobileTab !== "guide" ? "hide-on-mobile" : ""}`}
          >
            <div className="panel-header">
              <h2 className="panel-title">
                {lang === "hi"
                  ? `${stationInfo.hi} — पुल और प्लेटफॉर्म नक्शा`
                  : `${stationInfo.en} — Overhead Bridge Route`}
              </h2>
              <span className="panel-meta-pill">
                {lang === "hi"
                  ? `Pf ${arrPf} → Pf ${targetGuidePf} · पुल से ${walkMin} मिनट`
                  : `Pf ${arrPf} → Pf ${targetGuidePf} · ${walkMin}m bridge walk`}
              </span>
            </div>

            <div className="map-frame">
              <StationBridgeDiagram
                lang={lang}
                platforms={maxPf}
                arrPf={arrPf}
                depPf={depPf}
                safeBackupPf={tone === "danger" && activeBackup ? activeBackup.platform : undefined}
                walkMin={walkMin}
                onSelectPlatform={(pf) => setDepPf(pf)}
              />

              <div className="map-legend-row">
                <div className="map-key-group">
                  <span className="legend-Swatch">
                    <span className="swatch-box" style={{ background: "#f3c430", border: "1px solid #14181f" }} />
                    {lang === "hi" ? `आपकी ट्रेन (Pf ${arrPf})` : `Arriving (Pf ${arrPf})`}
                  </span>
                  {tone === "danger" && activeBackup ? (
                    <>
                      <span className="legend-Swatch">
                        <span className="swatch-box" style={{ background: "#258f47" }} />
                        {lang === "hi"
                          ? `अगली सुरक्षित ट्रेन (Pf ${activeBackup.platform})`
                          : `Safe next train (Pf ${activeBackup.platform})`}
                      </span>
                      <span className="legend-Swatch">
                        <span className="swatch-box" style={{ background: "#dc3e42" }} />
                        {lang === "hi"
                          ? `छूटने वाली ट्रेन (Pf ${depPf})`
                          : `Leaving soon (Pf ${depPf})`}
                      </span>
                    </>
                  ) : (
                    <span className="legend-Swatch">
                      <span className="swatch-box" style={{ background: "#14437a" }} />
                      {lang === "hi"
                        ? `अगली ट्रेन (Pf ${depPf})`
                        : `Connecting train (Pf ${depPf})`}
                    </span>
                  )}
                </div>
                <span>
                  {lang === "hi"
                    ? "किसी भी प्लेटफॉर्म पर टैप करके बदलें"
                    : "Tap any platform to change"}
                </span>
              </div>
            </div>

            <div className="safety-bar">
              <ShieldIcon />
              <span>
                {lang === "hi"
                  ? "कोहरे में कभी भी रेलवे ट्रैक (पटरी) पार न करें — हमेशा ऊपर वाले पुल (Foot-Overbridge) से जाएँ"
                  : "Never step onto railway tracks in fog — always cross using the overhead Foot-Overbridge"}
              </span>
            </div>
          </section>

          {/* 2. Next Safe Backup Trains & 1-Line Refund Helper */}
          {v && v.verified_fallbacks.length > 0 && (
            <section
              className={`panel-card ${mobileTab !== "guide" ? "hide-on-mobile" : ""}`}
            >
              <div className="panel-header">
                <h2 className="panel-title">
                  {lang === "hi"
                    ? `${stationInfo.destHi} के लिए अगली सुरक्षित ट्रेनें`
                    : `Next verified trains to ${stationInfo.destEn}`}
                </h2>
                <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                  {lang === "hi" ? "रेलवे समय-सारणी से सत्यापित" : "Official railway timetable"}
                </span>
              </div>

              <div className="backup-grid">
                {v.verified_fallbacks.map((fb) => {
                  const isChosen = savedTrainNo === fb.train_no;
                  return (
                    <div
                      key={fb.train_no}
                      className={`backup-card ${isChosen ? "selected" : ""}`}
                    >
                      <div>
                        <div className="backup-top">
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 15 }}>
                              <span className="tabular">{fb.train_no}</span> · {fb.train_name}
                            </div>
                            <div className="backup-meta tabular">
                              {lang === "hi"
                                ? `+${fb.dep_offset_min} मिनट बाद · कोच: ${fb.class_hint}`
                                : `Leaves in ${fb.dep_offset_min}m · ${fb.class_hint}`}
                            </div>
                          </div>
                          <span className="pf-yellow-badge">
                            {lang === "hi" ? `Pf ${fb.platform}` : `Pf ${fb.platform}`}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        className={`choose-btn ${isChosen ? "selected" : ""}`}
                        onClick={() => void chooseBackupTrain(fb.train_no)}
                      >
                        {isChosen ? (
                          <>
                            <CheckIcon />
                            <span>
                              {lang === "hi"
                                ? `चयनित · प्लेटफॉर्म ${fb.platform} पर जाएँ`
                                : `Selected · Walk to Pf ${fb.platform}`}
                            </span>
                          </>
                        ) : (
                          <span>
                            {lang === "hi" ? "यह बैकअप ट्रेन चुनें" : "Select backup train"}
                          </span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Clean 1-line Ticket Refund Switch */}
              <div className="refund-strip">
                <div style={{ flex: 1, minWidth: 220 }}>
                  <strong style={{ color: "var(--ink)" }}>
                    {lang === "hi" ? "टिकट रिफंड: " : "Ticket refund: "}
                  </strong>
                  {linkedPnr
                    ? lang === "hi"
                      ? "एक साथ बुक (Linked PNR) टिकट पर 3 घंटे के अंदर IRCTC पर TDR फाइल करें, पूरा रिफंड मिलेगा"
                      : "With a single Linked PNR, file TDR on IRCTC within 3 hours of arrival for a full refund"
                    : lang === "hi"
                      ? "अलग-अलग टिकट होने पर ट्रेन छूटने के बाद रिफंड नहीं मिलता — दूसरी टिकट चार्ट बनने से पहले कैंसिल करें"
                      : "Separate tickets do not get missed-train refunds — cancel your second ticket before chart preparation"}
                </div>

                <div className="pnr-switch" role="group" aria-label="Ticket booking type">
                  <button
                    type="button"
                    className={`pnr-opt ${!linkedPnr ? "active" : ""}`}
                    onClick={() => setLinkedPnr(false)}
                  >
                    {lang === "hi" ? "अलग टिकट" : "2 Separate Tickets"}
                  </button>
                  <button
                    type="button"
                    className={`pnr-opt ${linkedPnr ? "active" : ""}`}
                    onClick={() => setLinkedPnr(true)}
                  >
                    {lang === "hi" ? "लिंक्ड PNR" : "Linked PNR"}
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* 3. Simple Voice & 1-Tap Question Helper */}
          <section
            className={`panel-card ${mobileTab !== "ask" ? "hide-on-mobile" : ""}`}
          >
            <div className="panel-header" style={{ marginBottom: 10 }}>
              <h2 className="panel-title">
                {lang === "hi"
                  ? "बोलकर या लिखकर पूछें (हिन्दी / English)"
                  : "Ask a quick question in Hindi or English"}
              </h2>
            </div>

            <div className="chip-row">
              <button
                type="button"
                className="q-chip"
                onClick={() =>
                  void submitQuestion("Mummy saath hain, Pf 2 se Pf 9 bhaagun ya agli train loon?")
                }
              >
                Mummy saath hain, bhaagun ya agli train loon?
              </button>
              <button
                type="button"
                className="q-chip"
                onClick={() =>
                  void submitQuestion("Which platform does the next safe train leave from?")
                }
              >
                Which platform is the next train on?
              </button>
              <button
                type="button"
                className="q-chip"
                onClick={() => void submitQuestion("Kya missed ticket ka refund milega?")}
              >
                Kya missed ticket ka refund milega?
              </button>
            </div>

            <div className="ask-input-bar">
              <button
                type="button"
                className={`icon-btn ${listeningMic ? "listening" : ""}`}
                aria-label="Speak question"
                title={lang === "hi" ? "माइक से बोलें" : "Speak with microphone"}
                onClick={startVoiceMic}
              >
                <MicIcon />
              </button>

              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void submitQuestion(question);
                }}
                placeholder={
                  lang === "hi"
                    ? "अपना सवाल लिखें या माइक दबाएँ..."
                    : "Type your question or tap mic..."
                }
              />

              <button
                type="button"
                className="ask-submit-btn"
                disabled={asking}
                onClick={() => void submitQuestion(question)}
              >
                {asking ? "..." : lang === "hi" ? "पूछें" : "Ask"}
              </button>
            </div>

            {replyText && (
              <div className="reply-box">
                <span>{replyText}</span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Listen to answer"
                  style={{ flexShrink: 0, background: "var(--surface)" }}
                  onClick={() => void speakText(replyText)}
                >
                  <SpeakerIcon />
                </button>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Discreet Technical Proof Modal ONLY for Hackathon Judges */}
      {judgeModalOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setJudgeModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="AWS & Cedar System Proof"
        >
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>
                  Winter Hacks Technical Proof — Live Weather &amp; AWS Cedar Guards
                </h2>
                <div style={{ fontSize: 12, color: "var(--ink-secondary)", marginTop: 2 }}>
                  Strands Agents SDK · AWS Cedar (cedarpy) · DynamoDB Atomic Lock · AWS CDK ap-south-1
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close modal"
                onClick={() => setJudgeModalOpen(false)}
              >
                <CloseIcon />
              </button>
            </div>

            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
              Live North-India Junction Visibility (Open-Meteo → DynamoDB):
            </div>
            <div className="weather-grid">
              {Object.keys(STATION_META).map((code) => {
                const w = weatherMap[code];
                return (
                  <button
                    key={code}
                    type="button"
                    className={`weather-tile ${junctionCode === code && dataMode.startsWith("LIVE") ? "active" : ""}`}
                    onClick={() => selectStationLive(code)}
                  >
                    <div style={{ fontWeight: 600 }}>
                      {code} · {w ? `${w.temp_c}°C` : "--"}
                    </div>
                    <div className="tabular" style={{ fontSize: 14, fontWeight: 600, color: "var(--rail-navy)" }}>
                      {w ? `${Math.round(w.visibility_m)} m` : "Fetch live"}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="sim-sliders">
              <div className="sim-box">
                <label>
                  <span>Fog visibility</span>
                  <span className="tabular">{visibilityM} m</span>
                </label>
                <input
                  type="range"
                  min={20}
                  max={2000}
                  step={10}
                  value={visibilityM}
                  onChange={(e) => setVisibilityM(Number(e.target.value))}
                />
              </div>
              <div className="sim-box">
                <label>
                  <span>Last train sighting age</span>
                  <span className="tabular">{sightingAge} min old</span>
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
            </div>

            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
              Red-Team Fail-Closed AWS Cedar Policies (Click to trigger deterministic DENY):
            </div>
            <div className="chip-row">
              <button
                type="button"
                className="q-chip"
                onClick={() => void runSafetyProbe("agent_self_lock")}
              >
                AI tries to lock ticket without passenger
              </button>
              <button
                type="button"
                className="q-chip"
                onClick={() => void runSafetyProbe("hallucinated_train")}
              >
                Unverified train #99401
              </button>
              <button
                type="button"
                className="q-chip"
                onClick={() => void runSafetyProbe("track_crossing")}
              >
                Track-crossing shortcut
              </button>
              <button
                type="button"
                className="q-chip"
                onClick={() => void runSafetyProbe("stale_safe_claim")}
              >
                115m stale sighting claims Safe
              </button>
            </div>

            {probeBanner && (
              <div className="safety-bar" style={{ marginBottom: 12 }}>
                <ShieldIcon />
                <span>{probeBanner}</span>
              </div>
            )}

            <div>
              {audits.slice(0, 5).map((a, i) => (
                <div className="audit-item" key={`${a.evaluated_at_utc}-${i}`}>
                  <div>
                    <strong>{a.action}</strong> · {a.reason}
                  </div>
                  <span className={a.decision === "ALLOW" ? "tag-allow" : "tag-deny"}>
                    {a.decision}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* Architectural Overhead Station Platform & Foot-Overbridge Diagram */
function StationBridgeDiagram({
  lang,
  platforms,
  arrPf,
  depPf,
  safeBackupPf,
  walkMin,
  onSelectPlatform,
}: {
  lang: Lang;
  platforms: number;
  arrPf: number;
  depPf: number;
  safeBackupPf?: number;
  walkMin: number;
  onSelectPlatform: (pf: number) => void;
}) {
  const width = 680;
  const height = 188;
  const padX = 36;
  const span = (width - padX * 2) / Math.max(1, platforms - 1);
  const pfX = (pf: number) => padX + (Math.min(platforms, Math.max(1, pf)) - 1) * span;

  const destPf = safeBackupPf ?? depPf;
  const xStart = pfX(arrPf);
  const xEnd = pfX(destPf);
  const bridgeY = 44;
  const platformY = 122;
  const routeColor = safeBackupPf ? "#258f47" : "#14437a";
  const midX = (xStart + xEnd) / 2;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      role="img"
      aria-label="Railway platforms and overhead Foot-Overbridge walking route"
      style={{ display: "block", width: "100%", height: "auto" }}
    >
      {/* Overhead Foot-Overbridge Girder Deck */}
      <rect
        x={padX - 18}
        y={bridgeY - 10}
        width={width - (padX - 18) * 2}
        height={20}
        rx={6}
        fill="#e3e1da"
        stroke="#c8c4b8"
        strokeWidth="1"
      />
      <text
        x={padX - 8}
        y={20}
        fontSize="11.5"
        fontWeight="600"
        fill="#49505e"
      >
        {lang === "hi"
          ? "ऊपर वाला पुल (Foot-Overbridge · सीढ़ी / लिफ्ट)"
          : "Overhead Foot-Overbridge (Stairs & Lift)"}
      </text>

      {/* Parallel Steel Railway Tracks & Sleepers along bottom */}
      <line x1={padX - 18} y1={platformY + 34} x2={width - padX + 18} y2={platformY + 34} stroke="#b9b4a6" strokeWidth="2" />
      <line x1={padX - 18} y1={platformY + 40} x2={width - padX + 18} y2={platformY + 40} stroke="#b9b4a6" strokeWidth="2" />
      {Array.from({ length: 34 }, (_, i) => padX - 12 + i * 19).map((sx) => (
        <line
          key={sx}
          x1={sx}
          y1={platformY + 32}
          x2={sx}
          y2={platformY + 42}
          stroke="#c8c4b8"
          strokeWidth="2"
        />
      ))}

      {/* Platforms & Stairwells */}
      {Array.from({ length: platforms }, (_, i) => i + 1).map((pf) => {
        const cx = pfX(pf);
        const isArr = pf === arrPf;
        const isBackup = safeBackupPf !== undefined && pf === safeBackupPf;
        const isMissedDep = safeBackupPf !== undefined && pf === depPf && pf !== safeBackupPf;
        const isDirectDep = safeBackupPf === undefined && pf === depPf;

        const boxFill = isArr
          ? "#f3c430"
          : isBackup
            ? "#258f47"
            : isMissedDep
              ? "#dc3e42"
              : isDirectDep
                ? "#14437a"
                : "#ffffff";

        const boxStroke = isArr ? "#14181f" : isBackup || isMissedDep || isDirectDep ? boxFill : "#c5c0b4";
        const numFill = isBackup || isMissedDep || isDirectDep ? "#ffffff" : "#14181f";

        return (
          <g
            key={pf}
            style={{ cursor: "pointer" }}
            onClick={() => onSelectPlatform(pf)}
          >
            {/* Staircase vertical column */}
            <line
              x1={cx}
              y1={bridgeY + 10}
              x2={cx}
              y2={platformY - 6}
              stroke="#cbc7bc"
              strokeWidth="4"
            />
            <line
              x1={cx}
              y1={bridgeY + 10}
              x2={cx}
              y2={platformY - 6}
              stroke="#ffffff"
              strokeWidth="2"
              strokeDasharray="3 3"
            />

            {/* Arriving blue train coach indicator above Pf */}
            {isArr && (
              <rect
                x={cx - 16}
                y={platformY - 18}
                width={32}
                height={10}
                rx={3}
                fill="#14437a"
              />
            )}

            {/* Platform Deck Tile */}
            <rect
              x={cx - 16}
              y={platformY - 4}
              width={32}
              height={26}
              rx={6}
              fill={boxFill}
              stroke={boxStroke}
              strokeWidth="1.5"
            />
            <text
              x={cx}
              y={platformY + 13}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="600"
              fill={numFill}
            >
              {pf}
            </text>

            {/* Bottom role caption */}
            {isArr && (
              <text x={cx} y={height - 10} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#14181f">
                {lang === "hi" ? "आगमन" : "You"}
              </text>
            )}
            {isBackup && (
              <text x={cx} y={height - 10} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#135c2a">
                {lang === "hi" ? "सुरक्षित" : "Backup"}
              </text>
            )}
            {isDirectDep && !isArr && (
              <text x={cx} y={height - 10} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#14437a">
                {lang === "hi" ? "ट्रेन 2" : "Train 2"}
              </text>
            )}
            {isMissedDep && !isArr && (
              <text x={cx} y={height - 10} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#9e1c20">
                {lang === "hi" ? "छूटेगी" : "Tight"}
              </text>
            )}
          </g>
        );
      })}

      {/* Active Passenger Walking Path over the Bridge */}
      <polyline
        points={`${xStart},${platformY - 4} ${xStart},${bridgeY} ${xEnd},${bridgeY} ${xEnd},${platformY - 4}`}
        fill="none"
        stroke={routeColor}
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={xStart} cy={bridgeY} r="5" fill="#f3c430" stroke="#14181f" strokeWidth="1.5" />
      <circle cx={xEnd} cy={bridgeY} r="5" fill={routeColor} stroke="#ffffff" strokeWidth="1.5" />

      {/* Walk Duration Pill sitting right on the Bridge */}
      {xStart !== xEnd && (
        <g transform={`translate(${Math.min(width - 80, Math.max(80, midX))}, ${bridgeY})`}>
          <rect x="-42" y="-12" width="84" height="22" rx="6" fill={routeColor} />
          <text x="0" y="3" textAnchor="middle" fontSize="11" fontWeight="600" fill="#ffffff">
            {lang === "hi" ? `${walkMin} मिनट पैदल` : `${walkMin} min walk`}
          </text>
        </g>
      )}
    </svg>
  );
}

/* Uniform 18px 1.5-stroke Line Icons (Zero Emojis) */
interface SpeechRecognitionLite {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results?: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

function TrainIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="3" width="16" height="15" rx="3" />
      <path d="M4 11h16" />
      <path d="M12 3v8" />
      <circle cx="8.5" cy="14.5" r="1" />
      <circle cx="15.5" cy="14.5" r="1" />
      <path d="M8 18l-2 3" />
      <path d="M16 18l2 3" />
    </svg>
  );
}

function SpeakerIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M19 5a10 10 0 0 1 0 14" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="2" width="6" height="11" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="17" x2="12" y2="22" />
      <line x1="8" y1="22" x2="16" y2="22" />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="7" r="4" />
      <path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
    </svg>
  );
}

function LuggageIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="6" y="7" width="12" height="13" rx="2" />
      <path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
      <line x1="9" y1="20" x2="9" y2="22" />
      <line x1="15" y1="20" x2="15" y2="22" />
    </svg>
  );
}

function FamilyIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="6" r="3" />
      <path d="M3 21v-2a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4v2" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M15 21v-1.5a3 3 0 0 1 3-3h1a3 3 0 0 1 3 3V21" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function SlidersIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}
