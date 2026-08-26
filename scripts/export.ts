/**
 * Build-time exporter (spec §7.1, §9.3).
 *
 * Reads the curated seed data, validates it (§8.2), canonicalizes
 * measurements into the filter projection (§4.3), and writes the static
 * artifacts the client consumes:
 *
 *   public/data/manifest.json
 *   public/data/glasses.json          columnar filter corpus
 *   public/data/properties.json       property metadata driving the filter UI
 *   public/data/sources.json
 *   public/data/transmission-grid.bin quantized Uint8 grid, 250–2500 nm / 10 nm
 *   public/data/glass/{id}.json       per-glass detail with full provenance
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { manufacturers, sources, glassId } from '../data/index';
import type { SeedGlass, SeedMeasurement, SeedSource } from '../data/types';
import { validateSeed } from './validate';
import { buildGlassList } from './ingest-agf';
import { buildMatwebGlasses } from './ingest-matweb';
import {
  computeReferenceLines,
  type DispersionFormula,
} from '../src/physics/dispersion';
import {
  interpolateCurve,
  rescaleTransmittance,
  type CurvePoint,
} from '../src/physics/transmission';
import {
  SCALAR_KEYS,
  PROPERTY_LABELS,
  type GlassesArtifact,
  type PropertiesArtifact,
  type ManifestArtifact,
  type GlassDetail,
  type MeasurementOut,
  type ScalarKey,
  type SourceOut,
  type GridMeta,
} from '../src/lib/artifacts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'data');
const RAW = path.join(ROOT, 'data', 'raw');
const DATASET_VERSION = '0.2.0-agf';

const GRID: GridMeta = {
  wlMinNm: 250,
  wlMaxNm: 2500,
  stepNm: 10,
  sentinel: 255,
  quantMax: 254,
  refThicknessMm: 10,
  bytesPerGlass: (2500 - 250) / 10 + 1,
};

/** Max tier admitted into the filter projection (§4.4: tier 5 excluded). */
const FILTER_TIER_MAX = 4;

/** All source documents; ingestion steps append to this before export runs. */
const allSources: SeedSource[] = [...sources];
const sourceByRef = new Map<string, SeedSource>(allSources.map((s) => [s.ref, s]));

function sourceOut(ref: string): SourceOut {
  const s = sourceByRef.get(ref);
  if (!s) throw new Error(`unknown source ref '${ref}'`);
  const out: SourceOut = {
    title: s.title,
    docType: s.docType,
    retrievedDate: s.retrievedDate,
  };
  if (s.version) out.version = s.version;
  if (s.publishedDate) out.publishedDate = s.publishedDate;
  if (s.url) out.url = s.url;
  if (s.citation) out.citation = s.citation;
  return out;
}

/**
 * Canonicalization (§4.3): among candidate measurements pick by
 * (1) lowest tier, (2) most recent published date, (3) lowest position.
 * Tier > FILTER_TIER_MAX never enters the projection.
 */
function pick(candidates: SeedMeasurement[]): SeedMeasurement | null {
  const eligible = candidates.filter(
    (m) => m.tier <= FILTER_TIER_MAX && m.value !== undefined,
  );
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    const da = sourceByRef.get(a.source)?.publishedDate ?? '';
    const db = sourceByRef.get(b.source)?.publishedDate ?? '';
    if (da !== db) return db.localeCompare(da);
    return 0;
  });
  return eligible[0];
}

function cteInRange(m: SeedMeasurement, min: number, max: number): boolean {
  return (
    m.key === 'cte' &&
    m.conditions?.temp_min_c === min &&
    m.conditions?.temp_max_c === max
  );
}

interface CanonicalGlass {
  id: string;
  seed: SeedGlass;
  scalars: Partial<Record<ScalarKey, number>>;
  derived: GlassDetail['derived'];
  formula: DispersionFormula | null;
}

