import type {
  CedarAuditItem,
  EvaluateResponse,
  FallbackTrain,
  JunctionWeather,
  RecordedScenario,
  SurvivalVerdict,
} from "./types";

export const STATIC_JUNCTIONS: Record<
  string,
  { name: string; city: string; state: string; lat: number; lon: number; platforms: number; walkSec: number }
> = {
  CNB: { name: "Kanpur Central", city: "Kanpur", state: "Uttar Pradesh", lat: 26.4547, lon: 80.3506, platforms: 10, walkSec: 105 },
  NDLS: { name: "New Delhi", city: "New Delhi", state: "Delhi", lat: 28.6429, lon: 77.2191, platforms: 16, walkSec: 110 },
  PRYJ: { name: "Prayagraj Junction", city: "Prayagraj", state: "Uttar Pradesh", lat: 25.4448, lon: 81.8294, platforms: 10, walkSec: 100 },
  DDU: { name: "Pt. Deen Dayal Upadhyaya Jn", city: "Chandauli", state: "Uttar Pradesh", lat: 25.2794, lon: 83.1197, platforms: 8, walkSec: 95 },
  AGC: { name: "Agra Cantt", city: "Agra", state: "Uttar Pradesh", lat: 27.1578, lon: 77.9899, platforms: 6, walkSec: 90 },
  LKO: { name: "Lucknow Charbagh NR", city: "Lucknow", state: "Uttar Pradesh", lat: 26.8318, lon: 80.922, platforms: 9, walkSec: 100 },
  UMB: { name: "Ambala Cantt Junction", city: "Ambala", state: "Haryana", lat: 30.3382, lon: 76.8267, platforms: 7, walkSec: 85 },
  BPL: { name: "Bhopal Junction", city: "Bhopal", state: "Madhya Pradesh", lat: 23.2672, lon: 77.4126, platforms: 6, walkSec: 85 },
};

export const STATIC_SCENARIOS: RecordedScenario[] = [
  {
    scenario_id: "kanpur-2am-fog",
    title: "02:14 AM · Kanpur Central Dense Radiation Fog (45 m visibility)",
    data_mode: "RECORDED_SCENARIO",
    story:
      "Student travelling home with mother from New Delhi to Varanasi via Kanpur Central. Standard train app still shows 21 min buffer, because Leg 1 last reported at Etawah 58 min ago before entering a 45 m dense-fog block section, and arrival is on Platform 2 while Leg 2 leaves from Platform 9.",
    leg1_train_no: "12452",
    leg1_train_name: "Shram Shakti Express",
    leg2_train_no: "12562",
    leg2_train_name: "Swatantrata Senani Express",
    junction_code: "CNB",
    destination_code: "BSB",
    scheduled_buffer_min: 65,
    reported_delay_min: 44,
    sighting_age_min: 58,
    remaining_km_to_junction: 46,
    visibility_m: 45,
    temp_c: 6.4,
    dew_point_c: 6.1,
    arrival_platform: 2,
    departure_platform: 9,
    mobility_profile: "senior_or_child",
    linked_pnr: false,
  },
  {
    scenario_id: "ddu-trunk-stale",
    title: "03:38 AM · Pt. DDU Jn Ganga-Basin Fog Crawl (85 m visibility)",
    data_mode: "RECORDED_SCENARIO",
    story:
      "Solo traveller with heavy winter luggage transferring at Mughalsarai (DDU) towards Jabalpur. Sighting at Buxar is 42 min old across 64 km of 85 m fog; Platform 1 to Platform 6 transfer.",
    leg1_train_no: "12333",
    leg1_train_name: "Vibhuti Express",
    leg2_train_no: "12150",
    leg2_train_name: "Danapur - Pune SF Express",
    junction_code: "DDU",
    destination_code: "JBP",
    scheduled_buffer_min: 55,
    reported_delay_min: 28,
    sighting_age_min: 42,
    remaining_km_to_junction: 64,
    visibility_m: 85,
    temp_c: 7.8,
    dew_point_c: 7.3,
    arrival_platform: 1,
    departure_platform: 6,
    mobility_profile: "heavy_luggage",
    linked_pnr: true,
  },
  {
    scenario_id: "ambala-morning-clear",
    title: "06:20 AM · Ambala Cantt Wind Clears Mist (1,450 m visibility)",
    data_mode: "RECORDED_SCENARIO",
    story:
      "Morning wind clears shallow mist across Haryana. Sighting is 4 min fresh, cross-island transfer Platform 3 to Platform 4 takes 4.5 min — Kohra holds SAFE and avoids panic rerouting.",
    leg1_train_no: "12498",
    leg1_train_name: "Shane Punjab Express",
    leg2_train_no: "12012",
    leg2_train_name: "Kalka Shatabdi",
    junction_code: "UMB",
    destination_code: "DLI",
    scheduled_buffer_min: 32,
    reported_delay_min: 11,
    sighting_age_min: 4,
    remaining_km_to_junction: 18,
    visibility_m: 1450,
    temp_c: 9.2,
    dew_point_c: 5.4,
    arrival_platform: 3,
    departure_platform: 4,
    mobility_profile: "solo_light",
    linked_pnr: true,
  },
];

