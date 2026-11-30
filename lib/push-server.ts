import 'server-only';
import webpush from 'web-push';
import { createAdminClient } from '@/lib/supabase/server';

/** Inhalt einer Benachrichtigung – wird im Service Worker (public/sw.js) angezeigt. */
export type PushPayload = {
  title: string;
  body: string;
  /** Seite, die beim Antippen geöffnet wird. */
  url?: string;
  /** Gleicher tag ersetzt eine ältere Benachrichtigung statt sie zu stapeln. */
  tag?: string;
};

let configured = false;

/** VAPID-Schlüssel setzen; false, wenn sie (noch) nicht konfiguriert sind. */
function ensureConfigured(): boolean {
  if (configured) return true;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return false;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
  return true;
}

/**
 * Schickt eine Benachrichtigung an alle Geräte der angegebenen Nutzer.
 * Abgelaufene Abos (404/410 vom Push-Dienst) werden dabei aufgeräumt.
 * Gibt die Anzahl erfolgreich zugestellter Pushes zurück.
 */
export async function sendPushToUsers(userIds: string[], payload: PushPayload): Promise<number> {
  if (userIds.length === 0 || !ensureConfigured()) return 0;
  const admin = createAdminClient();
  const { data: subs } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .in('user_id', userIds);

  let sent = 0;
  await Promise.all(
    (subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 60 * 60 * 24 },
        );
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').delete().eq('id', s.id);
        } else {
          console.warn('Push fehlgeschlagen:', status ?? err);
        }
      }
    }),
  );
  return sent;
}

/** Alle Coach-Logins (profiles.role = 'coach'). */
export async function coachUserIds(): Promise<string[]> {
  const { data } = await createAdminClient().from('profiles').select('user_id').eq('role', 'coach');
  return (data ?? []).map((p) => p.user_id);
}