function canonicalize(g: SeedGlass): CanonicalGlass {
  const scalars: Partial<Record<ScalarKey, number>> = {};
  const derived: GlassDetail['derived'] = [];

  const byKey = (k: string) => g.props.filter((m) => m.key === k);

  const simple: Array<[ScalarKey, string]> = [
    ['density', 'density'],
    ['hardness_knoop', 'hardness_knoop'],
    ['hardness_vickers', 'hardness_vickers'],
    ['fracture_toughness', 'fracture_toughness'],
    ['elastic_modulus', 'elastic_modulus'],
    ['poisson_ratio', 'poisson_ratio'],
    ['transformation_temp_c', 'transformation_temp'],
    ['abbe_d', 'abbe_d'],
    ['abbe_e', 'abbe_e'],
  ];
  for (const [col, key] of simple) {
    const m = pick(byKey(key));
    if (m?.value !== undefined) scalars[col] = m.value;
  }

  // Spot transmission columns: τ_i at 10 mm at 450/550/650 nm, computed from
  // the full-precision curve (not the quantized grid). If the curve doesn't
  // cover the exact wavelength (e.g. it is sampled from 440 nm, or its
  // measured range starts just past the target), fall back to the nearest
  // covered wavelength within ±10 nm. Tier-5 (estimated) curves stay out of
  // the filter projection per §4.4.
  const tr = g.transmission;
  if (tr && tr.tier <= FILTER_TIER_MAX) {
    const points: CurvePoint[] = tr.points.map(([wl_nm, t]) => ({ wl_nm, t }));
    const spot = (targetNm: number): number | null => {
      for (const off of [0, -5, 5, -10, 10]) {
        const tau = interpolateCurve(points, targetNm + off, { maxGapNm: 400 });
        if (tau !== null) {
          return rescaleTransmittance(tau, tr.refThicknessMm, 10) * 100;
        }
      }
      return null;
    };
    const t450 = spot(450);
    if (t450 !== null) scalars.trans_450 = t450;
    const t550 = spot(550);
    if (t550 !== null) scalars.trans_550 = t550;
    const t650 = spot(650);
    if (t650 !== null) scalars.trans_650 = t650;
  }

  const cteAll = byKey('cte');
  const cteA = pick(cteAll.filter((m) => cteInRange(m, -30, 70)));
  if (cteA?.value !== undefined) scalars.cte_n30_70 = cteA.value;
  const cteB = pick(cteAll.filter((m) => cteInRange(m, 20, 300)));
  if (cteB?.value !== undefined) scalars.cte_20_300 = cteB.value;

  // n_d / n_e: tabulated values at (or within 0.05 nm of) the d / e lines
  // win; otherwise computed from the dispersion formula (tier 3). The 0.05 nm
  // tolerance admits catalog rounding like "587.6 nm" (Δn < 1e-5) but never a
  // different spectral line.
  const riAll = byKey('refractive_index');
  const ndTab = pick(
    riAll.filter((m) => Math.abs(Number(m.conditions?.wavelength_nm) - 587.5618) < 0.05),
  );
  const neTab = pick(
    riAll.filter((m) => Math.abs(Number(m.conditions?.wavelength_nm) - 546.074) < 0.05),
  );
  const formula: DispersionFormula | null =
    g.dispersion && g.dispersion.tier <= FILTER_TIER_MAX
      ? {
          type: g.dispersion.type,
          coefficients: g.dispersion.coefficients,
          wlMinUm: g.dispersion.wlMinUm,
          wlMaxUm: g.dispersion.wlMaxUm,
        }
      : null;
  const lines = formula ? computeReferenceLines(formula) : null;

  if (ndTab?.value !== undefined) scalars.n_d = ndTab.value;
  else if (lines?.n_d != null) {
    scalars.n_d = lines.n_d;
    derived.push({
      key: 'n_d',
      label: PROPERTY_LABELS.n_d.label,
      value: lines.n_d,
      unit: '',
      note: 'Computed from the dispersion formula at 587.5618 nm.',
    });
  }
  if (neTab?.value !== undefined) scalars.n_e = neTab.value;
  else if (lines?.n_e != null) {
    scalars.n_e = lines.n_e;
    derived.push({
      key: 'n_e',
      label: PROPERTY_LABELS.n_e.label,
      value: lines.n_e,
      unit: '',
      note: 'Computed from the dispersion formula at 546.074 nm.',
    });
  }
  if (scalars.abbe_d === undefined && lines?.abbe_d != null) {
    scalars.abbe_d = lines.abbe_d;
    derived.push({
      key: 'abbe_d',
      label: PROPERTY_LABELS.abbe_d.label,
      value: lines.abbe_d,
      unit: '',
      note: 'Computed as (n_d − 1)/(n_F − n_C) from the dispersion formula.',
    });
  }
  if (scalars.abbe_e === undefined && lines?.abbe_e != null) {
    scalars.abbe_e = lines.abbe_e;
    derived.push({
      key: 'abbe_e',
      label: PROPERTY_LABELS.abbe_e.label,
      value: lines.abbe_e,
      unit: '',
      note: 'Computed as (n_e − 1)/(n_F′ − n_C′) from the dispersion formula.',
    });
  }

  return { id: glassId(g), seed: g, scalars, derived, formula };
}

