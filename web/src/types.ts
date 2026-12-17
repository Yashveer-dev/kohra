export interface FallbackTrain {
  train_no: string;
  train_name: string;
  junction: string;
  destination: string;
  destination_name: string;
  dep_offset_min: number;
  platform: number;
  travel_hrs: number;
  class_hint: string;
  unreserved_general_available: boolean;
}

export interface SurvivalVerdict {
  junction_code: string;
  junction_name: string;
  destination_code: string;
  fog_band: string;
  visibility_m: number;
  naive_app_buffer_min: number;
  unreported_fog_drag_min: number;
  transfer_walk_min: number;
  expected_usable_margin_min: number;
  p10_margin_min: number;
  p90_margin_min: number;
  uncertainty_sigma_min: number;
  survival_probability: number;
  telemetry_trust: string;
  state: string;
  hysteresis_transition: boolean;
  action_headline: string;
  tdr_guidance: string;
  verified_fallbacks: FallbackTrain[];
  data_mode: string;
}

export interface WorkflowStep {
  state: string;
  status: string;
  cedar_decision?: string;
  detail: string;
}

export interface EvaluateResponse {
  journey_id: string;
  version: number;
  previous_state: string | null;
  locked_fallback: {
    train_no: string;
    train_name: string;
    platform: number;
    passenger_quote: string;
    locked_epoch: number;
  } | null;
  verdict: SurvivalVerdict;
  workflow: {
    execution_arn: string;
    terminal_state: string;
    elapsed_ms: number;
    steps: WorkflowStep[];
  };
}

export interface RecordedScenario {
  scenario_id: string;
  title: string;
  data_mode: string;
  story: string;
  leg1_train_no: string;
  leg1_train_name: string;
  leg2_train_no: string;
  leg2_train_name: string;
  junction_code: string;
  destination_code: string;
  scheduled_buffer_min: number;
  reported_delay_min: number;
  sighting_age_min: number;
  remaining_km_to_junction: number;
  visibility_m: number;
  temp_c: number;
  dew_point_c: number;
  arrival_platform: number;
  departure_platform: number;
  mobility_profile: string;
  linked_pnr: boolean;
}

export interface JunctionWeather {
  junction_code: string;
  junction_name: string;
  city: string;
  state: string;
  platforms: number;
  visibility_m: number;
  temp_c: number;
  dew_point_c: number;
  dew_point_spread_c: number;
  humidity_pct: number;
  wind_kmh: number;
  fog_band: string;
  block_drag_min_per_km: number;
  radiation_fog_forming: boolean;
  data_mode: string;
}

export interface CedarAuditItem {
  allowed: boolean;
  decision: "ALLOW" | "DENY";
  principal: string;
  action: string;
  resource: string;
  matched_policies: string[];
  reason: string;
  evaluated_at_utc: string;
}
