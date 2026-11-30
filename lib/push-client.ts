'use client';

import { getSupabaseClient } from '@/lib/supabase/client';

export type PushState =
  | 'unsupported' // Browser kann kein Web Push
  | 'needs-install' // iPhone/iPad: erst als App zum Home-Bildschirm hinzufügen
  | 'denied' // Benachrichtigungen in den Einstellungen blockiert
  | 'off'
  | 'on';

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** VAPID-Public-Key (base64url) -> Uint8Array für pushManager.subscribe. */
function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Service Worker – wird nur in Produktion registriert (siehe service-worker-register). */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration('/')) ?? null;
}

export async function getPushState(): Promise<PushState> {
  if (typeof window === 'undefined') return 'unsupported';
  if (isIos() && !isStandalone()) return 'needs-install';
  if (!('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

async function authHeaders(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await getSupabaseClient().auth.getSession();
  if (!session) throw new Error('Nicht angemeldet.');
  return { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` };
}

/** Erlaubnis anfragen, Gerät abonnieren und beim Server speichern. Muss aus einem Tap heraus laufen. */
export async function enablePush(): Promise<PushState> {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key) throw new Error('Push ist auf dem Server noch nicht eingerichtet (VAPID-Schlüssel fehlt).');
  const reg = await registration();
  if (!reg) throw new Error('Service Worker nicht aktiv – nur in der installierten App bzw. Live-Version.');

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';

  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    }));
  const res = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(sub.toJSON()),
  });
  if (!res.ok) throw new Error('Abo konnte nicht gespeichert werden.');
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await fetch('/api/push/subscribe', {
      method: 'DELETE',
      headers: await authHeaders(),
      body: JSON.stringify({ endpoint: sub.endpoint }),
    }).catch(() => undefined);
    await sub.unsubscribe();
  }
  return 'off';
}

/** Nach dem Speichern einer neuen Load-Einheit: Coach benachrichtigen (fire-and-forget). */
export function notifyLoadSession(sessionId: string): void {
  void authHeaders()
    .then((headers) =>
      fetch('/api/load/notify', { method: 'POST', headers, body: JSON.stringify({ sessionId }) }),
    )
    .catch(() => undefined); // Benachrichtigung darf das Speichern nie stören
}
