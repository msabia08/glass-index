/**
 * Seed-data types (spec §4).
 *
 * These TypeScript modules are the current curation store. They play the role
 * of the Postgres measurement tables in §4.2: full conditions and provenance
 * per value, canonicalized into the filter projection only at export time.
 * When the ingestion pipeline (§8) lands, these records migrate 1:1 into
 * `property_measurement` / `dispersion_formula` / `transmission_curve`.
 */

export type ManufacturerCode =
  | 'schott'
  | 'hoya'
  | 'ohara'
  | 'cdgm'
  | 'corning'
  | 'agc';

/** Provenance tiers, spec §4.4. */
export type Tier = 1 | 2 | 3 | 4 | 5;

export interface SeedManufacturer {
  code: ManufacturerCode;
  name: string;
  fullName: string;
  country: string;
  websiteUrl: string;
}

export interface SeedSource {
  /** Stable reference key used by measurements. */
  ref: string;
  manufacturer?: ManufacturerCode;
  title: string;
  docType: 'datasheet' | 'catalog' | 'agf' | 'literature' | 'derived';
  version?: string;
  publishedDate?: string;
  retrievedDate: string;
  url?: string;
  citation?: string;
}

/**
 * Property keys. Conditions required per key (spec §3):
 *  - refractive_index: { wavelength_nm } required
 *  - cte:              { temp_min_c, temp_max_c } required
 *  - hardness_knoop / hardness_vickers: { load_kgf, dwell_s } expected
 *  - fracture_toughness: { method } required
 */
export type PropertyKey =
  | 'density'
  | 'refractive_index'
  | 'abbe_d'
  | 'abbe_e'
  | 'hardness_knoop'
  | 'hardness_vickers'
  | 'fracture_toughness'
  | 'elastic_modulus'
  | 'shear_modulus'
  | 'poisson_ratio'
  | 'cte'
  | 'transformation_temp'
  | 'softening_point'
  | 'annealing_point'
  | 'strain_point'
  | 'thermal_conductivity'
  | 'specific_heat'
  | 'stress_optical_coefficient'
  | 'climatic_resistance'
  | 'stain_resistance'
  | 'acid_resistance'
  | 'alkali_resistance'
  | 'phosphate_resistance';

export interface SeedMeasurement {
  key: PropertyKey;
  value?: number;
  text?: string; // class-type values, e.g. chemical resistance 'CR 1'
  unit: string;
  conditions?: Record<string, unknown>;
  source: string; // SeedSource.ref
  tier: Tier;
  notes?: string;
}

export interface SeedDispersion {
  type: 'sellmeier1' | 'schott';
  coefficients: number[];
  wlMinUm: number;
  wlMaxUm: number;
  source: string;
  tier: Tier;
}

export interface SeedTransmission {
  refThicknessMm: number;
  /** [wavelength_nm, internal transmittance 0..1], sorted ascending. */
  points: Array<[number, number]>;
  source: string;
  tier: Tier;
  notes?: string;
}

export type GlassStatus = 'preferred' | 'standard' | 'inquiry' | 'obsolete';

export interface SeedGlass {
  mfr: ManufacturerCode;
  name: string;
  aliases?: string[];
  productFamily?: string;
  chemicalFamily?: string;
  status?: GlassStatus;
  description?: string;
  datasheetUrl?: string;
  leadFree?: boolean;
  arsenicFree?: boolean;
  props: SeedMeasurement[];
  dispersion?: SeedDispersion;
  transmission?: SeedTransmission;
}

/* ---------- small builder helpers to keep glass files readable ---------- */

export const density = (
  value: number,
  source: string,
  tier: Tier = 2,
): SeedMeasurement => ({ key: 'density', value, unit: 'g/cm3', source, tier });

/** Tabulated n_d at the helium d line. */
export const nd = (
  value: number,
  source: string,
  tier: Tier = 2,
): SeedMeasurement => ({
  key: 'refractive_index',
  value,
  unit: '',
  conditions: { wavelength_nm: 587.5618, temp_c: 20 },
  source,
  tier,
});

export const abbeD = (
  value: number,
  source: string,
  tier: Tier = 2,
): SeedMeasurement => ({ key: 'abbe_d', value, unit: '', source, tier });

export const knoop = (
  value: number,
  source: string,
  tier: Tier = 2,
  loadKgf = 0.1,
  dwellS = 20,
): SeedMeasurement => ({
  key: 'hardness_knoop',
  value,
  unit: 'HK',
  conditions: { load_kgf: loadKgf, dwell_s: dwellS },
  source,
  tier,
});

export const vickers = (
  value: number,
  source: string,
  tier: Tier = 2,
  loadKgf = 0.2,
  notes?: string,
): SeedMeasurement => ({
  key: 'hardness_vickers',
  value,
  unit: 'HV',
  conditions: { load_kgf: loadKgf },
  source,
  tier,
  notes,
});

export const kic = (
  value: number,
  method: string,
  source: string,
  tier: Tier = 4,
): SeedMeasurement => ({
  key: 'fracture_toughness',
  value,
  unit: 'MPa*m^0.5',
  conditions: { method, environment: 'ambient' },
  source,
  tier,
});

export const modulus = (
  value: number,
  source: string,
  tier: Tier = 2,
): SeedMeasurement => ({
  key: 'elastic_modulus',
  value,
  unit: 'GPa',
  source,
  tier,
});

export const poisson = (
  value: number,
  source: string,
  tier: Tier = 2,
): SeedMeasurement => ({ key: 'poisson_ratio', value, unit: '', source, tier });

export const cte = (
  value: number,
  tempMinC: number,
  tempMaxC: number,
  source: string,
  tier: Tier = 2,
): SeedMeasurement => ({
  key: 'cte',
  value,
  unit: '1e-6/K',
  conditions: { temp_min_c: tempMinC, temp_max_c: tempMaxC },
  source,
  tier,
});

export const tg = (
  value: number,
  source: string,
  tier: Tier = 2,
): SeedMeasurement => ({
  key: 'transformation_temp',
  value,
  unit: 'degC',
  source,
  tier,
});
