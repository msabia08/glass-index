/**
 * URL state (spec §5.5): the complete filter + view state lives in the query
 * string, so results are shareable, bookmarkable, and the back button works.
 * Parameter schema is versioned via `qv`.
 */
import type { FilterState, RangeFilter } from './filters';
import { DEFAULTS } from './filters';

export type View = 'search' | 'detail' | 'compare' | 'map' | 'about';

export interface AppState {
  view: View;
  filters: FilterState;
  sort?: string;
  sortDir?: 'asc' | 'desc';
  page: number;
  glassId?: string;
  compareIds: string[];
  query?: string; // free-text name search
}

export const QV = '1';

const num = (p: URLSearchParams, k: string): number | undefined => {
  const v = p.get(k);
  if (v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

const list = (p: URLSearchParams, k: string): string[] | undefined => {
  const v = p.get(k);
  if (!v) return undefined;
  const items = v.split(',').filter(Boolean);
  return items.length ? items : undefined;
};

function readRange(p: URLSearchParams, prefix: string, unknowns: Set<string>): RangeFilter | undefined {
  const min = num(p, `${prefix}_min`);
  const max = num(p, `${prefix}_max`);
  if (min === undefined && max === undefined) return undefined;
  const f: RangeFilter = {};
  if (min !== undefined) f.min = min;
  if (max !== undefined) f.max = max;
  if (unknowns.has(prefix)) f.includeUnknown = true;
  return f;
}

export function decodeState(search: string): AppState {
  const p = new URLSearchParams(search);
  const unknowns = new Set(list(p, 'include_unknown') ?? []);
  const filters: FilterState = {};

  const nd = readRange(p, 'nd', unknowns);
  if (nd) filters.n = { ...nd, wavelengthNm: num(p, 'nd_wl') ?? DEFAULTS.nWavelengthNm };

  for (const key of ['density', 'abbe', 'hk', 'hv', 'kic', 'modulus', 'tg'] as const) {
    const f = readRange(p, key, unknowns);
    if (f) filters[key] = f;
  }

  const cte = readRange(p, 'cte', unknowns);
  if (cte) {
    filters.cte = {
      ...cte,
      range: p.get('cte_range') === '20_300' ? '20_300' : 'n30_70',
    };
  }

  const trans = readRange(p, 'trans', unknowns);
  if (trans) {
    filters.trans = {
      ...trans,
      wavelengthNm: num(p, 'trans_wl') ?? DEFAULTS.transWavelengthNm,
      thicknessMm: num(p, 'trans_thickness') ?? DEFAULTS.transThicknessMm,
      mode: p.get('trans_mode') === 'external' ? 'external' : 'internal',
    };
  }

  const mfr = list(p, 'mfr');
  if (mfr) filters.mfr = mfr;
  const family = list(p, 'family');
  if (family) filters.family = family;
  const status = list(p, 'status');
  if (status) filters.status = status;

  const viewRaw = p.get('v');
  const view: View =
    viewRaw === 'detail' || viewRaw === 'compare' || viewRaw === 'map' || viewRaw === 'about'
      ? viewRaw
      : 'search';

  return {
    view,
    filters,
    sort: p.get('sort') ?? undefined,
    sortDir: p.get('dir') === 'desc' ? 'desc' : p.get('dir') === 'asc' ? 'asc' : undefined,
    page: Math.max(1, num(p, 'page') ?? 1),
    glassId: p.get('g') ?? undefined,
    compareIds: list(p, 'cmp') ?? [],
    query: p.get('q') ?? undefined,
  };
}

const fmt = (v: number) => String(+v.toPrecision(10));

export function encodeState(s: AppState): string {
  const p = new URLSearchParams();
  p.set('qv', QV);
  const unknowns: string[] = [];
  const f = s.filters;

  const writeRange = (prefix: string, r: RangeFilter | undefined) => {
    if (!r) return;
    if (r.min !== undefined) p.set(`${prefix}_min`, fmt(r.min));
    if (r.max !== undefined) p.set(`${prefix}_max`, fmt(r.max));
    if (r.includeUnknown) unknowns.push(prefix);
  };

  writeRange('nd', f.n);
  if (f.n && f.n.wavelengthNm !== undefined && f.n.wavelengthNm !== DEFAULTS.nWavelengthNm) {
    p.set('nd_wl', fmt(f.n.wavelengthNm));
  }
  for (const key of ['density', 'abbe', 'hk', 'hv', 'kic', 'modulus', 'tg'] as const) {
    writeRange(key, f[key]);
  }
  writeRange('cte', f.cte);
  if (f.cte && (f.cte.range ?? DEFAULTS.cteRange) !== DEFAULTS.cteRange) {
    p.set('cte_range', f.cte.range!);
  }
  writeRange('trans', f.trans);
  if (f.trans) {
    if ((f.trans.wavelengthNm ?? DEFAULTS.transWavelengthNm) !== DEFAULTS.transWavelengthNm) {
      p.set('trans_wl', fmt(f.trans.wavelengthNm!));
    }
    if ((f.trans.thicknessMm ?? DEFAULTS.transThicknessMm) !== DEFAULTS.transThicknessMm) {
      p.set('trans_thickness', fmt(f.trans.thicknessMm!));
    }
    if ((f.trans.mode ?? DEFAULTS.transMode) !== DEFAULTS.transMode) {
      p.set('trans_mode', f.trans.mode!);
    }
  }
  if (unknowns.length) p.set('include_unknown', unknowns.join(','));
  if (f.mfr?.length) p.set('mfr', f.mfr.join(','));
  if (f.family?.length) p.set('family', f.family.join(','));
  if (f.status?.length) p.set('status', f.status.join(','));

  if (s.view !== 'search') p.set('v', s.view);
  if (s.sort) p.set('sort', s.sort);
  if (s.sortDir) p.set('dir', s.sortDir);
  if (s.page > 1) p.set('page', String(s.page));
  if (s.glassId) p.set('g', s.glassId);
  if (s.compareIds.length) p.set('cmp', s.compareIds.join(','));
  if (s.query) p.set('q', s.query);

  return p.toString();
}
