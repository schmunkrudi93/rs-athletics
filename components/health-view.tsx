'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { clsx } from '@/lib/clsx';
import { formatDate, formatDelta, formatPercentDelta, formatValue, todayISO } from '@/lib/format';
import { sortMetrics } from '@/lib/metrics';
import { supportsSide } from '@/lib/laterality';
import {
  HEALTH_KEYS,
  bodyFatSeries,
  dailyLatest,
  healthPageOf,
  heartStatus,
  latestRow,
  WEIGHT_WINDOW_MIN,
  weeklyWeight,
  weightTrend,
  type BodyFatResult,
  type HealthPage,
  type HeartStatus,
  type WeightTrend,
  type WeightWeek,
} from '@/lib/health';
import type { AthleteRow, MeasurementRow, MetricRow } from '@/lib/database.types';

const TrendChart = dynamic(() => import('@/components/trend-chart').then((m) => m.TrendChart), {
  ssr: false,
  loading: () => <div className="h-56 w-full animate-pulse rounded-xl bg-surface" />,
});

/** Pseudo-Metrik, damit der vorhandene TrendChart den KFA-Verlauf zeichnen kann. */
const BODY_FAT_METRIC: MetricRow = {
  id: 'body_fat',
  key: 'body_fat',
  label: 'Körperfett (Navy)',
  category: 'health',
  unit: '%',
  higher_is_better: false,
  sort_order: 0,
  is_custom: false,
  is_active: true,
  created_by: null,
  created_at: '',
};

const SEVERITY_TEXT: Record<HeartStatus['severity'], string> = {
  none: 'text-foreground',
  warn: 'text-warning',
  high: 'text-danger',
};

type Shared = {
  athlete: AthleteRow | null;
  /** Nur Health-Metriken (Kategorie 'health'). */
  metrics: MetricRow[];
  grouped: Map<string, MeasurementRow[]>;
};

/** Wie formatDelta, aber „±0“ bei unverändertem Wert (statt einer nackten „0 cm“). */
function signedDelta(delta: number, unit: string): string {
  return Math.abs(delta) < 0.05 ? `±0 ${unit}` : formatDelta(delta, unit);
}

/** Gewichts-Ø auf 0,1 kg – mehr Genauigkeit gibt die Waage nicht her. */
function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function byKey(metrics: MetricRow[], key: string) {
  return metrics.find((m) => m.key === key) ?? null;
}

function metricsOfPage(metrics: MetricRow[], page: HealthPage) {
  return sortMetrics(metrics.filter((m) => healthPageOf(m) === page));
}

// ============================================================================
// Übersicht im Health-Reiter: drei Karten, Tippen öffnet die Unterseite.
// ============================================================================

export function HealthOverview({
  athlete,
  metrics,
  grouped,
  onOpen,
}: Shared & { onOpen: (page: HealthPage) => void }) {
  const weightMetric = byKey(metrics, HEALTH_KEYS.weight);
  const weightDaily = useMemo(
    () => (weightMetric ? dailyLatest(grouped.get(weightMetric.id) ?? []) : []),
    [weightMetric, grouped],
  );
  const weight = useMemo(() => weightTrend(weightDaily, todayISO()), [weightDaily]);

  const bodyFat = useMemo(() => bodyFatSeries(athlete, metrics, grouped), [athlete, metrics, grouped]);
  const bfPoints = bodyFat.ok ? bodyFat.points : [];
  const bfLatest = bfPoints[bfPoints.length - 1] ?? null;
  const bfPrev = bfPoints[bfPoints.length - 2] ?? null;
  const anyCirc = metricsOfPage(metrics, 'circ').some((m) => (grouped.get(m.id)?.length ?? 0) > 0);

  const rhrMetric = byKey(metrics, HEALTH_KEYS.rhr);
  const hrvMetric = byKey(metrics, HEALTH_KEYS.hrv);
  const rhr = rhrMetric ? heartStatus(rhrMetric, grouped.get(rhrMetric.id) ?? []) : null;
  const hrv = hrvMetric ? heartStatus(hrvMetric, grouped.get(hrvMetric.id) ?? []) : null;

  return (
    <section className="flex flex-col gap-3">
      <OverviewCard
        title="Gewicht · Ø 7 Tage"
        onClick={() => onOpen('weight')}
        value={weight.current.value != null ? formatValue(round1(weight.current.value), 'kg') : null}
        sub={
          weight.weekDelta != null
            ? `${signedDelta(weight.weekDelta, 'kg')} zur Vorwoche`
            : weight.current.value != null
              ? 'Vorwoche: noch zu wenige Einträge'
              : weight.latest
                ? `${missingEntries(weight)} · zuletzt ${formatValue(weight.latest.value, 'kg')}`
                : null
        }
        empty="Gewichtsverlauf tracken"
        forceSub={!!weight.latest}
      />
      <OverviewCard
        title="Umfänge & Körperfett"
        onClick={() => onOpen('circ')}
        value={bfLatest ? formatValue(bfLatest.value, '%') : null}
        sub={
          bfLatest
            ? bfPrev
              ? `KFA (Navy) · ${signedDelta(bfLatest.value - bfPrev.value, '%')} zur letzten Messung`
              : `KFA (Navy) · Stand ${formatDate(bfLatest.date)}`
            : anyCirc
              ? bodyFatHint(bodyFat)
              : null
        }
        empty="Umfänge eintragen · Körperfett nach Navy-Formel"
        forceSub={anyCirc}
      />
      <OverviewCard
        title="Ruhepuls & HRV"
        onClick={() => onOpen('heart')}
        value={
          rhr || hrv ? (
            <span className="flex items-baseline gap-4">
              <HeartValue status={rhr} unit="bpm" />
              <HeartValue status={hrv} unit="ms" />
            </span>
          ) : null
        }
        sub={rhr || hrv ? 'Farbe = Abweichung vom eigenen Schnitt' : null}
        empty="Ruhepuls und HRV morgens eintragen"
      />
    </section>
  );
}

