/**
 * Golden-record tests (spec §11.1) pinned against the archived AGF catalogs,
 * plus the §8.2 formula-consistency check run over every ingested glass.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAgf, type AgfGlass } from './agf';
import { evaluateAtNm } from '../src/physics/dispersion';

const RAW = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'raw');

const cache = new Map<string, AgfGlass[]>();
const load = (f: string): AgfGlass[] => {
  let g = cache.get(f);
  if (!g) {
    g = parseAgf(fs.readFileSync(path.join(RAW, f)));
    cache.set(f, g);
  }
  return g;
};
const find = (f: string, name: string): AgfGlass => {
  const g = load(f).find((x) => x.name === name);
  expect(g, `${name} missing from ${f}`).toBeDefined();
  return g!;
};

const ndFromFormula = (g: AgfGlass): number => {
  const r = evaluateAtNm(
    {
      type: g.formulaType!,
      coefficients: g.coefficients!,
      wlMinUm: g.wlMinUm!,
      wlMaxUm: g.wlMaxUm!,
    },
    587.5618,
  );
  expect(r.inRange).toBe(true);
  return r.n!;
};

describe('golden records — SCHOTT (schott.agf)', () => {
  it('N-BK7 matches its published datasheet values', () => {
    const g = find('schott.agf', 'N-BK7');
    expect(g.nd).toBeCloseTo(1.5168, 5);
    expect(g.vd).toBeCloseTo(64.17, 2);
    expect(g.density).toBeCloseTo(2.51, 2);
    expect(g.cteN30_70).toBeCloseTo(7.1, 1);
    expect(g.cteSecond).toBeCloseTo(8.3, 1); // SCHOTT's α(20/300)
    expect(g.status).toBe('preferred');
    // Sellmeier coefficients (B1 first after de-interleave)
    expect(g.formulaType).toBe('sellmeier1');
    expect(g.coefficients![0]).toBeCloseTo(1.03961212, 7);
    expect(Math.abs(ndFromFormula(g) - g.nd)).toBeLessThan(1e-5);
    // published τ_i(25 mm) at 350 nm is 0.92
    expect(g.transmission?.thicknessMm).toBe(25);
    const p350 = g.transmission!.points.find(([wl]) => wl === 350);
    expect(p350?.[1]).toBeCloseTo(0.92, 3);
  });

  it('dense flint extreme: SF57 / N-SF57', () => {
    expect(find('schott.agf', 'SF57').nd).toBeCloseTo(1.84666, 5);
    expect(find('schott.agf', 'N-SF57').nd).toBeCloseTo(1.84666, 5);
  });

  it('F2 carries both CTE ranges and lead flag context', () => {
    const g = find('schott.agf', 'F2');
    expect(g.nd).toBeCloseTo(1.62004, 5);
    expect(g.cteN30_70).toBeCloseTo(8.2, 1);
    expect(g.cteSecond).toBeCloseTo(9.2, 1); // SCHOTT's α(20/300)
    expect(g.comment?.toLowerCase()).toContain('lead');
  });
});

describe('golden records — OHARA (ohara.agf)', () => {
  it('S-FPL53 tests the high-Abbe extreme', () => {
    const g = find('ohara.agf', 'S-FPL53');
    expect(g.nd).toBeCloseTo(1.43875, 4);
    expect(g.vd).toBeGreaterThan(94);
    expect(g.vd).toBeLessThan(96);
  });

  it('S-LAH79 tests the high-index extreme', () => {
    expect(find('ohara.agf', 'S-LAH79').nd).toBeCloseTo(2.0033, 4);
  });

  it('current vs obsolete status: S-BSL7 standard, BSL7 obsolete', () => {
    expect(find('ohara.agf', 'S-BSL7').status).toBe('standard');
    expect(find('ohara.agf', 'BSL7').status).toBe('obsolete');
  });
});

describe('golden records — CDGM (cdgm.agf)', () => {
  it('H-K9L (N-BK7 equivalent) parses with Schott-polynomial dispersion', () => {
    const g = find('cdgm.agf', 'H-K9L');
    expect(g.nd).toBeCloseTo(1.5168, 4);
    expect(g.formulaType).toBe('schott');
    expect(Math.abs(ndFromFormula(g) - g.nd)).toBeLessThan(1e-4);
  });
});

describe('catalog-wide consistency (§8.2)', () => {
  for (const f of ['schott.agf', 'ohara.agf', 'hoya.agf', 'cdgm.agf']) {
    it(`${f}: every glass has a formula that reproduces its declared n_d`, () => {
      const gs = load(f);
      expect(gs.length).toBeGreaterThan(100); // UTF-16 HOYA must not parse to 0
      let within5 = 0;
      for (const g of gs) {
        expect(g.formulaType, `${g.name} has no supported dispersion formula`).toBeDefined();
        const d = Math.abs(ndFromFormula(g) - g.nd);
        expect(d, `${g.name} formula vs n_d`).toBeLessThan(5e-4);
        if (d < 1e-5) within5++;
      }
      // catches systematic coefficient-ordering mistakes immediately
      expect(within5 / gs.length).toBeGreaterThan(0.95);
    });

    it(`${f}: transmission curves are sane`, () => {
      for (const g of load(f)) {
        if (!g.transmission) continue;
        expect(g.transmission.thicknessMm).toBeGreaterThan(0);
        let prev = -Infinity;
        for (const [wl, t] of g.transmission.points) {
          expect(wl).toBeGreaterThan(prev); // sorted, deduped
          prev = wl;
          expect(t).toBeGreaterThanOrEqual(0);
          expect(t).toBeLessThanOrEqual(1);
        }
      }
    });
  }
});