function buildTransmissionGrid(canon: CanonicalGlass[]): Uint8Array {
  const buf = new Uint8Array(canon.length * GRID.bytesPerGlass).fill(GRID.sentinel);
  canon.forEach((c, gi) => {
    const tr = c.seed.transmission;
    if (!tr || tr.tier > FILTER_TIER_MAX) return; // tier 5 stays out of the filter grid
    const points: CurvePoint[] = tr.points.map(([wl_nm, t]) => ({ wl_nm, t }));
    for (let k = 0; k < GRID.bytesPerGlass; k++) {
      const wl = GRID.wlMinNm + k * GRID.stepNm;
      const tau = interpolateCurve(points, wl, { maxGapNm: 400 });
      if (tau === null) continue; // outside measured range → unknown, never zero
      const at10 = rescaleTransmittance(tau, tr.refThicknessMm, GRID.refThicknessMm);
      buf[gi * GRID.bytesPerGlass + k] = Math.max(
        0,
        Math.min(GRID.quantMax, Math.round(at10 * GRID.quantMax)),
      );
    }
  });
  return buf;
}

const EXTRA_LABELS: Record<string, string> = {
  climatic_resistance: 'Climatic resistance CR',
  stain_resistance: 'Stain resistance FR',
  acid_resistance: 'Acid resistance SR',
  alkali_resistance: 'Alkali resistance AR',
  phosphate_resistance: 'Phosphate resistance PR',
  shear_modulus: 'Shear modulus G',
  softening_point: 'Softening point',
  annealing_point: 'Annealing point',
  strain_point: 'Strain point',
  thermal_conductivity: 'Thermal conductivity',
  specific_heat: 'Specific heat',
  stress_optical_coefficient: 'Stress-optical coefficient',
};

function measurementOut(m: SeedMeasurement): MeasurementOut {
  const label =
    m.key === 'refractive_index'
      ? `n @ ${Number(m.conditions?.wavelength_nm).toFixed(1)} nm`
      : m.key === 'cte'
        ? `CTE α(${m.conditions?.temp_min_c}/${m.conditions?.temp_max_c} °C)`
        : EXTRA_LABELS[m.key] ??
          ((PROPERTY_LABELS as Record<string, { label: string }>)[
            m.key === 'transformation_temp' ? 'transformation_temp_c' : m.key
          ]?.label ??
            m.key);
  const out: MeasurementOut = {
    key: m.key,
    label,
    unit: m.unit,
    tier: m.tier,
    source: sourceOut(m.source),
  };
  if (m.value !== undefined) out.value = m.value;
  if (m.text !== undefined) out.text = m.text;
  if (m.conditions) out.conditions = m.conditions;
  if (m.notes) out.notes = m.notes;
  return out;
}

interface Equivalent {
  id: string;
  name: string;
  mfr: string;
  matchType: 'exact' | 'near';
  deltaNd: number;
  deltaAbbe: number;
}