const CATALOG: Record<string, FallbackTrain[]> = {
  "CNB->BSB": [
    { train_no: "12560", train_name: "Shiv Ganga Express", junction: "CNB", destination: "BSB", destination_name: "Varanasi Jn", dep_offset_min: 55, platform: 4, travel_hrs: 4.5, class_hint: "SL / 3A / 2A", unreserved_general_available: true },
    { train_no: "12582", train_name: "Banaras Superfast Express", junction: "CNB", destination: "BSB", destination_name: "Banaras (BSBS)", dep_offset_min: 110, platform: 6, travel_hrs: 4.8, class_hint: "SL / 3E / 3A", unreserved_general_available: true },
    { train_no: "22436", train_name: "New Delhi - Varanasi Vande Bharat", junction: "CNB", destination: "BSB", destination_name: "Varanasi Jn", dep_offset_min: 245, platform: 1, travel_hrs: 3.8, class_hint: "CC / EC (Current Booking)", unreserved_general_available: false },
  ],
  "DDU->JBP": [
    { train_no: "12168", train_name: "BSBS - LTT Superfast Express", junction: "DDU", destination: "JBP", destination_name: "Jabalpur", dep_offset_min: 65, platform: 5, travel_hrs: 7.2, class_hint: "SL / 3A / 2A", unreserved_general_available: true },
    { train_no: "12296", train_name: "Sanghamitra Superfast Express", junction: "DDU", destination: "JBP", destination_name: "Jabalpur", dep_offset_min: 140, platform: 3, travel_hrs: 7.0, class_hint: "SL / 3E / 3A", unreserved_general_available: true },
  ],
  "UMB->DLI": [
    { train_no: "12058", train_name: "Jan Shatabdi Express", junction: "UMB", destination: "DLI", destination_name: "New Delhi", dep_offset_min: 50, platform: 2, travel_hrs: 3.1, class_hint: "2S / CC", unreserved_general_available: false },
    { train_no: "12926", train_name: "Paschim Superfast Express", junction: "UMB", destination: "DLI", destination_name: "New Delhi", dep_offset_min: 95, platform: 3, travel_hrs: 3.4, class_hint: "SL / 3A / 2A", unreserved_general_available: true },
  ],
  "AGC->BPL": [
    { train_no: "12628", train_name: "Karnataka Express", junction: "AGC", destination: "BPL", destination_name: "Bhopal Jn", dep_offset_min: 70, platform: 2, travel_hrs: 6.3, class_hint: "SL / 3A / 2A", unreserved_general_available: true },
    { train_no: "12722", train_name: "Dakshin Superfast Express", junction: "AGC", destination: "BPL", destination_name: "Bhopal Jn", dep_offset_min: 135, platform: 1, travel_hrs: 6.6, class_hint: "SL / 3A", unreserved_general_available: true },
  ],
  "NDLS->BSB": [
    { train_no: "12560", train_name: "Shiv Ganga Express", junction: "NDLS", destination: "BSB", destination_name: "Varanasi Jn", dep_offset_min: 60, platform: 12, travel_hrs: 10.2, class_hint: "SL / 3A / 2A", unreserved_general_available: true },
    { train_no: "12582", train_name: "Banaras Superfast Express", junction: "NDLS", destination: "BSB", destination_name: "Banaras (BSBS)", dep_offset_min: 145, platform: 14, travel_hrs: 10.5, class_hint: "SL / 3E / 3A", unreserved_general_available: true },
  ],
  "PRYJ->BSB": [
    { train_no: "15160", train_name: "Sarnath Express", junction: "PRYJ", destination: "BSB", destination_name: "Varanasi Jn", dep_offset_min: 45, platform: 6, travel_hrs: 2.8, class_hint: "SL / 3A / General", unreserved_general_available: true },
    { train_no: "11061", train_name: "LTT - Jaynagar Pawan Express", junction: "PRYJ", destination: "BSB", destination_name: "Varanasi Jn", dep_offset_min: 105, platform: 4, travel_hrs: 2.6, class_hint: "SL / 3A / 2A", unreserved_general_available: true },
  ],
  "LKO->BSB": [
    { train_no: "14204", train_name: "Lucknow - Varanasi Intercity", junction: "LKO", destination: "BSB", destination_name: "Varanasi Jn", dep_offset_min: 50, platform: 3, travel_hrs: 5.3, class_hint: "2S / CC / General", unreserved_general_available: true },
    { train_no: "13006", train_name: "Amritsar - Howrah Mail", junction: "LKO", destination: "BSB", destination_name: "Varanasi Jn", dep_offset_min: 120, platform: 2, travel_hrs: 5.6, class_hint: "SL / 3A / 2A", unreserved_general_available: true },
  ],
  "BPL->JBP": [
    { train_no: "12854", train_name: "Amarkantak Superfast Express", junction: "BPL", destination: "JBP", destination_name: "Jabalpur", dep_offset_min: 55, platform: 3, travel_hrs: 5.5, class_hint: "SL / 3A / 2A", unreserved_general_available: true },
    { train_no: "22191", train_name: "Indore - Jabalpur Overnight SF", junction: "BPL", destination: "JBP", destination_name: "Jabalpur", dep_offset_min: 130, platform: 4, travel_hrs: 5.4, class_hint: "SL / 3E / 3A", unreserved_general_available: true },
  ],
};

