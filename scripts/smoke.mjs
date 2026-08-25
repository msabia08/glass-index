/**
 * Browser smoke test (spec §13.5): loads the built site with ALL external
 * origins blocked at the network layer and asserts the app still reaches
 * interactive; exercises filtering, URL state, detail page, and the map.
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exitCode = 1;
};
const ok = (msg) => console.log(`✓ ${msg}`);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });

// block every request that is not same-origin (§13.5)
let externalAttempts = [];
await page.route('**/*', (route) => {
  const url = route.request().url();
  if (!url.startsWith(BASE)) {
    externalAttempts.push(url);
    return route.abort();
  }
  return route.continue();
});
page.on('pageerror', (e) => fail(`page error: ${e.message}`));

// 1. app reaches interactive with no external requests
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForSelector('.results-table tbody tr', { timeout: 10000 });
const totalRows = await page.locator('.results-table tbody tr').count();
if (totalRows > 0) ok(`search renders ${totalRows} rows with external origins blocked`);
else fail('no result rows rendered');
if (externalAttempts.length === 0) ok('zero external requests attempted');
else fail(`external requests attempted: ${externalAttempts.join(', ')}`);

// 2. URL-state filtering (spec §5.5 example: n_d 1.60–1.65, density < 3.0)
await page.goto(`${BASE}/?nd_min=1.60&nd_max=1.65&density_max=3.0`, { waitUntil: 'networkidle' });
await page.waitForSelector('.results-table');
const countText = await page.locator('.count').innerText();
ok(`filtered by URL state → "${countText.replace(/\s+/g, ' ')}"`);
const filteredRows = await page.locator('.results-table tbody tr').count();
if (filteredRows < totalRows) ok(`filter narrowed ${totalRows} → ${filteredRows}`);
else fail('filter did not narrow results');

// 3. unknown-count UI appears for a sparse property
await page.goto(`${BASE}/?kic_min=0.5&kic_max=1.0`, { waitUntil: 'networkidle' });
const unknownNote = await page.locator('.unknown-count').first().innerText().catch(() => '');
if (unknownNote.includes('excluded')) ok(`null handling: "${unknownNote}"`);
else fail('per-filter unknown exclusion count not shown');

// 4. detail page with provenance
await page.goto(`${BASE}/?v=detail&g=schott:nbk7`, { waitUntil: 'networkidle' });
await page.waitForSelector('.prop-table');
const src = await page.locator('.source-cell').first().innerText();
if (src.length > 0) ok('detail page shows per-value source citations');
const charts = await page.locator('.chart').count();
if (charts >= 2) ok('transmission + dispersion charts render');
else fail(`expected 2 charts, found ${charts}`);

// 5. glass map
await page.goto(`${BASE}/?v=map`, { waitUntil: 'networkidle' });
await page.waitForSelector('.abbe-map circle');
const points = await page.locator('.abbe-map circle').count();
if (points > 20) ok(`Abbe diagram renders ${points} glasses`);
else fail(`Abbe diagram only has ${points} points`);

// screenshots
await page.goto(`${BASE}/?nd_min=1.6&nd_max=1.85&density_max=4.0`, { waitUntil: 'networkidle' });
await page.screenshot({ path: 'screenshot-search.png' });
await page.goto(`${BASE}/?v=detail&g=schott:nbk7`, { waitUntil: 'networkidle' });
await page.screenshot({ path: 'screenshot-detail.png', fullPage: true });
await page.goto(`${BASE}/?v=map`, { waitUntil: 'networkidle' });
await page.screenshot({ path: 'screenshot-map.png' });
ok('screenshots written');

await browser.close();
if (process.exitCode) process.exit(process.exitCode);
console.log('\nSmoke test passed.');
