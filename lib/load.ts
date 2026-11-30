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

// ---- ACWR (Acute:Chronic Workload Ratio) ------------------------------------
// Akut   = Summe der letzten 7 Tage (heute inklusive).
// Chronisch = Ø-Wochensumme der 7-Tage-Blöcke DAVOR (bis zu 4 Blöcke, Tage 8–35).
// „Entkoppelt" wie in der alten Excel (Woche / Ø der Vorwochen): die akute
// Woche steckt nicht im eigenen Vergleichswert. Mit 3 Blöcken = altes „Adjusted ACWR".
// Ein Block zählt nur, wenn er komplett NACH der ersten Einheit liegt – sonst
// würde der Schnitt künstlich klein und der ACWR künstlich hoch.

export const ACWR_MAX_BLOCKS = 4;
/** Mindestens so viele Vorwochen-Blöcke, bevor eine Ampel gezeigt wird. */
export const ACWR_MIN_BLOCKS = 3;

export type AcwrKey = 'distance' | 'hsr' | 'sprints' | 'accdec' | 'srpe';

export type AcwrMetricDef = {
  key: AcwrKey;
  label: string;
  unit: string;
  digits: number;
  /** Gewicht im Gesamt-Index; 0 = nur Anzeige (sRPE läuft separat). */
  weight: number;
  value: (s: LoadSessionRow) => number | null;
};

/** Gewichte wie im alten Player Load: Distanz 2, HSR 1,5, Sprints 3, Acc/Dec 3. */
export const ACWR_METRICS: AcwrMetricDef[] = [
  { key: 'sprints', label: 'Sprints', unit: '', digits: 0, weight: 3, value: (s) => s.sprints },
  { key: 'hsr', label: 'HSR', unit: 'm', digits: 0, weight: 1.5, value: (s) => s.hsr_m },
  {
    key: 'accdec',
    label: 'Accels + Decels',
    unit: '',
    digits: 0,
    weight: 3,
    value: (s) => (s.accels == null && s.decels == null ? null : (s.accels ?? 0) + (s.decels ?? 0)),
  },
  { key: 'distance', label: 'Distanz', unit: 'km', digits: 1, weight: 2, value: (s) => s.distance_km },
  { key: 'srpe', label: 'sRPE (alle Einheiten)', unit: 'AU', digits: 0, weight: 0, value: sessionRpe },
];

/** Diese Metriken erzwingen mind. Gelb, wenn sie einzeln über 1,5 liegen
 *  (hohe Geschwindigkeit = Risiko Oberschenkelrückseite). */
const CRITICAL_KEYS: AcwrKey[] = ['sprints', 'hsr'];

export type AcwrLevel = 'low' | 'optimal' | 'elevated' | 'spike';

/** Grenzen aus der alten Excel-Legende. */
export function acwrLevel(acwr: number): AcwrLevel {
  if (acwr < 0.8) return 'low';
  if (acwr <= 1.3) return 'optimal';
  if (acwr <= 1.5) return 'elevated';
  return 'spike';
}

export const ACWR_LEVEL_INFO: Record<AcwrLevel, { label: string; action: string }> = {
  low: { label: 'Niedrig', action: 'Unterforderung – oder bewusst Deload/Reha.' },
  optimal: { label: 'Optimal', action: 'Belastung gut angepasst.' },
  elevated: { label: 'Erhöht', action: 'Beobachten, auf Erholung achten.' },
  spike: { label: 'Spike', action: 'Überlastungsrisiko – nächste Tage reduzieren.' },
};

const LEVEL_RANK: Record<AcwrLevel, number> = { low: 0, optimal: 1, elevated: 2, spike: 3 };

export type AcwrRow = {
  def: AcwrMetricDef;
  /** Summe letzte 7 Tage. */
  acute: number;
  /** Ø-Wochensumme der Vorwochen-Blöcke; null in der Aufbauphase. */
  chronic: number | null;
  /** null: Aufbauphase oder chronisch = 0 (Metrik bisher nie vorgekommen). */
  acwr: number | null;
  /** Veränderung letzte 7 Tage vs. die 7 Tage davor in %; null ohne Vergleich. */
  vsPrevPct: number | null;
};

export type LoadStatus = {
  rows: AcwrRow[];
  /** Anzahl nutzbarer Vorwochen-Blöcke (0–4). */
  blocks: number;
  /** true = zu wenig Historie für eine Ampel. */
  building: boolean;
  /** Ab diesem Tag gibt es eine Ampel (nur in der Aufbauphase gesetzt). */
  readyFrom: string | null;
  /** Gewichteter Ø der GPS-ACWRs; null ohne Werte. */
  composite: number | null;
  /** Ampel inkl. Regel „Sprints/HSR einzeln > 1,5 -> mind. Erhöht". */
  level: AcwrLevel | null;
  /** Metriken, die die Ampel hochgezogen haben. */
  flagged: AcwrRow[];
};

