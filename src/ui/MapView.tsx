import React, { useMemo, useRef, useState } from 'react';
import type { Dataset } from '../lib/dataset';
import { bitGet } from '../lib/dataset';
import type { FilterResult, FilterState } from '../lib/filters';
import { MFR_COLORS } from '../lib/format';
import { STR } from './strings';

interface MapViewProps {
  ds: Dataset;
  result: FilterResult;
  filters: FilterState;
  onOpenGlass: (id: string) => void;
  onFilters: (f: FilterState) => void;
}

const W = 900;
const H = 560;
const PAD = { l: 60, r: 20, t: 16, b: 46 };

/**
 * Abbe diagram (§6.4): n_d vs v_d with v_d DESCENDING on x — the convention.
 * Points respect active filters; box-select sets n/Abbe filter ranges.
 */
export function MapView({ ds, result, filters, onOpenGlass, onFilters }: MapViewProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const matched = useMemo(() => new Set(result.indices), [result]);

  const pts = useMemo(() => {
    const out: Array<{ i: number; vd: number; nd: number }> = [];
    for (let i = 0; i < ds.count; i++) {
      if (bitGet(ds.present.n_d, i) && bitGet(ds.present.abbe_d, i)) {
        out.push({ i, vd: ds.cols.abbe_d[i], nd: ds.cols.n_d[i] });
      }
    }
    return out;
  }, [ds]);

  const vdMin = Math.min(...pts.map((p) => p.vd)) - 3;
  const vdMax = Math.max(...pts.map((p) => p.vd)) + 3;
  const ndMin = Math.min(...pts.map((p) => p.nd)) - 0.02;
  const ndMax = Math.max(...pts.map((p) => p.nd)) + 0.02;

  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  // v_d descending: high Abbe on the LEFT
  const tx = (vd: number) => PAD.l + ((vdMax - vd) / (vdMax - vdMin)) * iw;
  const ty = (nd: number) => PAD.t + ((ndMax - nd) / (ndMax - ndMin)) * ih;
  const invX = (px: number) => vdMax - ((px - PAD.l) / iw) * (vdMax - vdMin);
  const invY = (py: number) => ndMax - ((py - PAD.t) / ih) * (ndMax - ndMin);

  const toSvg = (e: React.PointerEvent): { x: number; y: number } => {
    const rect = svgRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const p = toSvg(e);
    if (p.x < PAD.l || p.x > W - PAD.r || p.y < PAD.t || p.y > H - PAD.b) return;
    setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = toSvg(e);
    setDrag({ ...drag, x1: p.x, y1: p.y });
  };
  const onPointerUp = () => {
    if (!drag) return;
    const wpx = Math.abs(drag.x1 - drag.x0);
    const hpx = Math.abs(drag.y1 - drag.y0);
    if (wpx > 10 && hpx > 10) {
      const vdA = invX(Math.min(drag.x0, drag.x1));
      const vdB = invX(Math.max(drag.x0, drag.x1));
      const ndA = invY(Math.max(drag.y0, drag.y1));
      const ndB = invY(Math.min(drag.y0, drag.y1));
      onFilters({
        ...filters,
        abbe: { min: +Math.min(vdA, vdB).toFixed(2), max: +Math.max(vdA, vdB).toFixed(2) },
        n: { min: +Math.min(ndA, ndB).toFixed(4), max: +Math.max(ndA, ndB).toFixed(4) },
      });
    }
    setDrag(null);
  };

  const xTicks = [];
  for (let v = Math.ceil(vdMin / 10) * 10; v <= vdMax; v += 10) xTicks.push(v);
  const yTicks = [];
  for (let v = Math.ceil(ndMin / 0.1) * 0.1; v <= ndMax; v += 0.1) yTicks.push(+v.toFixed(1));

  return (
    <div className="map-view">
      <p className="note">{STR.mapHint}</p>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="abbe-map"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={ty(v)} y2={ty(v)} className="chart-grid" />
            <text x={PAD.l - 8} y={ty(v) + 4} textAnchor="end" className="chart-tick">{v.toFixed(1)}</text>
          </g>
        ))}
        {xTicks.map((v) => (
          <g key={`x${v}`}>
            <line x1={tx(v)} x2={tx(v)} y1={PAD.t} y2={H - PAD.b} className="chart-grid" />
            <text x={tx(v)} y={H - PAD.b + 18} textAnchor="middle" className="chart-tick">{v}</text>
          </g>
        ))}
        <rect x={PAD.l} y={PAD.t} width={iw} height={ih} className="chart-frame" />
        <text x={PAD.l + iw / 2} y={H - 8} textAnchor="middle" className="chart-label">
          Abbe number v_d (descending →)
        </text>
        <text
          x={14}
          y={PAD.t + ih / 2}
          textAnchor="middle"
          transform={`rotate(-90 14 ${PAD.t + ih / 2})`}
          className="chart-label"
        >
          n_d
        </text>

        {pts.map((p) => {
          const active = matched.has(p.i);
          return (
            <circle
              key={p.i}
              cx={tx(p.vd)}
              cy={ty(p.nd)}
              r={hover === p.i ? 7 : 5}
              fill={MFR_COLORS[ds.mfrCode[p.i]]}
              opacity={active ? 0.9 : 0.15}
              stroke={hover === p.i ? '#111' : 'none'}
              style={{ cursor: 'pointer' }}
              onClick={() => onOpenGlass(ds.ids[p.i])}
              onMouseEnter={() => setHover(p.i)}
              onMouseLeave={() => setHover(null)}
            >
              <title>
                {ds.names[p.i]} ({ds.mfrName[p.i]}) — n_d {p.nd.toFixed(4)}, v_d {p.vd.toFixed(2)}
              </title>
            </circle>
          );
        })}

        {hover !== null && (
          <text
            x={Math.min(tx(ds.cols.abbe_d[hover]) + 10, W - 150)}
            y={ty(ds.cols.n_d[hover]) - 10}
            className="map-hover-label"
          >
            {ds.names[hover]}
          </text>
        )}

        {drag && (
          <rect
            x={Math.min(drag.x0, drag.x1)}
            y={Math.min(drag.y0, drag.y1)}
            width={Math.abs(drag.x1 - drag.x0)}
            height={Math.abs(drag.y1 - drag.y0)}
            className="select-box"
          />
        )}
      </svg>
      <div className="legend">
        {ds.manufacturers.map((m) => (
          <span key={m.code} className="legend-item">
            <span className="legend-swatch" style={{ background: MFR_COLORS[m.code] }} />
            {m.name}
          </span>
        ))}
      </div>
    </div>
  );
}
