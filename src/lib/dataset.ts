/**
 * Client-side dataset: loads the static artifacts and builds typed arrays +
 * presence bitmaps for filtering (spec §9.3). `glasses.json` alone is enough
 * to run the whole search experience; the transmission grid and per-glass
 * detail JSONs are lazy-loaded.
 */
import {
  SCALAR_KEYS,
  type GlassesArtifact,
  type PropertiesArtifact,
  type ManifestArtifact,
  type GlassDetail,
  type ScalarKey,
} from './artifacts';
import type { DispersionFormula } from '../physics/dispersion';

export interface Dataset {
  manifest: ManifestArtifact;
  properties: PropertiesArtifact;
  count: number;
  ids: string[];
  names: string[];
  aliases: (string[] | null)[];
  mfrCode: string[];
  mfrName: string[];
  manufacturers: { code: string; name: string }[];
  family: (string | null)[];
  families: string[];
  status: (string | null)[];
  statuses: string[];
  /** columnar values; NaN = unknown */
  cols: Record<ScalarKey, Float64Array>;
  /** presence bitmap per column, 1 bit per glass */
  present: Record<ScalarKey, Uint8Array>;
  dispersion: (DispersionFormula | null)[];
  transmissionTier: number[];
  /** id → index */
  index: Map<string, number>;
}

export function bitGet(bm: Uint8Array, i: number): number {
  return (bm[i >> 3] >> (i & 7)) & 1;
}

function bitSet(bm: Uint8Array, i: number): void {
  bm[i >> 3] |= 1 << (i & 7);
}

const base = (rel: string) => `data/${rel}`;

async function fetchJson<T>(rel: string): Promise<T> {
  const res = await fetch(base(rel));
  if (!res.ok) throw new Error(`Failed to load ${rel}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function loadDataset(): Promise<Dataset> {
  const manifest = await fetchJson<ManifestArtifact>('manifest.json');
  const [g, properties] = await Promise.all([
    fetchJson<GlassesArtifact>('glasses.json'),
    fetchJson<PropertiesArtifact>('properties.json'),
  ]);

  const n = g.count;
  const cols = {} as Record<ScalarKey, Float64Array>;
  const present = {} as Record<ScalarKey, Uint8Array>;
  for (const k of SCALAR_KEYS) {
    const src = g.columns[k];
    const arr = new Float64Array(n).fill(NaN);
    const bm = new Uint8Array(Math.ceil(n / 8));
    for (let i = 0; i < n; i++) {
      const v = src[i];
      if (v !== null) {
        arr[i] = v;
        bitSet(bm, i);
      }
    }
    cols[k] = arr;
    present[k] = bm;
  }

  const dispersion: (DispersionFormula | null)[] = [];
  for (let i = 0; i < n; i++) {
    const t = g.dispersion.type[i];
    dispersion.push(
      t === null
        ? null
        : {
            type: t as DispersionFormula['type'],
            coefficients: g.dispersion.coeffs[i]!,
            wlMinUm: g.dispersion.wlMinUm[i]!,
            wlMaxUm: g.dispersion.wlMaxUm[i]!,
          },
    );
  }

  return {
    manifest,
    properties,
    count: n,
    ids: g.ids,
    names: g.names,
    aliases: g.aliases,
    mfrCode: g.mfr.map((i) => g.manufacturers[i].code),
    mfrName: g.mfr.map((i) => g.manufacturers[i].name),
    manufacturers: g.manufacturers,
    family: g.family.map((i) => (i === null ? null : g.families[i])),
    families: g.families,
    status: g.status.map((i) => (i === null ? null : g.statuses[i])),
    statuses: g.statuses,
    cols,
    present,
    dispersion,
    transmissionTier: g.transmissionTier,
    index: new Map(g.ids.map((id, i) => [id, i])),
  };
}

let gridPromise: Promise<Uint8Array> | null = null;

/** Lazy-load the quantized transmission grid (spec §9.3). */
export function loadTransmissionGrid(): Promise<Uint8Array> {
  if (!gridPromise) {
    gridPromise = fetch(base('transmission-grid.bin')).then(async (res) => {
      if (!res.ok) throw new Error(`Failed to load transmission grid: HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    });
  }
  return gridPromise;
}

const detailCache = new Map<string, Promise<GlassDetail>>();

export function loadGlassDetail(id: string): Promise<GlassDetail> {
  let p = detailCache.get(id);
  if (!p) {
    p = fetchJson<GlassDetail>(`glass/${id.replace(':', '--')}.json`);
    detailCache.set(id, p);
  }
  return p;
}
