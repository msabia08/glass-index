/**
 * MatWeb datasheet ingestion for Corning ophthalmic/specialty glasses.
 *
 * Input: data/raw/matweb-corning.json — structured extraction of the
 * user-archived MatWeb PDF printouts in corning_glasses/ (each record was
 * extracted verbatim from one PDF; the PDFs are the archived source
 * documents per §8.1).
 *
 * Policy:
 *  - Only sheets credited to Corning are ingested under the `corning`
 *    manufacturer; third-party sheets in the folder (Accuratus, Astro Met,
 *    Aremco, Advanced Ceramics, CeramTec, generic entries) are skipped with
 *    a report — attributing them to Corning would be wrong.
 *  - MatWeb is a third-party compilation → tier 4, one source per document.
 *  - CTE values printed WITHOUT a temperature range are NOT stored as
 *    measurements (§3.7); they are surfaced in the description instead.
 *  - A strain point ≥ softening point is a data-entry error → dropped.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { SeedGlass, SeedMeasurement, SeedSource, Tier } from '../data/types';

interface MatwebRecord {
  file: string;
  title?: string;
  matwebUrl?: string;
  matwebCode?: string;
  providedBy?: string;
  materialNotes?: string;
  density?: number;
  cte?: Array<{ value: number; tMinC: number | null; tMaxC: number | null }>;
  softeningC?: number;
  annealingC?: number;
  strainC?: number;
  tgC?: number;
  maxServiceC?: number;
  refractiveIndex?: Array<{ value: number; wavelengthNm: number | null; line?: string }>;
  abbe?: Array<{ value: number; type?: string }>;
  knoop?: { value: number; loadG: number | null };
  vickers?: { value: number; loadG: number | null };
  youngsGpa?: number;
  shearGpa?: number;
  poisson?: number;
  fractureToughness?: { value: number; method?: string | null };
  thermalConductivityWmK?: number;
  specificHeatJgK?: number;
  transmissionSummary?: string;
  color?: string;
  anomalies?: string;
}

/** file basename → product identity. Only files listed here are ingested. */
const CORNING_SHEETS: Record<
  string,
  { name: string; family: string; productFamily: string; aliases?: string[]; skip?: string }
