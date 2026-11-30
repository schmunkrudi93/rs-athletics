/**
 * Trainingsreport als Bild (1080 breit, mind. 1920 hoch) – wird serverseitig von
 * next/og (Satori) gerendert, siehe app/api/report-image/route.tsx.
 *
 * Satori-Regeln: nur Inline-Styles (kein Tailwind), jedes Element mit mehreren
 * Kindern braucht `display: 'flex'`, Schriften kommen aus der Route.
 */
import { formatDelta, formatNumber, formatValue } from '@/lib/format';
import { SIDE_LABELS } from '@/lib/laterality';
import {
  formatLongDate,
  summaryHeadline,
  summarySubline,
  type MetricSummary,
  type SessionSummary,
} from '@/lib/session-summary';

/** Breite fest (Handy-Format); die Höhe wächst mit dem Inhalt, mindestens 9:16. */
export const REPORT_IMAGE_WIDTH = 1080;
const MIN_HEIGHT = 1920;

// Markenfarben (wie tailwind.config.ts).
const C = {
  bg: '#0B0F14',
  surface: '#161B22',
  muted: '#1C232C',
  line: '#222A33',
  accent: '#2F6FC4',
  accentStrong: '#1C5192',
  text: '#F3F6FA',
  textMuted: '#8B97A7',
  textSubtle: '#5C6675',
  success: '#22C55E',
  danger: '#EF4444',
  warning: '#F59E0B',
};

const DISPLAY = 'Oswald';
const SANS = 'Inter';
const CARD_GAP = 24;

// --- Höhen-Schätzung --------------------------------------------------------
// Satori braucht die Bildhöhe vorab. Werte an echten Renderings gemessen; lieber
// etwas zu hoch schätzen – überschüssiger Platz landet vor der Fußzeile.
const HEAD_H = 560; // Logo, Überschrift (1 Zeile), Kacheln
const HEADLINE_EXTRA_LINE = 100;
const FOOT_H = 170;
const SECTION_LABEL_H = 50;
const RUN_ROW_H = 58;
const RUNS_TABLE_BASE = 160;

function cardHeight(s: MetricSummary): number {
  const strip = stripGeometry(s);
  return 235 + (s.sides ? 44 : 0) + (strip ? (strip.pbLow ? 215 : 180) : 0);
}

/** Oswald 92 px: ca. 24 Zeichen pro Zeile. */
function headlineLines(headline: string): number {
  return headline.length > 24 ? 2 : 1;
}

/** Bildhöhe passend zum Inhalt (mindestens Story-Format 1080 × 1920). */
export function reportImageHeight(summary: SessionSummary, firstName: string): number {
  let h = HEAD_H + (headlineLines(summaryHeadline(summary, firstName)) - 1) * HEADLINE_EXTRA_LINE;
  for (const cat of summary.categories) {
    h += SECTION_LABEL_H;
    for (const m of cat.metrics) h += cardHeight(m) + CARD_GAP;
    if (cat.category === 'sprint' && summary.runs.length > 0) {
      h += RUNS_TABLE_BASE + summary.runs.length * RUN_ROW_H + CARD_GAP;
    }
  }
  return Math.max(MIN_HEIGHT, Math.ceil(h + FOOT_H));
}

export function ReportImage({
  summary,
  firstName,
  logoSrc,
}: {
  summary: SessionSummary;
  firstName: string;
  /** Logo als data:-URI (SVG). */
  logoSrc: string;
}) {
  const headline = summaryHeadline(summary, firstName);
  const t = summary.totals;

  const tiles: { value: string; label: string; highlight?: boolean }[] = [];
  if (t.sprintRuns > 0) tiles.push({ value: `${t.sprintMeters} m`, label: 'Sprintmeter' });
  if (t.sprintRuns > 0) tiles.push({ value: String(t.sprintRuns), label: 'Läufe' });
  if (t.jumps > 0) tiles.push({ value: String(t.jumps), label: 'Sprünge' });
  tiles.push({
    value: String(t.pbs),
    label: t.pbs === 1 ? 'Bestleistung' : 'Bestleistungen',
    highlight: t.pbs > 0,
  });

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        background: C.bg,
        padding: '64px 72px 56px',
        fontFamily: SANS,
        color: C.text,
      }}
    >
      {/* Kopf */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Satori braucht <img> */}
        <img src={logoSrc} height={52} width={470} alt="" style={{ objectFit: 'contain', objectPosition: 'left' }} />
        <span style={{ fontSize: 30, color: C.textMuted }}>{formatLongDate(summary.date)}</span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 44 }}>
        <span style={{ fontFamily: DISPLAY, fontSize: 92, lineHeight: 1.05, fontWeight: 700 }}>
          {headline}
        </span>
        <span style={{ fontSize: 34, color: C.textMuted, marginTop: 12 }}>{summarySubline(summary)}</span>
      </div>

      <div style={{ display: 'flex', gap: 20, marginTop: 32 }}>
        {tiles.map((tile) => (
          <div
            key={tile.label}
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '24px 8px',
              borderRadius: 28,
              background: tile.highlight ? 'rgba(28, 81, 146, 0.45)' : C.muted,
            }}
          >
            <span style={{ fontFamily: DISPLAY, fontSize: 60, fontWeight: 700 }}>{tile.value}</span>
            <span style={{ fontSize: 26, color: C.textMuted }}>{tile.label}</span>
          </div>
        ))}
      </div>

      {/* Übungen je Kategorie, beim Sprint danach die Läufe mit Splits */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: CARD_GAP, marginTop: 12, flex: 1 }}>
        {summary.categories.map((cat) => (
          <div key={cat.category} style={{ display: 'flex', flexDirection: 'column', gap: CARD_GAP }}>
            <span
              style={{ fontSize: 24, letterSpacing: 3, color: C.textMuted, marginTop: 14, marginLeft: 4 }}
            >
              {cat.label.toUpperCase()}
            </span>
            {cat.metrics.map((s) => (
              <FullCard key={s.metric.id} s={s} />
            ))}
            {cat.category === 'sprint' && summary.runs.length > 0 && <RunsTable summary={summary} />}
          </div>
        ))}
      </div>

      <span
        style={{
          fontFamily: DISPLAY,
          fontSize: 30,
          letterSpacing: 12,
          color: C.textSubtle,
          textAlign: 'center',
          justifyContent: 'center',
          marginTop: 48,
        }}
      >
        TRAIN FAST. PLAY FASTER.
      </span>
    </div>
  );
}

