/**
 * One-shot assembly: merge the per-chunk MatWeb extraction JSONs (produced
 * from the archived PDFs in corning_glasses/) into data/raw/matweb-corning.json,
 * sorted by filename, with a basic shape check.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const chunkDir = process.argv[2];
const out = path.resolve('data/raw/matweb-corning.json');

const records = [];
for (let i = 1; i <= 5; i++) {
  const p = path.join(chunkDir, `matweb-chunk${i}.json`);
  const arr = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (!Array.isArray(arr)) throw new Error(`${p} is not a JSON array`);
  for (const r of arr) {
    if (!r.file || typeof r.file !== 'string') throw new Error(`${p}: record without 'file'`);
  }
  records.push(...arr);
}
const seen = new Set();
for (const r of records) {
  if (seen.has(r.file)) throw new Error(`duplicate record for ${r.file}`);
  seen.add(r.file);
}
records.sort((a, b) => a.file.localeCompare(b.file));
fs.writeFileSync(out, JSON.stringify(records, null, 1));
console.log(`assembled ${records.length} records → ${out}`);