export function loadStatus(sessions: LoadSessionRow[], todayIso: string): LoadStatus {
  const today = dayNumber(todayIso);
  const days = sessions.map((s) => dayNumber(s.session_date)).filter((d) => d <= today);
  const firstDay = days.length > 0 ? Math.min(...days) : today;

  // Block k: Tage [today − 7k − 6, today − 7k]; k = 0 ist die akute Woche.
  const blockStart = (k: number) => today - 7 * k - 6;
  let blocks = 0;
  while (blocks < ACWR_MAX_BLOCKS && blockStart(blocks + 1) >= firstDay) blocks++;
  const building = blocks < ACWR_MIN_BLOCKS;
  // Ampel möglich, sobald Block ACWR_MIN_BLOCKS komplett nach der ersten Einheit liegt.
  const readyFrom = building ? isoOf(firstDay + 7 * ACWR_MIN_BLOCKS + 6) : null;

  const sumBlock = (def: AcwrMetricDef, k: number) => {
    const start = blockStart(k);
    const end = start + 6;
    let sum = 0;
    for (const s of sessions) {
      const d = dayNumber(s.session_date);
      if (d >= start && d <= end) sum += def.value(s) ?? 0;
    }
    return sum;
  };

  const rows: AcwrRow[] = ACWR_METRICS.map((def) => {
    const acute = sumBlock(def, 0);
    const prev = sumBlock(def, 1);
    let chronic: number | null = null;
    if (!building) {
      let total = 0;
      for (let k = 1; k <= blocks; k++) total += sumBlock(def, k);
      chronic = total / blocks;
    }
    return {
      def,
      acute,
      chronic,
      acwr: chronic != null && chronic > 0 ? acute / chronic : null,
      vsPrevPct: firstDay <= blockStart(1) && prev > 0 ? ((acute - prev) / prev) * 100 : null,
    };
  });

  let wSum = 0;
  let wTotal = 0;
  for (const r of rows) {
    if (r.acwr == null || r.def.weight === 0) continue;
    wSum += r.acwr * r.def.weight;
    wTotal += r.def.weight;
  }
  const composite = wTotal > 0 ? wSum / wTotal : null;

  let level = composite != null ? acwrLevel(composite) : null;
  const flagged: AcwrRow[] = [];
  for (const r of rows) {
    if (!CRITICAL_KEYS.includes(r.def.key) || r.acwr == null || r.acwr <= 1.5) continue;
    flagged.push(r);
    if (level == null || LEVEL_RANK[level] < LEVEL_RANK.elevated) level = 'elevated';
  }

  return { rows, blocks, building, readyFrom, composite, level, flagged };
}

// ---- Sprint-Exposure: Tage seit dem letzten Lauf ≥ 90 % vmax -----------------

export const VMAX_EXPOSURE_PCT = 0.9;
/** Platzhalter-Grenzen (Tage): bis 7 grün, bis 14 gelb, darüber rot. */
export const EXPOSURE_WARN_DAYS = 7;
export const EXPOSURE_ALERT_DAYS = 14;

export type SpeedExposure = {
  /** Persönliche Höchstgeschwindigkeit aller Einheiten (km/h). */
  vmax: number;
  threshold: number;
  /** Letzte Einheit mit ≥ 90 % vmax. */
  last: LoadSessionRow;
  daysSince: number;
  level: 'ok' | 'warn' | 'alert';
};

export function speedExposure(sessions: LoadSessionRow[], todayIso: string): SpeedExposure | null {
  const withSpeed = sessions.filter((s) => s.max_speed_kmh != null && s.max_speed_kmh > 0);
  if (withSpeed.length === 0) return null;
  const vmax = Math.max(...withSpeed.map((s) => s.max_speed_kmh as number));
  const threshold = vmax * VMAX_EXPOSURE_PCT;
  const last = sortSessionsDesc(withSpeed).find((s) => (s.max_speed_kmh as number) >= threshold);
  if (!last) return null; // kann nicht passieren (vmax-Einheit selbst), aber typsicher
  const daysSince = dayNumber(todayIso) - dayNumber(last.session_date);
  return {
    vmax,
    threshold,
    last,
    daysSince,
    level:
      daysSince <= EXPOSURE_WARN_DAYS ? 'ok' : daysSince <= EXPOSURE_ALERT_DAYS ? 'warn' : 'alert',
  };
}

// ---- Planung: Basiswoche ± 5 / 10 / 20 % ------------------------------------
// Basis ist eine abgeschlossene Kalenderwoche (Mo–So) bzw. der Ø der letzten 4
// abgeschlossenen KWs – die laufende Woche ist unvollständig und taugt nicht.

