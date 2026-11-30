'use client';

import { useMemo } from 'react';
import { clsx } from '@/lib/clsx';
import { formatDate, formatNumber, formatPercentDelta, todayISO } from '@/lib/format';
import {
  ACWR_LEVEL_INFO,
  ACWR_MIN_BLOCKS,
  acwrLevel,
  EXPOSURE_WARN_DAYS,
  loadStatus,
  loadTypeLabel,
  speedExposure,
  VMAX_EXPOSURE_PCT,
  type AcwrLevel,
  type AcwrRow,
  type SpeedExposure,
} from '@/lib/load';
import type { LoadSessionRow } from '@/lib/database.types';

const LEVEL_TEXT: Record<AcwrLevel, string> = {
  low: 'text-sky-400',
  optimal: 'text-success',
  elevated: 'text-warning',
  spike: 'text-danger',
};
const LEVEL_BG: Record<AcwrLevel, string> = {
  low: 'bg-sky-400',
  optimal: 'bg-success',
  elevated: 'bg-warning',
  spike: 'bg-danger',
};

const nf = (v: number, digits = 0) => formatNumber(Number(v.toFixed(digits)), '');
const ratio = (v: number) =>
  new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

/**
 * Load-Übersicht = die entscheidungsrelevanten Werte zuerst:
 * Ampel (gewichteter ACWR), ACWR je Metrik, Sprint-Exposure.
 */
export function LoadOverview({ sessions }: { sessions: LoadSessionRow[] }) {
  const today = todayISO();
  const status = useMemo(() => loadStatus(sessions, today), [sessions, today]);
  const exposure = useMemo(() => speedExposure(sessions, today), [sessions, today]);

  if (sessions.length === 0) {
    return (
      <div className="card p-6 text-center text-sm text-foreground-muted">
        Noch keine Einheiten. Sobald Einheiten eingetragen sind, erscheint hier die Belastungs-Ampel.
      </div>
    );
  }

  return (
    <>
      <AmpelCard status={status} />
      {exposure && <ExposureCard exposure={exposure} />}

      <section className="card flex flex-col gap-1 p-4">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-foreground">ACWR je Metrik</h2>
          <span className="text-xs text-foreground-subtle">7 Tage / Ø Vorwochen</span>
        </div>
        <ul className="divide-y divide-line">
          {status.rows.map((r) => (
            <MetricRow key={r.def.key} row={r} />
          ))}
        </ul>
        <p className="mt-2 text-[11px] leading-relaxed text-foreground-subtle">
          Gesamt-Index = gewichteter Ø (Sprints ×3, Acc/Dec ×3, Distanz ×2, HSR ×1,5). Liegen Sprints
          oder HSR einzeln über 1,5, springt die Ampel mindestens auf Gelb. sRPE zählt alle Einheiten
          (auch ohne GPS) und läuft separat.
        </p>
      </section>
    </>
  );
}

function AmpelCard({ status }: { status: ReturnType<typeof loadStatus> }) {
  if (status.building) {
    return (
      <section className="card flex flex-col gap-2 p-4">
        <span className="text-xs font-medium uppercase tracking-wide text-foreground-subtle">
          Belastung
        </span>
        <h2 className="font-display text-xl font-bold text-foreground">Aufbauphase</h2>
        <p className="text-sm text-foreground-muted">
          Für eine Ampel braucht es mindestens {ACWR_MIN_BLOCKS} Wochen Vorlauf (
          {status.blocks}/{ACWR_MIN_BLOCKS}).
          {status.readyFrom && <> Ampel ab {formatDate(status.readyFrom)}.</>} Bis dahin siehst du
          unten schon die Summen der letzten 7 Tage.
        </p>
      </section>
    );
  }

  const { level, composite, flagged } = status;
  if (!level || composite == null) {
    return (
      <section className="card p-4 text-sm text-foreground-muted">
        Noch keine GPS-Werte in den Vorwochen – Ampel nicht berechenbar.
      </section>
    );
  }
  const raised = flagged.length > 0 && acwrLevel(composite) !== level;
  const info = ACWR_LEVEL_INFO[level];

  return (
    <section className="card flex items-center gap-4 p-4">
      <div
        className={clsx(
          'grid h-16 w-16 shrink-0 place-items-center rounded-full ring-4 ring-surface-muted',
          LEVEL_BG[level],
        )}
        aria-hidden="true"
      >
        <span className="stat-number text-lg font-bold text-white">{ratio(composite)}</span>
      </div>
      <div className="min-w-0">
        <span className="text-xs font-medium uppercase tracking-wide text-foreground-subtle">
          Belastung · ACWR
        </span>
        <h2 className={clsx('font-display text-xl font-bold', LEVEL_TEXT[level])}>{info.label}</h2>
        <p className="text-sm text-foreground-muted">{info.action}</p>
        {flagged.length > 0 && (
          <p className="mt-1 text-xs text-warning">
            {flagged.map((r) => `${r.def.label} ${ratio(r.acwr as number)}`).join(' · ')}
            {raised ? ' – Ampel deshalb hochgestuft.' : ' über 1,5.'}
          </p>
        )}
        {status.blocks < 4 && (
          <p className="mt-1 text-[11px] text-foreground-subtle">
            Vergleich erst mit {status.blocks} Vorwochen (voll ab 4).
          </p>
        )}
      </div>
    </section>
  );
}

