import React, { useEffect, useState } from 'react';
import type { RangeFilter } from '../lib/filters';
import { STR } from './strings';

interface FilterCardProps {
  title: string;
  unit?: string;
  dataMin: number | null;
  dataMax: number | null;
  decimals: number;
  value: RangeFilter | undefined;
  onChange: (f: RangeFilter | undefined) => void;
  excludedUnknown?: number;
  warning?: string;
  note?: string;
  /** condition selectors (wavelength, thickness, temperature range…) */
  children?: React.ReactNode;
}

/**
 * A numeric range filter card (spec §6.1): dual-handle slider + numeric
 * inputs (always), condition selectors, per-filter unknown count with a
 * one-click include toggle (§5.1).
 */
export function FilterCard({
  title,
  unit,
  dataMin,
  dataMax,
  decimals,
  value,
  onChange,
  excludedUnknown,
  warning,
  note,
  children,
}: FilterCardProps) {
  const active = value !== undefined && (value.min !== undefined || value.max !== undefined);
  // local text state so partial typing ("1.6") doesn't fight the parsed value
  const [minText, setMinText] = useState(value?.min?.toString() ?? '');
  const [maxText, setMaxText] = useState(value?.max?.toString() ?? '');
  useEffect(() => {
    setMinText(value?.min !== undefined ? String(value.min) : '');
    setMaxText(value?.max !== undefined ? String(value.max) : '');
  }, [value?.min, value?.max]);

  const commit = (minS: string, maxS: string, includeUnknown?: boolean) => {
    const min = minS.trim() === '' ? undefined : Number(minS);
    const max = maxS.trim() === '' ? undefined : Number(maxS);
    const okMin = min === undefined || Number.isFinite(min);
    const okMax = max === undefined || Number.isFinite(max);
    if (!okMin || !okMax) return;
    if (min === undefined && max === undefined) {
      onChange(value && hasConditions(value) ? { ...value, min: undefined, max: undefined } : undefined);
      return;
    }
    onChange({ ...(value ?? {}), min, max, includeUnknown: includeUnknown ?? value?.includeUnknown });
  };

  const hasConditions = (v: RangeFilter) =>
    Object.keys(v).some((k) => !['min', 'max', 'includeUnknown'].includes(k));

  const sliderOk = dataMin !== null && dataMax !== null && dataMax > dataMin;
  const step = sliderOk ? Math.pow(10, -decimals) : 1;
  const sMin = value?.min ?? dataMin ?? 0;
  const sMax = value?.max ?? dataMax ?? 1;

  return (
    <div className={`filter-card${active ? ' active' : ''}`}>
      <div className="filter-head">
        <span className="filter-title">
          {title}
          {unit ? <span className="filter-unit"> {unit}</span> : null}
        </span>
        {active && (
          <button className="link-btn" onClick={() => onChange(undefined)}>
            {STR.clear}
          </button>
        )}
      </div>
      {children}
      {sliderOk && (
        <div className="dual-slider">
          <input
            type="range"
            min={dataMin!}
            max={dataMax!}
            step={step}
            value={Math.min(Math.max(sMin, dataMin!), dataMax!)}
            onChange={(e) => commit(e.target.value, maxText)}
            aria-label={`${title} minimum`}
          />
          <input
            type="range"
            min={dataMin!}
            max={dataMax!}
            step={step}
            value={Math.min(Math.max(sMax, dataMin!), dataMax!)}
            onChange={(e) => commit(minText, e.target.value)}
            aria-label={`${title} maximum`}
          />
        </div>
      )}
      <div className="range-inputs">
        <input
          type="number"
          inputMode="decimal"
          placeholder={dataMin !== null ? `${STR.min} ${dataMin.toFixed(decimals)}` : STR.min}
          value={minText}
          step={step}
          onChange={(e) => setMinText(e.target.value)}
          onBlur={() => commit(minText, maxText)}
          onKeyDown={(e) => e.key === 'Enter' && commit(minText, maxText)}
          aria-label={`${title} min`}
        />
        <span className="range-dash">–</span>
        <input
          type="number"
          inputMode="decimal"
          placeholder={dataMax !== null ? `${STR.max} ${dataMax.toFixed(decimals)}` : STR.max}
          value={maxText}
          step={step}
          onChange={(e) => setMaxText(e.target.value)}
          onBlur={() => commit(minText, maxText)}
          onKeyDown={(e) => e.key === 'Enter' && commit(minText, maxText)}
          aria-label={`${title} max`}
        />
      </div>
      {active && excludedUnknown !== undefined && excludedUnknown > 0 && (
        <div className="unknown-row">
          <span className="unknown-count">
            {value?.includeUnknown
              ? STR.includedUnknown(excludedUnknown)
              : STR.excludedUnknown(excludedUnknown)}
          </span>
          <label className="unknown-toggle">
            <input
              type="checkbox"
              checked={!!value?.includeUnknown}
              onChange={(e) => onChange({ ...value!, includeUnknown: e.target.checked })}
            />
            {STR.includeUnknowns}
          </label>
        </div>
      )}
      {warning && active && <div className="filter-warning">{warning}</div>}
      {note && <div className="filter-note">{note}</div>}
    </div>
  );
}
