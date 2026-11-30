import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { buildSessionSummary, firstNameOf } from '@/lib/session-summary';
import { renderReportImage } from '@/lib/report-image-render';
import type { MeasurementRow } from '@/lib/database.types';

export const runtime = 'nodejs';

/** Liest das Bearer-Token aus dem Authorization-Header. */
function getBearer(req: Request): string | null {
  const header = req.headers.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token;
}

/**
 * GET /api/report-image?athlete=<id>&datum=YYYY-MM-DD → PNG (1080 breit, Höhe je nach Inhalt)
 * Trainingsreport als Bild zum Teilen. Erlaubt für den Coach (alle Athleten)
 * und für den Athleten selbst (nur eigene Einheiten).
 */
export async function GET(req: Request) {
  const token = getBearer(req);
  if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const url = new URL(req.url);
  const athleteId = url.searchParams.get('athlete') ?? '';
  const datum = url.searchParams.get('datum') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(athleteId) || !/^\d{4}-\d{2}-\d{2}$/.test(datum)) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData.user) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const { data: profile } = await admin
    .from('profiles')
    .select('role, athlete_id')
    .eq('user_id', userData.user.id)
    .single();
  const allowed = profile?.role === 'coach' || profile?.athlete_id === athleteId;
  if (!allowed) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  // Daten laden (Admin-Client – Zugriff ist oben geprüft).
  const [athRes, metRes] = await Promise.all([
    admin.from('athletes').select('full_name').eq('id', athleteId).single(),
    admin.from('metrics').select('*'),
  ]);
  if (athRes.error || metRes.error) {
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }
  const rows: MeasurementRow[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from('measurements')
      .select('*')
      .eq('athlete_id', athleteId)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) return NextResponse.json({ error: 'load_failed' }, { status: 500 });
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }

  const summary = buildSessionSummary(datum, rows, metRes.data ?? []);
  if (!summary) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  return renderReportImage(summary, firstNameOf(athRes.data?.full_name));
}
