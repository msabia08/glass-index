import React, { useEffect, useMemo, useState } from 'react';
import type { GlassDetail } from '../lib/artifacts';
import { loadGlassDetail } from '../lib/dataset';
import { interpolateCurve, rescaleTransmittance, type CurvePoint } from '../physics/transmission';
import { MFR_COLORS } from '../lib/format';
import { LineChart, type Series } from './charts';
import { STR } from './strings';

interface CompareViewProps {
  ids: string[];
  onOpenGlass: (id: string) => void;
  onRemove: (id: string) => void;
}

/** Side-by-side comparison of 2–6 glasses with differences highlighted (§6.3). */
export function CompareView({ ids, onOpenGlass, onRemove }: CompareViewProps) {
  const [details, setDetails] = useState<GlassDetail[]>([]);

  useEffect(() => {
    let alive = true;
    Promise.all(ids.map(loadGlassDetail)).then((ds) => {
      if (alive) setDetails(ds);
    });
    return () => {
      alive = false;
    };
  }, [ids.join(',')]);

  const rows = useMemo(() => {
    // union of (key + conditions signature) across all glasses
    const map = new Map<string, { label: string; unit: string; values: (string | null)[] }>();
    details.forEach((d, di) => {
      for (const m of [...d.measurements]) {
        const sig = `${m.key}|${JSON.stringify(m.conditions ?? {})}`;
        let row = map.get(sig);
        if (!row) {
          row = { label: m.label, unit: m.unit, values: new Array(details.length).fill(null) };
          map.set(sig, row);
        }
        row.values[di] =
          m.value !== undefined ? `${m.value}${m.unit ? ` ${m.unit}` : ''}` : m.text ?? null;
      }
      for (const m of d.derived) {
        const sig = `derived|${m.key}`;
        let row = map.get(sig);
        if (!row) {
          row = { label: m.label, unit: m.unit, values: new Array(details.length).fill(null) };
          map.set(sig, row);
        }
        if (row.values[di] === null) row.values[di] = `${m.value}${m.unit ? ` ${m.unit}` : ''}`;
      }
    });
    return [...map.values()];
  }, [details]);

  const overlay: Series[] = useMemo(
    () =>
      details
        .filter((d) => d.transmission)
        .map((d) => {
          const t = d.transmission!;
          const curve: CurvePoint[] = t.points.map(([wl_nm, tt]) => ({ wl_nm, t: tt }));
          const pts: Array<[number, number]> = [];
          const lo = curve[0].wl_nm;
          const hi = curve[curve.length - 1].wl_nm;
          for (let wl = lo; wl <= hi; wl += Math.max(2, (hi - lo) / 300)) {
            const tau = interpolateCurve(curve, wl);
            if (tau !== null) pts.push([wl, rescaleTransmittance(tau, t.refThicknessMm, 10)]);
          }
          return {
            label: d.name,
            color: MFR_COLORS[d.manufacturer.code],
            points: pts,
            dashed: t.tier === 5,
          };
        }),
    [details],
  );

  if (ids.length < 2) {
    return (
      <div className="compare">
        <h1>{STR.compareTitle}</h1>
        <p className="note">{STR.compareHint}</p>
      </div>
    );
  }
  if (details.length !== ids.length) {
    return <div className="compare"><p>{STR.loading}</p></div>;
  }

  return (
    <div className="compare">
      <h1>{STR.compareTitle}</h1>
      <div className="table-wrap">
        <table className="prop-table compare-table">
          <thead>
            <tr>
              <th>Property</th>
              {details.map((d) => (
                <th key={d.id}>
                  <button className="link-btn strong" onClick={() => onOpenGlass(d.id)}>
                    <span className="mfr-dot" style={{ background: MFR_COLORS[d.manufacturer.code] }} />
                    {d.name}
                  </button>
                  <button
                    className="link-btn"
                    onClick={() => onRemove(d.id)}
                    aria-label={`remove ${d.name}`}
                  >
                    ×
                  </button>
                  <div className="compare-mfr">{d.manufacturer.name}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const present = r.values.filter((v) => v !== null);
              const differs = new Set(present).size > 1;
              return (
                <tr key={i} className={differs ? 'differs' : ''}>
                  <td>{r.label}</td>
                  {r.values.map((v, j) => (
                    <td key={j} className="num">{v ?? '—'}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {overlay.length > 0 && (
        <>
          <h2>{STR.overlayTitle}</h2>
          <LineChart
            series={overlay}
            xLabel="wavelength (nm)"
            yLabel="τ_i @ 10 mm"
            logY
            yMin={0.001}
            yMax={1}
          />
          <div className="legend">
            {overlay.map((s) => (
              <span key={s.label} className="legend-item">
                <span className="legend-swatch" style={{ background: s.color }} />
                {s.label}
                {s.dashed ? ' (estimated)' : ''}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