/** Läufe mit Splits: ein Lauf pro Zeile, Tagesbestzeit je Strecke blau. */
function RunsTable({ summary }: { summary: SessionSummary }) {
  const runs = summary.runs;
  const columns = [
    ...new Map(runs.flatMap((r) => r.splits.map((sp) => [sp.metric.id, sp.metric] as const))).values(),
  ].sort((a, b) => a.sort_order - b.sort_order);
  const best = new Map<string, number>();
  for (const r of runs) {
    for (const sp of r.splits) {
      const cur = best.get(sp.metric.id);
      if (cur === undefined || sp.value < cur) best.set(sp.metric.id, sp.value);
    }
  }
  const cell = { flex: 1, display: 'flex', justifyContent: 'flex-end' } as const;
  return (
    <div style={{ ...cardStyle, padding: '28px 36px', gap: 4 }}>
      <span style={{ fontSize: 32, fontWeight: 600, marginBottom: 12 }}>Läufe mit Splits</span>
      <div style={{ display: 'flex', fontSize: 24, color: C.textMuted, paddingBottom: 10 }}>
        <span style={{ width: 110 }}>Lauf</span>
        {columns.map((c) => (
          <span key={c.id} style={cell}>
            {c.label}
          </span>
        ))}
      </div>
      {runs.map((run, i) => (
        <div
          key={run.id}
          style={{ display: 'flex', alignItems: 'center', height: 54, borderTop: `2px solid ${C.line}`, fontSize: 32 }}
        >
          <span style={{ width: 110, color: C.textMuted }}>{String(i + 1)}</span>
          {columns.map((c) => {
            const sp = run.splits.find((x) => x.metric.id === c.id);
            const isBest = sp && best.get(c.id) === sp.value;
            return (
              <span
                key={c.id}
                style={{ ...cell, color: isBest ? C.accent : C.text, fontWeight: isBest ? 600 : 400 }}
              >
                {sp ? formatNumber(sp.value, 's') : '–'}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------

function attemptsLabel(s: MetricSummary): string {
  const n = s.attempts.length;
  if (s.metric.category === 'jump') return `${n} ${n === 1 ? 'Sprung' : 'Sprünge'}`;
  return `${n} ${n === 1 ? 'Versuch' : 'Versuche'}`;
}

function CardHeader({ s, size }: { s: MetricSummary; size: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', fontSize: size, color: C.textMuted }}>
        <span style={{ color: C.text, fontWeight: 600 }}>{s.metric.label}</span>
        <span style={{ marginLeft: 12 }}>{`· ${attemptsLabel(s)}`}</span>
      </div>
      {s.isPB && s.pbDelta !== null && (
        <span
          style={{
            background: C.accent,
            borderRadius: 12,
            padding: '6px 14px',
            fontSize: size - 6,
            fontWeight: 600,
          }}
        >
          {`PB ${formatDelta(s.pbDelta, s.metric.unit)}`}
        </span>
      )}
    </div>
  );
}

function Figures({ s, scale }: { s: MetricSummary; scale: number }) {
  const unit = s.metric.unit;
  const n = s.attempts.length;
  const tone =
    s.vsForm === null || s.vsForm === 0 ? C.text : s.aboveForm ? C.success : C.danger;
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 44 * scale }}>
      <Figure value={formatValue(s.top, unit)} label={n > 1 ? 'Top' : 'Wert'} size={76 * scale} />
      {n > 1 && <Figure value={formatValue(s.avg, unit)} label="Ø heute" size={44 * scale} />}
      {s.form && s.vsForm !== null && (
        <Figure
          value={formatDelta(s.vsForm, unit)}
          label={`vs. Ø Form ${formatNumber(s.form.value, unit)}`}
          size={44 * scale}
          color={tone}
        />
      )}
    </div>
  );
}

function Figure({
  value,
  label,
  size,
  color = C.text,
}: {
  value: string;
  label: string;
  size: number;
  color?: string;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span style={{ fontFamily: DISPLAY, fontSize: size, fontWeight: 700, lineHeight: 1, color }}>
        {value}
      </span>
      <span style={{ fontSize: 24, color: C.textMuted, marginTop: 8 }}>{label}</span>
    </div>
  );
}

const cardStyle = {
  display: 'flex',
  flexDirection: 'column' as const,
  background: C.surface,
  border: `2px solid ${C.line}`,
  borderRadius: 32,
};

/** Große Karte mit Versuchs-Leiste. */
function FullCard({ s }: { s: MetricSummary }) {
  return (
    <div style={{ ...cardStyle, padding: '28px 36px', gap: 20 }}>
      <CardHeader s={s} size={32} />
      <Figures s={s} scale={0.85} />
      {s.sides && <SidesLine s={s} />}
      <Strip s={s} />
    </div>
  );
}

function SidesLine({ s }: { s: MetricSummary }) {
  const parts = (['left', 'right'] as const)
    .filter((side) => s.sides?.[side] != null)
    .map((side) => `${SIDE_LABELS[side]} ${formatValue(s.sides![side]!, s.metric.unit)}`);
  return <span style={{ fontSize: 26, color: C.textMuted }}>{parts.join(' · ')}</span>;
}

const STRIP_W = 860; // Innenbreite der Karte (936 − 2 × 36 Padding − Rand)

/** Positionen für die Versuchs-Leiste (rechts = besser); null = nichts zu zeigen. */
function stripGeometry(s: MetricSummary) {
  const hib = s.metric.higher_is_better;
  const values = s.attempts.map((a) => a.value);
  const form = s.form?.value ?? null;
  const refs = [form, s.priorBest].filter((v): v is number => v !== null);
  if (values.length < 2 && refs.length === 0) return null;
  const all = [...values, ...refs];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo) * 0.1 || Math.abs(hi) * 0.01 || 1;
  const min = lo - pad;
  const max = hi + pad;
  const x = (v: number) => {
    const t = (v - min) / (max - min);
    return (hib ? t : 1 - t) * STRIP_W;
  };
  const formX = form !== null ? x(form) : null;
  const pbX = s.priorBest !== null ? x(s.priorBest) : null;
  // Liegen Ø Form und PB dicht beieinander, kommt das PB-Label eine Zeile tiefer.
  const pbLow = formX !== null && pbX !== null && Math.abs(formX - pbX) < 300;
  return { values, form, x, formX, pbX, pbLow };
}

/** Versuchs-Leiste wie auf der Report-Seite: rechts = besser, Ø Form + PB markiert. */
function Strip({ s }: { s: MetricSummary }) {
  const g = stripGeometry(s);
  if (!g) return null;
  const W = STRIP_W;
  const unit = s.metric.unit;
  const { values, form, x, formX, pbX, pbLow } = g;
  const clampLabel = (px: number) => Math.min(W - 90, Math.max(90, px));
  const AXIS = 56;
  const label = (px: number, top: number, text: string, color: string, weight = 400) => (
    <span
      style={{
        position: 'absolute',
        left: clampLabel(px) - 150,
        top,
        width: 300,
        display: 'flex',
        justifyContent: 'center',
        fontSize: 24,
        color,
        fontWeight: weight,
      }}
    >
      {text}
    </span>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 22, color: C.textSubtle }}>
        <span>Versuche heute</span>
        <span>besser →</span>
      </div>
      <div style={{ display: 'flex', position: 'relative', width: W, height: pbLow ? 150 : 115 }}>
        {label(x(s.top), 0, formatValue(s.top, unit), C.text, 600)}
        <div style={{ position: 'absolute', left: 0, top: AXIS, width: W, height: 2, background: C.line }} />
        {formX !== null && (
          <div
            style={{
              position: 'absolute',
              left: formX - 1,
              top: AXIS - 22,
              height: 44,
              width: 0,
              borderLeft: `2px dashed ${C.textSubtle}`,
            }}
          />
        )}
        {pbX !== null && (
          <div
            style={{ position: 'absolute', left: pbX - 2, top: AXIS - 22, height: 44, width: 4, background: C.warning }}
          />
        )}
        {values.map((v, i) => {
          const top = v === s.top;
          const d = top ? 30 : 20;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: x(v) - d / 2,
                top: AXIS + 1 - d / 2,
                width: d,
                height: d,
                borderRadius: d,
                background: top ? C.text : C.accent,
                border: top ? `5px solid ${C.accent}` : 'none',
              }}
            />
          );
        })}
        {formX !== null && form !== null &&
          label(formX, AXIS + 28, `Ø Form ${formatNumber(form, unit)}`, C.textMuted)}
        {pbX !== null && s.priorBest !== null &&
          label(pbX, pbLow ? AXIS + 64 : AXIS + 28, `${s.isPB ? 'alte PB' : 'PB'} ${formatNumber(s.priorBest, unit)}`, C.warning)}
      </div>
    </div>
  );
}