function ExposureCard({ exposure }: { exposure: SpeedExposure }) {
  const color =
    exposure.level === 'ok'
      ? 'text-success'
      : exposure.level === 'warn'
        ? 'text-warning'
        : 'text-danger';
  const days = exposure.daysSince;
  return (
    <section className="card flex items-center justify-between gap-4 p-4">
      <div className="min-w-0">
        <span className="text-xs font-medium uppercase tracking-wide text-foreground-subtle">
          Topspeed-Reiz (≥ {Math.round(VMAX_EXPOSURE_PCT * 100)} % vmax)
        </span>
        <p className="text-sm text-foreground-muted">
          Zuletzt {nf(exposure.last.max_speed_kmh as number, 1)} km/h am{' '}
          {formatDate(exposure.last.session_date)} ({loadTypeLabel(exposure.last.session_type)}).
          vmax {nf(exposure.vmax, 1)} km/h · Schwelle {nf(exposure.threshold, 1)} km/h.
        </p>
        {exposure.level !== 'ok' && (
          <p className="mt-1 text-xs text-foreground-subtle">
            Länger als {EXPOSURE_WARN_DAYS} Tage ohne schnellen Lauf – nächste Einheit mit
            Topspeed-Anteil einplanen.
          </p>
        )}
      </div>
      <div className="shrink-0 text-right">
        <div className={clsx('stat-number text-3xl font-bold', color)}>{days}</div>
        <div className="text-[11px] text-foreground-subtle">{days === 1 ? 'Tag' : 'Tage'}</div>
      </div>
    </section>
  );
}

/** Skala 0–2,0 mit Zonen < 0,8 / 0,8–1,3 / 1,3–1,5 / > 1,5 und Marker am Wert. */
function AcwrBar({ value }: { value: number }) {
  const max = 2;
  const pct = (v: number) => `${(Math.min(v, max) / max) * 100}%`;
  return (
    <div className="relative h-2 w-full overflow-hidden rounded-full bg-surface-muted">
      <div className="absolute inset-y-0 left-0 bg-sky-400/25" style={{ width: pct(0.8) }} />
      <div
        className="absolute inset-y-0 bg-success/30"
        style={{ left: pct(0.8), width: `${((1.3 - 0.8) / max) * 100}%` }}
      />
      <div
        className="absolute inset-y-0 bg-warning/30"
        style={{ left: pct(1.3), width: `${((1.5 - 1.3) / max) * 100}%` }}
      />
      <div className="absolute inset-y-0 right-0 bg-danger/25" style={{ left: pct(1.5) }} />
      <div
        className={clsx('absolute inset-y-0 w-1.5 -translate-x-1/2 rounded-full', LEVEL_BG[acwrLevel(value)])}
        style={{ left: pct(value) }}
      />
    </div>
  );
}

function MetricRow({ row }: { row: AcwrRow }) {
  const { def, acute, chronic, acwr, vsPrevPct } = row;
  const unit = def.unit ? ` ${def.unit}` : '';
  return (
    <li className="flex flex-col gap-1.5 py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-foreground">{def.label}</span>
        <span
          className={clsx(
            'stat-number text-base font-semibold',
            acwr != null ? LEVEL_TEXT[acwrLevel(acwr)] : 'text-foreground-subtle',
          )}
        >
          {acwr != null ? ratio(acwr) : '–'}
        </span>
      </div>
      {acwr != null && <AcwrBar value={acwr} />}
      <div className="flex justify-between gap-3 text-xs text-foreground-muted">
        <span>
          7 Tage: {nf(acute, def.digits)}
          {unit}
          {chronic != null && (
            <>
              {' '}
              · Ø Woche: {nf(chronic, def.digits)}
              {unit}
            </>
          )}
        </span>
        {vsPrevPct != null && (
          <span className="shrink-0 text-foreground-subtle">
            {formatPercentDelta(vsPrevPct)} vs. Vorwoche
          </span>
        )}
      </div>
    </li>
  );
}
