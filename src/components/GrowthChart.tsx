import React from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatNumberPt,
  formatZScorePt,
  type PedzChartSpec,
  type PedzCurveMode,
} from '@/lib/pediatricGrowth';

interface GrowthChartProps {
  chart: PedzChartSpec;
  curveMode: PedzCurveMode;
}

const Z_SERIES = [
  { key: 'zPos3', name: 'Z +3', color: '#dc2626', width: 1.1, dash: '4 3', order: 1 },
  { key: 'zPos2', name: 'Z +2', color: '#ef4444', width: 1.5, dash: undefined, order: 2 },
  { key: 'zPos1', name: 'Z +1', color: '#f59e0b', width: 1.1, dash: '3 3', order: 3 },
  { key: 'z0', name: 'Z 0 (Mediana)', color: '#059669', width: 2.2, dash: undefined, order: 4 },
  { key: 'zNeg1', name: 'Z −1', color: '#f59e0b', width: 1.1, dash: '3 3', order: 5 },
  { key: 'zNeg2', name: 'Z −2', color: '#ef4444', width: 1.5, dash: undefined, order: 6 },
  { key: 'zNeg3', name: 'Z −3', color: '#dc2626', width: 1.1, dash: '4 3', order: 7 },
] as const;

const PERCENTILE_SERIES = [
  { key: 'p97', name: 'P97', color: '#ef4444', width: 1.4, dash: undefined, order: 1 },
  { key: 'p85', name: 'P85', color: '#f59e0b', width: 1.2, dash: '3 3', order: 2 },
  { key: 'p50', name: 'P50 (Mediana)', color: '#059669', width: 2.2, dash: undefined, order: 3 },
  { key: 'p15', name: 'P15', color: '#f59e0b', width: 1.2, dash: '3 3', order: 4 },
  { key: 'p3', name: 'P3', color: '#ef4444', width: 1.4, dash: undefined, order: 5 },
] as const;

const SERIES_ORDER: Record<string, number> = Object.fromEntries(
  [...Z_SERIES, ...PERCENTILE_SERIES].map((s) => [s.key, s.order])
);

export function GrowthChart({ chart, curveMode }: GrowthChartProps) {
  const series = curveMode === 'zscore' ? Z_SERIES : PERCENTILE_SERIES;

  let minY = Infinity;
  let maxY = -Infinity;
  for (const row of chart.data) {
    for (const s of series) {
      const val = row[s.key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        if (val < minY) minY = val;
        if (val > maxY) maxY = val;
      }
    }
  }
  if (chart.patientPoint && Number.isFinite(chart.patientPoint.value)) {
    minY = Math.min(minY, chart.patientPoint.value);
    maxY = Math.max(maxY, chart.patientPoint.value);
  }

  const yPad = Number.isFinite(minY) && Number.isFinite(maxY) ? Math.max(0.5, (maxY - minY) * 0.06) : 1;
  const yDomain: [number | 'auto', number | 'auto'] =
    Number.isFinite(minY) && Number.isFinite(maxY)
      ? [Math.floor((minY - yPad) * 10) / 10, Math.ceil((maxY + yPad) * 10) / 10]
      : ['auto', 'auto'];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-slate-900 truncate">{chart.title}</h4>
          <p className="text-[11px] text-slate-500">
            {chart.subtitle} · Eixo Y em {chart.unit}
          </p>
        </div>
        {chart.patientPoint && (
          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-[11px] font-semibold text-teal-900 shrink-0">
            <span className="w-2 h-2 rounded-full bg-teal-700" />
            <span>
              {formatNumberPt(chart.patientPoint.value, chart.unit === 'kg' ? 2 : 1)} {chart.unit}
            </span>
            {typeof chart.patientPoint.zScore === 'number' && (
              <span className="text-teal-700">· Z {formatZScorePt(chart.patientPoint.zScore)}</span>
            )}
          </div>
        )}
      </div>

      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chart.data} margin={{ top: 8, right: 14, left: 0, bottom: 18 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis
              dataKey="x"
              type="number"
              domain={['dataMin', 'dataMax']}
              ticks={chart.xTicks}
              tickFormatter={(v) => String(Math.round(Number(v) * 10) / 10).replace('.', ',')}
              label={{
                value: chart.xAxisLabel,
                position: 'insideBottom',
                offset: -10,
                style: { fontSize: 11, fill: '#64748b' },
              }}
              tick={{ fontSize: 11, fill: '#64748b' }}
            />
            <YAxis
              domain={yDomain}
              width={44}
              tickFormatter={(v) => String(Math.round(Number(v) * 10) / 10).replace('.', ',')}
              tick={{ fontSize: 11, fill: '#64748b' }}
            />
            <Tooltip
              itemSorter={(item) => SERIES_ORDER[String(item.dataKey || '')] ?? 99}
              formatter={(value: unknown, name: unknown) => {
                if (typeof value !== 'number' || !Number.isFinite(value)) return ['-', String(name ?? '')];
                return [`${formatNumberPt(value, chart.unit === 'kg' ? 2 : 1)} ${chart.unit}`, String(name ?? '')];
              }}
              labelFormatter={(label: unknown) => {
                const num = Number(label);
                return Number.isFinite(num)
                  ? `${formatNumberPt(num, chart.xUnitSuffix === 'anos' ? 1 : 0)} ${chart.xUnitSuffix}`
                  : String(label ?? '');
              }}
              contentStyle={{
                fontSize: '11px',
                padding: '6px 9px',
                borderRadius: '8px',
                borderColor: '#e2e8f0',
                lineHeight: '1.35',
              }}
            />
            {series.map((s) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.name}
                stroke={s.color}
                strokeWidth={s.width}
                strokeDasharray={s.dash}
                dot={false}
                activeDot={{ r: 3.5 }}
                isAnimationActive={false}
              />
            ))}
            {chart.patientPoint && (
              <ReferenceLine
                x={chart.patientPoint.x}
                stroke="#0f766e"
                strokeDasharray="3 3"
                strokeOpacity={0.5}
              />
            )}
            {chart.patientPoint && (
              <ReferenceDot
                x={chart.patientPoint.x}
                y={chart.patientPoint.value}
                r={5.5}
                fill="#0f766e"
                stroke="#ffffff"
                strokeWidth={2}
                ifOverflow="extendDomain"
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
