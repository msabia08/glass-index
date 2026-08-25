/**
 * AGF ingestion (spec §8): parse the archived manufacturer .agf catalogs and
 * merge them with the hand-curated seed records.
 *
 * Division of authority per glass:
 *   - AGF (tier 2, manufacturer machine data): n_d, v_d, dispersion formula,
 *     density, both CTE ranges, chemical resistance classes, status,
 *     internal-transmittance curve.
 *   - Hand seed: mechanical/thermal values the AGF does not carry (hardness,
 *     E, ν, T_g, K_IC), aliases, families, descriptions, datasheet links.
 *
 * Glasses present only in the seed (technical glasses, Corning, AGC) pass
 * through unchanged.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseAgf, type AgfGlass } from './agf';
import { allGlasses as handSeeds, normalizeName } from '../data/index';
import type {
  SeedGlass,
  SeedMeasurement,
  ManufacturerCode,
  PropertyKey,
} from '../data/types';

interface AgfFileSpec {
  mfr: ManufacturerCode;
  file: string;
  source: string;
  /**
   * Temperature range of the second ED CTE field, per the manufacturer's own
   * catalog convention (§3.7: ranges are never guessed or interconverted).
   */
  secondCteRange: [number, number];
}

const AGF_FILES: AgfFileSpec[] = [
  { mfr: 'schott', file: 'schott.agf', source: 'schott-agf', secondCteRange: [20, 300] },
  { mfr: 'ohara', file: 'ohara.agf', source: 'ohara-agf', secondCteRange: [100, 300] },
  { mfr: 'hoya', file: 'hoya.agf', source: 'hoya-agf', secondCteRange: [100, 300] },
  { mfr: 'cdgm', file: 'cdgm.agf', source: 'cdgm-agf', secondCteRange: [100, 300] },
];

/**
 * Any α above this is not credible in 10⁻⁶/K — legacy HOYA entries mix in
 * 10⁻⁷/K values (e.g. 101 for F2). Ambiguous values are DROPPED, not
 * unit-converted: presenting a guessed conversion as catalog data would
 * violate the provenance rules (§2, §3.7).
 */
const CTE_MAX_CREDIBLE = 25;

/** Seed property keys superseded by AGF data when a glass is matched. */
const AGF_OWNED_KEYS = new Set<PropertyKey>([
  'refractive_index',
  'abbe_d',
  'density',
  'cte',
  'climatic_resistance',
  'stain_resistance',
  'acid_resistance',
  'alkali_resistance',
  'phosphate_resistance',
]);

const RESISTANCE_KEYS: Array<[keyof NonNullable<AgfGlass['resistance']>, PropertyKey]> = [
  ['CR', 'climatic_resistance'],
  ['FR', 'stain_resistance'],
  ['SR', 'acid_resistance'],
  ['AR', 'alkali_resistance'],
  ['PR', 'phosphate_resistance'],
];

function agfProps(
  g: AgfGlass,
  source: string,
  secondCteRange: [number, number],
  droppedCte: { count: number },
): SeedMeasurement[] {
  const props: SeedMeasurement[] = [
    {
      key: 'refractive_index',
      value: g.nd,
      unit: '',
      conditions: { wavelength_nm: 587.5618, temp_c: 20 },
      source,
      tier: 2,
    },
    { key: 'abbe_d', value: g.vd, unit: '', source, tier: 2 },
  ];
  if (g.density !== undefined) {
    props.push({ key: 'density', value: g.density, unit: 'g/cm3', source, tier: 2 });
  }
  if (g.cteN30_70 !== undefined) {
    if (g.cteN30_70 <= CTE_MAX_CREDIBLE) {
      props.push({
        key: 'cte',
        value: g.cteN30_70,
        unit: '1e-6/K',
        conditions: { temp_min_c: -30, temp_max_c: 70 },
        source,
        tier: 2,
      });
    } else {
      droppedCte.count++;
    }
  }
  if (g.cteSecond !== undefined) {
    if (g.cteSecond <= CTE_MAX_CREDIBLE) {
      props.push({
        key: 'cte',
        value: g.cteSecond,
        unit: '1e-6/K',
        conditions: { temp_min_c: secondCteRange[0], temp_max_c: secondCteRange[1] },
        source,
        tier: 2,
      });
    } else {
      droppedCte.count++;
    }
  }
  if (g.resistance) {
    for (const [agfKey, propKey] of RESISTANCE_KEYS) {
      const v = g.resistance[agfKey];
      if (v !== undefined) {
        props.push({ key: propKey, value: v, unit: 'class', source, tier: 2 });
      }
    }
  }
  return props;
}