function HeartValue({ status, unit }: { status: HeartStatus | null; unit: string }) {
  if (!status) return <span className="text-foreground-subtle">– {unit}</span>;
  return (
    <span className={SEVERITY_TEXT[status.severity]}>{formatValue(status.latest.value, unit)}</span>
  );
}

function OverviewCard({
  title,
  value,
  sub,
  empty,
  forceSub = false,
  onClick,
}: {
  title: string;
  value: ReactNode | null;
  sub: string | null;
  empty: string;
  /** Untertitel auch ohne Wert zeigen (z. B. „Größe fehlt“). */
  forceSub?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card flex items-center justify-between gap-3 p-4 text-left transition hover:border-foreground-subtle/40"
    >
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground-muted">{title}</p>
        {value ? (
          <>
            <div className="stat-number mt-1 text-2xl leading-tight">{value}</div>
            {sub && <p className="mt-0.5 truncate text-xs text-foreground-subtle">{sub}</p>}
          </>
        ) : (
          <p className="mt-1 text-sm text-foreground-subtle">
            {forceSub && sub ? sub : empty}
          </p>
        )}
      </div>
      <ChevronRight />
    </button>
  );
}

function bodyFatHint(result: BodyFatResult): string | null {
  if (result.ok) return null;
  if (result.reason === 'profile') {
    return `Für den KFA fehlt im Profil: ${result.missing.join(' & ')} (trägt der Coach ein)`;
  }
  return result.missing.length > 0
    ? `Für den KFA fehlt noch: ${result.missing.join(', ')}`
    : 'KFA nicht berechenbar – Werte prüfen';
}

// ============================================================================
// Unterseiten (Gewicht / Umfänge / Herz)
// ============================================================================

