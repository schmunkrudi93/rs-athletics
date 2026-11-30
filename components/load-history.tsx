'use client';

import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { Segmented } from '@/components/ui/segmented';
import { clsx } from '@/lib/clsx';
import { formatNumber, todayISO } from '@/lib/format';
import {
  HISTORY_METRICS,
  monthTotals,
  weekSeries,
  weeklyZScores,
  weeksUntilZ,
  Z_METRICS,
  zBand,
  type MonthRow,
  type ZRow,
} from '@/lib/load';
import type { LoadSessionRow } from '@/lib/database.types';

const LoadWeekChart = dynamic(
  () => import('@/components/load-week-chart').then((m) => m.LoadWeekChart),
  { ssr: false, loading: () => <div className="h-56 w-full animate-pulse rounded-xl bg-surface" /> },
);

const nf = (v: number, digits = 0) => formatNumber(Number(v.toFixed(digits)), '');
const zFmt = (z: number) =>
  `${z > 0 ? '+' : z < 0 ? '−' : ''}${new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.abs(z))}`;

const Z_TONE: Record<ReturnType<typeof zBand>['tone'], string> = {
  normal: 'text-foreground-muted',
  up: 'text-warning',
  upStrong: 'font-semibold text-danger',
  down: 'text-sky-400',
  downStrong: 'font-semibold text-sky-300',
};

/** Verlauf: Wochen-Diagramm je Metrik, Z-Scores je Woche, Monatssummen. */
export function LoadHistory({ sessions }: { sessions: LoadSessionRow[] }) {
  const [metricKey, setMetricKey] = useState(HISTORY_METRICS[0].key);
  const series = useMemo(() => weekSeries(sessions, todayISO()), [sessions]);
  const zRows = useMemo(() => weeklyZScores(series), [series]);
  const months = useMemo(() => monthTotals(sessions), [sessions]);
  const metric = HISTORY_METRICS.find((m) => m.key === metricKey) ?? HISTORY_METRICS[0];

  if (series.length === 0) {
    return (
      <div className="card p-6 text-center text-sm text-foreground-muted">
        Noch keine Einheiten – der Verlauf erscheint nach den ersten Einträgen.
      </div>
    );
  }

  return (
    <>
      <section className="card flex flex-col gap-3 p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-foreground">Wochen</h2>
          <span className="text-xs text-foreground-subtle">
            <span className="text-warning">—</span> Ø 4 Vorwochen
          </span>
        </div>
        <Segmented
          wrap
          size="sm"
          options={HISTORY_METRICS.map((m) => ({ key: m.key, label: m.label }))}
          value={metricKey}
          onChange={setMetricKey}
        />
        <LoadWeekChart series={series} metric={metric} />
      </section>

      <ZScoreCard rows={zRows} missing={weeksUntilZ(series)} />
      <MonthCard months={months} />
    </>
  );
}

function ZScoreCard({ rows, missing }: { rows: ZRow[]; missing: number }) {
  return (
    <section className="card flex flex-col gap-3 p-4">
      <div>
        <h2 className="font-display text-lg font-semibold text-foreground">Z-Scores</h2>
        <p className="text-xs text-foreground-subtle">
          Wie ungewöhnlich war die Woche im Vergleich zu den Wochen davor (max. 12)?
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          Z-Scores brauchen mindestens 7 abgeschlossene Vergleichswochen – noch {missing}{' '}
          {missing === 1 ? 'Woche' : 'Wochen'}.
        </p>
      ) : (
        <>
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-foreground-subtle">
                  <th className="px-1 py-1 text-left font-medium">KW</th>
                  {Z_METRICS.map((m) => (
                    <th key={m.key} className="px-1 py-1 font-medium">
                      {m.label}
                    </th>
                  ))}
                  <th className="px-1 py-1 font-medium">Index</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.start} className="stat-number">
                    <td className="px-1 py-1.5 text-left text-foreground-muted">{r.week}</td>
                    {Z_METRICS.map((m) => (
                      <ZCell key={m.key} z={r.z[m.key]} />
                    ))}
                    <ZCell z={r.index} strong />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] leading-relaxed text-foreground-subtle">
            ±0,5 normal · 0,5–1 leicht erhöht/reduziert · über 1 stark erhöht (Load-Spike prüfen)
            bzw. deutlich reduziert (Deload, Krankheit, Pause). Index = gewichteter Ø wie beim ACWR.
          </p>
        </>
      )}
    </section>
  );
}

function ZCell({ z, strong = false }: { z: number | null; strong?: boolean }) {
  if (z == null) return <td className="px-1 py-1.5 text-foreground-subtle">–</td>;
  return (
    <td className={clsx('px-1 py-1.5', Z_TONE[zBand(z).tone], strong && 'font-semibold')}>
      {zFmt(z)}
    </td>
  );
}

function MonthCard({ months }: { months: MonthRow[] }) {
  return (
    <section className="card flex flex-col gap-3 p-4">
      <h2 className="font-display text-lg font-semibold text-foreground">Monate</h2>
      <div className="-mx-1 overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead>
            <tr className="text-[10px] uppercase tracking-wide text-foreground-subtle">
              <th className="px-1 py-1 text-left font-medium">Monat</th>
              <th className="px-1 py-1 font-medium">km</th>
              <th className="px-1 py-1 font-medium">HSR</th>
              <th className="px-1 py-1 font-medium">Spr.</th>
              <th className="px-1 py-1 font-medium">Acc</th>
              <th className="px-1 py-1 font-medium">Dec</th>
              <th className="px-1 py-1 font-medium">sRPE</th>
            </tr>
          </thead>
          <tbody className="stat-number divide-y divide-line">
            {months.map((m) => (
              <tr key={m.key}>
                <td className="px-1 py-1.5 text-left text-foreground-muted">{m.label}</td>
                <td className="px-1 py-1.5">{nf(m.totals.distanceKm, 1)}</td>
                <td className="px-1 py-1.5">{nf(m.totals.hsrM)}</td>
                <td className="px-1 py-1.5">{nf(m.totals.sprints)}</td>
                <td className="px-1 py-1.5">{nf(m.totals.accels)}</td>
                <td className="px-1 py-1.5">{nf(m.totals.decels)}</td>
                <td className="px-1 py-1.5">{nf(m.totals.srpe)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
