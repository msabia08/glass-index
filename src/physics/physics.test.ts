import { describe, it, expect } from 'vitest';
import {
  evaluateDispersion,
  evaluateAtNm,
  computeReferenceLines,
  SPECTRAL_LINES,
  type DispersionFormula,
} from './dispersion';
import {
  rescaleTransmittance,
  internalToExternal,
  fresnelReflectance,
  interpolateCurve,
  type CurvePoint,
} from './transmission';

// Golden record (spec §11.1): SCHOTT N-BK7 Sellmeier coefficients.
const NBK7: DispersionFormula = {
  type: 'sellmeier1',
  coefficients: [
    1.03961212, 0.231792344, 1.01046945, 0.00600069867, 0.0200179144,
    103.560653,
  ],
  wlMinUm: 0.3,
  wlMaxUm: 2.5,
};

describe('dispersion', () => {
  it('reproduces N-BK7 n_d to within 1e-5 (§11.2)', () => {
    const r = evaluateAtNm(NBK7, SPECTRAL_LINES.d);
    expect(r.inRange).toBe(true);
    expect(Math.abs(r.n! - 1.5168)).toBeLessThan(1e-5);
  });

  it('reproduces N-BK7 n at 1064 nm (published ≈ 1.50663)', () => {
    const r = evaluateAtNm(NBK7, 1064);
    expect(r.inRange).toBe(true);
    expect(Math.abs(r.n! - 1.50663)).toBeLessThan(5e-4);
  });

  it('computes Abbe number v_d ≈ 64.17 for N-BK7', () => {
    const lines = computeReferenceLines(NBK7);
    expect(lines.abbe_d).not.toBeNull();
    expect(Math.abs(lines.abbe_d! - 64.17)).toBeLessThan(0.1);
  });

  it('returns unknown outside the fit range, never a number (§11.2)', () => {
    expect(evaluateAtNm(NBK7, 250).inRange).toBe(false);
    expect(evaluateAtNm(NBK7, 250).n).toBeNull();
    expect(evaluateAtNm(NBK7, 2600).inRange).toBe(false);
    expect(evaluateDispersion(NBK7, NaN).inRange).toBe(false);
  });
});

describe('transmission', () => {
  it('Beer–Lambert round-trips 5 → 25 → 5 mm (§11.2)', () => {
    const tau = 0.87;
    const t25 = rescaleTransmittance(tau, 5, 25);
    const back = rescaleTransmittance(t25, 25, 5);
    expect(back).toBeCloseTo(tau, 10);
  });

  it('rescales correctly: τ(25) = τ(10)^2.5', () => {
    expect(rescaleTransmittance(0.9, 10, 25)).toBeCloseTo(Math.pow(0.9, 2.5), 12);
  });

  it('Fresnel correction matches hand calculation for n = 1.5 (§11.2)', () => {
    // R = (0.5/2.5)^2 = 0.04; T = (0.96)^2 / (1 - 0.0016) = 0.92308…
    expect(fresnelReflectance(1.5)).toBeCloseTo(0.04, 10);
    expect(internalToExternal(1.0, 1.5)).toBeCloseTo(0.9230769, 5);
  });

  const curve: CurvePoint[] = [
    { wl_nm: 300, t: 0.05 },
    { wl_nm: 320, t: 0.6 },
    { wl_nm: 350, t: 0.93 },
    { wl_nm: 400, t: 0.99 },
  ];

  it('interpolates linearly in log-τ', () => {
    const t = interpolateCurve(curve, 335);
    const expected = Math.exp((Math.log(0.6) + Math.log(0.93)) / 2);
    expect(t).toBeCloseTo(expected, 10);
  });

  it('never extrapolates beyond the measured range — unknown, not zero (§3.6)', () => {
    expect(interpolateCurve(curve, 290)).toBeNull();
    expect(interpolateCurve(curve, 401)).toBeNull();
  });

  it('refuses to interpolate across a measurement gap', () => {
    const gappy: CurvePoint[] = [
      { wl_nm: 400, t: 0.99 },
      { wl_nm: 2000, t: 0.9 },
    ];
    expect(interpolateCurve(gappy, 1000, { maxGapNm: 100 })).toBeNull();
  });

  it('returns exact values at measured points', () => {
    expect(interpolateCurve(curve, 320)).toBe(0.6);
  });
});
