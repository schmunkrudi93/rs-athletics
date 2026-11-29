'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Logo } from '@/components/logo';
import { getSupabaseClient } from '@/lib/supabase/client';
import { clsx } from '@/lib/clsx';
import { formatDelta, formatNumber, formatValue } from '@/lib/format';
import { SIDE_LABELS } from '@/lib/laterality';
import {
  buildSessionSummary,
  sessionDates,
  type MetricSummary,
  type SprintRun,
} from '@/lib/session-summary';
import type { AthleteRow, MeasurementRow, MetricRow } from '@/lib/database.types';

/**
 * Zusammenfassung einer Trainingseinheit im RS-Look – für Athlet und Coach.
 * Zeigt je Übung Versuche, Top, Ø, Vergleich zur Form, Konstanz und einen
 * Mini-Verlauf; dazu Sprintmeter/Läufe/Sprünge und die Split-Tabelle.
 * Mit ‹ › blättert man durch frühere Einheiten (?datum=YYYY-MM-DD).
 */
export function SessionSummaryView({
  athleteId,
  initialDate,
  basePath,
  backHref,
  backLabel,
}: {
  athleteId: string;
  /** Aus ?datum=; null = letzte Einheit. */
  initialDate: string | null;
  /** Pfad dieser Seite (für ?datum= beim Blättern). */
  basePath: string;
  backHref: string;
  backLabel: string;
}) {
  const router = useRouter();
  const [athlete, setAthlete] = useState<AthleteRow | null>(null);
  const [metrics, setMetrics] = useState<MetricRow[]>([]);
  const [rows, setRows] = useState<MeasurementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [date, setDate] = useState<string | null>(initialDate);

  useEffect(() => {
    let active = true;
    void (async () => {
      const supabase = getSupabaseClient();
      const [athRes, metRes] = await Promise.all([
        supabase.from('athletes').select('*').eq('id', athleteId).single(),
        supabase.from('metrics').select('*'),
      ]);
      // Gesamte Historie seitenweise (Supabase liefert max. 1000 Zeilen pro Abfrage).
      const all: MeasurementRow[] = [];
      let histErr: string | null = null;
      const PAGE = 1000;
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from('measurements')
          .select('*')
          .eq('athlete_id', athleteId)
          .order('id')
          .range(from, from + PAGE - 1);
        if (error) {
          histErr = error.message;
          break;
        }
        all.push(...(data ?? []));
        if (!data || data.length < PAGE) break;
      }
      if (!active) return;
      const err = athRes.error?.message ?? metRes.error?.message ?? histErr;
      if (err) setLoadError(err);
      setAthlete(athRes.data ?? null);
      setMetrics(metRes.data ?? []);
      setRows(all);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [athleteId]);

  const dates = useMemo(() => sessionDates(rows, metrics), [rows, metrics]);
  const current = date && dates.includes(date) ? date : (dates[0] ?? null);
  const summary = useMemo(
    () => (current ? buildSessionSummary(current, rows, metrics) : null),
    [current, rows, metrics],
  );

  const idx = current ? dates.indexOf(current) : -1;
  const older = idx >= 0 ? dates[idx + 1] : undefined;
  const newer = idx > 0 ? dates[idx - 1] : undefined;

  function goTo(d: string) {
    setDate(d);
    router.replace(`${basePath}?datum=${d}`, { scroll: false });
  }

  const firstName = athlete?.full_name.trim().split(/\s+/)[0] ?? '';

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-5">
      <Link
        href={backHref}
        className="inline-flex w-fit items-center gap-1.5 text-sm text-foreground-muted transition hover:text-foreground"
      >
        <span aria-hidden>‹</span> {backLabel}
      </Link>

      {loadError ? (
        <div className="card border-danger/40 p-4 text-sm text-danger">
          Daten konnten nicht geladen werden: {loadError}
        </div>
      ) : loading ? (
        <p className="p-6 text-center text-sm text-foreground-muted">lädt …</p>
      ) : !summary || !current ? (
        <p className="card px-4 py-8 text-center text-sm text-foreground-muted">
          Noch keine Einheit mit Werten.
        </p>
      ) : (
        <>
          {/* Datum blättern */}
          <div className="flex items-center justify-between gap-2">
            <NavButton disabled={!older} onClick={() => older && goTo(older)} label="Ältere Einheit">
              ‹
            </NavButton>
            <span className="text-sm font-medium text-foreground">{formatLongDate(current)}</span>
            <NavButton disabled={!newer} onClick={() => newer && goTo(newer)} label="Neuere Einheit">
              ›
            </NavButton>
          </div>

          <SessionSummaryCard summary={summary} firstName={firstName} />
        </>
      )}
    </main>
  );
}

/** Der eigentliche Report (rein darstellend) – auch Basis fürs spätere Teilen-Bild. */
export function SessionSummaryCard({
  summary,
  firstName,
}: {
  summary: NonNullable<ReturnType<typeof buildSessionSummary>>;
  firstName: string;
}) {
  return (
    <>
      {/* Kopf */}
      <section className="card flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <Logo variant="horizontal" height={20} />
          <span className="text-xs uppercase tracking-wide text-foreground-subtle">
            Trainingsreport
          </span>
        </div>
        <div>
          <h1 className="font-display text-3xl font-bold leading-tight text-foreground">
            {headline(summary.totals.pbs, firstName, summary)}
          </h1>
          <p className="mt-1 text-sm text-foreground-muted">{subline(summary)}</p>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(5rem,1fr))] gap-2">
          {summary.totals.sprintRuns > 0 && (
            <TotalTile value={`${summary.totals.sprintMeters} m`} label="Sprintmeter" />
          )}
          {summary.totals.sprintRuns > 0 && (
            <TotalTile value={String(summary.totals.sprintRuns)} label="Läufe" />
          )}
          {summary.totals.jumps > 0 && (
            <TotalTile value={String(summary.totals.jumps)} label="Sprünge" />
          )}
          <TotalTile
            value={String(summary.totals.pbs)}
            label={summary.totals.pbs === 1 ? 'Bestleistung' : 'Bestleistungen'}
            highlight={summary.totals.pbs > 0}
          />
        </div>
      </section>

      {summary.categories.map((cat) => (
        <section key={cat.category} className="flex flex-col gap-3">
          <h2 className="px-1 text-xs font-medium uppercase tracking-wide text-foreground-muted">
            {cat.label}
          </h2>
          {cat.metrics.map((s) => (
            <MetricCard key={s.metric.id} s={s} />
          ))}
          {cat.category === 'sprint' && summary.runs.length > 0 && (
            <RunsTable runs={summary.runs} />
          )}
        </section>
      ))}

      <p className="pt-2 text-center font-display text-xs uppercase tracking-[0.3em] text-foreground-subtle">
        Train Fast. Play Faster.
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Texte
// ---------------------------------------------------------------------------

function headline(pbs: number, firstName: string, summary: ReturnType<typeof buildSessionSummary>): string {
  const name = firstName ? `, ${firstName}` : '';
  if (pbs > 1) return `${pbs} Bestleistungen${name}!`;
  if (pbs === 1) return `Neue Bestleistung${name}!`;
  const compared = summary?.categories.flatMap((c) => c.metrics).filter((m) => m.aboveForm !== null) ?? [];
  const above = compared.filter((m) => m.aboveForm).length;
  if (compared.length > 0 && above * 2 >= compared.length) return `Starke Einheit${name}`;
  return `Deine Einheit${name}`;
}

/** Kurzüberblick, z. B. „3 Übungen · 11 Versuche". */
function subline(summary: NonNullable<ReturnType<typeof buildSessionSummary>>): string {
  const exercises = summary.categories.reduce((n, c) => n + c.metrics.length, 0);
  return [
    `${exercises} ${exercises === 1 ? 'Übung' : 'Übungen'}`,
    `${summary.totals.attempts} ${summary.totals.attempts === 1 ? 'Versuch' : 'Versuche'}`,
  ].join(' · ');
}

function formatLongDate(iso: string): string {
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(`${iso}T12:00:00`));
}

