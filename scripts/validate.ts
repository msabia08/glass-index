/**
 * Seed-data validation (spec §8.2). Run by the exporter before anything is
 * written. Errors fail the build; warnings are printed.
 */
import type { SeedGlass, SeedSource } from '../data/types';
import { normalizeName } from '../data/index';
import { evaluateAtNm, SPECTRAL_LINES } from '../src/physics/dispersion';

export interface ValidationReport {
  errors: string[];
  warnings: string[];
}

const PLAUSIBLE: Record<string, [number, number]> = {
  density: [1.0, 10.0],
  refractive_index: [1.0, 4.0],
  abbe_d: [15, 100],
  abbe_e: [15, 100],
  hardness_knoop: [100, 1200],
  hardness_vickers: [100, 1200],
  fracture_toughness: [0.2, 4.0],
  elastic_modulus: [20, 250],
  poisson_ratio: [0.05, 0.4],
  cte: [-1, 25],
  transformation_temp: [200, 1000],
};

export function validateSeed(
  glasses: SeedGlass[],
  sources: SeedSource[],
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const sourceRefs = new Set(sources.map((s) => s.ref));
  const seenNames = new Set<string>();

  for (const g of glasses) {
    const id = `${g.mfr}:${g.name}`;

    // duplicate glass name within a manufacturer
    const nameKey = `${g.mfr}|${normalizeName(g.name)}`;
    if (seenNames.has(nameKey)) errors.push(`${id}: duplicate glass name within manufacturer`);
    seenNames.add(nameKey);

    for (const m of g.props) {
      // every measurement must cite a source
      if (!sourceRefs.has(m.source)) {
        errors.push(`${id}: measurement ${m.key} references unknown source '${m.source}'`);
      }
      // plausibility ranges
      if (m.value !== undefined) {
        const range = PLAUSIBLE[m.key];
        if (range && (m.value < range[0] || m.value > range[1])) {
          errors.push(
            `${id}: ${m.key} = ${m.value} outside plausible range [${range[0]}, ${range[1]}]`,
          );
        }
      }
      // CTE requires a temperature range
      if (m.key === 'cte') {
        const c = m.conditions ?? {};
        if (typeof c.temp_min_c !== 'number' || typeof c.temp_max_c !== 'number') {
          errors.push(`${id}: CTE measurement without a temperature range`);
        }
      }
      // hardness requires a load (scale identifier)
      if (m.key === 'hardness_knoop' || m.key === 'hardness_vickers') {
        const c = m.conditions ?? {};
        if (typeof c.load_kgf !== 'number') {
          errors.push(`${id}: ${m.key} without indenter load`);
        }
      }
      // fracture toughness requires a method
      if (m.key === 'fracture_toughness') {
        const c = m.conditions ?? {};
        if (typeof c.method !== 'string') {
          errors.push(`${id}: fracture_toughness without measurement method`);
        }
      }
    }

    // dispersion consistency: Sellmeier must reproduce tabulated n_d.
    // This catches most coefficient transcription errors (spec §8.2).
    if (g.dispersion) {
      if (!sourceRefs.has(g.dispersion.source)) {
        errors.push(`${id}: dispersion references unknown source '${g.dispersion.source}'`);
      }
      const tab = g.props.find(
        (m) =>
          m.key === 'refractive_index' &&
          Math.abs(Number(m.conditions?.wavelength_nm) - SPECTRAL_LINES.d) < 0.01,
      );
      if (tab?.value !== undefined) {
        const r = evaluateAtNm(
          {
            type: g.dispersion.type,
            coefficients: g.dispersion.coefficients,
            wlMinUm: g.dispersion.wlMinUm,
            wlMaxUm: g.dispersion.wlMaxUm,
          },
          SPECTRAL_LINES.d,
        );
        if (r.n === null) {
          errors.push(`${id}: dispersion formula does not cover the d line`);
        } else {
          const delta = Math.abs(r.n - tab.value);
          if (delta > 5e-4) {
            errors.push(
              `${id}: Sellmeier n_d ${r.n.toFixed(6)} differs from tabulated ${tab.value} by ${delta.toExponential(2)} (> 5e-4) — probable coefficient transcription error`,
            );
          } else if (delta > 2e-5) {
            warnings.push(
              `${id}: Sellmeier n_d ${r.n.toFixed(6)} vs tabulated ${tab.value} (Δ = ${delta.toExponential(2)}) — verify coefficients against catalog`,
            );
          }
        }
      }
    }

    // transmission curve sanity
    if (g.transmission) {
      if (!sourceRefs.has(g.transmission.source)) {
        errors.push(`${id}: transmission references unknown source '${g.transmission.source}'`);
      }
      const pts = g.transmission.points;
      for (let i = 0; i < pts.length; i++) {
        const [wl, t] = pts[i];
        if (t < 0 || t > 1) errors.push(`${id}: transmittance ${t} at ${wl} nm outside [0, 1]`);
        if (i > 0 && pts[i][0] <= pts[i - 1][0]) {
          errors.push(`${id}: transmission curve not sorted ascending at ${wl} nm`);
        }
        // single-point spike suggesting a parsing error — but only when the
        // two neighbors agree with each other (a real absorption band has
        // sloped shoulders; a lone outlier between two agreeing points is
        // almost always a data error)
        if (i > 0 && i < pts.length - 1) {
          const prev = pts[i - 1][1];
          const next = pts[i + 1][1];
          const neighborAvg = (prev + next) / 2;
          if (Math.abs(prev - next) < 0.05 && Math.abs(t - neighborAvg) > 0.25) {
            warnings.push(
              `${id}: transmission point at ${wl} nm (${t}) deviates sharply from both neighbors — possible parsing error`,
            );
          }
        }
      }
      if (g.transmission.refThicknessMm <= 0) {
        errors.push(`${id}: non-positive reference thickness`);
      }
    }
  }

  return { errors, warnings };
}
