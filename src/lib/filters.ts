/**
 * Client-side filter engine (spec §5).
 *
 * Filters AND together; each numeric filter is an inclusive min/max with
 * either bound open. Unknown values are excluded by default but counted
 * per-filter, with a per-filter "include unknowns" toggle (§5.1). The
 * per-filter unknown count reported is the number of glasses that pass every
 * OTHER filter but are unknown on this one — the actionable number.
 */
import type { Dataset } from './dataset';
import { bitGet } from './dataset';
import type { ScalarKey } from './artifacts';
import { evaluateAtNm, SPECTRAL_LINES } from '../physics/dispersion';
import { rescaleTransmittance, internalToExternal } from '../physics/transmission';

export interface RangeFilter {
  min?: number;
  max?: number;
  includeUnknown?: boolean;
}

export interface FilterState {
  density?: RangeFilter;
  abbe?: RangeFilter;
  hk?: RangeFilter;
  hv?: RangeFilter;
  kic?: RangeFilter;
  modulus?: RangeFilter;
  tg?: RangeFilter;
  n?: RangeFilter & { wavelengthNm?: number };
  cte?: RangeFilter & { range?: 'n30_70' | '20_300' };
  trans?: RangeFilter & {
    wavelengthNm?: number;
    thicknessMm?: number;
    mode?: 'internal' | 'external';
  };
  mfr?: string[];
  family?: string[];
  status?: string[];
}

export const DEFAULTS = {
  nWavelengthNm: SPECTRAL_LINES.d,
  transWavelengthNm: 550,
  transThicknessMm: 10,
  transMode: 'internal' as const,
  cteRange: 'n30_70' as const,
};

export const NUMERIC_FILTER_KEYS = [
  'n',
  'abbe',
  'density',
  'cte',
  'trans',
  'hk',
  'hv',
  'kic',
  'modulus',
  'tg',
] as const;
export type NumericFilterKey = (typeof NUMERIC_FILTER_KEYS)[number];

export const FILTER_TO_COLUMN: Record<Exclude<NumericFilterKey, 'n' | 'cte' | 'trans'>, ScalarKey> = {
  abbe: 'abbe_d',
  density: 'density',
  hk: 'hardness_knoop',
  hv: 'hardness_vickers',
  kic: 'fracture_toughness',
  modulus: 'elastic_modulus',
  tg: 'transformation_temp_c',
};

export interface FilterResult {
  /** matching glass indices */
  indices: number[];
  total: number;
  /** per-filter: glasses passing all OTHER filters but unknown on this one */
  excludedUnknown: Partial<Record<NumericFilterKey, number>>;
  /** per-filter: matches when this filter's unknowns are included */
  activeFilters: NumericFilterKey[];
}

function hasBounds(f: RangeFilter | undefined): f is RangeFilter {
  return !!f && (f.min !== undefined || f.max !== undefined);
}

/** Quantization guard (spec §9.3): widen τ bounds so the 8-bit grid can never exclude a glass that qualifies at full precision. */
const TRANS_GUARD = 0.01;

/**
 * Per-glass value arrays for the condition-dependent filters, NaN = unknown.
 */
export function computeNAtWavelength(ds: Dataset, wavelengthNm: number): Float64Array {
  const out = new Float64Array(ds.count).fill(NaN);
  const atDLine = Math.abs(wavelengthNm - SPECTRAL_LINES.d) < 0.01;
  for (let i = 0; i < ds.count; i++) {
    const f = ds.dispersion[i];
    if (f) {
      const r = evaluateAtNm(f, wavelengthNm);
      if (r.inRange && r.n !== null) {
        out[i] = r.n;
        continue;
      }
      // outside the fit's validity → unknown, never extrapolated (§3.2)
    }
    if (atDLine && bitGet(ds.present.n_d, i)) out[i] = ds.cols.n_d[i];
  }
  return out;
}

export interface TransParams {
  wavelengthNm: number;
  thicknessMm: number;
  mode: 'internal' | 'external';
}

/**
 * Transmission per glass from the quantized grid (τ_i at 10 mm, 10 nm steps),
 * rescaled to the requested thickness, Fresnel-corrected if external.
 * NaN = unknown (no curve, outside measured range, or missing n for external).
 */
export function computeTransmission(
  ds: Dataset,
  grid: Uint8Array,
  p: TransParams,
  nAt?: Float64Array,
): Float64Array {
  const g = ds.properties.grid;
  const out = new Float64Array(ds.count).fill(NaN);
  if (p.wavelengthNm < g.wlMinNm || p.wavelengthNm > g.wlMaxNm) return out;
  const pos = (p.wavelengthNm - g.wlMinNm) / g.stepNm;
  const k0 = Math.floor(pos);
  const k1 = Math.min(k0 + 1, g.bytesPerGlass - 1);
  const frac = pos - k0;
  const needN = p.mode === 'external';
  const nArr = needN ? nAt ?? computeNAtWavelength(ds, p.wavelengthNm) : null;

  for (let i = 0; i < ds.count; i++) {
    const b0 = grid[i * g.bytesPerGlass + k0];
    const b1 = grid[i * g.bytesPerGlass + k1];
    if (b0 === g.sentinel || b1 === g.sentinel) continue;
    const t0 = b0 / g.quantMax;
    const t1 = b1 / g.quantMax;
    // linear in log-τ between grid points
    let tau: number;
    if (t0 <= 0 || t1 <= 0) {
      tau = frac < 0.5 ? t0 : t1;
    } else {
      tau = Math.exp(Math.log(t0) + frac * (Math.log(t1) - Math.log(t0)));
    }
    tau = rescaleTransmittance(tau, g.refThicknessMm, p.thicknessMm);
    if (needN) {
      const nv = nArr![i];
      if (Number.isNaN(nv)) continue; // cannot Fresnel-correct without n
      tau = internalToExternal(tau, nv);
    }
    out[i] = tau;
  }
  return out;
}

