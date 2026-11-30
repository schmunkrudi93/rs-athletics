import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { getCaller } from '@/lib/api-auth';

export const runtime = 'nodejs';

type Body = { endpoint?: string; keys?: { p256dh?: string; auth?: string } };

/**
 * POST /api/push/subscribe  — Push-Abo dieses Geräts für den angemeldeten Nutzer
 * speichern (Body = PushSubscription.toJSON()). Gleicher endpoint wird
 * übernommen: das Gerät gehört dann dem zuletzt angemeldeten Nutzer.
 */
export async function POST(req: Request) {
  const caller = await getCaller(req);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as Body;
  const endpoint = body.endpoint;
  const p256dh = body.keys?.p256dh;
  const auth = body.keys?.auth;
  if (!endpoint || !endpoint.startsWith('https://') || !p256dh || !auth) {
    return NextResponse.json({ error: 'invalid_subscription' }, { status: 400 });
  }

  const { error } = await createAdminClient()
    .from('push_subscriptions')
    .upsert(
      {
        user_id: caller.userId,
        endpoint,
        p256dh,
        auth,
        user_agent: req.headers.get('user-agent')?.slice(0, 300) ?? null,
      },
      { onConflict: 'endpoint' },
    );
  if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 });
  return NextResponse.json({ ok: true });
}

/** DELETE /api/push/subscribe  — Abo dieses Geräts entfernen (Body: { endpoint }). */
export async function DELETE(req: Request) {
  const caller = await getCaller(req);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Body;
  if (!body.endpoint) return NextResponse.json({ error: 'endpoint_required' }, { status: 400 });
  await createAdminClient()
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', body.endpoint)
    .eq('user_id', caller.userId);
  return NextResponse.json({ ok: true });
}
