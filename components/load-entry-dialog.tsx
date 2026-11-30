'use client';

import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { clsx } from '@/lib/clsx';
import { getSupabaseClient } from '@/lib/supabase/client';
import { notifyLoadSession } from '@/lib/push-client';
import { todayISO } from '@/lib/format';
import { GPS_FIELDS, gpsModeFor, LOAD_TYPES, type LoadField } from '@/lib/load';
import type { LoadSessionRow, LoadSessionType } from '@/lib/database.types';

const FIELD =
  'h-11 w-full rounded-xl border border-line bg-surface px-3 text-foreground placeholder:text-foreground-subtle focus:border-accent';
const LABEL = 'text-xs font-medium text-foreground-muted';

type Props = {
  open: boolean;
  onClose: () => void;
  athleteId: string;
  enteredBy: 'athlete' | 'coach';
  /** Gesetzt = bestehende Einheit bearbeiten (inkl. Löschen), sonst neu anlegen. */
  session?: LoadSessionRow | null;
  onSaved: () => void;
};

/** Zahl aus Eingabe (Komma erlaubt). '' -> null, ungültig -> NaN. */
function parseNum(raw: string | undefined): number | null {
  const t = raw?.trim();
  if (!t) return null;
  return Number(t.replace(',', '.'));
}

/** Wert für ein Eingabefeld vorbelegen (de-DE: Komma). */
function toField(v: number | null | undefined): string {
  return v == null ? '' : String(v).replace('.', ',');
}

/**
 * Eine Trainingseinheit erfassen/bearbeiten: Art, Datum, Dauer, RPE und – je
 * nach Art – die GPS-Werte aus der STATSports-App. Leere Felder bleiben leer
 * (null), damit Wochen-Ø/Max nicht durch Nullen verfälscht werden.
 */