interface ActiveNumeric {
  key: NumericFilterKey;
  min: number;
  max: number;
  includeUnknown: boolean;
  values: Float64Array; // NaN = unknown
}

export function applyFilters(
  ds: Dataset,
  state: FilterState,
  grid: Uint8Array | null,
): FilterResult {
  const active: ActiveNumeric[] = [];

  const pushCol = (key: NumericFilterKey, f: RangeFilter | undefined, values: Float64Array) => {
    if (!hasBounds(f)) return;
    active.push({
      key,
      min: f.min ?? -Infinity,
      max: f.max ?? Infinity,
      includeUnknown: !!f.includeUnknown,
      values,
    });
  };

  for (const [key, col] of Object.entries(FILTER_TO_COLUMN) as Array<
    [Exclude<NumericFilterKey, 'n' | 'cte' | 'trans'>, ScalarKey]
  >) {
    pushCol(key, state[key], ds.cols[col]);
  }

  if (hasBounds(state.n)) {
    const wl = state.n.wavelengthNm ?? DEFAULTS.nWavelengthNm;
    pushCol('n', state.n, computeNAtWavelength(ds, wl));
  }

  if (hasBounds(state.cte)) {
    const col = (state.cte.range ?? DEFAULTS.cteRange) === '20_300' ? 'cte_20_300' : 'cte_n30_70';
    pushCol('cte', state.cte, ds.cols[col]);
  }

  let transGuard = 0;
  if (hasBounds(state.trans) && grid) {
    const p: TransParams = {
      wavelengthNm: state.trans.wavelengthNm ?? DEFAULTS.transWavelengthNm,
      thicknessMm: state.trans.thicknessMm ?? DEFAULTS.transThicknessMm,
      mode: state.trans.mode ?? DEFAULTS.transMode,
    };
    // filter bounds arrive as percent
    const f: RangeFilter = {
      min: state.trans.min !== undefined ? state.trans.min / 100 : undefined,
      max: state.trans.max !== undefined ? state.trans.max / 100 : undefined,
      includeUnknown: state.trans.includeUnknown,
    };
    transGuard = TRANS_GUARD;
    pushCol('trans', f, computeTransmission(ds, grid, p));
  }

  const mfrSet = state.mfr?.length ? new Set(state.mfr) : null;
  const familySet = state.family?.length ? new Set(state.family) : null;
  const statusSet = state.status?.length ? new Set(state.status) : null;

  const passesCategorical = (i: number) =>
    (!mfrSet || mfrSet.has(ds.mfrCode[i])) &&
    (!familySet || (ds.family[i] !== null && familySet.has(ds.family[i]!))) &&
    (!statusSet || (ds.status[i] !== null && statusSet.has(ds.status[i]!)));

  // pass status per numeric filter: 1 pass, 0 fail, -1 unknown
  const passOne = (a: ActiveNumeric, i: number): number => {
    const v = a.values[i];
    if (Number.isNaN(v)) return -1;
    const guard = a.key === 'trans' ? transGuard : 0;
    return v >= a.min - guard && v <= a.max + guard ? 1 : 0;
  };

  const indices: number[] = [];
  const excludedUnknown: Partial<Record<NumericFilterKey, number>> = {};
  for (const a of active) excludedUnknown[a.key] = 0;

  for (let i = 0; i < ds.count; i++) {
    if (!passesCategorical(i)) continue;
    let failed = false;
    let unknownCount = 0;
    let unknownKey: NumericFilterKey | null = null;
    let unknownIncluded = true;
    for (const a of active) {
      const s = passOne(a, i);
      if (s === 0) {
        failed = true;
        break;
      }
      if (s === -1) {
        unknownCount++;
        unknownKey = a.key;
        if (!a.includeUnknown) unknownIncluded = false;
      }
    }
    if (failed) continue;
    if (unknownCount === 0) {
      indices.push(i);
    } else {
      // counts: unknown on exactly one filter while passing all others
      if (unknownCount === 1 && unknownKey) {
        excludedUnknown[unknownKey] = (excludedUnknown[unknownKey] ?? 0) + 1;
      }
      if (unknownIncluded) indices.push(i);
    }
  }

  return {
    indices,
    total: ds.count,
    excludedUnknown,
    activeFilters: active.map((a) => a.key),
  };
}
