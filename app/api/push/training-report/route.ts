import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { getCaller } from '@/lib/api-auth';
import { sendPushToUsers } from '@/lib/push-server';
import { buildSessionSummary, firstNameOf, summaryHeadline, summarySubline } from '@/lib/session-summary';
import type { MeasurementRow } from '@/lib/database.types';

export const runtime = 'nodejs';

type Body = { date?: unknown; athleteIds?: unknown };

/** Ergebnis je Athlet – der Coach sieht danach, wer nichts bekommen hat. */
export type ReportPushResult = {
  athleteId: string;
  name: string;
  /** Anzahl Geräte, an die zugestellt wurde (0 = kein Push aktiviert). */
  devices: number;
};

/**
 * POST /api/push/training-report  — NUR Coach.
 * Body: { date: 'YYYY-MM-DD', athleteIds: string[] }
 * Schickt jedem Athleten mit Werten an dem Tag eine persönliche Benachrichtigung,
 * die direkt seinen Trainingsreport öffnet (/einheit?datum=…).
 */
export async function POST(req: Request) {
  const caller = await getCaller(req);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (caller.role !== 'coach') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const body = (await req.json().catch(() => ({}))) as Body;
  const date = typeof body.date === 'string' ? body.date : '';
  const ids = Array.isArray(body.athleteIds)
    ? body.athleteIds.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x))
    : [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ids.length === 0 || ids.length > 100) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const admin = createAdminClient();
  const [athRes, metRes, profRes] = await Promise.all([
    admin.from('athletes').select('id, full_name').in('id', ids),
    admin.from('metrics').select('*'),
    admin.from('profiles').select('user_id, athlete_id').in('athlete_id', ids),
  ]);
  if (athRes.error || metRes.error || profRes.error) {
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }

  // Historie aller Athleten (für PB/Form in der Nachricht), seitenweise.
  const rows: MeasurementRow[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from('measurements')
      .select('*')
      .in('athlete_id', ids)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) return NextResponse.json({ error: 'load_failed' }, { status: 500 });
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }

  const results: ReportPushResult[] = [];
  for (const athlete of athRes.data ?? []) {
    const summary = buildSessionSummary(
      date,
      rows.filter((r) => r.athlete_id === athlete.id),
      metRes.data ?? [],
    );
    if (!summary) continue; // an dem Tag nichts eingetragen → keine Nachricht
    const userIds = (profRes.data ?? [])
      .filter((p) => p.athlete_id === athlete.id)
      .map((p) => p.user_id);
    const devices = await sendPushToUsers(userIds, {
      title: summaryHeadline(summary, firstNameOf(athlete.full_name)),
      body: `Dein Trainingsreport ist da · ${summarySubline(summary)}`,
      url: `/einheit?datum=${date}`,
      tag: `report-${date}`,
    });
    results.push({ athleteId: athlete.id, name: athlete.full_name, devices });
  }

  return NextResponse.json({ results });
}