export const PLAN_STEPS = [20, 10, 5, 0, -5, -10, -20] as const;

export type PlanMode = 'lastWeek' | 'avg4';

export type PlanMetric = {
  key: string;
  label: string;
  unit: string;
  digits: number;
  value: (t: LoadTotals) => number;
};

/** Planbare Summen-Werte (Max Speed / Dist. pro min sind keine Volumen -> fehlen). */
export const PLAN_METRICS: PlanMetric[] = [
  { key: 'distance', label: 'Distanz', unit: 'km', digits: 1, value: (t) => t.distanceKm },
  { key: 'hsr', label: 'HSR', unit: 'm', digits: 0, value: (t) => t.hsrM },
  { key: 'highInt', label: 'High Int. Dist.', unit: 'm', digits: 0, value: (t) => t.highIntM },
  { key: 'sprints', label: 'Sprints', unit: '', digits: 0, value: (t) => t.sprints },
  { key: 'accels', label: 'Accels', unit: '', digits: 0, value: (t) => t.accels },
  { key: 'decels', label: 'Decels', unit: '', digits: 0, value: (t) => t.decels },
  { key: 'duration', label: 'Dauer', unit: 'min', digits: 0, value: (t) => t.durationMin },
  { key: 'srpe', label: 'sRPE', unit: 'AU', digits: 0, value: (t) => t.srpe },
];

export type PlanBase = {
  /** z. B. „KW 48" oder „Ø KW 45–48". */
  label: string;
  /** Anzahl Wochen im Ø (1 bei „letzte Woche"); 0 = keine Daten. */
  weeks: number;
  /** Basiswerte je PLAN_METRICS-key (bei avg4: Ø pro Woche). */
  values: Record<string, number>;
};

export function planBase(sessions: LoadSessionRow[], todayIso: string, mode: PlanMode): PlanBase {
  const lastMonday = mondayOf(dayNumber(todayIso)) - 7;
  const days = sessions.map((s) => dayNumber(s.session_date));
  const firstMonday = days.length > 0 ? mondayOf(Math.min(...days)) : lastMonday + 7;

  // Wochen (Montage), die in die Basis eingehen – nur ab der ersten Einheit.
  const mondays: number[] = [];
  const want = mode === 'lastWeek' ? 1 : 4;
  for (let k = 0; k < want; k++) {
    const mon = lastMonday - 7 * k;
    if (mon >= firstMonday) mondays.push(mon);
  }

  const values: Record<string, number> = {};
  for (const m of PLAN_METRICS) values[m.key] = 0;
  for (const mon of mondays) {
    const t = sumSessions(
      sessions.filter((s) => {
        const d = dayNumber(s.session_date);
        return d >= mon && d <= mon + 6;
      }),
    );
    for (const m of PLAN_METRICS) values[m.key] += m.value(t);
  }
  if (mondays.length > 0) for (const m of PLAN_METRICS) values[m.key] /= mondays.length;

  const kw = (mon: number) => isoWeekOf(mon).week;
  const label =
    mondays.length === 0
      ? `KW ${kw(lastMonday)}`
      : mondays.length === 1
        ? `KW ${kw(mondays[0])}`
        : `Ø KW ${kw(mondays[mondays.length - 1])}–${kw(mondays[0])}`;
  return { label, weeks: mondays.length, values };
}

// ---- Verlauf: lückenlose Wochenreihe, Z-Scores, Monate ----------------------

export type WeekPoint = {
  week: number;
  year: number;
  /** Montag 'YYYY-MM-DD'. */
  start: string;
  current: boolean;
  totals: LoadTotals;
};

/** Alle KWs von der ersten Einheit bis heute, aufsteigend – auch Wochen ohne
 *  Einheit (mit Nullen), damit Diagramm und Z-Scores die echte Zeitachse haben. */
export function weekSeries(sessions: LoadSessionRow[], todayIso: string): WeekPoint[] {
  if (sessions.length === 0) return [];
  const byMonday = new Map<number, LoadSessionRow[]>();
  for (const s of sessions) {
    const mon = mondayOf(dayNumber(s.session_date));
    const list = byMonday.get(mon);
    if (list) list.push(s);
    else byMonday.set(mon, [s]);
  }
  const currentMonday = mondayOf(dayNumber(todayIso));
  const firstMonday = Math.min(...byMonday.keys());
  const out: WeekPoint[] = [];
  for (let mon = firstMonday; mon <= currentMonday; mon += 7) {
    out.push({
      ...isoWeekOf(mon),
      start: isoOf(mon),
      current: mon === currentMonday,
      totals: sumSessions(byMonday.get(mon) ?? []),
    });
  }
  return out;
}