export function HealthDetail({
  page,
  athlete,
  metrics,
  grouped,
  renderDetail,
}: Shared & {
  page: HealthPage;
  /** Verlauf + Historie einer Metrik (MetricDetailSection aus dem Dashboard). */
  renderDetail: (metric: MetricRow, rows: MeasurementRow[]) => ReactNode;
}) {
  const pageMetrics = useMemo(() => metricsOfPage(metrics, page), [metrics, page]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Auswahl gültig halten: beim Seitenwechsel erste Metrik mit Daten wählen.
  useEffect(() => {
    if (pageMetrics.some((m) => m.id === selectedId)) return;
    const withData = pageMetrics.find((m) => (grouped.get(m.id)?.length ?? 0) > 0);
    setSelectedId((withData ?? pageMetrics[0])?.id ?? null);
  }, [pageMetrics, grouped, selectedId]);

  const selected = pageMetrics.find((m) => m.id === selectedId) ?? null;

  return (
    <>
      {page === 'weight' && (
        <>
          <WeightSummary metric={selected} grouped={grouped} />
          <WeeklyWeightCard metric={selected} grouped={grouped} />
        </>
      )}
      {page === 'circ' && (
        <>
          <BodyFatCard athlete={athlete} metrics={metrics} grouped={grouped} />
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {pageMetrics.map((m) => (
              <CircTile
                key={m.id}
                metric={m}
                rows={grouped.get(m.id) ?? []}
                selected={m.id === selectedId}
                onClick={() => setSelectedId(m.id)}
              />
            ))}
          </section>
        </>
      )}
      {page === 'heart' && (
        <section className="grid grid-cols-2 gap-3">
          {pageMetrics.map((m) => (
            <HeartTile
              key={m.id}
              metric={m}
              status={heartStatus(m, grouped.get(m.id) ?? [])}
              selected={m.id === selectedId}
              onClick={() => setSelectedId(m.id)}
            />
          ))}
        </section>
      )}

      {selected && renderDetail(selected, grouped.get(selected.id) ?? [])}
    </>
  );
}

/** „Noch 2 Einträge für den Ø“ – wie viele im aktuellen 7-Tage-Fenster fehlen. */
function missingEntries(trend: WeightTrend): string {
  const missing = WEIGHT_WINDOW_MIN - trend.current.count;
  return `Noch ${missing} ${missing === 1 ? 'Eintrag' : 'Einträge'} für den Ø`;
}

/** Gewicht-Kopf: 7-Tage-Ø als Hauptwert (Tageswerte schwanken), dazu die rollende
 *  Veränderung zur Vorwoche, das Tempo über 4 Wochen und klein der letzte Einzelwert. */
function WeightSummary({
  metric,
  grouped,
}: {
  metric: MetricRow | null;
  grouped: Map<string, MeasurementRow[]>;
}) {
  const daily = useMemo(
    () => (metric ? dailyLatest(grouped.get(metric.id) ?? []) : []),
    [metric, grouped],
  );
  const trend = useMemo(() => weightTrend(daily, todayISO()), [daily]);
  const { latest, current, weekDelta, perWeek4 } = trend;
  if (!latest) return null;

  return (
    <section className="card flex flex-col gap-3 p-4">
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-[11px] font-medium uppercase tracking-wide text-foreground-subtle">
            Ø 7 Tage
          </span>
          {current.value != null ? (
            <>
              <span className="stat-number text-3xl leading-tight">
                {formatValue(round1(current.value), 'kg')}
              </span>
              <span className="text-xs text-foreground-subtle">aus {current.count} Einträgen</span>
            </>
          ) : (
            <span className="mt-1 text-sm text-foreground-muted">{missingEntries(trend)}</span>
          )}
        </div>
        <div className="flex flex-col items-end">
          <span className="text-[11px] font-medium uppercase tracking-wide text-foreground-subtle">
            Letzter Wert
          </span>
          <span className="stat-number text-lg">{formatValue(latest.value, 'kg')}</span>
          <span className="text-xs text-foreground-subtle">{formatDate(latest.tested_at)}</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-line pt-3">
        <SummaryCell
          label="Zur Vorwoche"
          value={weekDelta != null ? signedDelta(weekDelta, 'kg') : '–'}
        />
        <SummaryCell
          label="Ø pro Woche (4 Wo)"
          value={perWeek4 != null ? `${signedDelta(perWeek4, 'kg')} / Wo` : '–'}
        />
      </div>
      <p className="text-[11px] leading-snug text-foreground-subtle">
        Rollend: Ø der letzten 7 Tage vs. 7 Tage davor bzw. vor 4 Wochen. Ein Fenster zählt ab{' '}
        {WEIGHT_WINDOW_MIN} Einträgen.
      </p>
    </section>
  );
}

/** Wochen ohne „Alle anzeigen“ – reicht für den Blick auf die letzten zwei Monate. */
const WEEKS_COLLAPSED = 8;

/** Kalenderwochen-Vergleich: Ø je KW, Veränderung zur Vorwoche in kg und %, dazu
 *  ein Balken (links = abgenommen, rechts = zugenommen) für den Blick zurück. */
function WeeklyWeightCard({
  metric,
  grouped,
}: {
  metric: MetricRow | null;
  grouped: Map<string, MeasurementRow[]>;
}) {
  const [showAll, setShowAll] = useState(false);
  const weeks = useMemo(
    () => (metric ? weeklyWeight(dailyLatest(grouped.get(metric.id) ?? []), todayISO()) : []),
    [metric, grouped],
  );
  if (weeks.length === 0) return null;
  const visible = showAll ? weeks : weeks.slice(0, WEEKS_COLLAPSED);
  // Balken relativ zur größten Wochenveränderung im sichtbaren Bereich skalieren.
  const maxAbs = Math.max(0.1, ...visible.map((w) => Math.abs(w.delta ?? 0)));

  return (
    <section className="card flex flex-col gap-3 p-4">
      <div>
        <h2 className="font-display text-lg font-semibold text-foreground">Wochenvergleich</h2>
        <p className="text-xs text-foreground-subtle">
          Ø je Kalenderwoche (Mo–So) · Veränderung zur Vorwoche · ab {WEIGHT_WINDOW_MIN} Einträgen
        </p>
      </div>
      <ul className="divide-y divide-line">
        {visible.map((w) => (
          <WeekRow key={`${w.year}-${w.week}`} week={w} maxAbs={maxAbs} />
        ))}
      </ul>
      {weeks.length > WEEKS_COLLAPSED && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="self-start text-xs font-medium text-accent hover:underline"
        >
          {showAll ? 'Weniger anzeigen' : `Alle ${weeks.length} Wochen anzeigen`}
        </button>
      )}
    </section>
  );
}

