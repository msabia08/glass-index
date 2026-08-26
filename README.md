# Glass Property Index

A searchable index of optical and technical glasses from SCHOTT, HOYA, OHARA,
CDGM, Corning, and AGC, with multi-parameter range filtering for materials
selection. Implements [glass-index-spec.md](glass-index-spec.md).

The deployed artifact is a **fully static site**: the dataset ships as
build-time-generated JSON/binary artifacts, all filtering and physics run
client-side, and the built site makes **zero requests to any external origin**
(verified by an automated audit on every build). It works offline and behind
the Great Firewall by construction (spec §9, §13).

## Quick start

Requires Node 18+. This machine has a portable install at
`%LOCALAPPDATA%\Programs\node-v22.17.0-win-x64` (add it to `PATH` or invoke
directly).

```
npm install
npm run demo      # validate + export data, build, audit origins, serve on :4173
```

Other commands:

| Command | What it does |
|---|---|
| `npm run data` | Validate seed data (§8.2 rules) and export static artifacts to `public/data/` |
| `npm run dev` | Export data + Vite dev server |
| `npm run build` | Data export → static build → **external-origin audit** (§13.5); fails on any external reference |
| `npm test` | Vitest: physics golden records, filter/null semantics, URL round-trip (24 tests) |
| `npm run smoke` | Playwright: loads the built site with all external origins **blocked at the network layer**, asserts it reaches interactive, exercises filters/detail/map (needs `npm run serve` running) |
| `npm run serve` | Serve `dist/` with the zero-dependency local server (offline demo, §13.2 Tier 0) |

`file://` will not work (fetch of the data artifacts is blocked on the file
protocol) — always use the local server.

## What is implemented

- **Data pipeline (build time):** curated seed records with full conditions +
  per-value source citations and provenance tiers (§4.4) → validation (§8.2,
  including the Sellmeier-reproduces-n_d check) → canonicalization (§4.3) →
  static artifacts (§7.1): columnar `glasses.json`, `properties.json`,
  `sources.json`, quantized `transmission-grid.bin` (Uint8, 250–2500 nm /
  10 nm / 10 mm, sentinel = unknown), per-glass detail JSONs, and a
  content-hashed `manifest.json`.
- **Physics module** (`src/physics/`, dependency-free, unit-tested):
  Sellmeier/Schott dispersion evaluation that never extrapolates, reference
  lines + Abbe numbers, Beer–Lambert thickness rescaling, Fresnel
  internal→external correction, log-τ curve interpolation that refuses gaps
  and never extrapolates ("unknown", never zero).
- **Filter engine** (typed arrays + presence bitmaps): AND-combined inclusive
  ranges, per-filter **excluded-for-unknown counts with include toggles**
  (§5.1), condition-dependent filters (n at chosen λ; τ at λ/thickness/mode
  with outward-rounded quantization guard; CTE by temperature range — never
  interconverted), categorical facets (OR within, AND across).
- **UI:** filter cards with dual sliders + numeric inputs and embedded
  condition selectors; sortable/paginated results table with column toggles,
  auto-shown filtered columns, compare checkboxes; CSV/JSON export with
  filter + provenance header (§6.5); glass detail page with cited property
  table, τ_i chart (log-y, thickness selector), n(λ) chart with shaded
  validity range, computed equivalents (Δn_d/Δv_d) and nearest neighbors;
  comparison view with difference highlighting and curve overlay; **Abbe
  diagram** with v_d descending, box-select-to-filter (§6.4); URL-encoded
  state (§5.5); metric/imperial display toggle (§6.6); message-catalog
  strings ready for zh-CN (§13.4).

## Ingestion pipeline (spec §8)

