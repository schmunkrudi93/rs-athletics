'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Logo } from '@/components/logo';
import { getSupabaseClient } from '@/lib/supabase/client';
import { clsx } from '@/lib/clsx';
import { formatDelta, formatNumber, formatValue } from '@/lib/format';
import { isBetter } from '@/lib/metrics';
import { SIDE_LABELS } from '@/lib/laterality';
import {
  buildSessionSummary,
  formatLongDate,
  sessionDates,
  summaryHeadline,
  summarySubline,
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
          <ShareImageButton key={current} athleteId={athleteId} date={current} firstName={firstName} />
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
            {summaryHeadline(summary, firstName)}
          </h1>
          <p className="mt-1 text-sm text-foreground-muted">{summarySubline(summary)}</p>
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
// Teilen als Bild
// ---------------------------------------------------------------------------

/**
 * Lädt das Report-Bild (PNG, Story-Format) vom Server und öffnet das Teilen-Menü
 * (WhatsApp, AirDrop, Fotos …). Ohne Teilen-Funktion (z. B. Desktop) → Download.
 *
 * iOS erlaubt navigator.share nur kurz nach einem Tipp. Dauert das Erzeugen zu
 * lange, ist das Bild danach fertig und ein zweiter Tipp teilt sofort.
 */
function ShareImageButton({
  athleteId,
  date,
  firstName,
}: {
  athleteId: string;
  date: string;
  firstName: string;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadImage(): Promise<File | null> {
    const supabase = getSupabaseClient();
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setError('Nicht angemeldet – bitte neu einloggen.');
      return null;
    }
    const res = await fetch(`/api/report-image?athlete=${athleteId}&datum=${date}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      setError('Bild konnte nicht erstellt werden.');
      return null;
    }
    const blob = await res.blob();
    const name = `RS-Report${firstName ? `-${firstName}` : ''}-${date}.png`;
    const f = new File([blob], name, { type: 'image/png' });
    setFile(f);
    return f;
  }

  async function share(f: File) {
    if (navigator.canShare?.({ files: [f] })) {
      try {
        await navigator.share({ files: [f], title: 'Trainingsreport' });
      } catch (e) {
        // Abbrechen ist kein Fehler; NotAllowed = Tipp zu lange her → erneut tippen.
        if (e instanceof DOMException && e.name === 'NotAllowedError') {
          setError('Bild ist fertig – nochmal tippen zum Teilen.');
        }
      }
      return;
    }
    const url = URL.createObjectURL(f);
    const a = document.createElement('a');
    a.href = url;
    a.download = f.name;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onClick() {
    if (busy) return;
    setError(null);
    if (file) {
      await share(file);
      return;
    }
    setBusy(true);
    const f = await loadImage();
    setBusy(false);
    if (f) await share(f);
  }

  return (
    <div className="flex flex-col items-center gap-1.5">
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={busy}
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 font-medium text-white transition hover:bg-accent-strong active:scale-[0.99] disabled:opacity-60"
      >
        {busy ? 'Bild wird erstellt …' : file ? 'Bild teilen' : 'Als Bild teilen'}
      </button>
      {error && <p className="text-center text-xs text-foreground-muted">{error}</p>}
    </div>
  );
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

      <AttemptStrip s={s} />
      <TrendRow s={s} />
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
 * „Versuche heute" als beschriftete Leiste: jeder Versuch ein Punkt (Top-Wert
 * hervorgehoben und beschriftet), dazu Ø Form und die Bestleistung VOR heute
 * als Markierung. Rechts = besser – bei Zeiten liegt die schnellere Zeit rechts.
 * So sieht man auf einen Blick: Streuung der Versuche, Abstand zur Form, Abstand zur PB.
 */
function AttemptStrip({ s }: { s: MetricSummary }) {
  const unit = s.metric.unit;
  const hib = s.metric.higher_is_better;
  const values = s.attempts.map((a) => a.value);
  const form = s.form?.value ?? null;
  const refs = [form, s.priorBest].filter((v): v is number => v !== null);
  if (values.length < 2 && refs.length === 0) return null;

  const all = [...values, ...refs];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo) * 0.1 || Math.abs(hi) * 0.01 || 1;
  const min = lo - pad;
  const max = hi + pad;
  /** Wert → Position in % (rechts = besser). */
  const pos = (v: number) => {
    const t = (v - min) / (max - min);
    return (hib ? t : 1 - t) * 100;
  };

  const formPos = form !== null ? pos(form) : null;
  const pbPos = s.priorBest !== null ? pos(s.priorBest) : null;
  // Liegen Ø Form und PB dicht beieinander, kommt das PB-Label eine Zeile tiefer.
  const pbLow = formPos !== null && pbPos !== null && Math.abs(formPos - pbPos) < 35;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-[11px] text-foreground-subtle">
        <span>Versuche heute</span>
        <span>besser →</span>
      </div>
      <div className={clsx('relative', pbLow ? 'h-[5.25rem]' : 'h-[4.25rem]')}>
        <StripLabel pos={pos(s.top)} top="0rem" className="font-semibold text-foreground">
          {formatValue(s.top, unit)}
        </StripLabel>
        <div className="absolute inset-x-0 top-[2rem] h-px bg-line" />
        {formPos !== null && (
          <div
            className="absolute top-[1.25rem] h-6 border-l border-dashed border-foreground-subtle"
            style={{ left: `${formPos}%` }}
          />
        )}
        {pbPos !== null && (
          <div
            className="absolute top-[1.25rem] h-6 border-l-2 border-warning"
            style={{ left: `${pbPos}%` }}
          />
        )}
        {values.map((v, i) => (
          <span
            key={i}
            className={clsx(
              'absolute top-[2rem] -translate-x-1/2 -translate-y-1/2 rounded-full',
              v === s.top ? 'h-3.5 w-3.5 bg-foreground ring-2 ring-accent' : 'h-2.5 w-2.5 bg-accent',
            )}
            style={{ left: `${pos(v)}%` }}
          />
        ))}
        {formPos !== null && form !== null && (
          <StripLabel pos={formPos} top="2.75rem" className="text-foreground-muted">
            Ø Form {formatNumber(form, unit)}
          </StripLabel>
        )}
        {pbPos !== null && s.priorBest !== null && (
          <StripLabel pos={pbPos} top={pbLow ? '3.9rem' : '2.75rem'} className="text-warning">
            {s.isPB ? 'alte PB' : 'PB'} {formatNumber(s.priorBest, unit)}
          </StripLabel>
        )}
      </div>
    </div>
  );
}

function StripLabel({
  pos,
  top,
  className,
  children,
}: {
  pos: number;
  top: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={clsx('absolute -translate-x-1/2 whitespace-nowrap text-[11px] tabular-nums', className)}
      // Am Rand nicht aus der Karte laufen lassen.
      style={{ left: `${Math.min(88, Math.max(12, pos))}%`, top }}
    >
      {children}
    </span>
  );
}

/** Tagesbestwerte der letzten bis zu 5 Einheiten als Zahlen, mit ↑/↓ zur Einheit davor. */
function TrendRow({ s }: { s: MetricSummary }) {
  const unit = s.metric.unit;
  const hib = s.metric.higher_is_better;
  const items = s.history.slice(-5);
  if (items.length < 2) return null;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] text-foreground-subtle">Bestwert der letzten Einheiten</span>
      <div
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map((h, i) => {
          const isToday = i === items.length - 1;
          const prev = items[i - 1];
          const up = prev && isBetter(h.value, prev.value, hib);
          const down = prev && isBetter(prev.value, h.value, hib);
          return (
            <div
              key={h.date}
              className={clsx(
                'flex flex-col items-center rounded-lg py-1.5',
                isToday ? 'bg-accent-soft ring-1 ring-accent/50' : 'bg-surface-muted',
              )}
            >
              <span className="text-[10px] text-foreground-subtle">
                {isToday ? 'heute' : shortDate(h.date)}
              </span>
              <span className="text-sm font-semibold tabular-nums text-foreground">
                {formatNumber(h.value, unit)}
                {up && <span className="ml-0.5 text-[10px] text-success">↑</span>}
                {down && <span className="ml-0.5 text-[10px] text-danger">↓</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** „2026-11-20" → „20.11." */
function shortDate(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}.${m}.`;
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