function computeEquivalents(canon: CanonicalGlass[]): Map<string, Equivalent[]> {
  const map = new Map<string, Equivalent[]>();
  for (const a of canon) {
    const list: Equivalent[] = [];
    const aNd = a.scalars.n_d;
    const aAbbe = a.scalars.abbe_d;
    if (aNd === undefined || aAbbe === undefined) {
      map.set(a.id, list);
      continue;
    }
    for (const b of canon) {
      if (b.id === a.id || b.seed.mfr === a.seed.mfr) continue;
      const bNd = b.scalars.n_d;
      const bAbbe = b.scalars.abbe_d;
      if (bNd === undefined || bAbbe === undefined) continue;
      const dNd = Math.abs(aNd - bNd);
      const dAbbe = Math.abs(aAbbe - bAbbe);
      let matchType: 'exact' | 'near' | null = null;
      if (dNd <= 0.0005 && dAbbe <= 0.2) matchType = 'exact';
      else if (dNd <= 0.005 && dAbbe <= 1.0) matchType = 'near';
      if (matchType) {
        list.push({
          id: b.id,
          name: b.seed.name,
          mfr: b.seed.mfr,
          matchType,
          deltaNd: +(bNd - aNd).toFixed(5),
          deltaAbbe: +(bAbbe - aAbbe).toFixed(2),
        });
      }
    }
    list.sort((x, y) => Math.abs(x.deltaNd) - Math.abs(y.deltaNd));
    // exact matches first, capped for the UI
    list.sort((x, y) =>
      x.matchType === y.matchType ? 0 : x.matchType === 'exact' ? -1 : 1,
    );
    map.set(a.id, list.slice(0, 8));
  }
  return map;
}

/** Nearest neighbors in z-scored (n_d, v_d, density) space (§6.2). */
function computeSimilar(canon: CanonicalGlass[]): Map<string, GlassDetail['similar']> {
  const dims: ScalarKey[] = ['n_d', 'abbe_d', 'density'];
  const stats = dims.map((k) => {
    const vals = canon.map((c) => c.scalars[k]).filter((v): v is number => v !== undefined);
    const mean = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);
    const sd =
      Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, vals.length)) || 1;
    return { mean, sd };
  });
  const map = new Map<string, GlassDetail['similar']>();
  for (const a of canon) {
    const dists: Array<{ id: string; name: string; mfr: string; distance: number }> = [];
    for (const b of canon) {
      if (b.id === a.id) continue;
      let d2 = 0;
      let shared = 0;
      dims.forEach((k, i) => {
        const av = a.scalars[k];
        const bv = b.scalars[k];
        if (av !== undefined && bv !== undefined) {
          const z = (av - bv) / stats[i].sd;
          d2 += z * z;
          shared++;
        }
      });
      if (shared >= 2) {
        dists.push({
          id: b.id,
          name: b.seed.name,
          mfr: b.seed.mfr,
          distance: +Math.sqrt(d2 / shared).toFixed(4),
        });
      }
    }
    dists.sort((x, y) => x.distance - y.distance);
    map.set(a.id, dists.slice(0, 5));
  }
  return map;
}

function sha256(buf: Buffer | Uint8Array | string): string {
  return createHash('sha256').update(buf).digest('hex');
}

