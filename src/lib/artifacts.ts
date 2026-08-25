/**
 * Shapes of the build-time static artifacts (spec §7.1, §9.3).
 * Shared by the exporter (scripts/export.ts) and the client loader.
 */

export const SCALAR_KEYS = [
  'density',
  'n_d',
  'n_e',
  'abbe_d',
  'abbe_e',
  'hardness_knoop',
  'hardness_vickers',
  'fracture_toughness',
  'elastic_modulus',
  'poisson_ratio',
  'cte_n30_70',
  'cte_20_300',
  'transformation_temp_c',
  'trans_450',
  'trans_550',
  'trans_650',
] as const;

export type ScalarKey = (typeof SCALAR_KEYS)[number];

export interface GlassesArtifact {
  version: 1;
  count: number;
  ids: string[];
  names: string[];
  aliases: (string[] | null)[];
  /** index into `manufacturers` per glass */
  mfr: number[];
  manufacturers: { code: string; name: string }[];
  family: (number | null)[];
  families: string[];
  status: (number | null)[];
  statuses: string[];
  /** columnar scalar values; null = unknown (spec §9.3) */
  columns: Record<ScalarKey, (number | null)[]>;
  dispersion: {
    type: (string | null)[];
    coeffs: (number[] | null)[];
    wlMinUm: (number | null)[];
    wlMaxUm: (number | null)[];
  };
  /** 0 = no curve; otherwise the curve's provenance tier (1–5). */
  transmissionTier: number[];
}

export interface PropertyMeta {
  key: ScalarKey;
  label: string;
  unit: string;
  decimals: number;
  min: number | null;
  max: number | null;
  /** number of glasses with a known value */
  coverage: number;
}

export interface GridMeta {
  wlMinNm: number;
  wlMaxNm: number;
  stepNm: number;
  /** byte value meaning "unknown" */
  sentinel: number;
  /** τ = byte / quantMax */
  quantMax: number;
  refThicknessMm: number;
  bytesPerGlass: number;
}

export interface PropertiesArtifact {
  version: 1;
  count: number;
  properties: PropertyMeta[];
  grid: GridMeta;
}

export interface ManifestArtifact {
  schema: 1;
  datasetVersion: string;
  generatedAt: string;
  buildId: string;
  /** top-level artifacts only; per-glass detail files are summarized below */
  artifacts: Record<string, { bytes: number; sha256: string }>;
  details?: { count: number; bytes: number; sha256: string };
}

export interface SourceOut {
  title: string;
  docType: string;
  version?: string;
  publishedDate?: string;
  retrievedDate: string;
  url?: string;
  citation?: string;
}

export interface MeasurementOut {
  key: string;
  label: string;
  value?: number;
  text?: string;
  unit: string;
  conditions?: Record<string, unknown>;
  tier: number;
  notes?: string;
  source: SourceOut;
}

export interface GlassDetail {
  id: string;
  name: string;
  manufacturer: {
    code: string;
    name: string;
    fullName: string;
    country: string;
    websiteUrl: string;
  };
  aliases?: string[];
  productFamily?: string;
  chemicalFamily?: string;
  status?: string;
  description?: string;
  datasheetUrl?: string;
  leadFree?: boolean;
  arsenicFree?: boolean;
  measurements: MeasurementOut[];
  /** values computed from tier 1/2 data at build time (tier 3, spec §4.4) */
  derived: Array<{ key: string; label: string; value: number; unit: string; note: string }>;
  dispersion?: {
    type: string;
    coefficients: number[];
    wlMinUm: number;
    wlMaxUm: number;
    tier: number;
    source: SourceOut;
  };
  transmission?: {
    refThicknessMm: number;
    points: Array<[number, number]>;
    tier: number;
    notes?: string;
    source: SourceOut;
  };
  equivalents: Array<{
    id: string;
    name: string;
    mfr: string;
    matchType: 'exact' | 'near';
    deltaNd: number;
    deltaAbbe: number;
  }>;
  similar: Array<{ id: string; name: string; mfr: string; distance: number }>;
}

export const PROPERTY_LABELS: Record<
  ScalarKey,
  { label: string; short: string; unit: string; decimals: number }
> = {
  density: { label: 'Density', short: 'ρ', unit: 'g/cm³', decimals: 3 },
  n_d: { label: 'n_d', short: 'n_d', unit: '', decimals: 5 },
  n_e: { label: 'n_e', short: 'n_e', unit: '', decimals: 5 },
  abbe_d: { label: 'Abbe v_d', short: 'v_d', unit: '', decimals: 2 },
  abbe_e: { label: 'Abbe v_e', short: 'v_e', unit: '', decimals: 2 },
  hardness_knoop: { label: 'Knoop hardness', short: 'HK', unit: 'HK', decimals: 0 },
  hardness_vickers: { label: 'Vickers hardness', short: 'HV', unit: 'HV', decimals: 0 },
  fracture_toughness: { label: 'Fracture toughness K_IC', short: 'K_IC', unit: 'MPa·m^0.5', decimals: 2 },
  elastic_modulus: { label: "Young's modulus E", short: 'E', unit: 'GPa', decimals: 1 },
  poisson_ratio: { label: "Poisson's ratio ν", short: 'ν', unit: '', decimals: 3 },
  cte_n30_70: { label: 'CTE α(−30/+70 °C)', short: 'α −30/70', unit: '10⁻⁶/K', decimals: 2 },
  cte_20_300: { label: 'CTE α(20/300 °C)', short: 'α 20/300', unit: '10⁻⁶/K', decimals: 2 },
  transformation_temp_c: { label: 'Transformation temp T_g', short: 'T_g', unit: '°C', decimals: 0 },
  trans_450: { label: 'τ_i 450 nm / 10 mm', short: 'τ 450', unit: '%', decimals: 1 },
  trans_550: { label: 'τ_i 550 nm / 10 mm', short: 'τ 550', unit: '%', decimals: 1 },
  trans_650: { label: 'τ_i 650 nm / 10 mm', short: 'τ 650', unit: '%', decimals: 1 },
};
