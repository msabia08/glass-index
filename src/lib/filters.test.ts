import { describe, it, expect } from 'vitest';
import { applyFilters, computeTransmission } from './filters';
import type { Dataset } from './dataset';
import { SCALAR_KEYS, type ScalarKey } from './artifacts';

/** Build a minimal synthetic dataset for engine tests. */
function makeDataset(rows: Array<Partial<Record<ScalarKey, number>> & { mfr?: string }>): Dataset {
  const n = rows.length;
  const cols = {} as Dataset['cols'];
  const present = {} as Dataset['present'];
  for (const k of SCALAR_KEYS) {
    const arr = new Float64Array(n).fill(NaN);
    const bm = new Uint8Array(Math.ceil(n / 8));
    rows.forEach((r, i) => {
      const v = r[k];
      if (v !== undefined) {
        arr[i] = v;
        bm[i >> 3] |= 1 << (i & 7);
      }
    });
    cols[k] = arr;
    present[k] = bm;
  }
  const grid = {
    wlMinNm: 250,
    wlMaxNm: 2500,
    stepNm: 10,
    sentinel: 255,
    quantMax: 254,
    refThicknessMm: 10,
    bytesPerGlass: 226,
  };
  return {
    manifest: { schema: 1, datasetVersion: 't', generatedAt: '', buildId: '', artifacts: {} },
    properties: { version: 1, count: n, properties: [], grid },
    count: n,
    ids: rows.map((_, i) => `t:g${i}`),
    names: rows.map((_, i) => `G${i}`),
    aliases: rows.map(() => null),
    mfrCode: rows.map((r) => r.mfr ?? 'schott'),
    mfrName: rows.map((r) => r.mfr ?? 'schott'),
    manufacturers: [{ code: 'schott', name: 'SCHOTT' }, { code: 'hoya', name: 'HOYA' }],
    family: rows.map(() => null),
    families: [],
    status: rows.map(() => null),
    statuses: [],
    cols,
    present,
    dispersion: rows.map(() => null),
    transmissionTier: rows.map(() => 0),
    index: new Map(rows.map((_, i) => [`t:g${i}`, i])),
  };
}

describe('filter engine', () => {
  const ds = makeDataset([
    { density: 2.5, abbe_d: 64, fracture_toughness: 0.85 }, // 0
    { density: 3.5, abbe_d: 30 },                            // 1: no K_IC
    { density: 2.8, abbe_d: 55 },                            // 2: no K_IC
    { abbe_d: 80 },                                          // 3: no density, no K_IC
    { density: 5.2, abbe_d: 25, fracture_toughness: 0.6, mfr: 'hoya' }, // 4
  ]);

  it('empty filter set returns everything (§5.2)', () => {
    const r = applyFilters(ds, {}, null);
    expect(r.indices).toEqual([0, 1, 2, 3, 4]);
  });

  it('inclusive bounds, open-ended ranges', () => {
    const r = applyFilters(ds, { density: { min: 2.8 } }, null);
    expect(r.indices).toEqual([1, 2, 4]);
    const r2 = applyFilters(ds, { density: { max: 2.8 } }, null);
    expect(r2.indices).toEqual([0, 2]);
  });

  it('filters AND together; two-filter result is a subset of each alone (§11.3)', () => {
    const a = applyFilters(ds, { density: { max: 3.0 } }, null);
    const b = applyFilters(ds, { abbe: { min: 50 } }, null);
    const both = applyFilters(ds, { density: { max: 3.0 }, abbe: { min: 50 } }, null);
    for (const i of both.indices) {
      expect(a.indices).toContain(i);
      expect(b.indices).toContain(i);
    }
  });

  it('unknowns are excluded by default and counted per-filter (§5.1)', () => {
    const r = applyFilters(ds, { kic: { min: 0.5, max: 1.0 } }, null);
    expect(r.indices).toEqual([0, 4]);
    // glasses 1, 2, 3 pass all other filters but have no K_IC
    expect(r.excludedUnknown.kic).toBe(3);
  });

  it('include-unknowns toggle brings them back', () => {
    const r = applyFilters(ds, { kic: { min: 0.5, max: 1.0, includeUnknown: true } }, null);
    expect(r.indices).toEqual([0, 1, 2, 3, 4]);
  });

  it('null-exclusion counts are per-filter, not global (§5.1)', () => {
    // glasses 1 (density 3.5) and 4 (density 5.2) fail the density bound, so
    // they never count toward the K_IC unknown tally; glass 3 is unknown on
    // BOTH filters and is attributed to neither. Only glass 2 (passes
    // density, no published K_IC) counts.
    const r = applyFilters(ds, { density: { max: 3.0 }, kic: { min: 0.5 } }, null);
    expect(r.indices).toEqual([0]);
    expect(r.excludedUnknown.kic).toBe(1); // glass 2 only
    expect(r.excludedUnknown.density).toBe(0); // glass 3 is unknown on kic too
  });

  it('categorical facets OR within, AND across (§5.2)', () => {
    const r = applyFilters(ds, { mfr: ['hoya'], density: { min: 2 } }, null);
    expect(r.indices).toEqual([4]);
  });

  it('result count matches result rows (§11.3)', () => {
    const r = applyFilters(ds, { abbe: { min: 20, max: 70 } }, null);
    expect(r.indices.length).toBe(new Set(r.indices).size);
  });
});

describe('transmission grid filtering', () => {
  it('quantized grid values round-trip within one quantum and unknown stays unknown', () => {
    const ds = makeDataset([{ density: 2.5 }, { density: 2.6 }]);
    const g = ds.properties.grid;
    const grid = new Uint8Array(2 * g.bytesPerGlass).fill(g.sentinel);
    // glass 0: τ = 0.90 at all wavelengths; glass 1: unknown everywhere
    grid.fill(Math.round(0.9 * g.quantMax), 0, g.bytesPerGlass);
    const vals = computeTransmission(ds, grid, {
      wavelengthNm: 550,
      thicknessMm: 10,
      mode: 'internal',
    });
    expect(Math.abs(vals[0] - 0.9)).toBeLessThan(1 / g.quantMax);
    expect(Number.isNaN(vals[1])).toBe(true);
  });

  it('thickness rescaling applies Beer–Lambert on grid values', () => {
    const ds = makeDataset([{}]);
    const g = ds.properties.grid;
    const grid = new Uint8Array(g.bytesPerGlass).fill(Math.round(0.9 * g.quantMax));
    const vals = computeTransmission(ds, grid, {
      wavelengthNm: 550,
      thicknessMm: 25,
      mode: 'internal',
    });
    const stored = Math.round(0.9 * g.quantMax) / g.quantMax;
    expect(vals[0]).toBeCloseTo(Math.pow(stored, 2.5), 6);
  });
});
