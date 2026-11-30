'use client';

import { useMemo, useState } from 'react';
import { Segmented } from '@/components/ui/segmented';
import { clsx } from '@/lib/clsx';
import { formatNumber, todayISO } from '@/lib/format';
import { PLAN_METRICS, PLAN_STEPS, planBase, type PlanMetric, type PlanMode } from '@/lib/load';
import type { LoadSessionRow } from '@/lib/database.types';

const nf = (v: number, digits = 0) => formatNumber(Number(v.toFixed(digits)), '');

/**
 * Planung: alle Volumen-Werte einer Basiswoche, darüber +5/+10/+20 %, darunter
 * −5/−10/−20 % – als Orientierung für die Steigerung bzw. Entlastung der
 * nächsten Woche.
 */
export function LoadPlanning({ sessions }: { sessions: LoadSessionRow[] }) {
  const [mode, setMode] = useState<PlanMode>('lastWeek');
  const base = useMemo(() => planBase(sessions, todayISO(), mode), [sessions, mode]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs font-medium uppercase tracking-wide text-foreground-subtle">
            Basis
          </span>
          <p className="text-sm font-medium text-foreground">{base.label}</p>
        </div>
        <Segmented
          size="sm"
          options={[
            { key: 'lastWeek', label: 'Letzte Woche' },
            { key: 'avg4', label: 'Ø 4 Wochen' },
          ]}
          value={mode}
          onChange={setMode}
        />
      </div>

      {base.weeks === 0 ? (
        <div className="card p-6 text-center text-sm text-foreground-muted">
          Noch keine abgeschlossene Woche mit Einheiten – die Planung startet ab nächster Woche.
        </div>
      ) : (
        <>
          {mode === 'avg4' && base.weeks < 4 && (
            <p className="-mt-2 text-xs text-foreground-subtle">
              Erst {base.weeks} {base.weeks === 1 ? 'Woche' : 'Wochen'} vorhanden – Ø daraus.
            </p>
          )}
          <section className="grid grid-cols-2 gap-3">
            {PLAN_METRICS.map((m) => (
              <PlanCard key={m.key} metric={m} base={base.values[m.key]} />
            ))}
          </section>
        </>
      )}
    </>
  );
}

function PlanCard({ metric, base }: { metric: PlanMetric; base: number }) {
  const unit = metric.unit ? ` ${metric.unit}` : '';
  return (
    <div className="card flex flex-col p-3">
      <span className="mb-1.5 text-xs font-medium uppercase tracking-wide text-foreground-subtle">
        {metric.label}
        {metric.unit && <span className="normal-case"> ({metric.unit})</span>}
      </span>
      {base === 0 ? (
        <p className="py-4 text-center text-xs text-foreground-subtle">Keine Werte</p>
      ) : (
        <ul className="flex flex-col">
          {PLAN_STEPS.map((step) => {
            const isBase = step === 0;
            return (
              <li
                key={step}
                className={clsx(
                  'flex items-baseline justify-between gap-2 rounded-lg px-2 py-0.5',
                  isBase && 'my-0.5 bg-accent-soft py-1.5',
                )}
              >
                <span
                  className={clsx(
                    'text-[11px] tabular-nums',
                    isBase
                      ? 'font-semibold text-accent'
                      : step > 0
                        ? 'text-warning/80'
                        : 'text-sky-400/80',
                  )}
                >
                  {isBase ? 'Basis' : `${step > 0 ? '+' : '−'}${Math.abs(step)} %`}
                </span>
                <span
                  className={clsx(
                    'stat-number',
                    isBase ? 'text-base font-semibold text-foreground' : 'text-sm text-foreground-muted',
                  )}
                >
                  {nf(base * (1 + step / 100), metric.digits)}
                  {isBase && <span className="text-xs font-normal text-foreground-subtle">{unit}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
