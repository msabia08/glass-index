import React, { useEffect, useMemo, useState } from 'react';
import type { GlassDetail } from '../lib/artifacts';
import { loadGlassDetail } from '../lib/dataset';
import { evaluateAtNm } from '../physics/dispersion';
import { interpolateCurve, rescaleTransmittance, type CurvePoint } from '../physics/transmission';
import { TIER_LABELS, MFR_COLORS } from '../lib/format';
import { LineChart } from './charts';
import { STR } from './strings';

interface DetailViewProps {
  glassId: string;
  onBack: () => void;
  onOpenGlass: (id: string) => void;
}

export function DetailView({ glassId, onBack, onOpenGlass }: DetailViewProps) {
  const [detail, setDetail] = useState<GlassDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [thickness, setThickness] = useState(10);

  useEffect(() => {
    setDetail(null);
    setError(null);
    loadGlassDetail(glassId)
      .then(setDetail)
      .catch((e) => setError(String(e)));
  }, [glassId]);

  const dispersionSeries = useMemo(() => {
    if (!detail?.dispersion) return null;
    const f = {
      type: detail.dispersion.type as 'sellmeier1' | 'schott',
      coefficients: detail.dispersion.coefficients,
      wlMinUm: detail.dispersion.wlMinUm,
      wlMaxUm: detail.dispersion.wlMaxUm,
    };
    const pts: Array<[number, number]> = [];
    const lo = f.wlMinUm * 1000;
    const hi = f.wlMaxUm * 1000;
    for (let wl = lo; wl <= hi; wl += (hi - lo) / 200) {
      const r = evaluateAtNm(f, wl);
      if (r.inRange && r.n !== null) pts.push([wl, r.n]);
    }
    return { pts, lo, hi };
  }, [detail]);

  const transSeries = useMemo(() => {
    if (!detail?.transmission) return null;
    const t = detail.transmission;
    const curve: CurvePoint[] = t.points.map(([wl_nm, tt]) => ({ wl_nm, t: tt }));
    const pts: Array<[number, number]> = [];
    const lo = curve[0].wl_nm;
    const hi = curve[curve.length - 1].wl_nm;
    for (let wl = lo; wl <= hi; wl += Math.max(2, (hi - lo) / 400)) {
      const tau = interpolateCurve(curve, wl);
      if (tau !== null) {
        pts.push([wl, rescaleTransmittance(tau, t.refThicknessMm, thickness)]);
      }
    }
    return pts;
  }, [detail, thickness]);

  if (error) return <div className="detail"><p className="error">{error}</p></div>;
  if (!detail) return <div className="detail"><p>{STR.loading}</p></div>;

  const d = detail;
  const color = MFR_COLORS[d.manufacturer.code];

  const copy = (kind: 'json' | 'csv') => {
    let text: string;
    if (kind === 'json') text = JSON.stringify(d, null, 2);
    else {
      const rows = d.measurements.map((m) =>
        [
          m.key,
          m.value ?? m.text ?? '',
          m.unit,
          JSON.stringify(m.conditions ?? {}),
          `tier ${m.tier}`,
          m.source.title,
        ].join(','),
      );
      text = ['property,value,unit,conditions,provenance,source', ...rows].join('\n');
    }
    void navigator.clipboard.writeText(text);
  };

  return (
    <div className="detail">
      <button className="link-btn" onClick={onBack}>{STR.backToSearch}</button>
      <header className="detail-head">
        <h1>
          <span className="mfr-dot big" style={{ background: color }} />
          {d.name}
        </h1>
        <div className="detail-meta">
          <span>{d.manufacturer.fullName}</span>
          {d.chemicalFamily && <span className="tag">{d.chemicalFamily}</span>}
          {d.status && <span className={`tag status-${d.status}`}>{d.status}</span>}
          {d.leadFree && <span className="tag ok">lead-free</span>}
          {d.arsenicFree && <span className="tag ok">arsenic-free</span>}
        </div>
        {d.description && <p className="desc">{d.description}</p>}
        <p>
          <a href={d.datasheetUrl ?? d.manufacturer.websiteUrl} target="_blank" rel="noreferrer">
            {STR.datasheet} ↗
          </a>
        </p>
        <div className="copy-btns">
          <button className="btn" onClick={() => copy('json')}>{STR.copyJson}</button>
          <button className="btn" onClick={() => copy('csv')}>{STR.copyCsv}</button>
        </div>
      </header>

      <h2>{STR.detailProperties}</h2>
      <div className="table-wrap">
        <table className="prop-table">
          <thead>
            <tr>
              <th>Property</th>
              <th>{STR.detailValue}</th>
              <th>{STR.detailConditions}</th>
              <th>{STR.detailTier}</th>
              <th>{STR.detailSource}</th>
            </tr>
          </thead>
          <tbody>
            {d.measurements.map((m, i) => (
              <tr key={i} className={`tier-${m.tier}`}>
                <td>{m.label}</td>
                <td className="num">
                  {m.value !== undefined ? m.value : m.text}
                  {m.unit ? ` ${m.unit}` : ''}
                </td>
                <td className="cond-cell">{formatConditions(m.conditions)}</td>
                <td>
                  <span className={`tier-badge t${m.tier}`} title={TIER_LABELS[m.tier]}>
                    {m.tier}
                  </span>{' '}
                  {TIER_LABELS[m.tier]}
                </td>
                <td className="source-cell">
                  {m.source.url ? (
                    <a href={m.source.url} target="_blank" rel="noreferrer">{m.source.title}</a>
                  ) : (
                    m.source.title
                  )}
                  {m.source.citation && <div className="citation">{m.source.citation}</div>}
                  <div className="retrieved">retrieved {m.source.retrievedDate}</div>
                  {m.notes && <div className="citation">{m.notes}</div>}
                </td>
              </tr>
            ))}
            {d.derived.map((m, i) => (
              <tr key={`d${i}`} className="tier-3 derived-row">
                <td>{m.label}</td>
                <td className="num computed">{m.value}{m.unit ? ` ${m.unit}` : ''}</td>
                <td className="cond-cell">—</td>
                <td>
                  <span className="tier-badge t3">3</span> {TIER_LABELS[3]}
                </td>
                <td className="source-cell">{m.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {transSeries && d.transmission && (
        <>
          <h2>
            {STR.transmissionChart}{' '}
            <label className="cond inline">
              {STR.thicknessMm}
              <input
                type="number"
                value={thickness}
                min={0.5}
                max={100}
                step={0.5}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (v > 0) setThickness(v);
                }}
              />
            </label>
            {d.transmission.tier === 5 && (
              <span className="tag warn">{TIER_LABELS[5]}</span>
            )}
          </h2>
          <LineChart
            series={[{ label: d.name, color, points: transSeries, dashed: d.transmission.tier === 5 }]}
            xLabel="wavelength (nm)"
            yLabel={`τ_i @ ${thickness} mm`}
            logY
            yMin={0.001}
            yMax={1}
            yTickFormat={(v) => (v >= 0.01 ? v.toString() : v.toExponential(0))}
          />
          {d.transmission.notes && <p className="note">{d.transmission.notes}</p>}
        </>
      )}

      {dispersionSeries && d.dispersion && (
        <>
          <h2>{STR.dispersionChart}</h2>
          <LineChart
            series={[{ label: d.name, color, points: dispersionSeries.pts }]}
            xLabel="wavelength (nm)"
            yLabel="n"
            shadeX={[dispersionSeries.lo, dispersionSeries.hi]}
          />
          <p className="note">
            {STR.dispersionValidNote} Valid {d.dispersion.wlMinUm}–{d.dispersion.wlMaxUm} µm ·{' '}
            {d.dispersion.type} · {d.dispersion.source.title}
          </p>
        </>
      )}

      <h2>{STR.equivalents}</h2>
      {d.equivalents.length === 0 ? (
        <p className="note">{STR.noEquivalents}</p>
      ) : (
        <div className="table-wrap">
          <table className="prop-table">
            <thead>
              <tr><th>Glass</th><th>Manufacturer</th><th>Match</th><th>Δn_d</th><th>Δv_d</th></tr>
            </thead>
            <tbody>
              {d.equivalents.map((e) => (
                <tr key={e.id} className="row" onClick={() => onOpenGlass(e.id)}>
                  <td className="name-cell">{e.name}</td>
                  <td>
                    <span className="mfr-dot" style={{ background: MFR_COLORS[e.mfr] }} />
                    {e.mfr}
                  </td>
                  <td>{e.matchType}</td>
                  <td className="num">{e.deltaNd > 0 ? '+' : ''}{e.deltaNd.toFixed(5)}</td>
                  <td className="num">{e.deltaAbbe > 0 ? '+' : ''}{e.deltaAbbe.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>{STR.similar}</h2>
      <div className="similar-list">
        {d.similar.map((s) => (
          <button key={s.id} className="chip clickable" onClick={() => onOpenGlass(s.id)}>
            <span className="mfr-dot" style={{ background: MFR_COLORS[s.mfr] }} />
            {s.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function formatConditions(c: Record<string, unknown> | undefined): string {
  if (!c || Object.keys(c).length === 0) return '—';
  return Object.entries(c)
    .map(([k, v]) => {
      switch (k) {
        case 'wavelength_nm': return `λ = ${v} nm`;
        case 'temp_c': return `${v} °C`;
        case 'temp_min_c': return `T ≥ ${v} °C`;
        case 'temp_max_c': return `T ≤ ${v} °C`;
        case 'load_kgf': return `load ${v} kgf`;
        case 'dwell_s': return `dwell ${v} s`;
        case 'method': return `method: ${v}`;
        case 'environment': return `${v}`;
        default: return `${k}: ${v}`;
      }
    })
    .join(', ');
}