/** Diagramm-Metriken: Volumen + Max Speed (Wochen-Höchstwert statt Summe). */
export const HISTORY_METRICS: PlanMetric[] = [
  ...PLAN_METRICS,
  {
    key: 'maxSpeed',
    label: 'Max Speed',
    unit: 'km/h',
    digits: 1,
    value: (t) => t.maxSpeedKmh ?? 0,
  },
];

// Z-Score einer Woche = (Wochenwert − Ø Vergleichswochen) / Standardabweichung.
// Vergleich = die abgeschlossenen Wochen DAVOR (max. 12), damit sich alte
// Werte nicht rückwirkend ändern und die Woche sich nicht selbst „normalisiert".
// Erst ab 7 Vergleichswochen – vorher springt die Standardabweichung zu stark.
export const Z_MAX_BASELINE = 12;
export const Z_MIN_BASELINE = 7;

export type ZMetric = { key: string; label: string; weight: number; value: (t: LoadTotals) => number };

/** Wie die alte Excel (Distanz, HSR, Sprints, Accels, Decels); Index gewichtet
 *  wie der ACWR (Distanz 2, HSR 1,5, Sprints 3, Accels + Decels zusammen 3). */
export const Z_METRICS: ZMetric[] = [
  { key: 'distance', label: 'Dist.', weight: 2, value: (t) => t.distanceKm },
  { key: 'hsr', label: 'HSR', weight: 1.5, value: (t) => t.hsrM },
  { key: 'sprints', label: 'Spr.', weight: 3, value: (t) => t.sprints },
  { key: 'accels', label: 'Acc', weight: 1.5, value: (t) => t.accels },
  { key: 'decels', label: 'Dec', weight: 1.5, value: (t) => t.decels },
];

export type ZRow = {
  week: number;
  year: number;
  start: string;
  /** z je Z_METRICS-key; null bei Standardabweichung 0. */
  z: Record<string, number | null>;
  /** Gewichteter Ø der z-Werte (gleiche Skala wie ein einzelner z). */
  index: number | null;
};

function mean(xs: number[]) {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}
function sd(xs: number[]) {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Z-Scores der abgeschlossenen Wochen, neueste zuerst. Leer, solange zu wenig Historie. */
export function weeklyZScores(series: WeekPoint[]): ZRow[] {
  const done = series.filter((w) => !w.current);
  const rows: ZRow[] = [];
  for (let i = Z_MIN_BASELINE; i < done.length; i++) {
    const baseline = done.slice(Math.max(0, i - Z_MAX_BASELINE), i);
    const z: Record<string, number | null> = {};
    let wSum = 0;
    let wTotal = 0;
    for (const m of Z_METRICS) {
      const xs = baseline.map((w) => m.value(w.totals));
      const s = sd(xs);
      const v = s > 0 ? (m.value(done[i].totals) - mean(xs)) / s : null;
      z[m.key] = v;
      if (v != null) {
        wSum += v * m.weight;
        wTotal += m.weight;
      }
    }
    rows.push({
      week: done[i].week,
      year: done[i].year,
      start: done[i].start,
      z,
      index: wTotal > 0 ? wSum / wTotal : null,
    });
  }
  return rows.reverse();
}

/** Abgeschlossene Wochen, die noch fehlen, bis es Z-Scores gibt. */
export function weeksUntilZ(series: WeekPoint[]): number {
  return Math.max(0, Z_MIN_BASELINE + 1 - series.filter((w) => !w.current).length);
}

/** Einordnung aus der alten Excel-Legende. */
export function zBand(z: number): { label: string; tone: 'normal' | 'up' | 'upStrong' | 'down' | 'downStrong' } {
  if (z > 1) return { label: 'Stark erhöht', tone: 'upStrong' };
  if (z > 0.5) return { label: 'Leicht erhöht', tone: 'up' };
  if (z < -1) return { label: 'Deutlich reduziert', tone: 'downStrong' };
  if (z < -0.5) return { label: 'Leicht reduziert', tone: 'down' };
  return { label: 'Normal', tone: 'normal' };
}

export type MonthRow = { key: string; label: string; totals: LoadTotals };

/** Summen je Kalendermonat, neuester zuerst. */
export function monthTotals(sessions: LoadSessionRow[]): MonthRow[] {
  const byMonth = new Map<string, LoadSessionRow[]>();
  for (const s of sessions) {
    const key = s.session_date.slice(0, 7);
    const list = byMonth.get(key);
    if (list) list.push(s);
    else byMonth.set(key, [s]);
  }
  const fmt = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return [...byMonth.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([key, list]) => ({
      key,
      label: fmt.format(new Date(`${key}-01T00:00:00Z`)),
      totals: sumSessions(list),
    }));
}
