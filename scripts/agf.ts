/**
 * Zemax `.agf` glass catalog parser (spec §8.1: "best machine-readable
 * source; write this parser first").
 *
 * Line-oriented format, one glass per NM block:
 *   NM <name> <dispform> <MIL> <nd> <vd> <exclude_sub> <status> <meltfreq>
 *   GC <comment>
 *   ED <α(-30/+70)> <α(20/300)> <density g/cm³> <ΔPgF> <ignore>
 *   CD <dispersion coefficients…>
 *   TD <thermal dn/dt coefficients>          (not yet ingested)
 *   OD <rel_cost> <CR> <FR> <SR> <AR> <PR>   (chemical resistance classes)
 *   LD <λmin µm> <λmax µm>                   (dispersion validity range)
 *   IT <λ µm> <τ_i> <thickness mm>           (internal transmittance points)
 *
 * Dispersion formula codes: 1 = Schott polynomial (a0…a5),
 * 2 = Sellmeier1 with INTERLEAVED coefficients (B1 C1 B2 C2 B3 C3).
 * Status codes: 0 standard, 1 preferred, 2 obsolete, 3 special, 4 melt.
 * Files may be UTF-16LE (HOYA) — sniffed via BOM.
 */

export interface AgfTransmission {
  thicknessMm: number;
  /** [wavelength nm, internal transmittance 0..1] sorted ascending */
  points: Array<[number, number]>;
}

export interface AgfGlass {
  name: string;
  dispform: number;
  nd: number;
  vd: number;
  status: 'standard' | 'preferred' | 'obsolete' | 'inquiry';
  comment?: string;
  /** ED field 1: α(−30/+70 °C), 10⁻⁶/K */
  cteN30_70?: number;
  /**
   * ED field 2: a second, HIGHER temperature range whose meaning is
   * catalog-dependent — SCHOTT publishes α(20/300), HOYA and OHARA publish
   * α(100/300). The ingest layer assigns the range; the parser stays neutral.
   */
  cteSecond?: number;
  density?: number;
  formulaType?: 'schott' | 'sellmeier1';
  coefficients?: number[];
  wlMinUm?: number;
  wlMaxUm?: number;
  resistance?: Partial<Record<'CR' | 'FR' | 'SR' | 'AR' | 'PR', number>>;
  transmission?: AgfTransmission;
}

const STATUS_MAP: Record<string, AgfGlass['status']> = {
  '0': 'standard',
  '1': 'preferred',
  '2': 'obsolete',
  '3': 'inquiry', // "special" (e.g. radiation-resistant G-series) — made on request
  '4': 'inquiry', // "melt"
};

function decode(buf: Buffer): string {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.toString('utf16le');
  }
  return buf.toString('latin1');
}

const num = (s: string | undefined): number | undefined => {
  if (s === undefined) return undefined;
  const v = Number(s);
  return Number.isFinite(v) ? v : undefined;
};

/**
 * CTE fields use 0 (and sentinels like −999) for "not published" — no glass
 * in these optical catalogs has a true α of exactly 0 (near-zero materials
 * like ZERODUR/ULE are not distributed via these .agf files).
 */
const edValue = (v: number | undefined): number | undefined =>
  v === undefined || v <= 0 ? undefined : v;

export function parseAgf(buf: Buffer): AgfGlass[] {
  const text = decode(buf);
  const glasses: AgfGlass[] = [];
  let cur: AgfGlass | null = null;
  let itRaw: Array<{ wlNm: number; t: number; mm: number }> = [];

  const finish = () => {
    if (!cur) return;
    if (itRaw.length > 0) {
      // group by thickness, keep the best-populated group
      const groups = new Map<number, Array<[number, number]>>();
      for (const p of itRaw) {
        let g = groups.get(p.mm);
        if (!g) {
          g = [];
          groups.set(p.mm, g);
        }
        g.push([p.wlNm, p.t]);
      }
      let best: { mm: number; pts: Array<[number, number]> } | null = null;
      for (const [mm, pts] of groups) {
        if (!best || pts.length > best.pts.length) best = { mm, pts };
      }
      if (best && best.pts.length >= 3) {
        const seen = new Set<number>();
        const pts = best.pts
          .filter(([wl, t]) => t >= 0 && t <= 1 && wl > 0)
          .filter(([wl]) => (seen.has(wl) ? false : (seen.add(wl), true)))
          .sort((a, b) => a[0] - b[0]);
        if (pts.length >= 3) cur.transmission = { thicknessMm: best.mm, points: pts };
      }
    }
    glasses.push(cur);
    cur = null;
    itRaw = [];
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length < 2) continue;
    const tag = line.slice(0, 2).toUpperCase();
    const parts = line.split(/\s+/);

    if (tag === 'NM') {
      finish();
      const nd = num(parts[4]);
      const vd = num(parts[5]);
      const dispform = num(parts[2]);
      if (!parts[1] || nd === undefined || vd === undefined || dispform === undefined) continue;
      cur = {
        name: parts[1],
        dispform,
        nd,
        vd,
        status: STATUS_MAP[parts[7] ?? ''] ?? 'standard',
      };
      continue;
    }
    if (!cur) continue;

    switch (tag) {
      case 'GC': {
        const c = line.slice(2).trim();
        if (c) cur.comment = c;
        break;
      }
      case 'ED': {
        cur.cteN30_70 = edValue(num(parts[1]));
        cur.cteSecond = edValue(num(parts[2]));
        const d = num(parts[3]);
        cur.density = d !== undefined && d > 0 ? d : undefined;
        break;
      }
      case 'CD': {
        const c = parts.slice(1).map(Number).filter(Number.isFinite);
        if (cur.dispform === 1 && c.length >= 6) {
          cur.formulaType = 'schott';
          cur.coefficients = c.slice(0, 6);
        } else if (cur.dispform === 2 && c.length >= 6) {
          // de-interleave B1 C1 B2 C2 B3 C3 → [B1,B2,B3,C1,C2,C3]
          cur.formulaType = 'sellmeier1';
          cur.coefficients = [c[0], c[2], c[4], c[1], c[3], c[5]];
        }
        // other formula codes: leave dispersion unset; the glass still
        // carries its tabulated nd/vd
        break;
      }
      case 'LD': {
        cur.wlMinUm = num(parts[1]);
        cur.wlMaxUm = num(parts[2]);
        break;
      }
      case 'OD': {
        const keys = ['CR', 'FR', 'SR', 'AR', 'PR'] as const;
        const res: AgfGlass['resistance'] = {};
        keys.forEach((k, i) => {
          const v = num(parts[i + 2]);
          if (v !== undefined && v >= 0) res[k] = v;
        });
        if (Object.keys(res).length) cur.resistance = res;
        break;
      }
      case 'IT': {
        const wlUm = num(parts[1]);
        const t = num(parts[2]);
        const mm = num(parts[3]);
        if (wlUm !== undefined && t !== undefined && mm !== undefined && mm > 0) {
          itRaw.push({ wlNm: +(wlUm * 1000).toFixed(2), t, mm });
        }
        break;
      }
      default:
        break; // TD (thermal), CC headers, etc. — not yet ingested
    }
  }
  finish();
  return glasses;
}
