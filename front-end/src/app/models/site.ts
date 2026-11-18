import { Project } from './project';

/**
 * One telemetry sample.
 *
 * Every measurement is nullable: the poller records `null` when a register
 * could not be read, which keeps "unknown" distinct from a genuine reading of
 * zero. Templates should render a placeholder for null rather than "0 V".
 */
export interface Reading {
  Battery_Voltage: number | null;
  Charge_Current: number | null;
  Temperature_Ambient: number | null;
  Temperature_Battery: number | null;
  Array_Voltage: number | null;
  Sweep_Pmax: number | null;
  Load_Voltage: number | null;
  Load_Current: number | null;
  measuredAt: string | null;
  reachable: boolean;
  error: string | null;
}

export type Performance = 'UP' | 'MEDIUM' | 'DOWN' | 'UNKNOWN';

/**
 * How the days ahead look for a solar-charged bank.
 *
 * Sunshine hours, not daylight hours: an overcast day reports near zero while a
 * clear winter one reports several, which is the distinction that decides
 * whether a depleted bank can recover without someone attending to it.
 */
export interface SunOutlook {
  next_days_sunshine_hours: number[];
  dark_days_ahead: number;
  dark: boolean;
}

export interface Analysis {
  temperature_ext?: number;
  avg_remaining_cloud?: number;
  sun_hours?: number;
  remaining_sun_hours?: number;
  battery_type?: string;
  battery_capacity_loss?: number;
  solar_charge_loss_clouds?: number;
  solar_charge_efficiency?: number;
  predicted_end_day_voltage?: number | null;
  current_battery_voltage?: number | null;
  performance: Performance;

  /** Position in the chemistry's usable resting range, 0 (empty) to 1 (full). */
  battery_level?: number | null;
  battery_weak?: boolean;
  sun_outlook?: SunOutlook;

  /**
   * Weak bank *and* no sunlight coming — the pair, not either alone.
   *
   * A weak bank under a clear forecast recharges itself, and a sunless week
   * does a healthy bank no harm. Only together do they mean the bank will keep
   * draining until someone replaces or recharges it.
   */
  replace_battery?: boolean;

  computedAt?: string;
}

export interface Site {
  _id: string;
  ip: string;
  nom: string;
  Battery_Type: 'AGM' | 'LITHIUM';
  latitude: number;
  longitude: number;
  project?: Project;

  // Optional on purpose. The list endpoints use `.lean()`, which skips Mongoose
  // hydration and therefore does not apply schema defaults — a station document
  // written before these fields existed comes back without them, and one that
  // has never been polled has nothing to report yet.
  lastReading?: Reading;
  lastAnalysis?: Analysis;

  /** ICMP reachability as of the last sweep. */
  status: boolean;
  lastSeenAt: string | null;
}

/**
 * The history endpoint's payload.
 *
 * `intervalSeconds` is the poller's cadence, sent alongside the samples so the
 * chart can tell a genuine outage from one late poll rather than guessing at it
 * from the sample spacing.
 */
export interface HistoryResponse {
  intervalSeconds: number;
  readings: HistoryPoint[];
}

/** A point from the time-series history endpoint. */
export interface HistoryPoint {
  ts: string;
  Battery_Voltage: number | null;
  Charge_Current: number | null;
  Array_Voltage: number | null;
  Load_Voltage: number | null;
  Load_Current: number | null;
  Temperature_Battery: number | null;
  Temperature_Ambient: number | null;
  Sweep_Pmax: number | null;
}