function WeekRow({ week, maxAbs }: { week: WeightWeek; maxAbs: number }) {
  const { avg, delta, deltaPct, count } = week;
  const short = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
  const widthPct = delta != null ? (Math.abs(delta) / maxAbs) * 50 : 0;
  return (
    <li className={clsx('flex flex-col gap-1.5 py-2.5', avg == null && !week.current && 'opacity-60')}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex items-baseline gap-2">
          <span className="text-sm font-semibold text-foreground">KW {week.week}</span>
          <span className="text-xs text-foreground-subtle">
            {short(week.start)}–{short(week.end)}
          </span>
          {week.current && (
            <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
              läuft
            </span>
          )}
        </span>
        <span className="stat-number text-base">
          {avg != null ? formatValue(round1(avg), 'kg') : '–'}
        </span>
      </div>
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="text-foreground-subtle">
          {avg == null
            ? week.current
              ? `Bisher ${count} ${count === 1 ? 'Eintrag' : 'Einträge'}`
              : count === 0
                ? 'Keine Einträge'
                : `Zu wenig Einträge (${count}/${WEIGHT_WINDOW_MIN})`
            : `${count} Einträge`}
        </span>
        <span className="stat-number font-semibold text-foreground">
          {delta != null && deltaPct != null
            ? `${signedDelta(delta, 'kg')} · ${formatPercentDelta(deltaPct)}`
            : ''}
        </span>
      </div>
      {/* Balken: Mitte = unverändert, links = ab, rechts = zu. */}
      {delta != null && (
        <div className="relative h-1.5 w-full rounded-full bg-surface-muted">
          <span className="absolute inset-y-0 left-1/2 w-px bg-line" aria-hidden="true" />
          <span
            className="absolute inset-y-0 rounded-full bg-accent"
            style={
              delta < 0
                ? { right: '50%', width: `${widthPct}%` }
                : { left: '50%', width: `${widthPct}%` }
            }
            aria-hidden="true"
          />
        </div>
      )}
    </li>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-[11px] font-medium uppercase tracking-wide text-foreground-subtle">
        {label}
      </span>
      <span className="stat-number text-lg">{value}</span>
    </div>
  );
}

