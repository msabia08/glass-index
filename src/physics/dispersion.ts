/**
 * Dispersion math (spec §3.2, §9.4).
 *
 * Standalone and dependency-free: used by the build-time exporter, the
 * client-side filter engine, and the unit tests. Never extrapolates —
 * a wavelength outside the fit's validity window returns `inRange: false`
 * and no number.
 */

export type FormulaType = 'sellmeier1' | 'schott';

export interface DispersionFormula {
  type: FormulaType;
  /** sellmeier1: [B1,B2,B3,C1,C2,C3]; schott: [a0,a1,a2,a3,a4,a5] */
  coefficients: number[];
  wlMinUm: number;
  wlMaxUm: number;
}

export interface DispersionResult {
  n: number | null;
  inRange: boolean;
}

/** Standard spectral lines, nm (spec Appendix B). */
export const SPECTRAL_LINES = {
  i: 365.0146,
  h: 404.6561,
  g: 435.8343,
  Fp: 479.9914,
  F: 486.1327,
  e: 546.074,
  d: 587.5618,
  D: 589.2938,
  Cp: 643.8469,
  C: 656.2725,
  r: 706.5188,
  t: 1013.98,
} as const;

export function evaluateDispersion(
  formula: DispersionFormula,
  wavelengthUm: number,
): DispersionResult {
  if (
    !Number.isFinite(wavelengthUm) ||
    wavelengthUm < formula.wlMinUm ||
    wavelengthUm > formula.wlMaxUm
  ) {
    return { n: null, inRange: false };
  }
  const L2 = wavelengthUm * wavelengthUm;
  const c = formula.coefficients;
  let n2: number;
  switch (formula.type) {
    case 'sellmeier1': {
      const [B1, B2, B3, C1, C2, C3] = c;
      n2 =
        1 +
        (B1 * L2) / (L2 - C1) +
        (B2 * L2) / (L2 - C2) +
        (B3 * L2) / (L2 - C3);
      break;
    }
    case 'schott': {
      const [a0, a1, a2, a3, a4, a5] = c;
      n2 =
        a0 +
        a1 * L2 +
        a2 / L2 +
        a3 / (L2 * L2) +
        a4 / (L2 * L2 * L2) +
        a5 / (L2 * L2 * L2 * L2);
      break;
    }
    default:
      return { n: null, inRange: false };
  }
  if (!(n2 > 0)) return { n: null, inRange: false };
  return { n: Math.sqrt(n2), inRange: true };
}

export function evaluateAtNm(
  formula: DispersionFormula,
  wavelengthNm: number,
): DispersionResult {
  return evaluateDispersion(formula, wavelengthNm / 1000);
}

export interface ReferenceLines {
  n_d: number | null;
  n_e: number | null;
  n_F: number | null;
  n_C: number | null;
  n_g: number | null;
  abbe_d: number | null;
  abbe_e: number | null;
}

/**
 * Reference indices and Abbe numbers computed from a fitted formula.
 * v_d = (n_d − 1)/(n_F − n_C); v_e = (n_e − 1)/(n_F′ − n_C′).
 */
export function computeReferenceLines(formula: DispersionFormula): ReferenceLines {
  const at = (nm: number) => evaluateAtNm(formula, nm).n;
  const n_d = at(SPECTRAL_LINES.d);
  const n_e = at(SPECTRAL_LINES.e);
  const n_F = at(SPECTRAL_LINES.F);
  const n_C = at(SPECTRAL_LINES.C);
  const n_Fp = at(SPECTRAL_LINES.Fp);
  const n_Cp = at(SPECTRAL_LINES.Cp);
  const n_g = at(SPECTRAL_LINES.g);
  const abbe_d =
    n_d !== null && n_F !== null && n_C !== null && n_F !== n_C
      ? (n_d - 1) / (n_F - n_C)
      : null;
  const abbe_e =
    n_e !== null && n_Fp !== null && n_Cp !== null && n_Fp !== n_Cp
      ? (n_e - 1) / (n_Fp - n_Cp)
      : null;
  return { n_d, n_e, n_F, n_C, n_g, abbe_d, abbe_e };
}
