import type { MeasurementRow, MetricRow } from '@/lib/database.types';
import { CATEGORY_ORDER, type MetricCategory } from '@/lib/constants';
import { dailyBest, dayKey, isBetter, recentAverage, sortMetrics, type RecentAverage } from '@/lib/metrics';
import { sprintDistance } from '@/lib/sprint-splits';

/**
 * Zusammenfassung einer Trainingseinheit (= alle Werte eines Athleten an einem
 * Kalendertag). Reine Berechnung ohne UI – dieselben Zahlen speisen später auch
 * das Teilen-Bild und die Push-Nachricht.
 *
 * Vergleichsbasis „Ø Form" ist der gleitende Schnitt (wie im Dashboard), aber
 * OHNE den Tag selbst: sonst zieht die heutige Einheit ihren eigenen Vergleich mit.
 */

/** Wie viele Einheiten der Mini-Verlauf zeigt (inkl. der aktuellen). */
const HISTORY_SESSIONS = 10;

export const SUMMARY_CATEGORY_LABELS: Partial<Record<MetricCategory, string>> = {
  sprint: 'Sprint',
  jump: 'Sprung',
  cod: 'Richtungswechsel',
  strength: 'Kraft',
  endurance: 'Ausdauer',
  custom: 'Sonstige',
};

export type MetricSummary = {
  metric: MetricRow;
  /** Alle Versuche des Tages (Eingabereihenfolge). */
  attempts: MeasurementRow[];
  top: number;
  /** Ø aller Versuche des Tages. */
  avg: number;
  /** Bestwert je Seite (nur Richtungswechsel mit Seitenangabe), sonst null. */
  sides: { left: number | null; right: number | null } | null;
  /** Gleitender Schnitt VOR diesem Tag; null = noch keine Vergleichsbasis. */
  form: RecentAverage | null;
  /** top − form.value (vorzeichenbehaftet, Metrik-Einheit). */
  vsForm: number | null;
  /** Ist der Tagesbestwert besser als die Form? */
  aboveForm: boolean | null;
  /** Neue Bestleistung? (Erster Wert überhaupt zählt nicht.) */
  isPB: boolean;
  /** Verbesserung ggü. alter Bestleistung (vorzeichenbehaftet). */
  pbDelta: number | null;
  /** Bestleistung VOR diesem Tag; null = erster Wert überhaupt. */
  priorBest: number | null;
  /** Tagesbestwerte der letzten Einheiten bis inkl. dieses Tages, aufsteigend. */
  history: { date: string; value: number }[];
};

/** Ein Sprintlauf mit Zwischenzeiten (gleiche run_id), Splits kurz → lang. */
export type SprintRun = {
  id: string;
  splits: { metric: MetricRow; value: number }[];
};

export type CategorySummary = {
  category: MetricCategory;
  label: string;
  metrics: MetricSummary[];
};

export type SessionSummary = {
  date: string;
  categories: CategorySummary[];
  /** Läufe mit mindestens zwei Splits (für die Lauf-Tabelle). */
  runs: SprintRun[];
  totals: {
    attempts: number;
    pbs: number;
    /** Gelaufene Meter: pro Lauf zählt die längste Strecke (Splits nicht doppelt). */
    sprintMeters: number;
    sprintRuns: number;
    jumps: number;
  };
};

/** Gehört die Metrik in die Trainings-Zusammenfassung? (Health/RSA haben eigene Ansichten.) */
export function isSummaryMetric(m: MetricRow): boolean {
  return m.category !== 'health' && !m.key.startsWith('rsa_');
}

/** Alle Tage mit mindestens einem Wert, neueste zuerst. */
export function sessionDates(rows: MeasurementRow[], metrics: MetricRow[]): string[] {
  const ok = new Set(metrics.filter(isSummaryMetric).map((m) => m.id));
  const days = new Set(rows.filter((r) => ok.has(r.metric_id)).map((r) => dayKey(r.tested_at)));
  return [...days].sort().reverse();
}

