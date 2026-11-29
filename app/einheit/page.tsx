import { AthleteSessionSummaryPage } from '@/components/session-summary-page';

/** Trainingsreport des eingeloggten Athleten. ?datum=YYYY-MM-DD, sonst letzte Einheit. */
export default async function EinheitPage({
  searchParams,
}: {
  searchParams: Promise<{ datum?: string }>;
}) {
  const { datum } = await searchParams;
  return <AthleteSessionSummaryPage datum={datum} />;
}
