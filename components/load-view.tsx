'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { LoadEntryDialog } from '@/components/load-entry-dialog';
import { LoadOverview } from '@/components/load-overview';
import { LoadPlanning } from '@/components/load-planning';
import { LoadHistory } from '@/components/load-history';
import { clsx } from '@/lib/clsx';
import { getSupabaseClient } from '@/lib/supabase/client';
import { formatDate, formatNumber, todayISO } from '@/lib/format';
import { loadTypeLabel, loadWeeks, sessionRpe, type LoadTotals, type LoadWeek } from '@/lib/load';
import type { LoadSessionRow } from '@/lib/database.types';

type Props = {
  athleteId: string;
  enableEntry?: boolean;
  enteredBy?: 'athlete' | 'coach';
  /** Welche Einheiten darf der aktuelle Nutzer bearbeiten? (Athlet: nur eigene) */
  canEdit?: (s: LoadSessionRow) => boolean;
};

const nf = (v: number, digits = 0) => formatNumber(Number(v.toFixed(digits)), '');

/**
 * Load-Reiter: „Übersicht" (Ampel/ACWR/Topspeed-Reiz – Entscheidungen zuerst),
 * „Planung" (Basiswoche ± 5/10/20 %), „Verlauf" (Wochen-Diagramm, Z-Scores, Monate)
 * und „Einheiten" (je Kalenderwoche mit Summen wie in der alten Excel).
 * Lädt seine Daten selbst (eigene Tabelle load_sessions, RLS wie measurements).
 */
export function LoadView({
  athleteId,
  enableEntry = false,
  enteredBy = 'athlete',
  canEdit = () => true,
}: Props) {
  const [sessions, setSessions] = useState<LoadSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<LoadSessionRow | null>(null);
  const [page, setPage] = useState<'overview' | 'planning' | 'history' | 'sessions'>('overview');

  const load = useCallback(async () => {
    const { data, error: err } = await getSupabaseClient()
      .from('load_sessions')
      .select('*')
      .eq('athlete_id', athleteId);
    if (err) setError(err.message);
    else {
      setSessions(data ?? []);
      setError(null);
    }
    setLoading(false);
  }, [athleteId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const weeks = useMemo(() => loadWeeks(sessions, todayISO()), [sessions]);

  return (
    <>
      {enableEntry && (
        <Button
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
          className="w-full sm:w-auto sm:self-end"
        >
          + Einheit eintragen
        </Button>
      )}

      <Segmented
        wrap
        options={[
          { key: 'overview', label: 'Übersicht' },
          { key: 'planning', label: 'Planung' },
          { key: 'history', label: 'Verlauf' },
          { key: 'sessions', label: 'Einheiten' },
        ]}
        value={page}
        onChange={setPage}
      />

      {error ? (
        <div className="card border-danger/40 p-4 text-sm text-danger">
          Einheiten konnten nicht geladen werden: {error}
        </div>
      ) : loading ? (
        <div className="card h-40 animate-pulse bg-surface" />
      ) : page === 'overview' ? (
        <LoadOverview sessions={sessions} />
      ) : page === 'planning' ? (
        <LoadPlanning sessions={sessions} />
      ) : page === 'history' ? (
        <LoadHistory sessions={sessions} />
      ) : weeks.length === 0 ? (
        <div className="card p-6 text-center text-sm text-foreground-muted">
          Noch keine Einheiten. Trag die erste Einheit ein – Sprint, Lauf oder Teamtraining.
        </div>
      ) : (
        weeks.map((w) => (
          <WeekCard
            key={w.start}
            week={w}
            canEdit={enableEntry ? canEdit : () => false}
            onEdit={(s) => {
              setEditing(s);
              setDialogOpen(true);
            }}
          />
        ))
      )}

      {enableEntry && (
        <LoadEntryDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          athleteId={athleteId}
          enteredBy={enteredBy}
          session={editing}
          onSaved={load}
        />
      )}
    </>
  );
}

function WeekCard({
  week,
  canEdit,
  onEdit,
}: {
  week: LoadWeek;
  canEdit: (s: LoadSessionRow) => boolean;
  onEdit: (s: LoadSessionRow) => void;
}) {
  return (
    <section className="card flex flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-foreground">
          KW {week.week}
          {week.current && (
            <span className="ml-2 rounded-md bg-accent-soft px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide text-accent">
              Laufend
            </span>
          )}
        </h2>
        <span className="text-xs text-foreground-subtle">
          {formatDate(week.start).slice(0, 6)} – {formatDate(week.end)}
        </span>
      </div>

      <TotalsGrid t={week.totals} />

      <ul className="divide-y divide-line border-t border-line">
        {week.sessions.map((s) => (
          <SessionRow key={s.id} s={s} editable={canEdit(s)} onEdit={() => onEdit(s)} />
        ))}
      </ul>
    </section>
  );
}

/** Wochensummen. GPS-Kacheln nur, wenn in der Woche GPS-Werte vorkommen. */
function TotalsGrid({ t }: { t: LoadTotals }) {
  const items: { label: string; value: string }[] = [
    { label: 'Einheiten', value: String(t.sessions) },
    { label: 'Dauer', value: `${nf(t.durationMin)} min` },
    { label: 'sRPE', value: t.srpe > 0 ? nf(t.srpe) : '–' },
  ];
  if (t.distanceKm > 0) items.push({ label: 'Distanz', value: `${nf(t.distanceKm, 2)} km` });
  if (t.maxSpeedKmh != null || t.hsrM > 0 || t.sprints > 0 || t.accels > 0) {
    items.push(
      { label: 'HSR', value: `${nf(t.hsrM)} m` },
      { label: 'High Int.', value: `${nf(t.highIntM)} m` },
      { label: 'Max Speed', value: t.maxSpeedKmh != null ? `${nf(t.maxSpeedKmh, 1)} km/h` : '–' },
      { label: 'Sprints', value: nf(t.sprints) },
      { label: 'Accels', value: nf(t.accels) },
      { label: 'Decels', value: nf(t.decels) },
    );
  }
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map((i) => (
        <div key={i.label} className="rounded-xl bg-surface-muted/50 px-2.5 py-2">
          <div className="text-[10px] font-medium uppercase tracking-wide text-foreground-subtle">
            {i.label}
          </div>
          <div className="stat-number text-sm text-foreground">{i.value}</div>
        </div>
      ))}
    </div>
  );
}