function agfToSeed(
  g: AgfGlass,
  spec: AgfFileSpec,
  seed: SeedGlass | undefined,
  droppedCte: { count: number },
): SeedGlass {
  const { mfr, source } = spec;
  const mechanical = seed?.props.filter((m) => !AGF_OWNED_KEYS.has(m.key)) ?? [];
  const comment = g.comment && g.comment.length >= 4 ? g.comment : undefined;
  const out: SeedGlass = {
    mfr,
    name: g.name,
    aliases: seed?.aliases,
    productFamily: seed?.productFamily ?? 'optical glass',
    chemicalFamily: seed?.chemicalFamily,
    status: g.status,
    description: seed?.description ?? comment,
    datasheetUrl: seed?.datasheetUrl,
    leadFree:
      seed?.leadFree ?? (comment?.toLowerCase().includes('lead') ? false : undefined),
    arsenicFree: seed?.arsenicFree,
    props: [...agfProps(g, source, spec.secondCteRange, droppedCte), ...mechanical],
  };
  if (g.formulaType && g.coefficients && g.wlMinUm !== undefined && g.wlMaxUm !== undefined) {
    out.dispersion = {
      type: g.formulaType,
      coefficients: g.coefficients,
      wlMinUm: g.wlMinUm,
      wlMaxUm: g.wlMaxUm,
      source,
      tier: 2,
    };
  }
  if (g.transmission) {
    out.transmission = {
      refThicknessMm: g.transmission.thicknessMm,
      points: g.transmission.points,
      source,
      tier: 2,
    };
  }
  return out;
}

export interface IngestResult {
  glasses: SeedGlass[];
  report: string[];
}

/** Parse all archived AGF catalogs and merge with the hand-curated seeds. */
export function buildGlassList(rawDir: string): IngestResult {
  const report: string[] = [];
  const seedByKey = new Map<string, SeedGlass>(
    handSeeds.map((s) => [`${s.mfr}|${normalizeName(s.name)}`, s]),
  );
  const merged: SeedGlass[] = [];

  for (const spec of AGF_FILES) {
    const p = path.join(rawDir, spec.file);
    if (!fs.existsSync(p)) {
      report.push(`MISSING ${spec.file} — ${spec.mfr} falls back to hand seed only`);
      continue;
    }
    const parsed = parseAgf(fs.readFileSync(p));
    const seenNames = new Set<string>();
    const droppedCte = { count: 0 };
    let dupes = 0;
    let mergedCount = 0;
    for (const g of parsed) {
      const norm = normalizeName(g.name);
      if (seenNames.has(norm)) {
        dupes++;
        continue;
      }
      seenNames.add(norm);
      const key = `${spec.mfr}|${norm}`;
      const seed = seedByKey.get(key);
      if (seed) {
        seedByKey.delete(key);
        mergedCount++;
      }
      merged.push(agfToSeed(g, spec, seed, droppedCte));
    }
    report.push(
      `${spec.file}: ${parsed.length} glasses parsed${dupes ? `, ${dupes} duplicate names skipped` : ''}, ${mergedCount} merged with hand-seeded records${droppedCte.count ? `, ${droppedCte.count} unit-ambiguous CTE values dropped` : ''}`,
    );
  }

  // hand seeds not superseded by AGF data (technical glasses, Corning, AGC,
  // and any optical seed missing from the archived catalogs)
  const remaining = [...seedByKey.values()];
  merged.push(...remaining);
  report.push(
    `${remaining.length} hand-seeded records kept as-is (${remaining.map((s) => s.name).join(', ')})`,
  );

  return { glasses: merged, report };
}