export function LoadEntryDialog({ open, onClose, athleteId, enteredBy, session, onSaved }: Props) {
  const [type, setType] = useState<LoadSessionType>('sprint_field');
  const [date, setDate] = useState(todayISO());
  const [values, setValues] = useState<Partial<Record<LoadField, string>>>({});
  const [rpe, setRpe] = useState<number | null>(null);
  const [note, setNote] = useState('');
  // Dauerlauf: weitere GPS-Werte nur bei Bedarf (läuft meist ohne Tracker).
  const [showAllGps, setShowAllGps] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    const s = session ?? null;
    setType(s?.session_type ?? 'sprint_field');
    setDate(s?.session_date ?? todayISO());
    const v: Partial<Record<LoadField, string>> = { duration_min: toField(s?.duration_min) };
    for (const f of GPS_FIELDS) v[f.key] = toField(s?.[f.key]);
    setValues(v);
    setRpe(s?.rpe ?? null);
    setNote(s?.note ?? '');
    setShowAllGps(
      !!s && GPS_FIELDS.some((f) => f.key !== 'distance_km' && s[f.key] != null),
    );
    setSaving(false);
    setError(null);
    setConfirmDelete(false);
  }, [open, session]);

  const mode = gpsModeFor(type);
  const visibleGps =
    mode === 'none'
      ? []
      : mode === 'km' && !showAllGps
        ? GPS_FIELDS.filter((f) => f.key === 'distance_km')
        : GPS_FIELDS;

  const setField = (key: LoadField, v: string) => setValues((prev) => ({ ...prev, [key]: v }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const duration = parseNum(values.duration_min);
    if (duration != null && !(duration > 0)) {
      setError('Ungültige Dauer.');
      return;
    }
    // Nur sichtbare GPS-Felder speichern – beim Wechsel auf „Sprint Indoor“
    // sollen alte Eingaben nicht unsichtbar mitgespeichert werden.
    const gps: Partial<Record<LoadField, number | null>> = {};
    for (const f of GPS_FIELDS) {
      const visible = visibleGps.some((g) => g.key === f.key);
      const n = visible ? parseNum(values[f.key]) : null;
      if (n != null && (!Number.isFinite(n) || n < 0 || (f.integer && !Number.isInteger(n)))) {
        setError(`Ungültiger Wert bei „${f.label}“.`);
        return;
      }
      gps[f.key] = n;
    }
    if (duration == null && Object.values(gps).every((v) => v == null)) {
      setError('Bitte mindestens Dauer oder einen GPS-Wert eintragen.');
      return;
    }

    const row = {
      session_type: type,
      session_date: date,
      duration_min: duration,
      rpe,
      ...gps,
      note: note.trim() || null,
    };

    setSaving(true);
    setError(null);
    const supabase = getSupabaseClient();
    let dbErr: { message: string } | null = null;
    if (session) {
      ({ error: dbErr } = await supabase.from('load_sessions').update(row).eq('id', session.id));
    } else {
      const { data, error } = await supabase
        .from('load_sessions')
        .insert({ ...row, athlete_id: athleteId, entered_by: enteredBy, source: 'manual' })
        .select('id')
        .single();
      dbErr = error;
      // Neue Einheit vom Athleten -> Coach per Push informieren (Server prüft & rechnet Ampel).
      if (data && enteredBy === 'athlete') notifyLoadSession(data.id);
    }
    setSaving(false);
    if (dbErr) {
      setError(`Speichern fehlgeschlagen: ${dbErr.message}`);
      return;
    }
    onSaved();
    onClose();
  }

  async function onDelete() {
    if (!session) return;
    setSaving(true);
    const { error: delErr } = await getSupabaseClient()
      .from('load_sessions')
      .delete()
      .eq('id', session.id);
    setSaving(false);
    if (delErr) {
      setError(`Löschen fehlgeschlagen: ${delErr.message}`);
      return;
    }
    onSaved();
    onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title={session ? 'Einheit bearbeiten' : 'Einheit eintragen'}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className={LABEL}>Art der Einheit</span>
          <Segmented wrap options={LOAD_TYPES} value={type} onChange={setType} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          {/* min-w-0 + appearance-none: iOS Safari gibt <input type="date"> sonst
              eine Mindestbreite, die über die Grid-Spalte ins Nachbarfeld ragt. */}
          <div className="flex min-w-0 flex-col gap-1.5">
            <label className={LABEL} htmlFor="le-date">
              Datum
            </label>
            <input
              id="le-date"
              type="date"
              value={date}
              max={todayISO()}
              onChange={(e) => setDate(e.target.value)}
              className={clsx(
                FIELD,
                'min-w-0 appearance-none text-left [&::-webkit-date-and-time-value]:text-left',
              )}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label className={LABEL} htmlFor="le-duration">
              Dauer (min)
            </label>
            <input
              id="le-duration"
              type="text"
              inputMode="decimal"
              value={values.duration_min ?? ''}
              onChange={(e) => setField('duration_min', e.target.value)}
              placeholder="z. B. 60"
              className={FIELD}
            />
          </div>
        </div>

        {/* RPE 1–10: wie anstrengend war die Einheit insgesamt? Nochmal tippen = leeren. */}
        <div className="flex flex-col gap-1.5">
          <span className={LABEL}>Anstrengung (RPE 1–10)</span>
          <div className="grid grid-cols-10 gap-1">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRpe(rpe === n ? null : n)}
                aria-pressed={rpe === n}
                className={clsx(
                  'h-10 rounded-lg border text-sm font-semibold transition',
                  rpe === n
                    ? 'border-accent bg-accent-strong text-white'
                    : 'border-line bg-surface text-foreground-muted hover:border-accent/50',
                )}
              >
                {n}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-foreground-subtle">1 = sehr leicht · 10 = maximal</p>
        </div>

        {visibleGps.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-line pt-4">
            <span className="text-xs font-medium uppercase tracking-wide text-foreground-subtle">
              {mode === 'km' && !showAllGps ? 'Strecke' : 'GPS-Werte (STATSports)'}
            </span>
            <div className="grid grid-cols-2 gap-3">
              {visibleGps.map((f) => (
                <div
                  key={f.key}
                  className={clsx('flex flex-col gap-1.5', visibleGps.length === 1 && 'col-span-2')}
                >
                  <label className={LABEL} htmlFor={`le-${f.key}`}>
                    {f.label}
                    {f.unit ? ` (${f.unit})` : ''}
                  </label>
                  <input
                    id={`le-${f.key}`}
                    type="text"
                    inputMode={f.integer ? 'numeric' : 'decimal'}
                    value={values[f.key] ?? ''}
                    onChange={(e) => setField(f.key, e.target.value)}
                    className={FIELD}
                  />
                </div>
              ))}
            </div>
            {mode === 'km' && (
              <button
                type="button"
                onClick={() => setShowAllGps((v) => !v)}
                className="self-start text-xs font-medium text-accent hover:underline"
              >
                {showAllGps ? 'Nur Distanz' : 'Mit Tracker gelaufen? Alle GPS-Werte'}
              </button>
            )}
            {mode === 'all' && (
              <p className="text-xs text-foreground-subtle">
                Leere Felder werden übersprungen.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label className={LABEL} htmlFor="le-note">
            Notiz (optional)
          </label>
          <input
            id="le-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="z. B. 6 × 30 m fliegend, danach Tempoläufe …"
            className={FIELD}
          />
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="mt-1 flex items-center justify-between gap-2">
          {session ? (
            confirmDelete ? (
              <Button type="button" variant="danger" onClick={onDelete} disabled={saving}>
                Endgültig löschen
              </Button>
            ) : (
              <Button
                type="button"
                variant="danger"
                onClick={() => setConfirmDelete(true)}
                disabled={saving}
              >
                Löschen
              </Button>
            )
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Abbrechen
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Speichern …' : 'Speichern'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