Optical data is ingested from archived manufacturer Zemax `.agf` catalogs in
`data/raw/` (fetched with recorded URL, retrieval date, and SHA-256 in
`data/raw/MANIFEST.json` — never parse what you haven't archived):

- `scripts/agf.ts` — the `.agf` parser (Sellmeier1 with de-interleaved
  coefficients, Schott polynomial, UTF-16 sniffing, status codes, chemical
  resistance classes, internal-transmittance IT curves grouped by thickness).
- `scripts/ingest-agf.ts` — merges AGF records with hand-curated seeds. AGF
  owns n/v_d/dispersion/density/CTE/resistance/status/transmission; the hand
  seed contributes what AGF lacks (hardness, E, ν, T_g, K_IC, families,
  descriptions). Known data quirks are handled explicitly: CTE = 0 means
  unpublished; the second CTE field is α(20/300) for SCHOTT but α(100/300)
  for HOYA/OHARA/CDGM per their catalog conventions; legacy HOYA entries with
  10⁻⁷/K-scaled CTE values are dropped as unit-ambiguous, never guessed.
- Validation (§8.2) rejects individual bad records with a report; the build
  aborts only if the rejection rate suggests a parser/format problem.
- Golden-record tests (§11.1) in `scripts/agf.test.ts` pin N-BK7, F2, SF57,
  S-FPL53, S-LAH79, H-K9L against published values and assert that every
  ingested glass's dispersion formula reproduces its declared n_d (≤5×10⁻⁴,
  ≥95% ≤1×10⁻⁵).

corning.agf exists in the mirror but is the legacy Corning France optical
catalog (old glass codes), so it is deliberately not ingested; modern Corning
products (HPFS, ULE, Pyrex, Gorilla) remain hand-curated per Phase 6.

**Corning MatWeb sheets:** the archived datasheet PDFs in `corning_glasses/`
are extracted into `data/raw/matweb-corning.json` and ingested by
`scripts/ingest-matweb.ts` (tier 4, one source citation per document, PDF
path recorded). Only Corning-credited sheets are ingested; third-party sheets
in the folder are skipped by name with a report. Known compilation errors are
rejected mechanically: strain points duplicated onto softening points,
refractive-index lines that violate normal dispersion, implausible rangeless
CTEs. CTE values printed without a temperature range are surfaced in the
description only, never as conditioned measurements (§3.7).

## Deviations from the spec, and why

1. **No Postgres yet.** The curation store is the typed seed modules in
   `data/` plus the archived `.agf` files — same measurement/condition/
   provenance shape as the §4.2 tables, validated and canonicalized
   identically. Migrate 1:1 into Postgres when curation needs multi-user
   review workflows.
2. **Vite + React instead of Next/Astro.** Output is the same static bundle
   with no SSR and no serverless functions; Vite is the lightest way there.
   Plain CSS with system fonts instead of Tailwind/shadcn — zero font/CDN
   dependencies by construction.
3. **Hand-rolled SVG charts** instead of uPlot/visx — small dataset, keeps
   the bundle at ~61 KB gzipped and dependency-free.

## Data status — read before trusting any number

**Dataset v0.2 (~1,119 glasses).** Optical data (n_d, v_d, dispersion
formulas, density, CTE, chemical resistance, status, internal-transmittance
curves) comes from manufacturer Zemax `.agf` catalogs via the ingestion
pipeline — real machine data, tier 2, with every glass's formula verified to
reproduce its declared n_d. Two caveats remain (the UI banner says so):

- the `.agf` mirror is a **2018 snapshot** redistributed by the zemaxglass
  project — refresh from each manufacturer's current release and review
  redistribution terms before launch (spec §2);
- **mechanical/thermal values** (hardness, E, ν, T_g, K_IC) and the
  Corning/AGC records are still hand-curated seeds pending datasheet
  verification.

## Next steps (per spec build phases)

- Refresh `.agf` sources from current manufacturer releases; per-mfr terms
  review (§2). Ingest mechanical data from the manufacturers' Excel catalogs.
- Phase 4: deploy `dist/` to HK-region object storage + CDN with a `.com`
  domain (never Vercel/Netlify, §13.1); ECH/ESNI off.
- Phase 6: Corning/AGC manual entry forms, K_IC literature sourcing,
  coverage/stats page.
- Chemical-family classification for ingested glasses (name-series mapping)
  so the family facet covers the full catalog.
