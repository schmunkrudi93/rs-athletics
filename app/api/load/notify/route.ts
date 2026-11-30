import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { getCaller } from '@/lib/api-auth';
import { coachUserIds, sendPushToUsers } from '@/lib/push-server';
import { ACWR_LEVEL_INFO, loadStatus, loadTypeLabel } from '@/lib/load';
import { formatNumber } from '@/lib/format';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';

/** Nur für frisch angelegte Einheiten benachrichtigen (kein Push-Spam per Replay). */
const MAX_AGE_MS = 10 * 60 * 1000;

const nf = (v: number, digits = 0) => formatNumber(Number(v.toFixed(digits)), '');
const ratio = (v: number) =>
  new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

/**
 * POST /api/load/notify  — Body { sessionId }. Ruft die App direkt nach dem
 * Speichern einer NEUEN Load-Einheit durch den Athleten auf. Der Server prüft,
 * dass die Einheit dem Aufrufer gehört und frisch ist, rechnet die Ampel neu
 * und schickt dem Coach eine Push-Benachrichtigung.
 */
export async function POST(req: Request) {
  const caller = await getCaller(req);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  // Coach-Einträge brauchen keine Benachrichtigung an den Coach.
  if (caller.role !== 'athlete' || !caller.athleteId) return NextResponse.json({ sent: 0 });

  if (!rateLimit(`load-notify:${caller.userId}`, { max: 20, windowMs: 60 * 60 * 1000 }).allowed) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  }

  const { sessionId } = (await req.json().catch(() => ({}))) as { sessionId?: string };
  if (!sessionId) return NextResponse.json({ error: 'session_required' }, { status: 400 });

  const admin = createAdminClient();
  const { data: session } = await admin
    .from('load_sessions')
    .select('*')
    .eq('id', sessionId)
    .single();
  if (!session || session.athlete_id !== caller.athleteId) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  if (Date.now() - new Date(session.created_at).getTime() > MAX_AGE_MS) {
    return NextResponse.json({ sent: 0 });
  }

  const [{ data: athlete }, { data: sessions }] = await Promise.all([
    admin.from('athletes').select('full_name').eq('id', caller.athleteId).single(),
    admin.from('load_sessions').select('*').eq('athlete_id', caller.athleteId),
  ]);

  // „Heute" in deutscher Zeit, nicht UTC des Servers.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
  const status = loadStatus(sessions ?? [], today);

  const firstName = athlete?.full_name.split(/\s+/)[0] ?? 'Athlet';
  const facts = [
    session.duration_min != null && `${nf(session.duration_min)} min`,
    session.rpe != null && `RPE ${nf(session.rpe)}`,
    session.distance_km != null && `${nf(session.distance_km, 2)} km`,
    session.max_speed_kmh != null && `${nf(session.max_speed_kmh, 1)} km/h`,
    session.sprints != null && `${session.sprints} Sprints`,
  ].filter(Boolean);

  let ampel: string;
  let warn = false;
  if (status.building) ampel = 'Ampel: Aufbauphase';
  else if (status.level && status.composite != null) {
    ampel = `Ampel: ${ACWR_LEVEL_INFO[status.level].label} (${ratio(status.composite)})`;
    warn = status.level === 'elevated' || status.level === 'spike';
    if (status.flagged.length > 0) {
      ampel += ` · ${status.flagged.map((r) => `${r.def.label} ${ratio(r.acwr as number)}`).join(', ')}`;
    }
  } else ampel = 'Ampel: noch keine GPS-Werte';

  const sent = await sendPushToUsers(await coachUserIds(), {
    title: `${warn ? '⚠️ ' : ''}${firstName}: ${loadTypeLabel(session.session_type)}`,
    body: [facts.join(' · '), ampel].filter(Boolean).join('\n'),
    url: `/coach/athlet/${caller.athleteId}`,
    tag: `load-${caller.athleteId}`,
  });
  return NextResponse.json({ sent });
}
