import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import { REPORT_IMAGE_WIDTH, ReportImage, reportImageHeight } from '@/components/report-image';
import type { SessionSummary } from '@/lib/session-summary';

/**
 * Rendert den Trainingsreport als PNG. Schriften (WOFF, Satori kann kein WOFF2)
 * und Logo liegen in /public und werden einmal pro Server-Instanz gelesen.
 * Damit Vercel sie mitliefert: outputFileTracingIncludes in next.config.mjs.
 */
let assets: Promise<{
  oswald: Buffer;
  inter400: Buffer;
  inter600: Buffer;
  logo: string;
}> | null = null;

function loadAssets() {
  assets ??= (async () => {
    const pub = path.join(process.cwd(), 'public');
    const [oswald, inter400, inter600, logoSvg] = await Promise.all([
      readFile(path.join(pub, 'fonts/oswald-latin-700-normal.woff')),
      readFile(path.join(pub, 'fonts/inter-latin-400-normal.woff')),
      readFile(path.join(pub, 'fonts/inter-latin-600-normal.woff')),
      readFile(path.join(pub, 'brand/rs-horizontal.svg')),
    ]);
    const logo = `data:image/svg+xml;base64,${logoSvg.toString('base64')}`;
    return { oswald, inter400, inter600, logo };
  })();
  return assets;
}

export async function renderReportImage(summary: SessionSummary, firstName: string) {
  const a = await loadAssets();
  return new ImageResponse(<ReportImage summary={summary} firstName={firstName} logoSrc={a.logo} />, {
    width: REPORT_IMAGE_WIDTH,
    height: reportImageHeight(summary, firstName),
    fonts: [
      { name: 'Oswald', data: a.oswald, weight: 700, style: 'normal' },
      { name: 'Inter', data: a.inter400, weight: 400, style: 'normal' },
      { name: 'Inter', data: a.inter600, weight: 600, style: 'normal' },
    ],
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
