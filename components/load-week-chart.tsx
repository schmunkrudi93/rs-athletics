'use client';

import { useEffect, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatNumber } from '@/lib/format';
import type { PlanMetric, WeekPoint } from '@/lib/load';

type Point = { name: string; value: number; avg: number | null; current: boolean };

const nf = (v: number, digits: number) => formatNumber(Number(v.toFixed(digits)), '');

/**
 * Wochenwerte einer Metrik als Balken (laufende Woche blass) + Linie „Ø 4 Vorwochen"
 * – die Linie ist genau der Vergleichswert, gegen den der ACWR rechnet.
 */
export function LoadWeekChart({ series, metric }: { series: WeekPoint[]; metric: PlanMetric }) {
  const [coarsePointer, setCoarsePointer] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    setCoarsePointer(window.matchMedia('(hover: none)').matches);
  }, []);

  const values = series.map((w) => metric.value(w.totals));
  const data: Point[] = series.map((w, i) => {
    // Ø der bis zu 4 Wochen davor; erst ab 3 Vorwochen (wie beim ACWR).
    const prev = values.slice(Math.max(0, i - 4), i);
    return {
      name: `KW ${w.week}`,
      value: values[i],
      avg: prev.length >= 3 ? prev.reduce((s, v) => s + v, 0) / prev.length : null,
      current: w.current,
    };
  });

  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
          <CartesianGrid stroke="#222A33" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fill: '#8B97A7', fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: '#222A33' }}
            interval="preserveStartEnd"
            minTickGap={20}
          />
          <YAxis
            tick={{ fill: '#8B97A7', fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={48}
            tickFormatter={(v: number) => nf(v, metric.digits)}
          />
          <Tooltip
            content={<WeekTooltip metric={metric} />}
            cursor={{ fill: '#2F6FC4', fillOpacity: 0.08 }}
            trigger={coarsePointer ? 'click' : 'hover'}
          />
          <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {data.map((p) => (
              <Cell key={p.name} fill="#2F6FC4" fillOpacity={p.current ? 0.35 : 0.9} />
            ))}
          </Bar>
          <Line
            type="monotone"
            dataKey="avg"
            stroke="#F59E0B"
            strokeWidth={2}
            dot={false}
            connectNulls
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function WeekTooltip({
  active,
  payload,
  metric,
}: {
  active?: boolean;
  payload?: { payload: Point }[];
  metric: PlanMetric;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0].payload;
  const unit = metric.unit ? ` ${metric.unit}` : '';
  return (
    <div className="rounded-lg border border-line bg-background-elevated px-3 py-2 text-xs shadow-card">
      <div className="text-foreground-muted">
        {p.name}
        {p.current ? ' (laufend)' : ''}
      </div>
      <div className="stat-number text-sm">
        {nf(p.value, metric.digits)}
        {unit}
      </div>
      {p.avg != null && (
        <div className="text-foreground-muted">
          Ø 4 Vorwochen{' '}
          <span className="font-semibold text-warning">
            {nf(p.avg, metric.digits)}
            {unit}
          </span>
        </div>
      )}
    </div>
  );
}
