/**
 * Presentation-layer formatting and unit conversion (spec §6.6).
 * Canonical values are always SI/catalog units; conversion happens only here.
 */
import { PROPERTY_LABELS, type ScalarKey } from './artifacts';

export type UnitSystem = 'metric' | 'imperial';

const LB_PER_IN3 = 0.0361272920001; // 1 g/cm³ in lb/in³

export function displayUnit(key: ScalarKey, units: UnitSystem): string {
  if (units === 'imperial') {
    if (key === 'density') return 'lb/in³';
    if (key === 'cte_n30_70' || key === 'cte_20_300') return '10⁻⁶/°F';
  }
  return PROPERTY_LABELS[key].unit;
}

export function convertValue(key: ScalarKey, value: number, units: UnitSystem): number {
  if (units === 'imperial') {
    if (key === 'density') return value * LB_PER_IN3;
    if (key === 'cte_n30_70' || key === 'cte_20_300') return value * (5 / 9);
  }
  return value;
}

export function formatScalar(
  key: ScalarKey,
  value: number | null | undefined,
  units: UnitSystem = 'metric',
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const v = convertValue(key, value, units);
  let decimals = PROPERTY_LABELS[key].decimals;
  if (units === 'imperial' && key === 'density') decimals = 4;
  return v.toFixed(decimals);
}

export function formatNumber(v: number, decimals = 4): string {
  return Number.isNaN(v) ? '—' : v.toFixed(decimals);
}

export const TIER_LABELS: Record<number, string> = {
  1: 'Manufacturer datasheet',
  2: 'Manufacturer machine data',
  3: 'Computed from manufacturer data',
  4: 'Literature / third-party source',
  5: 'Estimated — verify before use',
};

export const MFR_COLORS: Record<string, string> = {
  schott: '#2563eb',
  hoya: '#dc2626',
  ohara: '#059669',
  cdgm: '#d97706',
  corning: '#7c3aed',
  agc: '#0891b2',
};
