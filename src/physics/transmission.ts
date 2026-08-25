/**
 * Transmission math (spec §3.6, §9.4).
 *
 * Internal transmittance τ_i is the material property (surface reflections
 * excluded). Thickness rescaling follows Beer–Lambert; external transmittance
 * adds Fresnel losses. Interpolation is linear in log-τ (physically correct
 * for absorption), refuses to cross measurement gaps, and never extrapolates
 * beyond the measured range — outside it the answer is "unknown", not zero.
 */

export interface CurvePoint {
  wl_nm: number;
  t: number; // internal transmittance 0..1
}

const LOG_FLOOR = 1e-9;

/** Beer–Lambert: τ(d2) = τ(d1)^(d2/d1). */
export function rescaleTransmittance(
  tau: number,
  fromMm: number,
  toMm: number,
): number {
  if (!(fromMm > 0) || !(toMm > 0)) return NaN;
  if (tau <= 0) return 0;
  if (tau >= 1) return 1;
  return Math.pow(tau, toMm / fromMm);
}

/**
 * External transmittance of an uncoated plane-parallel plate at normal
 * incidence, including multiple internal reflections:
 *   R = ((n−1)/(n+1))²,  T_ext = τ·(1−R)² / (1 − R²τ²)
 */
export function internalToExternal(tau: number, n: number): number {
  if (!(n > 0)) return NaN;
  const r = (n - 1) / (n + 1);
  const R = r * r;
  const t = Math.max(0, Math.min(1, tau));
  return (t * (1 - R) * (1 - R)) / (1 - R * R * t * t);
}

/** Single-surface Fresnel reflectance at normal incidence. */
export function fresnelReflectance(n: number): number {
  const r = (n - 1) / (n + 1);
  return r * r;
}

export interface InterpolateOptions {
  /** Refuse to interpolate across a gap wider than this (nm). */
  maxGapNm?: number;
}

/**
 * Interpolate an internal-transmittance curve at a wavelength.
 * Linear in log-τ. Returns null outside the measured range or across a
 * measurement gap. Points must be sorted ascending by wl_nm.
 */
export function interpolateCurve(
  points: CurvePoint[],
  wavelengthNm: number,
  opts: InterpolateOptions = {},
): number | null {
  const maxGap = opts.maxGapNm ?? Infinity;
  if (points.length === 0) return null;
  const first = points[0];
  const last = points[points.length - 1];
  if (wavelengthNm < first.wl_nm || wavelengthNm > last.wl_nm) return null;

  // binary search for the bracketing pair
  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].wl_nm <= wavelengthNm) lo = mid;
    else hi = mid;
  }
  const a = points[lo];
  const b = points[hi];
  if (a.wl_nm === wavelengthNm) return a.t;
  if (b.wl_nm === wavelengthNm) return b.t;
  if (b.wl_nm - a.wl_nm > maxGap) return null;

  const f = (wavelengthNm - a.wl_nm) / (b.wl_nm - a.wl_nm);
  const la = Math.log(Math.max(a.t, LOG_FLOOR));
  const lb = Math.log(Math.max(b.t, LOG_FLOOR));
  const tau = Math.exp(la + f * (lb - la));
  return tau < 1e-8 ? 0 : Math.min(1, tau);
}
