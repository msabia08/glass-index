/**
 * GFW / external-origin audit (spec §13.5).
 *
 * Scans the built output for any reference to an external origin in
 * <script src>, <link href>, CSS @import / url(), and fetch()/new URL()
 * patterns in JS. The built site must make ZERO requests to any origin
 * other than its own. Outbound <a href> navigation links (manufacturer
 * datasheets) are allowed — they are user navigation, not asset fetches.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const dist = process.argv[2] ?? 'dist';

// §13.3 blocklist — explicit, with clear error messages
const BLOCKLIST = [
  ['fonts.googleapis.com', 'Google Fonts CSS — self-host woff2 instead'],
  ['fonts.gstatic.com', 'Google Fonts files — self-host woff2 instead'],
  ['ajax.googleapis.com', 'Google CDN — bundle the dependency'],
  ['www.googletagmanager.com', 'Google Tag Manager — blocked in China'],
  ['www.google-analytics.com', 'Google Analytics — blocked in China'],
  ['cdnjs.cloudflare.com', 'CDN script — bundle the dependency'],
  ['unpkg.com', 'CDN script — bundle the dependency'],
  ['cdn.jsdelivr.net', 'CDN script — bundle the dependency'],
  ['jsdelivr.net', 'CDN script — bundle the dependency'],
  ['vercel.app', 'Vercel — do not deploy or reference (§13.1)'],
  ['netlify.app', 'Netlify — do not deploy or reference (§13.1)'],
];

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

if (!fs.existsSync(dist)) {
  console.error(`check-origins: '${dist}' does not exist — run the build first`);
  process.exit(1);
}

const failures = [];

const URL_RE = /https?:\/\/([a-z0-9.-]+)/gi;

for (const file of walk(dist)) {
  const ext = path.extname(file).toLowerCase();
  if (!['.html', '.css', '.js', '.mjs', '.json', '.svg'].includes(ext)) continue;
  const text = fs.readFileSync(file, 'utf8');
  const rel = path.relative(dist, file);

  // 1) explicit blocklist match anywhere in the file
  for (const [host, why] of BLOCKLIST) {
    if (text.includes(host)) {
      failures.push(`${rel}: references blocked host '${host}' — ${why}`);
    }
  }

  // 2) any external origin in asset-loading positions
  const assetPatterns = [
    /<script[^>]+src\s*=\s*["']([^"']+)["']/gi,
    /<link[^>]+href\s*=\s*["']([^"']+)["']/gi,
    /@import\s+(?:url\()?["']?([^"')]+)/gi,
    /url\(\s*["']?(https?:\/\/[^"')]+)/gi,
    /fetch\(\s*["'`](https?:\/\/[^"'`]+)/gi,
    /new\s+URL\(\s*["'`](https?:\/\/[^"'`]+)/gi,
    /<img[^>]+src\s*=\s*["'](https?:\/\/[^"']+)["']/gi,
  ];
  for (const re of assetPatterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      const target = m[1];
      if (/^https?:\/\//i.test(target)) {
        failures.push(`${rel}: external asset reference '${target.slice(0, 120)}'`);
      }
    }
  }

  // 3) in JS bundles, flag ANY absolute http(s) URL that is not inside an
  //    href-style data string. Manufacturer datasheet links live in JSON
  //    data files, which are exempt from this stricter rule.
  if (['.js', '.mjs'].includes(ext)) {
    let m;
    while ((m = URL_RE.exec(text)) !== null) {
      const host = m[1];
      // allow schema/namespace identifiers that never cause requests
      if (host.endsWith('w3.org') || host.endsWith('reactjs.org') || host.endsWith('react.dev')) continue;
      failures.push(`${rel}: absolute URL to '${host}' found in JS bundle — verify it is never fetched`);
    }
  }
}

if (failures.length) {
  console.error('External-origin audit FAILED (§13.5):');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log('External-origin audit passed: built site references no external origins.');
