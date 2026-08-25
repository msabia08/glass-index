import { describe, it, expect } from 'vitest';
import { decodeState, encodeState, type AppState } from './urlstate';

describe('url state', () => {
  it('round-trips a full filter state exactly (§11.3)', () => {
    const state: AppState = {
      view: 'search',
      filters: {
        n: { min: 1.6, max: 1.65, wavelengthNm: 1064 },
        density: { max: 3.0 },
        cte: { max: 8, range: 'n30_70' },
        trans: {
          min: 90,
          wavelengthNm: 355,
          thicknessMm: 10,
          mode: 'internal',
        },
        kic: { min: 0.7, max: 1.0, includeUnknown: true },
        mfr: ['schott', 'ohara'],
      },
      page: 2,
      sort: 'density',
      sortDir: 'desc',
      compareIds: ['schott:nbk7', 'ohara:sbsl7'],
    };
    const qs = encodeState(state);
    const decoded = decodeState(`?${qs}`);
    expect(decoded.filters).toEqual(state.filters);
    expect(decoded.page).toBe(2);
    expect(decoded.sort).toBe('density');
    expect(decoded.sortDir).toBe('desc');
    expect(decoded.compareIds).toEqual(state.compareIds);
    // and re-encoding is stable
    expect(encodeState(decoded)).toBe(qs);
  });

  it('decodes the spec §5.5 example parameter names', () => {
    const s = decodeState(
      '?nd_min=1.60&nd_max=1.65&density_max=3.0&cte_max=8&cte_range=n30_70&trans_min=90&trans_wl=355&trans_thickness=10&mfr=schott,ohara&include_unknown=kic',
    );
    expect(s.filters.n?.min).toBe(1.6);
    expect(s.filters.n?.max).toBe(1.65);
    expect(s.filters.density?.max).toBe(3.0);
    expect(s.filters.cte?.max).toBe(8);
    expect(s.filters.trans?.min).toBe(90);
    expect(s.filters.trans?.wavelengthNm).toBe(355);
    expect(s.filters.mfr).toEqual(['schott', 'ohara']);
  });

  it('empty state produces only the version param', () => {
    const qs = encodeState({ view: 'search', filters: {}, page: 1, compareIds: [] });
    expect(qs).toBe('qv=1');
  });
});