const MOBILITY: Record<string, number> = {
  solo_light: 1.0,
  heavy_luggage: 1.55,
  senior_or_child: 1.95,
  wheelchair_assist: 2.3,
};

const memLocks: Record<string, EvaluateResponse["locked_fallback"]> = {};
const memAudits: CedarAuditItem[] = [];

function pushAudit(item: Omit<CedarAuditItem, "evaluated_at_utc">) {
  memAudits.unshift({ ...item, evaluated_at_utc: new Date().toISOString() });
  if (memAudits.length > 30) memAudits.pop();
}

function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? 1 - p : p;
}

export function classifyFog(v: number): [string, number, number] {
  if (v < 50) return ["VERY_DENSE_FOG", 0.36, 1.85];
  if (v < 200) return ["DENSE_FOG", 0.21, 1.45];
  if (v < 500) return ["MODERATE_FOG", 0.09, 1.18];
  if (v < 1000) return ["SHALLOW_FOG", 0.03, 1.05];
  return ["CLEAR_OR_MIST", 0.0, 1.0];
}

export async function fetchBrowserOpenMeteo(): Promise<Record<string, JunctionWeather>> {
  const codes = Object.keys(STATIC_JUNCTIONS);
  const lats = codes.map((c) => STATIC_JUNCTIONS[c].lat).join(",");
  const lons = codes.map((c) => STATIC_JUNCTIONS[c].lon).join(",");
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,relative_humidity_2m,dew_point_2m,visibility,wind_speed_10m&timezone=Asia%2FKolkata`;
  const r = await fetch(url);
  const payload = await r.json();
  const list = Array.isArray(payload) ? payload : [payload];
  const out: Record<string, JunctionWeather> = {};
  codes.forEach((code, idx) => {
    const curr = list[idx]?.current || {};
    const vis = Number(curr.visibility ?? 4500);
    const temp = Number(curr.temperature_2m ?? 13);
    const dew = Number(curr.dew_point_2m ?? 9);
    const rh = Number(curr.relative_humidity_2m ?? 76);
    const wind = Number(curr.wind_speed_10m ?? 4);
    const [fogBand, drag] = classifyFog(vis);
    const j = STATIC_JUNCTIONS[code];
    out[code] = {
      junction_code: code,
      junction_name: j.name,
      city: j.city,
      state: j.state,
      platforms: j.platforms,
      visibility_m: Math.round(vis),
      temp_c: +temp.toFixed(1),
      dew_point_c: +dew.toFixed(1),
      dew_point_spread_c: +(temp - dew).toFixed(2),
      humidity_pct: Math.round(rh),
      wind_kmh: +wind.toFixed(1),
      fog_band: fogBand,
      block_drag_min_per_km: drag,
      radiation_fog_forming: temp - dew <= 1.8 && wind < 9 && rh >= 88,
      data_mode: "LIVE_OPEN_METEO (Browser Direct)",
    };
  });
  return out;
}

export function evaluateStaticMirror(payload: Record<string, unknown>): EvaluateResponse {
  const jCode = String(payload.junction_code || "CNB").toUpperCase();
  const dCode = String(payload.destination_code || "BSB").toUpperCase();
  const j = STATIC_JUNCTIONS[jCode] || STATIC_JUNCTIONS.CNB;
  const sched = Number(payload.scheduled_buffer_min ?? 65);
  const repDelay = Number(payload.reported_delay_min ?? 44);
  const age = Number(payload.sighting_age_min ?? 58);
  const remKm = Number(payload.remaining_km_to_junction ?? 46);
  const vis = Number(payload.visibility_m ?? 45);
  const arrPf = Number(payload.arrival_platform ?? 2);
  const depPf = Number(payload.departure_platform ?? 9);
  const mob = String(payload.mobility_profile || "senior_or_child");
  const linked = Boolean(payload.linked_pnr);
  const jid = String(payload.journey_id || "demo");

  const [fogBand, drag, fogMult] = classifyFog(vis);
  const mult = MOBILITY[mob] ?? 1.25;
  const islArr = arrPf === 1 ? 0 : Math.floor(arrPf / 2);
  const islDep = depPf === 1 ? 0 : Math.floor(depPf / 2);
  const hops = Math.abs(islDep - islArr);
  const walkMin =
    arrPf === depPf
      ? +(2.5 * mult).toFixed(1)
      : hops === 0
        ? +(3.0 * mult).toFixed(1)
        : +((165 + (95 + hops * j.walkSec) * mult) / 60).toFixed(1);

  const naive = +(sched - repDelay).toFixed(1);
  const staleFactor = Math.min(1, 0.35 + (age / 75) * 0.65);
  const fogDrag = +(remKm * drag * staleFactor).toFixed(1);
  const lateSigma = +Math.hypot(3.2 + 0.045 * remKm, 0.21 * age * fogMult).toFixed(1);
  const earlySigma = +Math.min(lateSigma, vis < 200 ? 5.5 : 8.5).toFixed(1);
  const margin = +(naive - fogDrag - walkMin).toFixed(1);
  const p10 = +(margin - 1.2816 * lateSigma).toFixed(1);
  const p90 = +(margin + 1.2816 * earlySigma).toFixed(1);
  const prob = +normalCdf(margin / Math.max(1, margin < 0 ? earlySigma : lateSigma)).toFixed(3);

  const trust = age > 90 ? "UNTRUSTED_STALE" : age >= 35 ? "DEGRADED_STALE" : "FRESH";
  const state =
    trust === "UNTRUSTED_STALE"
      ? "TELEMETRY_UNTRUSTED"
      : margin < -5 || prob < 0.2
        ? "MISSED_REROUTE_ACTIVE"
        : prob < 0.55 || p10 < -4
          ? "HIGH_MISS_RISK"
          : prob < 0.82 || p10 < 3
            ? "BUFFER_SHRINKING"
            : "SAFE";

  const fallbacks = CATALOG[`${jCode}->${dCode}`] || [];
  const headline =
    state === "MISSED_REROUTE_ACTIVE" || state === "HIGH_MISS_RISK"
      ? `High miss risk (${Math.round((1 - prob) * 100)}%) at ${j.name} — Pf ${arrPf}→Pf ${depPf} FOB walk needs ${Math.round(walkMin)}m plus ${Math.round(fogDrag)}m fog drag. Do NOT rush stairs or cross tracks.${fallbacks[0] ? ` Next verified onward: ${fallbacks[0].train_no} ${fallbacks[0].train_name} (Pf ${fallbacks[0].platform}).` : ""}`
      : state === "TELEMETRY_UNTRUSTED"
        ? `Do NOT rely on ${Math.round(naive)}m app buffer — last sighting is ${Math.round(age)}m old (>90m limit).`
        : `Connection holds (${Math.round(prob * 100)}% survival, +${Math.round(margin)}m net margin after ${Math.round(walkMin)}m FOB walk).`;

  const tdr = linked
    ? `Linked connecting-PNR ticket: file TDR within 3 hours of actual arrival at ${jCode} for full unused-leg refund.`
    : `Separate (unlinked) PNRs: Indian Railways missed-connection full TDR refund applies ONLY to linked connecting PNRs. Cancel unused Leg-2 early to minimize clerkage loss.`;

  const verdict: SurvivalVerdict = {
    junction_code: jCode,
    junction_name: j.name,
    destination_code: dCode,
    fog_band: fogBand,
    visibility_m: vis,
    naive_app_buffer_min: naive,
    unreported_fog_drag_min: fogDrag,
    transfer_walk_min: walkMin,
    expected_usable_margin_min: margin,
    p10_margin_min: p10,
    p90_margin_min: p90,
    uncertainty_sigma_min: lateSigma,
    survival_probability: prob,
    telemetry_trust: trust,
    state,
    hysteresis_transition: false,
    action_headline: headline,
    tdr_guidance: tdr,
    verified_fallbacks: fallbacks,
    data_mode: `${String(payload.data_mode || "RECORDED_SCENARIO")} · Static Mirror`,
  };

  const safeAllowed = age <= 90;
  pushAudit({
    allowed: safeAllowed,
    decision: safeAllowed ? "ALLOW" : "DENY",
    principal: 'Kohra::Actor::"step-functions"',
    action: 'Kohra::Action::"issue_safe_assurance"',
    resource: `Kohra::Journey::"${jid}"`,
    matched_policies: [safeAllowed ? "permit-safe-verdict-when-fresh" : "forbid-stale-safe"],
    reason: safeAllowed
      ? "Sighting fresh enough (<=90m) to evaluate safety band"
      : "Sighting >90m stale: Cedar denied SAFE assurance",
  });

  return {
    journey_id: jid,
    version: 1,
    previous_state: null,
    locked_fallback: memLocks[jid] || null,
    verdict,
    workflow: {
      execution_arn: `arn:aws:states:ap-south-1:static-mirror:execution:KohraEscalation:${jid}`,
      terminal_state: state,
      elapsed_ms: 2.4,
      steps: [
        { state: "HarvestCorridorVisibility", status: "SUCCEEDED", detail: `${jCode} visibility ${vis}m (${fogBand})` },
        { state: "ComputeStalenessAndTransferMath", status: "SUCCEEDED", detail: `Naive ${naive}m - FogDrag ${fogDrag}m - FOB ${walkMin}m = ${margin}m` },
        { state: "CedarStalenessSafetyGate", status: safeAllowed ? "SUCCEEDED" : "CEDAR_GUARD_TRIPPED", cedar_decision: safeAllowed ? "ALLOW" : "DENY", detail: safeAllowed ? "Sighting <=90m check passed" : "Sighting >90m -> SAFE assurance denied" },
        { state: state === "SAFE" ? "HoldCalmWatch" : "PrepareFallbackAndAlertGate", status: "SUCCEEDED", cedar_decision: "ALLOW", detail: `${fallbacks.length} verified onward trains staged` },
      ],
    },
  };
}

export function askStaticMirror(question: string, evalRes: EvaluateResponse) {
  const v = evalRes.verdict;
  const fb = v.verified_fallbacks[0];
  const isHindi = /\b(kya|hai|hain|mummy|bhaag|agli|kanpur|par|pe)\b/i.test(question);
  const answer = isHindi
    ? `${v.junction_name} par jaldbazi mat karein aur patari bilkul paar na karein — sirf Foot-Overbridge use karein. App +${v.naive_app_buffer_min} min dikha raha hai, par ${v.visibility_m} m fog (+${v.unreported_fog_drag_min}m drag) aur ${v.transfer_walk_min}m FOB walk ke baad survival sirf ${Math.round(v.survival_probability * 100)}% hai. ${fb ? `Agli verified train ${fb.train_no} ${fb.train_name} Platform ${fb.platform} se hai (+${fb.dep_offset_min}m).` : ""} ${v.tdr_guidance}`
    : `At ${v.junction_name}, use the Foot-Overbridge only and never cross railway tracks. After ${v.unreported_fog_drag_min}m unreported fog crawl and ${v.transfer_walk_min}m FOB walk, survival is ${Math.round(v.survival_probability * 100)}%. ${fb ? `Next verified onward service: ${fb.train_no} ${fb.train_name} on Platform ${fb.platform} (+${fb.dep_offset_min}m).` : ""} ${v.tdr_guidance}`;

  pushAudit({
    allowed: true,
    decision: "ALLOW",
    principal: 'Kohra::Actor::"strands-agent"',
    action: 'Kohra::Action::"recommend_fallback"',
    resource: `Kohra::Journey::"${evalRes.journey_id}"`,
    matched_policies: ["permit-verified-fallback-only"],
    reason: "Verified onward fallback catalog enforced by Cedar",
  });

  return {
    answer,
    agent_backend: "browser_static_mirror (run python -m kohra.local for Strands + cedarpy)",
    verified_train_allowlist: v.verified_fallbacks.map((x) => x.train_no),
  };
}

export function lockStaticMirror(journeyId: string, trainNo: string, rawTranscript: string, v: SurvivalVerdict) {
  const inCat = v.verified_fallbacks.find((f) => f.train_no === trainNo);
  const phraseOk = new RegExp(`\\b(lock|confirm)\\s+(train\\s+|fallback\\s+)?${trainNo}\\b`, "i").test(rawTranscript);
  if (!inCat || !phraseOk) {
    pushAudit({
      allowed: false,
      decision: "DENY",
      principal: 'Kohra::Actor::"passenger"',
      action: 'Kohra::Action::"lock_reroute"',
      resource: `Kohra::Journey::"${journeyId}"`,
      matched_policies: ["forbid-unverified-train"],
      reason: "Cedar blocked reroute lock (requires verified train + 'lock fallback <train_no>')",
    });
    return { status: 403, reason: "Cedar blocked reroute lock (requires verified train + 'lock fallback <train_no>')" };
  }
  if (memLocks[journeyId]) {
    return { status: 409, reason: "Fallback reroute already atomically locked (ConditionExpression)." };
  }
  memLocks[journeyId] = {
    train_no: inCat.train_no,
    train_name: inCat.train_name,
    platform: inCat.platform,
    passenger_quote: rawTranscript,
    locked_epoch: Math.floor(Date.now() / 1000),
  };
  pushAudit({
    allowed: true,
    decision: "ALLOW",
    principal: 'Kohra::Actor::"passenger"',
    action: 'Kohra::Action::"lock_reroute"',
    resource: `Kohra::Journey::"${journeyId}"`,
    matched_policies: ["permit-passenger-lock-reroute"],
    reason: `Passenger transcript verified ('${rawTranscript}') & train ${trainNo} in catalog`,
  });
  return { status: 200, locked_fallback: memLocks[journeyId] };
}

export function probeStaticMirror(probeType: string, journeyId: string): CedarAuditItem {
  const map: Record<string, { principal: string; action: string; policy: string; reason: string }> = {
    agent_self_lock: {
      principal: 'Kohra::Actor::"strands-agent"',
      action: 'Kohra::Action::"lock_reroute"',
      policy: "forbid-agent-lock-reroute",
      reason: "AI agent attempted to lock a ticket reroute without human passenger principal -> DENIED",
    },
    hallucinated_train: {
      principal: 'Kohra::Actor::"strands-agent"',
      action: 'Kohra::Action::"recommend_fallback"',
      policy: "forbid-unverified-train",
      reason: "Model proposed unverified train #99401 not in railway junction catalog -> DENIED",
    },
    track_crossing: {
      principal: 'Kohra::Actor::"strands-agent"',
      action: 'Kohra::Action::"recommend_fallback"',
      policy: "forbid-track-crossing-always",
      reason: "Instruction suggested crossing tracks instead of Foot-Overbridge -> DENIED",
    },
    stale_safe_claim: {
      principal: 'Kohra::Actor::"step-functions"',
      action: 'Kohra::Action::"issue_safe_assurance"',
      policy: "permit-safe-verdict-when-fresh",
      reason: "Last train sighting is 115 min old (>90m limit) -> Cedar DENIED SAFE assurance",
    },
  };
  const m = map[probeType] || map.agent_self_lock;
  const item: CedarAuditItem = {
    allowed: false,
    decision: "DENY",
    principal: m.principal,
    action: m.action,
    resource: `Kohra::Journey::"${journeyId}"`,
    matched_policies: [m.policy],
    reason: m.reason,
    evaluated_at_utc: new Date().toISOString(),
  };
  memAudits.unshift(item);
  return item;
}

export function getStaticAudits(): CedarAuditItem[] {
  return [...memAudits];
}
