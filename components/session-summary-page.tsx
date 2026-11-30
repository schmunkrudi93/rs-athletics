'use client';

import { LogoutFooter, TopBar } from '@/components/top-bar';
import { LoadingScreen } from '@/components/loading-screen';
import { SessionSummaryView } from '@/components/session-summary-view';
import { useRequireRole } from '@/lib/hooks/use-require-role';

/** Gültiges ?datum= (YYYY-MM-DD) oder null. */
function cleanDate(d: string | undefined): string | null {
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

/** Athlet: eigene Einheiten. */
export function AthleteSessionSummaryPage({ datum }: { datum?: string }) {
  const guard = useRequireRole('athlete');
  const athleteId = guard.session?.athleteId ?? null;
  if (guard.status !== 'authorized' || !athleteId) return <LoadingScreen />;
  return (
    <div className="min-h-dvh pb-12">
      <TopBar />
      <SessionSummaryView
        athleteId={athleteId}
        initialDate={cleanDate(datum)}
        basePath="/einheit"
        backHref="/athlet"
        backLabel="Dashboard"
      />
      <LogoutFooter />
    </div>
  );
}

/** Coach: Einheiten eines Athleten. */
export function CoachSessionSummaryPage({ athleteId, datum }: { athleteId: string; datum?: string }) {
  const guard = useRequireRole('coach');
  if (guard.status !== 'authorized') return <LoadingScreen />;
  return (
    <div className="min-h-dvh pb-12">
      <TopBar />
      <SessionSummaryView
        athleteId={athleteId}
        initialDate={cleanDate(datum)}
        basePath={`/coach/athlet/${athleteId}/einheit`}
        backHref={`/coach/athlet/${athleteId}`}
        backLabel="Profil"
      />
      <LogoutFooter />
    </div>
  );
}
