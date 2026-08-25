/**
 * Small dependency-free SVG charts: line chart (transmission, dispersion)
 * with optional log-y and shaded validity range.
 */
import React from 'react';

export interface Series {
  label: string;
  color: string;
  points: Array<[number, number]>;
  dashed?: boolean;
}

interface LineChartProps {
  series: Series[];
  width?: number;
  height?: number;
  xLabel: string;
  yLabel: string;
  logY?: boolean;
  yMin?: number;
  yMax?: number;
  xReverse?: boolean;
  shadeX?: [number, number] | null;
  yTickFormat?: (v: number) => string;
}

function niceTicks(min: number, max: number, count = 6): number[] {
  if (!(max > min)) return [min];
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const norm = step0 / mag;
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-12; v += step) {
    ticks.push(+v.toPrecision(12));
  }
  return ticks;
}

export function LineChart({
  series,
  width = 640,
  height = 300,
  xLabel,
  yLabel,
  logY = false,
  yMin,
  yMax,
  xReverse = false,
  shadeX = null,
  yTickFormat,
}: LineChartProps) {
  const pad = { l: 56, r: 14, t: 12, b: 40 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;

  const allPts = series.flatMap((s) => s.points);
  if (allPts.length === 0) return null;
  const xs = allPts.map((p) => p[0]);
  const ys = allPts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  let lo = yMin ?? Math.min(...ys);
  let hi = yMax ?? Math.max(...ys);
  if (logY) {
    lo = Math.max(lo, 1e-3);
    hi = Math.max(hi, lo * 1.0001);
  } else if (hi === lo) {
    hi = lo + 1;
  }

  const tx = (x: number) => {
    const f = (x - x0) / (x1 - x0 || 1);
    return pad.l + (xReverse ? 1 - f : f) * iw;
  };
  const ty = (y: number) => {
    let f: number;
    if (logY) {
      const yc = Math.max(y, lo);
      f = (Math.log10(yc) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo));
    } else {
      f = (y - lo) / (hi - lo);
    }
    return pad.t + (1 - f) * ih;
  };

  const xTicks = niceTicks(x0, x1, 7);
  const yTicks = logY
    ? [0.001, 0.01, 0.1, 0.5, 0.9, 1.0].filter((v) => v >= lo && v <= hi)
    : niceTicks(lo, hi, 6);
  const fmtY = yTickFormat ?? ((v: number) => String(v));

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="chart"
      role="img"
      aria-label={`${yLabel} vs ${xLabel}`}
    >
      {shadeX && (
        <rect
          x={Math.min(tx(shadeX[0]), tx(shadeX[1]))}
          y={pad.t}
          width={Math.abs(tx(shadeX[1]) - tx(shadeX[0]))}
          height={ih}
          className="chart-shade"
        />
      )}
      {yTicks.map((v) => (
        <g key={`y${v}`}>
          <line x1={pad.l} x2={pad.l + iw} y1={ty(v)} y2={ty(v)} className="chart-grid" />
          <text x={pad.l - 6} y={ty(v) + 3} textAnchor="end" className="chart-tick">
            {fmtY(v)}
          </text>
        </g>
      ))}
      {xTicks.map((v) => (
        <g key={`x${v}`}>
          <line x1={tx(v)} x2={tx(v)} y1={pad.t} y2={pad.t + ih} className="chart-grid" />
          <text x={tx(v)} y={pad.t + ih + 16} textAnchor="middle" className="chart-tick">
            {v}
          </text>
        </g>
      ))}
      <rect x={pad.l} y={pad.t} width={iw} height={ih} className="chart-frame" />
      {series.map((s) => (
        <polyline
          key={s.label}
          points={s.points.map(([x, y]) => `${tx(x)},${ty(y)}`).join(' ')}
          fill="none"
          stroke={s.color}
          strokeWidth={1.8}
          strokeDasharray={s.dashed ? '5 4' : undefined}
        />
      ))}
      <text x={pad.l + iw / 2} y={height - 6} textAnchor="middle" className="chart-label">
        {xLabel}
      </text>
      <text
        x={12}
        y={pad.t + ih / 2}
        textAnchor="middle"
        transform={`rotate(-90 12 ${pad.t + ih / 2})`}
        className="chart-label"
      >
        {yLabel}
      </text>
    </svg>
  );
}
