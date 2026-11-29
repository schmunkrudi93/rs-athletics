import { CoachSessionSummaryPage } from '@/components/session-summary-page';

/** Trainingsreport eines Athleten (Coach-Sicht). ?datum=YYYY-MM-DD, sonst letzte Einheit. */
export default async function CoachEinheitPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ datum?: string }>;
}) {
  const [{ id }, { datum }] = await Promise.all([params, searchParams]);
  return <CoachSessionSummaryPage athleteId={id} datum={datum} />;
}