function SessionRow({
  s,
  editable,
  onEdit,
}: {
  s: LoadSessionRow;
  editable: boolean;
  onEdit: () => void;
}) {
  const srpe = sessionRpe(s);
  // Kompakte Kennzahlen-Zeile: nur vorhandene Werte.
  const parts = [
    s.duration_min != null && `${nf(s.duration_min)} min`,
    s.rpe != null && `RPE ${nf(s.rpe)}`,
    s.distance_km != null && `${nf(s.distance_km, 2)} km`,
    s.hsr_m != null && `HSR ${nf(s.hsr_m)} m`,
    s.max_speed_kmh != null && `${nf(s.max_speed_kmh, 1)} km/h`,
    s.sprints != null && `${s.sprints} Sprints`,
    s.accels != null && `${s.accels} Acc`,
    s.decels != null && `${s.decels} Dec`,
  ].filter(Boolean) as string[];

  const content = (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="text-sm font-medium text-foreground">{loadTypeLabel(s.session_type)}</span>
          <span className="text-xs text-foreground-subtle">{formatDate(s.session_date)}</span>
          {s.entered_by === 'coach' && (
            <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-accent">
              Coach
            </span>
          )}
        </span>
        <span className="stat-number shrink-0 text-sm text-foreground-muted">
          {srpe != null ? `${nf(srpe)} AU` : ''}
        </span>
      </div>
      {parts.length > 0 && (
        <p className="mt-0.5 text-xs text-foreground-muted">{parts.join(' · ')}</p>
      )}
      {s.note?.trim() && <p className="mt-1 text-xs italic text-foreground-subtle">{s.note}</p>}
    </>
  );

  return (
    <li className="py-2.5">
      {editable ? (
        <button
          type="button"
          onClick={onEdit}
          className={clsx('w-full text-left transition hover:opacity-80')}
          aria-label={`${loadTypeLabel(s.session_type)} vom ${formatDate(s.session_date)} bearbeiten`}
        >
          {content}
        </button>
      ) : (
        content
      )}
    </li>
  );
}