function mean(values: number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function bestValue(values: number[], higherIsBetter: boolean): number {
  return values.reduce((b, v) => (isBetter(v, b, higherIsBetter) ? v : b));
}

function summarizeMetric(metric: MetricRow, allRows: MeasurementRow[], date: string): MetricSummary {
  const hib = metric.higher_is_better;
  const sorted = [...allRows].sort(
    (a, b) => a.tested_at.localeCompare(b.tested_at) || a.created_at.localeCompare(b.created_at),
  );
  const attempts = sorted.filter((r) => dayKey(r.tested_at) === date);
  const before = sorted.filter((r) => dayKey(r.tested_at) < date);
  const values = attempts.map((r) => r.value);
  const top = bestValue(values, hib);
  const avg = mean(values);

  const daily = dailyBest(sorted, hib);
  const dailyBefore = daily.filter((r) => dayKey(r.tested_at) < date);
  // „now" = Ende des Einheitstages → Fenster endet genau vor der Einheit.
  const form = recentAverage(dailyBefore, new Date(`${date}T23:59:59`).getTime());
  const vsForm = form ? top - form.value : null;

  const priorBest = before.length > 0 ? bestValue(before.map((r) => r.value), hib) : null;
  const isPB = priorBest !== null && isBetter(top, priorBest, hib);

  const withSide = attempts.filter((r) => r.side);
  const sideBest = (side: 'left' | 'right') => {
    const v = attempts.filter((r) => r.side === side).map((r) => r.value);
    return v.length > 0 ? bestValue(v, hib) : null;
  };

  return {
    metric,
    attempts,
    top,
    avg,
    sides: withSide.length > 0 ? { left: sideBest('left'), right: sideBest('right') } : null,
    form,
    vsForm,
    aboveForm: form ? isBetter(top, form.value, hib) : null,
    isPB,
    pbDelta: isPB && priorBest !== null ? top - priorBest : null,
    priorBest,
    history: daily
      .filter((r) => dayKey(r.tested_at) <= date)
      .slice(-HISTORY_SESSIONS)
      .map((r) => ({ date: dayKey(r.tested_at), value: r.value })),
  };
}

/**
 * Zusammenfassung für einen Tag. `rows` = gesamte Historie des Athleten (für
 * Form, PB und Verlauf); `metrics` = Katalog. null, wenn an dem Tag nichts eingetragen ist.
 */
export function buildSessionSummary(
  date: string,
  rows: MeasurementRow[],
  metrics: MetricRow[],
): SessionSummary | null {
  const byId = new Map(metrics.filter(isSummaryMetric).map((m) => [m.id, m]));
  const relevant = rows.filter((r) => byId.has(r.metric_id));
  const today = relevant.filter((r) => dayKey(r.tested_at) === date);
  if (today.length === 0) return null;

  const rowsByMetric = new Map<string, MeasurementRow[]>();
  for (const r of relevant) {
    const list = rowsByMetric.get(r.metric_id);
    if (list) list.push(r);
    else rowsByMetric.set(r.metric_id, [r]);
  }

  const todayMetrics = sortMetrics(
    [...new Set(today.map((r) => r.metric_id))].map((id) => byId.get(id)!),
  );
  const summaries = todayMetrics.map((m) => summarizeMetric(m, rowsByMetric.get(m.id) ?? [], date));

  const categories: CategorySummary[] = CATEGORY_ORDER.flatMap((category) => {
    const list = summaries.filter((s) => s.metric.category === category);
    if (list.length === 0) return [];
    // Sprintstrecken nach Distanz (5, 10, 20 …), danach Fly/vmax in Katalog-Reihenfolge.
    if (category === 'sprint') {
      list.sort((a, b) => {
        const da = sprintDistance(a.metric.key) ?? Infinity;
        const db = sprintDistance(b.metric.key) ?? Infinity;
        return da - db;
      });
    }
    return [{ category, label: SUMMARY_CATEGORY_LABELS[category] ?? category, metrics: list }];
  });

  // --- Läufe & Sprintmeter ------------------------------------------------
  const sprintRows = today.filter((r) => sprintDistance(byId.get(r.metric_id)!.key) !== null);
  const runGroups = new Map<string, MeasurementRow[]>();
  for (const r of sprintRows) {
    const key = r.run_id ?? `single-${r.id}`; // ohne run_id = eigener Lauf
    const list = runGroups.get(key);
    if (list) list.push(r);
    else runGroups.set(key, [r]);
  }
  let sprintMeters = 0;
  const runs: SprintRun[] = [];
  for (const [id, list] of runGroups) {
    const splits = list
      .map((r) => ({ metric: byId.get(r.metric_id)!, value: r.value }))
      .sort((a, b) => sprintDistance(a.metric.key)! - sprintDistance(b.metric.key)!);
    sprintMeters += sprintDistance(splits[splits.length - 1].metric.key)!;
    if (splits.length >= 2) runs.push({ id, splits });
  }
  // Läufe in Eingabereihenfolge.
  const firstCreated = (run: SprintRun) =>
    sprintRows.find((r) => (r.run_id ?? `single-${r.id}`) === run.id)?.created_at ?? '';
  runs.sort((a, b) => firstCreated(a).localeCompare(firstCreated(b)));

  return {
    date,
    categories,
    runs,
    totals: {
      attempts: today.length,
      pbs: summaries.filter((s) => s.isPB).length,
      sprintMeters,
      sprintRuns: runGroups.size,
      jumps: today.filter((r) => byId.get(r.metric_id)!.category === 'jump').length,
    },
  };
}

// ---------------------------------------------------------------------------
// Texte (geteilt von Report-Seite und Teilen-Bild)
// ---------------------------------------------------------------------------

/** Überschrift, z. B. „Neue Bestleistung, Lena!" oder „Starke Einheit, Lena". */
export function summaryHeadline(summary: SessionSummary, firstName: string): string {
  const name = firstName ? `, ${firstName}` : '';
  const pbs = summary.totals.pbs;
  if (pbs > 1) return `${pbs} Bestleistungen${name}!`;
  if (pbs === 1) return `Neue Bestleistung${name}!`;
  const compared = summary.categories.flatMap((c) => c.metrics).filter((m) => m.aboveForm !== null);
  const above = compared.filter((m) => m.aboveForm).length;
  if (compared.length > 0 && above * 2 >= compared.length) return `Starke Einheit${name}`;
  return `Deine Einheit${name}`;
}

/** Kurzüberblick, z. B. „3 Übungen · 11 Versuche". */
export function summarySubline(summary: SessionSummary): string {
  const exercises = summary.categories.reduce((n, c) => n + c.metrics.length, 0);
  return [
    `${exercises} ${exercises === 1 ? 'Übung' : 'Übungen'}`,
    `${summary.totals.attempts} ${summary.totals.attempts === 1 ? 'Versuch' : 'Versuche'}`,
  ].join(' · ');
}

/** „2026-11-27" → „Fr., 27.11.2026". */
export function formatLongDate(iso: string): string {
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(`${iso}T12:00:00`));
}

/** Vorname für die Ansprache. */
export function firstNameOf(fullName: string | null | undefined): string {
  return fullName?.trim().split(/\s+/)[0] ?? '';
}
