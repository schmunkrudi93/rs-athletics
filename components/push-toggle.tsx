'use client';

import { useEffect, useState } from 'react';
import { clsx } from '@/lib/clsx';
import { disablePush, enablePush, getPushState, type PushState } from '@/lib/push-client';

const HINT: Partial<Record<PushState, string>> = {
  'needs-install':
    'Auf dem iPhone gehen Benachrichtigungen nur in der installierten App: Teilen → „Zum Home-Bildschirm“, dann von dort öffnen.',
  denied: 'Benachrichtigungen sind blockiert – in den Einstellungen für RS Athletics erlauben.',
  unsupported: 'Dieser Browser unterstützt keine Benachrichtigungen.',
};

/** Glocke: Push-Benachrichtigungen auf diesem Gerät an/aus (Coach: neue Load-Einheiten; Athlet: Trainingsreport). */
export function PushToggle() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void getPushState().then(setState);
  }, []);

  if (state === null) return null;
  const on = state === 'on';

  async function onClick() {
    setMessage(null);
    if (state && HINT[state]) {
      setMessage(HINT[state] ?? null);
      return;
    }
    setBusy(true);
    try {
      const next = on ? await disablePush() : await enablePush();
      setState(next);
      if (next === 'denied') setMessage(HINT.denied ?? null);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Fehler beim Einrichten.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        aria-pressed={on}
        aria-label={on ? 'Benachrichtigungen ausschalten' : 'Benachrichtigungen einschalten'}
        title={on ? 'Benachrichtigungen an' : 'Benachrichtigungen aus'}
        className={clsx(
          'grid h-9 w-9 place-items-center rounded-xl border transition disabled:opacity-50',
          on
            ? 'border-accent/50 bg-accent-soft text-accent'
            : 'border-line bg-surface text-foreground-muted hover:border-accent/50',
        )}
      >
        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 6.5a4 4 0 0 1 8 0c0 3 1.5 4.5 1.5 4.5h-11S4 9.5 4 6.5z" />
          <path d="M6.5 13.5a1.5 1.5 0 0 0 3 0" />
          {!on && <path d="M2 2l12 12" />}
        </svg>
      </button>
      {message && (
        <p className="absolute right-0 top-11 z-30 w-64 rounded-lg border border-line bg-background-elevated p-2.5 text-xs text-foreground-muted shadow-card">
          {message}
        </p>
      )}
    </div>
  );
}