// ---------------------------------------------------------------------------
// Bausteine
// ---------------------------------------------------------------------------

function NavButton({
  children,
  disabled,
  onClick,
  label,
}: {
  children: React.ReactNode;
  disabled: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="grid h-9 w-9 place-items-center rounded-xl border border-line bg-surface text-lg text-foreground transition hover:border-accent/50 disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function TotalTile({ value, label, highlight }: { value: string; label: string; highlight?: boolean }) {
  return (
    <div
      className={clsx(
        'flex flex-col items-center rounded-xl px-2 py-2.5 text-center',
        highlight ? 'bg-accent-soft' : 'bg-surface-muted',
      )}
    >
      <span className="font-display text-xl font-bold tabular-nums text-foreground">{value}</span>
      <span className="text-[11px] text-foreground-muted">{label}</span>
    </div>
  );
}

function MetricCard({ s }: { s: MetricSummary }) {
  const { metric } = s;
  const unit = metric.unit;
  const n = s.attempts.length;
  const verb = metric.category === 'jump' ? (n === 1 ? 'Sprung' : 'Sprünge') : n === 1 ? 'Versuch' : 'Versuche';

  return (
    <div className="card flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm text-foreground-muted">
          <span className="font-medium text-foreground">{metric.label}</span> · {n} {verb}
        </span>
        {s.isPB && s.pbDelta !== null && (
          <span className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-bold text-white">
            PB {formatDelta(s.pbDelta, unit)}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
        <Figure value={formatValue(s.top, unit)} label={n > 1 ? 'Top' : 'Wert'} big />
        {n > 1 && <Figure value={formatValue(s.avg, unit)} label="Ø heute" />}
        {s.form && s.vsForm !== null && (
          <Figure
            value={formatDelta(s.vsForm, unit)}
            label={`vs. Ø Form ${formatNumber(s.form.value, unit)}`}
            tone={s.vsForm === 0 ? undefined : s.aboveForm ? 'good' : 'bad'}
          />
        )}
      </div>

      {s.sides && (
        <p className="text-xs text-foreground-muted">
          {(['left', 'right'] as const)
            .filter((side) => s.sides?.[side] != null)
            .map((side) => `${SIDE_LABELS[side]} ${formatValue(s.sides![side]!, unit)}`)
            .join(' · ')}
        </p>
      )}

      {s.history.length >= 2 && (
        <Sparkline
          values={s.history.map((h) => h.value)}
          form={s.form?.value ?? null}
          higherIsBetter={metric.higher_is_better}
        />
      )}

      {s.consistency !== null && <ConsistencyBar pct={s.consistency} />}
    </div>
  );
}

function Figure({
  value,
  label,
  big,
  tone,
}: {
  value: string;
  label: string;
  big?: boolean;
  tone?: 'good' | 'bad';
}) {
  return (
    <div className="flex flex-col">
      <span
        className={clsx(
          'font-display font-bold tabular-nums leading-none',
          big ? 'text-3xl' : 'text-lg',
          tone === 'good' ? 'text-success' : tone === 'bad' ? 'text-danger' : 'text-foreground',
        )}
      >
        {value}
      </span>
      <span className="mt-1 text-[11px] text-foreground-muted">{label}</span>
    </div>
  );
}

/**
 * Mini-Verlauf der letzten Einheiten (Tagesbestwerte). Oben = besser – bei
 * Zeiten ist die Achse also umgedreht. Gestrichelt: Ø Form vor dieser Einheit.
 */
function Sparkline({
  values,
  form,
  higherIsBetter,
}: {
  values: number[];
  form: number | null;
  higherIsBetter: boolean;
}) {
  const W = 300;
  const H = 56;
  const PAD = 6;
  const all = form !== null ? [...values, form] : values;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const y = (v: number) => {
    const t = (v - min) / span; // 0 = kleinster Wert
    const good = higherIsBetter ? t : 1 - t; // 1 = bester Bereich
    return PAD + (1 - good) * (H - 2 * PAD);
  };
  const x = (i: number) => PAD + (i * (W - 2 * PAD)) / Math.max(1, values.length - 1);
  const points = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const last = values.length - 1;

  return (
    <div className="flex flex-col gap-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-14 w-full" preserveAspectRatio="none" aria-hidden>
        {form !== null && (
          <line
            x1={PAD}
            x2={W - PAD}
            y1={y(form)}
            y2={y(form)}
            stroke="#5C6675"
            strokeWidth={1}
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <polyline
          points={points}
          fill="none"
          stroke="#2F6FC4"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle cx={x(last)} cy={y(values[last])} r={4} fill="#F3F6FA" stroke="#2F6FC4" strokeWidth={2} />
      </svg>
      <span className="text-[11px] text-foreground-subtle">
        Letzte {values.length} Einheiten{form !== null ? ' · gestrichelt = Ø Form' : ''}
      </span>
    </div>
  );
}

/** Konstanz: wie nah der Ø aller Versuche am Top-Wert lag. */
function ConsistencyBar({ pct }: { pct: number }) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-[11px] text-foreground-muted">Konstanz</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted">
        {/* Skala ab 90 %: darunter ist es ohnehin „wackelig" – so werden Unterschiede sichtbar. */}
        <div
          className="h-full rounded-full bg-accent"
          style={{ width: `${Math.max(4, Math.min(100, ((pct - 90) / 10) * 100))}%` }}
        />
      </div>
      <span className="w-12 text-right text-xs font-semibold tabular-nums text-foreground">
        {formatNumber(pct, '%')} %
      </span>
    </div>
  );
}

/** Split-Tabelle: ein Lauf pro Zeile, Spalten = Strecken; Tagesbeste je Strecke hervorgehoben. */
function RunsTable({ runs }: { runs: SprintRun[] }) {
  const columns = [
    ...new Map(runs.flatMap((r) => r.splits.map((s) => [s.metric.id, s.metric] as const))).values(),
  ].sort((a, b) => a.sort_order - b.sort_order);
  const bestByMetric = new Map<string, number>();
  for (const r of runs) {
    for (const s of r.splits) {
      const cur = bestByMetric.get(s.metric.id);
      if (cur === undefined || s.value < cur) bestByMetric.set(s.metric.id, s.value);
    }
  }

  return (
    <div className="card overflow-x-auto p-4">
      <p className="mb-2 text-sm font-medium text-foreground">Läufe mit Splits</p>
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="text-[11px] text-foreground-muted">
            <th className="py-1 pr-2 text-left font-normal">Lauf</th>
            {columns.map((c) => (
              <th key={c.id} className="px-1 py-1 text-right font-normal">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((run, i) => (
            <tr key={run.id} className="border-t border-line">
              <td className="py-1.5 pr-2 text-foreground-muted">{i + 1}</td>
              {columns.map((c) => {
                const split = run.splits.find((s) => s.metric.id === c.id);
                const best = split && bestByMetric.get(c.id) === split.value;
                return (
                  <td
                    key={c.id}
                    className={clsx(
                      'px-1 py-1.5 text-right',
                      best ? 'font-bold text-accent' : 'text-foreground',
                    )}
                  >
                    {split ? formatNumber(split.value, 's') : '–'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