function main() {
  // 1. ingest: archived AGF catalogs merged with hand-curated seeds (§8.1),
  //    plus the MatWeb datasheet extractions for Corning specialty glasses
  const ingest = buildGlassList(RAW);
  for (const line of ingest.report) console.log(`INGEST ${line}`);
  const matweb = buildMatwebGlasses(path.join(RAW, 'matweb-corning.json'));
  for (const line of matweb.report) console.log(`INGEST ${line}`);
  for (const s of matweb.sources) {
    allSources.push(s);
    sourceByRef.set(s.ref, s);
  }
  ingest.glasses.push(...matweb.glasses);

  // 2. validate (§8.2). Policy: a failing record is REJECTED with a report,
  //    not silently kept and not allowed to abort the whole catalog — unless
  //    the failure rate suggests a parser/format problem.
  const report = validateSeed(ingest.glasses, allSources);
  const maxWarn = 25;
  report.warnings.slice(0, maxWarn).forEach((w) => console.warn(`WARN  ${w}`));
  if (report.warnings.length > maxWarn) {
    console.warn(`WARN  … ${report.warnings.length - maxWarn} further warnings suppressed`);
  }
  // every per-glass error message starts with "<mfr>:<name>: "
  const badGlasses = new Set<string>();
  for (const e of report.errors) {
    const m = /^([a-z]+:[^:]+): /.exec(e);
    if (m) badGlasses.add(m[1]);
    console.error(`REJECT ${e}`);
  }
  const glasses0 = ingest.glasses.filter((g) => !badGlasses.has(`${g.mfr}:${g.name}`));
  const dropped = ingest.glasses.length - glasses0.length;
  if (dropped > 0) {
    console.error(`Rejected ${dropped} glass(es) with validation errors (kept ${glasses0.length}).`);
  }
  if (glasses0.length === 0 || dropped / ingest.glasses.length > 0.1) {
    console.error('Export aborted: rejection rate too high — probable parser or format problem.');
    process.exit(1);
  }

  // 3. canonicalize
  const canon = glasses0.map(canonicalize);
  canon.sort((a, b) =>
    a.seed.mfr === b.seed.mfr
      ? a.seed.name.localeCompare(b.seed.name)
      : a.seed.mfr.localeCompare(b.seed.mfr),
  );

  // 3. columnar corpus
  const mfrList = manufacturers.map((m) => ({ code: m.code, name: m.name }));
  const mfrIndex = new Map(mfrList.map((m, i) => [m.code, i]));
  const families: string[] = [];
  const familyIndex = new Map<string, number>();
  const statuses: string[] = [];
  const statusIndex = new Map<string, number>();
  const intern = (v: string | undefined, list: string[], idx: Map<string, number>) => {
    if (v === undefined) return null;
    let i = idx.get(v);
    if (i === undefined) {
      i = list.length;
      list.push(v);
      idx.set(v, i);
    }
    return i;
  };

  const columns = Object.fromEntries(
    SCALAR_KEYS.map((k) => [k, [] as (number | null)[]]),
  ) as GlassesArtifact['columns'];

  const glasses: GlassesArtifact = {
    version: 1,
    count: canon.length,
    ids: [],
    names: [],
    aliases: [],
    mfr: [],
    manufacturers: mfrList,
    family: [],
    families,
    status: [],
    statuses,
    columns,
    dispersion: { type: [], coeffs: [], wlMinUm: [], wlMaxUm: [] },
    transmissionTier: [],
  };

  for (const c of canon) {
    glasses.ids.push(c.id);
    glasses.names.push(c.seed.name);
    glasses.aliases.push(c.seed.aliases ?? null);
    glasses.mfr.push(mfrIndex.get(c.seed.mfr)!);
    glasses.family.push(intern(c.seed.chemicalFamily, families, familyIndex));
    glasses.status.push(intern(c.seed.status, statuses, statusIndex));
    for (const k of SCALAR_KEYS) {
      const v = c.scalars[k];
      columns[k].push(v === undefined ? null : +v.toFixed(6));
    }
    if (c.formula) {
      glasses.dispersion.type.push(c.formula.type);
      glasses.dispersion.coeffs.push(c.formula.coefficients);
      glasses.dispersion.wlMinUm.push(c.formula.wlMinUm);
      glasses.dispersion.wlMaxUm.push(c.formula.wlMaxUm);
    } else {
      glasses.dispersion.type.push(null);
      glasses.dispersion.coeffs.push(null);
      glasses.dispersion.wlMinUm.push(null);
      glasses.dispersion.wlMaxUm.push(null);
    }
    glasses.transmissionTier.push(c.seed.transmission?.tier ?? 0);
  }

  // 4. transmission grid
  const grid = buildTransmissionGrid(canon);

  // 5. property metadata
  const properties: PropertiesArtifact = {
    version: 1,
    count: canon.length,
    properties: SCALAR_KEYS.map((k) => {
      const vals = columns[k].filter((v): v is number => v !== null);
      return {
        key: k,
        ...PROPERTY_LABELS[k],
        min: vals.length ? Math.min(...vals) : null,
        max: vals.length ? Math.max(...vals) : null,
        coverage: vals.length,
      };
    }),
    grid: GRID,
  };

  // 6. per-glass details
  const equivalents = computeEquivalents(canon);
  const similar = computeSimilar(canon);
  const mfrByCode = new Map(manufacturers.map((m) => [m.code, m]));
  const details: GlassDetail[] = canon.map((c) => {
    const m = mfrByCode.get(c.seed.mfr)!;
    const d: GlassDetail = {
      id: c.id,
      name: c.seed.name,
      manufacturer: {
        code: m.code,
        name: m.name,
        fullName: m.fullName,
        country: m.country,
        websiteUrl: m.websiteUrl,
      },
      measurements: c.seed.props.map(measurementOut),
      derived: c.derived.map((x) => ({ ...x, value: +x.value.toFixed(6) })),
      equivalents: equivalents.get(c.id) ?? [],
      similar: similar.get(c.id) ?? [],
    };
    if (c.seed.aliases) d.aliases = c.seed.aliases;
    if (c.seed.productFamily) d.productFamily = c.seed.productFamily;
    if (c.seed.chemicalFamily) d.chemicalFamily = c.seed.chemicalFamily;
    if (c.seed.status) d.status = c.seed.status;
    if (c.seed.description) d.description = c.seed.description;
    if (c.seed.datasheetUrl) d.datasheetUrl = c.seed.datasheetUrl;
    if (c.seed.leadFree !== undefined) d.leadFree = c.seed.leadFree;
    if (c.seed.arsenicFree !== undefined) d.arsenicFree = c.seed.arsenicFree;
    if (c.seed.dispersion) {
      d.dispersion = {
        type: c.seed.dispersion.type,
        coefficients: c.seed.dispersion.coefficients,
        wlMinUm: c.seed.dispersion.wlMinUm,
        wlMaxUm: c.seed.dispersion.wlMaxUm,
        tier: c.seed.dispersion.tier,
        source: sourceOut(c.seed.dispersion.source),
      };
    }
    if (c.seed.transmission) {
      d.transmission = {
        refThicknessMm: c.seed.transmission.refThicknessMm,
        points: c.seed.transmission.points,
        tier: c.seed.transmission.tier,
        source: sourceOut(c.seed.transmission.source),
      };
      if (c.seed.transmission.notes) d.transmission.notes = c.seed.transmission.notes;
    }
    return d;
  });

  // 7. write everything
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'glass'), { recursive: true });

  const artifacts: ManifestArtifact['artifacts'] = {};
  const writeJson = (rel: string, obj: unknown): { bytes: number; sha256: string } => {
    const body = JSON.stringify(obj);
    fs.writeFileSync(path.join(OUT, rel), body);
    const entry = { bytes: Buffer.byteLength(body), sha256: sha256(body) };
    return entry;
  };

  artifacts['glasses.json'] = writeJson('glasses.json', glasses);
  artifacts['properties.json'] = writeJson('properties.json', properties);
  artifacts['sources.json'] = writeJson('sources.json', {
    version: 1,
    sources: allSources.map((s) => sourceOut(s.ref)),
  });
  let detailBytes = 0;
  const detailHashes: string[] = [];
  for (const d of details) {
    const e = writeJson(path.join('glass', `${d.id.replace(':', '--')}.json`), d);
    detailBytes += e.bytes;
    detailHashes.push(e.sha256);
  }
  fs.writeFileSync(path.join(OUT, 'transmission-grid.bin'), grid);
  artifacts['transmission-grid.bin'] = { bytes: grid.byteLength, sha256: sha256(grid) };

  const detailsSummary = {
    count: details.length,
    bytes: detailBytes,
    sha256: sha256(detailHashes.join('')),
  };
  const manifest: ManifestArtifact = {
    schema: 1,
    datasetVersion: DATASET_VERSION,
    generatedAt: new Date().toISOString(),
    buildId: sha256(
      Object.values(artifacts).map((a) => a.sha256).join('') + detailsSummary.sha256,
    ).slice(0, 12),
    artifacts,
    details: detailsSummary,
  };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

  const coreBytes = Object.values(artifacts).reduce((s, a) => s + a.bytes, 0);
  console.log(
    `Exported ${canon.length} glasses → public/data: core artifacts ${(coreBytes / 1024).toFixed(1)} KB raw, ${detailsSummary.count} detail files ${(detailBytes / 1024).toFixed(1)} KB raw (pre-gzip)`,
  );
  if (report.warnings.length) {
    console.log(`${report.warnings.length} validation warning(s) above.`);
  }
}

main();