function BodyFatCard({ athlete, metrics, grouped }: Shared) {
  const result = useMemo(() => bodyFatSeries(athlete, metrics, grouped), [athlete, metrics, grouped]);

  if (!result.ok) {
    return (
      <section className="card flex flex-col gap-1 p-4">
        <h2 className="font-display text-lg font-semibold text-foreground">Körperfett (Navy)</h2>
        <p className="text-sm text-foreground-muted">
          {bodyFatHint(result) ?? 'Noch keine Werte.'}
        </p>
        <p className="text-xs text-foreground-subtle">
          {athlete?.sex === 'f'
            ? 'Benötigt: Größe, Hals, Taille (schmalste Stelle) und Hüfte.'
            : 'Benötigt: Größe, Hals und Bauch (auf Höhe Nabel).'}
        </p>
      </section>
    );
  }

  const { points } = result;
  const latest = points[points.length - 1];
  const prev = points[points.length - 2];
  // Für den TrendChart als Pseudo-Messreihe aufbereiten.
  const series: MeasurementRow[] = points.map((p) => ({
    id: `bf-${p.date}`,
    athlete_id: athlete?.id ?? '',
    metric_id: BODY_FAT_METRIC.id,
    value: Math.round(p.value * 10) / 10,
    reps: null,
    weight: null,
    run_id: null,
    side: null,
    tested_at: p.date,
    entered_by: 'athlete',
    note: null,
    created_at: p.date,
  }));

  return (
    <section className="card flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-foreground">Körperfett (Navy)</h2>
          <p className="text-xs text-foreground-subtle">
            Geschätzt aus Größe, Hals und {latest.trunkLabel}
            {athlete?.sex === 'f' ? ' und Hüfte' : ''} · Stand {formatDate(latest.date)}
          </p>
        </div>
        <div className="flex flex-col items-end">
          <span className="stat-number text-3xl leading-none">{formatValue(latest.value, '%')}</span>
          {prev && (
            <span className="mt-1 text-xs text-foreground-muted">
              {signedDelta(latest.value - prev.value, '%')}
            </span>
          )}
        </div>
      </div>
      {series.length > 1 && <TrendChart metric={BODY_FAT_METRIC} series={series} />}
    </section>
  );
}

function CircTile({
  metric,
  rows,
  selected,
  onClick,
}: {
  metric: MetricRow;
  rows: MeasurementRow[];
  selected: boolean;
  onClick: () => void;
}) {
  const limb = supportsSide(metric);
  const left = limb ? latestRow(rows.filter((r) => r.side === 'left')) : null;
  const right = limb ? latestRow(rows.filter((r) => r.side === 'right')) : null;
  const daily = limb ? [] : dailyLatest(rows);
  const latest = daily[daily.length - 1] ?? null;
  const prev = daily[daily.length - 2] ?? null;
  const stamp = latestRow(rows)?.tested_at;

  return (
    <TileButton selected={selected} onClick={onClick}>
      <span className="text-xs font-medium text-foreground-muted">{metric.label}</span>
      {limb ? (
        <span className="stat-number text-xl leading-tight">
          {left || right ? (
            <>
              <span className="text-xs font-normal text-foreground-subtle">L </span>
              {left ? formatValue(left.value, '') : '–'}
              <span className="ml-2 text-xs font-normal text-foreground-subtle">R </span>
              {right ? formatValue(right.value, '') : '–'}
            </>
          ) : (
            '–'
          )}
        </span>
      ) : (
        <span className="stat-number text-2xl leading-tight">
          {latest ? formatValue(latest.value, metric.unit) : '–'}
        </span>
      )}
      <span className="text-xs text-foreground-subtle">
        {prev && latest
          ? `${signedDelta(latest.value - prev.value, metric.unit)} · ${formatDate(latest.tested_at)}`
          : stamp
            ? formatDate(stamp)
            : 'Kein Wert'}
      </span>
    </TileButton>
  );
}

function HeartTile({
  metric,
  status,
  selected,
  onClick,
}: {
  metric: MetricRow;
  status: HeartStatus | null;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <TileButton selected={selected} onClick={onClick}>
      <span className="text-xs font-medium text-foreground-muted">{metric.label}</span>
      <span
        className={clsx(
          'stat-number text-3xl leading-none',
          status && SEVERITY_TEXT[status.severity],
        )}
      >
        {status ? formatValue(status.latest.value, metric.unit) : '–'}
      </span>
      <span className="text-xs text-foreground-subtle">
        {status ? formatDate(status.latest.tested_at) : 'Kein Wert'}
      </span>
      {status?.baseline != null && status.pctDiff != null && (
        <dl className="mt-auto flex flex-col gap-1 border-t border-line pt-2 text-xs">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-foreground-subtle">Ø normal</dt>
            <dd className="stat-number font-semibold text-foreground">
              {formatValue(Math.round(status.baseline), metric.unit)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-foreground-subtle">Abweichung</dt>
            <dd className={clsx('stat-number font-semibold', SEVERITY_TEXT[status.severity])}>
              {formatPercentDelta(status.pctDiff)}
            </dd>
          </div>
        </dl>
      )}
    </TileButton>
  );
}

function TileButton({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'card flex flex-col gap-2 p-4 text-left transition',
        selected ? 'border-accent ring-1 ring-accent/40' : 'hover:border-foreground-subtle/40',
      )}
    >
      {children}
    </button>
  );
}

function ChevronRight() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-4 w-4 shrink-0 text-foreground-subtle"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 4l4 4-4 4" />
    </svg>
  );
}