> = {
  'Corning 0159 Lead Barium Crushed_Powdered Glass.pdf': {
    name: '0159',
    family: 'lead barium',
    productFamily: 'glass frit',
  },
  'Corning 0211 Zinc Borosilicate Glass.pdf': {
    name: '0211 Microsheet',
    family: 'alkali-reduced borosilicate',
    productFamily: 'thin technical glass',
    skip: 'duplicate of the existing 0211 Microsheet record',
  },
  'Corning 1.6 _ 41 BLANC TC Medium index glass, Chemtemperable.pdf': {
    name: '1.6/41 BLANC TC',
    family: 'ophthalmic crown',
    productFamily: 'ophthalmic glass',
  },
  'Corning 1.7 _ 35 BLANC High index glass.pdf': {
    name: '1.7/35 BLANC',
    family: 'ophthalmic crown',
    productFamily: 'ophthalmic glass',
  },
  'Corning 1.7 _ 42 BLANC High index glass, low dispersion.pdf': {
    name: '1.7/42 BLANC',
    family: 'ophthalmic crown',
    productFamily: 'ophthalmic glass',
  },
  'Corning 1.8 _ 35 BLANC High Index glass.pdf': {
    name: '1.8/35 BLANC',
    family: 'ophthalmic crown',
    productFamily: 'ophthalmic glass',
  },
  'Corning 1.9 _ 31 Blanc Very high Index glass.pdf': {
    name: '1.9/31 BLANC',
    family: 'ophthalmic crown',
    productFamily: 'ophthalmic glass',
  },
  'Corning B 17 Tinted Optical Glass.pdf': {
    name: 'B 17',
    family: 'tinted ophthalmic',
    productFamily: 'ophthalmic glass',
  },
  'Corning B 50 Tinted Optical Glass.pdf': {
    name: 'B 50',
    family: 'tinted ophthalmic',
    productFamily: 'ophthalmic glass',
  },
  'Corning Ba PC 588 Photochromic Barium Glass, Code 8082.pdf': {
    name: 'Ba PC 588',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
    aliases: ['8082'],
  },
  'Corning Ba PC 617 Photochromic Barium Glass, Code 8083.pdf': {
    name: 'Ba PC 617',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
    aliases: ['8083'],
  },
  'Corning Ba PC 653 Photochromic Barium Glass, Code 8087.pdf': {
    name: 'Ba PC 653',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
    aliases: ['8087'],
  },
  'Corning Ba PC 701 Photochromic Barium Glass, Code 8088.pdf': {
    name: 'Ba PC 701',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
    aliases: ['8088'],
  },
  'Corning Ba PC 750 Photochromic Barium Glass, Code 8218.pdf': {
    name: 'Ba PC 750',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
    aliases: ['8218'],
  },
  'Corning DICHROFIL 25 TC Tinted Optical Glass.pdf': {
    name: 'DICHROFIL 25 TC',
    family: 'tinted ophthalmic',
    productFamily: 'ophthalmic glass',
  },
  'Corning FUMO 15 Tinted Optical Glass.pdf': {
    name: 'FUMO 15',
    family: 'tinted ophthalmic',
    productFamily: 'ophthalmic glass',
  },
  'Corning FUSIBLE PHOTOBROWN EXTRA ™ Photochromic crown glass.pdf': {
    name: 'FUSIBLE PHOTOBROWN EXTRA',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
  'Corning FUSIBLE PHOTOGRAY 16 Photochromic crown glass.pdf': {
    name: 'FUSIBLE PHOTOGRAY 16',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
  'Corning FUSIBLE PHOTOGRAY EXTRA ™ Photochromic crown glass.pdf': {
    name: 'FUSIBLE PHOTOGRAY EXTRA',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
  'Corning FUSIBLE PHOTOGRAY THIN&DARK ™ Wide range photochromic glass for thin lenses.pdf': {
    name: 'FUSIBLE PHOTOGRAY THIN & DARK',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
  'Corning G 50 Tinted Optical Glass.pdf': {
    name: 'G 50',
    family: 'tinted ophthalmic',
    productFamily: 'ophthalmic glass',
  },
  'Corning GREY 17 Tinted Optical Glass.pdf': {
    name: 'GREY 17',
    family: 'tinted ophthalmic',
    productFamily: 'ophthalmic glass',
  },
  'Corning GX 15 Tinted Optical Glass.pdf': {
    name: 'GX 15',
    family: 'tinted ophthalmic',
    productFamily: 'ophthalmic glass',
  },
  'Corning LXP GREEN Tinted Optical Glass.pdf': {
    name: 'LXP GREEN',
    family: 'tinted ophthalmic',
    productFamily: 'ophthalmic glass',
  },
  'Corning N-BX 15 Tinted Optical Glass.pdf': {
    name: 'N-BX 15',
    family: 'tinted ophthalmic',
    productFamily: 'ophthalmic glass',
  },
  'Corning PHOTOBROWN 16_45 High index photochromic crown glass.pdf': {
    name: 'PHOTOBROWN 16/45',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
  'Corning PHOTOBROWN EXTRA™ Photochromic crown glass_.pdf': {
    name: 'PHOTOBROWN EXTRA',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
  'Corning PHOTOGRAY 16 High Index Photochromic crown glass.pdf': {
    name: 'PHOTOGRAY 16',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
  'Corning PHOTOGRAY EXTRA™ Photochromic crown glass_.pdf': {
    name: 'PHOTOGRAY EXTRA',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
  'Corning PHOTOGRAY THIN & DARK™ Wide range photochromic glass for thin lenses.pdf': {
    name: 'PHOTOGRAY THIN & DARK',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
  'Corning QE Chemtemperable, crown glass.pdf': {
    name: 'QE',
    family: 'ophthalmic crown',
    productFamily: 'ophthalmic glass',
  },
  'Corning QE FUS Chemtemperable, crown glass.pdf': {
    name: 'QE FUS',
    family: 'ophthalmic crown',
    productFamily: 'ophthalmic glass',
  },
  'Corning Unicrown Chemtemperable, UV absorbing crown glass.pdf': {
    name: 'Unicrown',
    family: 'ophthalmic crown',
    productFamily: 'ophthalmic glass',
  },
  'Corning UV Clear Chemtemperable, 100 % UV absorbing crown glass.pdf': {
    name: 'UV Clear',
    family: 'ophthalmic crown',
    productFamily: 'ophthalmic glass',
  },
  'Corning UV DG 37 Tinted Optical Glass.pdf': {
    name: 'UV DG 37',
    family: 'tinted ophthalmic',
    productFamily: 'ophthalmic glass',
  },
  'Corning XDF DARK GRAY Tinted Photochromic Glass.pdf': {
    name: 'XDF DARK GRAY',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
  'Corning XDF LIGHT GRAY Tinted Photochromic Glass.pdf': {
    name: 'XDF LIGHT GRAY',
    family: 'photochromic',
    productFamily: 'ophthalmic glass',
  },
};

const TIER: Tier = 4;
const RETRIEVED = '2026-08-26';

function sourceRefFor(file: string): string {
  return 'matweb--' + file.toLowerCase().replace(/\.pdf$/, '').replace(/[^a-z0-9]+/g, '-');
}

function subtitleFrom(title: string | undefined, name: string): string | undefined {
  if (!title) return undefined;
  // titles read "Corning <name-ish> <subtitle>"; keep the tail after the name tokens
  const idx = title.toLowerCase().indexOf(name.split(' ')[0].toLowerCase());
  const tail = idx >= 0 ? title.slice(idx) : title;
  const parts = tail.split(/(?<=[a-z0-9®™])\s+(?=[A-Z][a-z])/);
  return parts.length > 1 ? parts.slice(1).join(' ') : undefined;
}

export interface MatwebIngestResult {
  glasses: SeedGlass[];
  sources: SeedSource[];
  report: string[];
}

export function buildMatwebGlasses(jsonPath: string): MatwebIngestResult {
  const report: string[] = [];
  if (!fs.existsSync(jsonPath)) {
    return { glasses: [], sources: [], report: [`MISSING ${path.basename(jsonPath)} — no MatWeb sheets ingested`] };
  }
  const records: MatwebRecord[] = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const glasses: SeedGlass[] = [];
  const sources: SeedSource[] = [];
  let skippedThirdParty = 0;
  let ctelessNote = 0;

  for (const r of records) {
    const spec = CORNING_SHEETS[r.file];
    const creditedToCorning = (r.providedBy ?? '').toLowerCase().includes('corning');
    if (!spec) {
      skippedThirdParty++;
      report.push(
        `SKIP (not a Corning product sheet): ${r.file}${r.providedBy ? ` — credited to ${r.providedBy.replace(/^Information provided by /i, '').replace(/\.$/, '')}` : ''}`,
      );
      continue;
    }
    if (spec.skip) {
      report.push(`SKIP ${r.file} — ${spec.skip}`);
      continue;
    }
    if (!creditedToCorning) {
      report.push(`WARN ${r.file}: mapped as Corning but credit line is '${r.providedBy ?? 'absent'}' — ingested anyway; verify`);
    }

    const ref = sourceRefFor(r.file);
    sources.push({
      ref,
      manufacturer: 'corning',
      title: `${r.title ?? spec.name} (MatWeb datasheet)`,
      docType: 'datasheet',
      retrievedDate: RETRIEVED,
      url: r.matwebUrl,
      citation: `MatWeb material property datasheet${r.providedBy ? `; "${r.providedBy.replace(/\.$/, '')}"` : ''}. Archived PDF: corning_glasses/${r.file}${r.matwebCode ? ` (MatWeb code ${r.matwebCode})` : ''}`,
    });

    const props: SeedMeasurement[] = [];
    const notes: string[] = [];

    if (r.density !== undefined) {
      props.push({ key: 'density', value: r.density, unit: 'g/cm3', source: ref, tier: TIER });
    }
    // refractive index: keep points with a stated wavelength, and require
    // normal dispersion (n non-increasing with λ) — MatWeb sheets in this set
    // contain occasional misprinted line values
    const riPts = (r.refractiveIndex ?? [])
      .filter((ri) => ri.wavelengthNm != null)
      .sort((a, b) => a.wavelengthNm! - b.wavelengthNm!);
    const riKept: typeof riPts = [];
    for (const ri of riPts) {
      const violates = riPts.some(
        (later) => later.wavelengthNm! > ri.wavelengthNm! && later.value > ri.value + 1e-4,
      );
      if (violates) {
        report.push(
          `DROP ${spec.name}: n = ${ri.value} @ ${ri.wavelengthNm} nm breaks normal dispersion vs longer-wavelength values — misprint in source`,
        );
      } else {
        riKept.push(ri);
      }
    }
    for (const ri of riKept) {
      props.push({
        key: 'refractive_index',
        value: ri.value,
        unit: '',
        conditions: { wavelength_nm: ri.wavelengthNm! },
        source: ref,
        tier: TIER,
        notes: ri.line ? `Spectral line: ${ri.line}` : undefined,
      });
    }
    for (const ri of (r.refractiveIndex ?? []).filter((x) => x.wavelengthNm == null)) {
      notes.push(`Refractive index (wavelength not stated in source): ${ri.value}.`);
    }
    for (const ab of r.abbe ?? []) {
      const t = (ab.type ?? '').toLowerCase();
      if (t.includes('ve')) {
        props.push({ key: 'abbe_e', value: ab.value, unit: '', source: ref, tier: TIER });
      } else {
        props.push({ key: 'abbe_d', value: ab.value, unit: '', source: ref, tier: TIER });
      }
    }
    for (const c of r.cte ?? []) {
      if (c.tMinC != null && c.tMaxC != null) {
        props.push({
          key: 'cte',
          value: c.value,
          unit: '1e-6/K',
          conditions: { temp_min_c: c.tMinC, temp_max_c: c.tMaxC },
          source: ref,
          tier: TIER,
        });
      } else if (c.value > 25) {
        report.push(
          `DROP ${spec.name}: CTE ${c.value} ×10⁻⁶/K (no range) is not plausible for silicate glass — probable decimal error in source`,
        );
      } else {
        notes.push(`CTE (temperature range not stated in source): ${c.value} ×10⁻⁶/K.`);
        ctelessNote++;
      }
    }
    if (r.knoop) {
      props.push({
        key: 'hardness_knoop',
        value: r.knoop.value,
        unit: 'HK',
        conditions: { load_kgf: (r.knoop.loadG ?? 100) / 1000 },
        source: ref,
        tier: TIER,
        notes: r.knoop.loadG == null ? 'Indenter load not stated in source; 100 gf assumed.' : undefined,
      });
    }
    if (r.vickers) {
      props.push({
        key: 'hardness_vickers',
        value: r.vickers.value,
        unit: 'HV',
        conditions: { load_kgf: (r.vickers.loadG ?? 200) / 1000 },
        source: ref,
        tier: TIER,
        notes: r.vickers.loadG == null ? 'Indenter load not stated in source; 200 gf assumed.' : undefined,
      });
    }
    if (r.youngsGpa !== undefined) {
      props.push({ key: 'elastic_modulus', value: r.youngsGpa, unit: 'GPa', source: ref, tier: TIER });
    }
    if (r.shearGpa !== undefined) {
      props.push({ key: 'shear_modulus', value: r.shearGpa, unit: 'GPa', source: ref, tier: TIER });
    }
    if (r.poisson !== undefined) {
      props.push({ key: 'poisson_ratio', value: r.poisson, unit: '', source: ref, tier: TIER });
    }
    if (r.fractureToughness) {
      props.push({
        key: 'fracture_toughness',
        value: r.fractureToughness.value,
        unit: 'MPa*m^0.5',
        conditions: { method: r.fractureToughness.method ?? 'not stated', environment: 'ambient' },
        source: ref,
        tier: TIER,
      });
    }
    if (r.tgC !== undefined) {
      props.push({ key: 'transformation_temp', value: r.tgC, unit: 'degC', source: ref, tier: TIER });
    }
    if (r.softeningC !== undefined) {
      props.push({ key: 'softening_point', value: r.softeningC, unit: 'degC', source: ref, tier: TIER });
    }
    if (r.annealingC !== undefined) {
      props.push({ key: 'annealing_point', value: r.annealingC, unit: 'degC', source: ref, tier: TIER });
    }
    if (r.strainC !== undefined) {
      // strain < anneal < soften; a strain point at/above the softening point
      // is a data-entry error in the compilation
      const bad =
        (r.softeningC !== undefined && r.strainC >= r.softeningC) ||
        (r.annealingC !== undefined && r.strainC >= r.annealingC);
      if (bad) {
        report.push(`DROP ${spec.name}: strain point ${r.strainC} °C ≥ annealing/softening point — data-entry error in source`);
      } else {
        props.push({ key: 'strain_point', value: r.strainC, unit: 'degC', source: ref, tier: TIER });
      }
    }
    if (r.thermalConductivityWmK !== undefined) {
      props.push({ key: 'thermal_conductivity', value: r.thermalConductivityWmK, unit: 'W/m*K', source: ref, tier: TIER });
    }
    if (r.specificHeatJgK !== undefined) {
      props.push({ key: 'specific_heat', value: +(r.specificHeatJgK * 1000).toFixed(1), unit: 'J/kg*K', source: ref, tier: TIER });
    }

    const descParts: string[] = [];
    const subtitle = subtitleFrom(r.title, spec.name);
    if (subtitle) descParts.push(subtitle.replace(/\s+/g, ' ').trim() + '.');
    if (r.materialNotes) descParts.push(r.materialNotes.replace(/Information provided by Corning Incorporated\.?/i, '').trim());
    if (r.color) descParts.push(`Color: ${r.color}.`);
    if (r.transmissionSummary) descParts.push(`Transmission (per datasheet): ${r.transmissionSummary}.`);
    descParts.push(...notes);

    glasses.push({
      mfr: 'corning',
      name: spec.name,
      aliases: spec.aliases,
      productFamily: spec.productFamily,
      chemicalFamily: spec.family,
      description: descParts.join(' ').replace(/\s+/g, ' ').trim() || undefined,
      props,
    });
  }

  report.unshift(
    `matweb-corning.json: ${records.length} sheets → ${glasses.length} Corning glasses ingested, ${skippedThirdParty} third-party/generic sheets skipped${ctelessNote ? `, ${ctelessNote} range-less CTE values kept as notes only` : ''}`,
  );
  return { glasses, sources, report };
}
