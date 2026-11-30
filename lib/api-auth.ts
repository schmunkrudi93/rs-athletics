import 'server-only';
import { createAdminClient } from '@/lib/supabase/server';

/** Liest das Bearer-Token aus dem Authorization-Header. */
export function getBearer(req: Request): string | null {
  const header = req.headers.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token;
}

export type Caller = { userId: string; role: string; athleteId: string | null };

/** Aufrufer per JWT verifizieren und sein Profil (Rolle/Athlet) laden; null = nicht angemeldet. */
export async function getCaller(req: Request): Promise<Caller | null> {
  const token = getBearer(req);
  if (!token) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: profile } = await admin
    .from('profiles')
    .select('role, athlete_id')
    .eq('user_id', data.user.id)
    .single();
  if (!profile) return null;
  return { userId: data.user.id, role: profile.role, athleteId: profile.athlete_id };
}
