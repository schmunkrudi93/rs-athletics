import type { MetricRow } from '@/lib/database.types';

/**
 * Sprint-Splits: Jede Sprintstrecke `sprint_<n>m` kann im Trainingsmodus mit
 * allen KÜRZEREN Sprintstrecken als Zwischenzeiten desselben Laufs eingetragen
 * werden (40 m → 5 / 10 / 20 / 30 / 40 m). Welche Strecken es gibt, kommt
 * direkt aus dem Metrik-Katalog – eine neue Strecke (z. B. 15 m) anlegen genügt.
 *
 * Ergebnis: alle möglichen Split-Metriken kurz → lang, die gewählte Strecke
 * zuletzt; null, wenn die Übung keine Sprintstrecke ist oder es keine kürzere gibt.
 * Welche Splits tatsächlich gemessen werden, wählt der Coach in der Eingabe.
 */
export function resolveSplitMetrics(
  metric: MetricRow | null,
  metrics: MetricRow[],
): MetricRow[] | null {
  const target = metric ? sprintDistance(metric.key) : null;
  if (!metric || target === null) return null;
  const list = metrics
    .map((m) => ({ m, d: sprintDistance(m.key) }))
    .filter((x): x is { m: MetricRow; d: number } => x.d !== null && x.d <= target)
    .sort((a, b) => a.d - b.d)
    .map((x) => x.m);
  return list.length >= 2 ? list : null;
}

/** Streckenlänge in Metern aus dem Metrik-Schlüssel (`sprint_30m` → 30), sonst null. */
export function sprintDistance(key: string): number | null {
  const match = /^sprint_(\d+)m$/.exec(key);
  return match ? Number(match[1]) : null;
}

/** Neue Lauf-ID. `crypto.randomUUID` gibt es nur in sicheren Kontexten (https/localhost). */
export function newRunId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; // Version 4
  b[8] = (b[8] & 0x3f) | 0x80; // Variante
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
