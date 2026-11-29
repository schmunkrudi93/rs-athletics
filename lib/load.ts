/**
 * Load-Tracker: Einheiten (Dauer, RPE, GPS-Werte vom STATSports-Tracker) und
 * Wochensummen nach ISO-Kalenderwoche. ACWR/Ampel kommen in einer späteren Stufe.
 */
import { dayNumber, isoOf, isoWeekOf, mondayOf } from '@/lib/health';
import type { LoadSessionRow, LoadSessionType } from '@/lib/database.types';

export const LOAD_TYPES: { key: LoadSessionType; label: string }[] = [
  { key: 'sprint_field', label: 'Sprint Feld' },
  { key: 'sprint_indoor', label: 'Sprint Indoor' },
  { key: 'intervals', label: 'Intervalle' },
  { key: 'run', label: 'Dauerlauf' },
  { key: 'team', label: 'Team' },
];

export function loadTypeLabel(type: LoadSessionType): string {
  return LOAD_TYPES.find((t) => t.key === type)?.label ?? type;
}

/** Numerische Felder einer Einheit (Spaltenname in load_sessions). */
export type LoadField =
  | 'duration_min'
  | 'distance_km'
  | 'hsr_m'
  | 'high_int_m'
  | 'dist_per_min'
  | 'max_speed_kmh'
  | 'sprints'
  | 'accels'
  | 'decels';

export type LoadFieldDef = {
  key: LoadField;
  label: string;
  unit: string;
  /** Ganzzahl (Sprints/Accels/Decels) – keine Nachkommastellen erlaubt. */
  integer?: boolean;
};

/** GPS-Werte in der Reihenfolge der STATSports-App bzw. der alten Excel. */
export const GPS_FIELDS: LoadFieldDef[] = [
  { key: 'distance_km', label: 'Distanz', unit: 'km' },
  { key: 'hsr_m', label: 'HSR', unit: 'm' },
  { key: 'high_int_m', label: 'High Int. Dist.', unit: 'm' },
  { key: 'dist_per_min', label: 'Dist. pro min', unit: 'm/min' },
  { key: 'max_speed_kmh', label: 'Max Speed', unit: 'km/h' },
  { key: 'sprints', label: 'Sprints', unit: '', integer: true },
  { key: 'accels', label: 'Accels', unit: '', integer: true },
  { key: 'decels', label: 'Decels', unit: '', integer: true },
];

/**
 * Welche GPS-Felder je Einheitstyp angeboten werden:
 * - 'all'  : Tracker läuft mit (Feld, Intervalle, Team)
 * - 'km'   : Dauerlauf ohne Tracker – nur Distanz (GPS optional aufklappbar)
 * - 'none' : Sprint Indoor – kein GPS, nur Dauer + RPE
 */
export function gpsModeFor(type: LoadSessionType): 'all' | 'km' | 'none' {
  if (type === 'sprint_indoor') return 'none';
  if (type === 'run') return 'km';
  return 'all';
}

/** Session-RPE = Dauer (min) × RPE (1–10). null, wenn eins von beiden fehlt. */
export function sessionRpe(s: Pick<LoadSessionRow, 'duration_min' | 'rpe'>): number | null {
  return s.duration_min != null && s.rpe != null ? s.duration_min * s.rpe : null;
}

/** Hat die Einheit irgendeinen GPS-Wert außer Distanz? */
export function hasGps(s: LoadSessionRow): boolean {
  return GPS_FIELDS.some((f) => f.key !== 'distance_km' && s[f.key] != null);
}

// ---- Wochensummen (ISO-Kalenderwoche, Mo–So) --------------------------------

export type LoadTotals = {
  sessions: number;
  durationMin: number;
  /** Summe Session-RPE (nur Einheiten mit Dauer + RPE). */
  srpe: number;
  distanceKm: number;
  hsrM: number;
  highIntM: number;
  sprints: number;
  accels: number;
  decels: number;
  /** Höchste Geschwindigkeit der Woche; null ohne Messung. */
  maxSpeedKmh: number | null;
  /** Ø Distanz pro Minute über die Einheiten mit Wert; null ohne Messung. */
  distPerMin: number | null;
};

export type LoadWeek = {
  week: number;
  year: number;
  /** Montag/Sonntag als 'YYYY-MM-DD'. */
  start: string;
  end: string;
  current: boolean;
  totals: LoadTotals;
  /** Einheiten der Woche, neueste zuerst. */
  sessions: LoadSessionRow[];
};

export function sumSessions(sessions: LoadSessionRow[]): LoadTotals {
  const t: LoadTotals = {
    sessions: sessions.length,
    durationMin: 0,
    srpe: 0,
    distanceKm: 0,
    hsrM: 0,
    highIntM: 0,
    sprints: 0,
    accels: 0,
    decels: 0,
    maxSpeedKmh: null,
    distPerMin: null,
  };
  let dpmSum = 0;
  let dpmCount = 0;
  for (const s of sessions) {
    t.durationMin += s.duration_min ?? 0;
    t.srpe += sessionRpe(s) ?? 0;
    t.distanceKm += s.distance_km ?? 0;
    t.hsrM += s.hsr_m ?? 0;
    t.highIntM += s.high_int_m ?? 0;
    t.sprints += s.sprints ?? 0;
    t.accels += s.accels ?? 0;
    t.decels += s.decels ?? 0;
    if (s.max_speed_kmh != null) t.maxSpeedKmh = Math.max(t.maxSpeedKmh ?? 0, s.max_speed_kmh);
    if (s.dist_per_min != null) {
      dpmSum += s.dist_per_min;
      dpmCount++;
    }
  }
  t.distPerMin = dpmCount > 0 ? dpmSum / dpmCount : null;
  return t;
}

/** Sortierung: Datum absteigend, am selben Tag die zuletzt erfasste zuerst. */
export function sortSessionsDesc(sessions: LoadSessionRow[]): LoadSessionRow[] {
  return [...sessions].sort(
    (a, b) =>
      b.session_date.localeCompare(a.session_date) || b.created_at.localeCompare(a.created_at),
  );
}

/** Einheiten nach KW gruppiert, neueste Woche zuerst. Nur Wochen MIT Einheiten
 *  (für die Liste; die lückenlose Reihe braucht erst der ACWR). */
export function loadWeeks(sessions: LoadSessionRow[], todayIso: string): LoadWeek[] {
  const byMonday = new Map<number, LoadSessionRow[]>();
  for (const s of sortSessionsDesc(sessions)) {
    const mon = mondayOf(dayNumber(s.session_date));
    const list = byMonday.get(mon);
    if (list) list.push(s);
    else byMonday.set(mon, [s]);
  }
  const currentMonday = mondayOf(dayNumber(todayIso));
  return [...byMonday.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([mon, list]) => ({
      ...isoWeekOf(mon),
      start: isoOf(mon),
      end: isoOf(mon + 6),
      current: mon === currentMonday,
      totals: sumSessions(list),
      sessions: list,
    }));
}
