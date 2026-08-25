import type { SeedGlass } from './types';
import { schottGlasses } from './glasses/schott';
import {
  hoyaGlasses,
  oharaGlasses,
  cdgmGlasses,
  corningGlasses,
  agcGlasses,
} from './glasses/others';

export { manufacturers, sources } from './sources';

export const allGlasses: SeedGlass[] = [
  ...schottGlasses,
  ...hoyaGlasses,
  ...oharaGlasses,
  ...cdgmGlasses,
  ...corningGlasses,
  ...agcGlasses,
];

/** lowercase, punctuation-stripped name for matching (spec §4.2). */
export function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function glassId(g: SeedGlass): string {
  return `${g.mfr}:${normalizeName(g.name)}`;
}
