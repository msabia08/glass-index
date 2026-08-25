# Glass Property Index — Technical Specification

A searchable index of optical and technical glasses from major manufacturers, with multi-parameter range filtering for materials selection.

**Target manufacturers (v1):** SCHOTT, HOYA, OHARA, CDGM, Corning, AGC (Asahi)

---

## 0. Read This First (Notes for the Implementer)

Three things drive nearly every design decision in this document. Get them wrong and the product is untrustworthy.

**1. Most properties are condition-dependent, not scalars.** "Refractive index" is meaningless without a wavelength. "CTE" is meaningless without a temperature range. "Transmission" is meaningless without both a wavelength and a sample thickness. A schema that stores `refractive_index: 1.5168` and nothing else will produce wrong answers the first time someone designs for 1064 nm. Store the conditions.

**2. The data is sparse and unevenly published.** Density and refractive index are published for essentially every glass. Fracture toughness is published for almost none — it usually comes from literature, and values vary by measurement method (indentation fracture vs. SEPB vs. chevron notch) by 20–30% for the same material. The app must distinguish "this glass has a K_IC of 0.85" from "nobody published a K_IC for this glass" and must never let the second masquerade as the first.

**3. This is a small dataset with hard queries, not a big dataset with easy queries.** The total universe is roughly 600–1,200 glasses. That fits in memory — in fact, it fits in a browser tab. Do not reach for Elasticsearch, a vector DB, or a distributed anything. Spend the engineering budget on data quality and the dispersion/transmission math instead.

**4. The deployed artifact is a static site, and the app must work behind the Great Firewall.** Because the dataset is small, the entire search experience ships as a static bundle with the data embedded and all filtering done client-side. Postgres exists at build time as the curation and ingestion database; it is not a runtime dependency. This is not premature optimization — it is what makes the app demoable in mainland China, functional on bad conference-room WiFi, and runnable offline from a laptop. See §9 and §13. **Do not deploy to Vercel or Netlify**, and do not introduce runtime dependencies on Google-hosted assets.

---

## 1. Product Overview

### 1.1 Problem

An optical or mechanical designer needs a glass meeting simultaneous constraints — say, refractive index between 1.60 and 1.65, density under 3.0 g/cm³, CTE under 8×10⁻⁶/K, and better than 90% internal transmission at 355 nm through 10 mm. Today this means opening six separate manufacturer catalogs (PDFs, Excel files, and Zemax `.agf` files) and cross-referencing by hand. Nobody does it well, so designers default to the three glasses they already know.

### 1.2 Solution

One search interface. Set min/max on any combination of properties, get the glasses that satisfy all of them, ranked and comparable across manufacturers.

### 1.3 Primary Users

- **Optical designers** — care about n, Abbe number, transmission, dispersion coefficients, availability
- **Mechanical/packaging engineers** — care about CTE, modulus, hardness, fracture toughness, CTE matching to metals and ceramics
- **Procurement / sourcing** — care about cross-manufacturer equivalents and obsolescence status
- **Researchers and students** — care about browsing and comparison

### 1.4 Non-Goals for v1

Explicitly out of scope, to keep the build tractable:

- Ray tracing, lens design, or any optical simulation
- Pricing, stock levels, or e-commerce
- User accounts with saved searches (defer to v2 — use URL-encoded filter state instead)
- Coatings, melts, or lot-specific data
- Metals, ceramics, polymers, or crystals (defer; the schema should not preclude them)

---

## 2. Data Sourcing and Legal Posture

**Handle this before writing ingestion code.** Manufacturer catalog data is published for design use but is not public domain. Each manufacturer has its own terms.

Requirements:

- **Attribute every value.** Each property value carries a source citation (document title, version/revision, date, page or table reference) surfaced in the UI.
- **Link out, don't replace.** Every glass detail page links to the manufacturer's own datasheet. Position the tool as an index that drives traffic to primary sources, not a substitute for them.
- **Record the retrieval date.** Catalogs are revised. A value from a 2019 catalog should be visibly older than one from 2025.
- **Review terms of use per manufacturer** before launch, and keep a written record of what each one permits. Zemax `.agf` glass catalog files in particular are widely redistributed but that is not the same as being licensed for redistribution.
- **Never present a derived or literature value as a manufacturer value.** See the provenance tiers in §4.4.

Note on naming: the sixth manufacturer is **CDGM** — Chengdu Guangming Optoelectronic Co., Ltd. (成都光明光电股份有限公司), also written CDGM Glass Co., Ltd. It is the largest Chinese optical glass maker (H-K9L, H-ZF, H-LAK, D-ZK series). The letters are C-D-G-M, from **C**heng**d**u **G**uang**m**ing; "GDGM" and "CDMG" are common transpositions. Use `cdgm` as the manufacturer code throughout.

### 2.1 Source Types by Manufacturer

| Manufacturer | Primary source format | Notes |
|---|---|---|
| SCHOTT | Optical glass datasheets (PDF), Excel catalog, `.agf` | Most complete published mechanical data. Also ZERODUR, BOROFLOAT, D 263, AF 32, IRG series, filter glasses (NG/RG/GG/BG). |
| HOYA | Optical glass catalog (PDF/Excel), `.agf` | E-series lead/arsenic-free glasses. Naming differs from SCHOTT conventions. |
| OHARA | Online catalog + downloadable data, `.agf` | S-FPL low-dispersion series, i-line glasses, CLEARCERAM-Z. |
| CDGM | Catalog PDF/Excel, `.agf` | Broad catalog, many direct equivalents to SCHOTT types. |
| Corning | Individual product datasheets | No unified optical catalog. HPFS fused silica (7979/7980/8655), ULE 7972, Pyrex, Vycor, display and cover glasses. Mostly per-product PDFs. |
| AGC (Asahi) | Individual product datasheets | Display/cover glass focus (Dragontrail, AN100/AN Wizus), some borosilicate and optical. Sparser optical catalog than the four above. |

Corning and AGC will be the sparsest and most manual. Plan for that — do not build an ingestion pipeline that assumes every manufacturer ships a machine-readable catalog.

---

## 3. Property Definitions

This section is the contract. Every property below defines its canonical unit, its required conditions, and how it behaves under search.

### 3.1 Density (ρ)

- **Canonical unit:** g/cm³
- **Conditions:** room temperature (~20–25 °C). Rarely qualified further.
- **Availability:** essentially universal
- **Typical range:** 2.2 (fused silica) to 6.2 (dense flints)
- **Search:** simple numeric range

### 3.2 Refractive Index (n)

The most important and most misunderstood field.

- **Canonical unit:** dimensionless
- **Conditions:** **wavelength (required)**, temperature (default 20 °C), medium (air vs. vacuum — catalogs use relative-to-air by convention)
- **Availability:** universal for optical glasses; often absent for display/cover glasses beyond a single value

**Do not store a single number.** Store:

1. **Reference values** at standard spectral lines: n_d (587.5618 nm, He), n_e (546.074 nm, Hg), n_C (656.2725 nm), n_F (486.1327 nm), n_g (435.8343 nm), n_i (365.0146 nm), n_t (1013.98 nm)
2. **Dispersion formula coefficients** — Sellmeier form is standard:

   n²(λ) − 1 = B₁λ²/(λ²−C₁) + B₂λ²/(λ²−C₂) + B₃λ²/(λ²−C₃)   [λ in µm]

   Store B₁–B₃, C₁–C₃, plus the **valid wavelength range** for the fit. Some catalogs use Schott, Laurent, Herzberger, or Conrady forms — store a `formula_type` discriminator and the coefficients generically as an array.

3. **Derived:** Abbe number v_d = (n_d − 1)/(n_F − n_C), and v_e likewise

**Search behavior:** the user picks a wavelength (default 587.56 nm) plus a min/max on n. Evaluate n at that wavelength from the Sellmeier fit, not from the nearest tabulated line. If the requested wavelength falls outside the fit's valid range, the glass is excluded and flagged, not extrapolated.

**Also expose:** Abbe number as its own filterable field. Optical designers filter on it constantly.

### 3.3 Hardness — Vickers (HV) and Knoop (HK)

These are different scales and **must not be interconverted silently.**

- **Canonical unit:** report both as dimensionless load-normalized numbers, and store the load
- **Conditions:** indenter load and dwell time (e.g., HK 0.1/20 = 0.1 kgf, 20 s). SCHOTT publishes HK 0.1/20. Display-glass makers more often publish HV at 200 g or similar.
- **Availability:** Knoop common in optical catalogs; Vickers common in display/technical glass. **Few glasses have both published.** Expect large null coverage on whichever one the user filters by.
- **Typical range:** HK 300–700; HV 400–800
- **Search:** two independent numeric ranges. Never populate one from the other.

Approximate conversions exist in the literature but are material-dependent and unreliable for glass. If you offer a conversion at all, it goes in a tooltip clearly labeled as an estimate, and it never enters the filter.

### 3.4 Fracture Toughness (K_IC)

- **Canonical unit:** MPa·m^0.5
- **Conditions:** **measurement method (required)** — indentation fracture (IF), single-edge precracked beam (SEPB), chevron notch (CNB), double torsion. Also environment/humidity, since glass is subcritically crack-sensitive.
- **Availability:** **poor.** This is the sparsest field in the entire dataset. Most manufacturers do not publish it. Most values will come from journal literature or be absent.
- **Typical range:** 0.6–1.1 for most silicate glasses; glass-ceramics run higher (1.5–2.5)
- **Search:** numeric range, but the UI must warn prominently that filtering on K_IC will exclude most of the catalog

Method matters more here than anywhere else — IF values commonly run 20–30% off from SEPB values for the same glass. Always display the method next to the value.

### 3.5 Elastic Modulus (E)

- **Canonical unit:** GPa
- **Conditions:** room temperature; measurement method (static vs. resonance/ultrasonic) if published
- **Availability:** good for optical catalogs, moderate elsewhere
- **Typical range:** 50–130 GPa
- **Search:** numeric range
- **Also capture** (not necessarily filterable in v1): Poisson's ratio ν, shear modulus G

### 3.6 Transmission (%)

The most computationally involved field.

- **Canonical unit:** percent (0–100)
- **Conditions:** **wavelength (required)**, **sample thickness (required)**, and **internal vs. external**

Critical distinction:

- **Internal transmittance (τ_i)** excludes Fresnel reflection losses at the surfaces — this is the material property. Catalogs publish it, typically at 5 mm and 25 mm.
- **External transmittance** includes surface reflections and is what you measure on an uncoated sample. It is always lower.

Internal transmittance scales with thickness by Beer–Lambert:

τ_i(d₂) = τ_i(d₁)^(d₂/d₁)

so you can compute at any thickness from one measured curve. External transmittance requires the refractive index at that wavelength to compute Fresnel losses:

R = ((n−1)/(n+1))²  per surface (normal incidence);  T_ext ≈ τ_i · (1−R)² / (1 − R²τ_i²)

**Storage:** a spectral curve per glass — array of (wavelength_nm, internal_transmittance, reference_thickness_mm) points. Curves are typically sampled at 5–25 nm intervals across roughly 250–2500 nm, denser near the UV cutoff where the curve falls off a cliff.

**Search behavior:** user specifies wavelength, thickness, min/max transmission, and internal-vs-external. Interpolate the curve (linear in log-τ, which is physically correct for absorption), rescale to the requested thickness, add Fresnel losses if external.

**Performance note:** interpolating curves at query time for 1,000 glasses is fine at this scale, but precomputing a materialized table at a standard wavelength grid (every 10 nm) at a 10 mm reference thickness makes the common case instant. Do both: materialized grid for filtering, exact interpolation for display.

**Edge case:** never interpolate across a UV cutoff edge, and never extrapolate beyond the measured range. Outside the measured range, the answer is "unknown," not zero.

### 3.7 Coefficient of Thermal Expansion (α or CTE)

- **Canonical unit:** 10⁻⁶/K (equivalently ppm/K)
- **Conditions:** **temperature range (required).** CTE is not constant. SCHOTT publishes α(−30/+70 °C) and α(20/300 °C) — for the same glass these can differ by 15%+.
- **Availability:** good
- **Typical range:** ~0 (ZERODUR, ULE) to ~10 for standard glasses; some specialty glasses higher
- **Search:** numeric range **plus a temperature-range selector.** Default to α(−30/+70) since that is closest to most operating conditions, but expose the choice.

Do not average or convert between temperature ranges. If a glass has only α(20/300) published and the user filters on α(−30/+70), that glass is "unknown" for this filter.

### 3.8 Supporting Fields (Not Filterable in v1, But Stored)

- Transformation temperature T_g (°C)
- Softening point (°C)
- Thermal conductivity (W/m·K)
- Specific heat (J/kg·K)
- Chemical resistance classes (climatic CR, stain FR, acid SR, alkali AR, phosphate PR — SCHOTT's classification)
- Stress-optical coefficient (nm/cm/MPa) — matters for polarization-sensitive designs
- dn/dT thermal coefficient of refractive index
- Chemical family (fused silica / borosilicate / crown / flint / lanthanum crown / fluorophosphate / glass-ceramic / chalcogenide / aluminosilicate)
- Status: preferred / standard / inquiry / obsolete
- RoHS and lead/arsenic-free flags

---

## 4. Data Model

### 4.1 Design Approach

Hybrid, deliberately:

- A **wide, denormalized table** of canonical scalar values for fast filtering
- **Normalized measurement tables** carrying full conditions and provenance for display and audit
- **Separate tables** for spectral curves and dispersion coefficients

The wide table is a materialized projection of the measurement tables under a documented canonicalization policy (§4.3). It is derived data — always regenerable, never the source of truth.

### 4.2 Core Schema (PostgreSQL)

```sql
CREATE TABLE manufacturer (
  id            SERIAL PRIMARY KEY,
  code          TEXT UNIQUE NOT NULL,   -- 'schott', 'hoya', 'ohara', 'cdgm', 'corning', 'agc'
  name          TEXT NOT NULL,
  full_name     TEXT,
  country       TEXT,
  website_url   TEXT,
  catalog_url   TEXT
);

CREATE TABLE glass (
  id                SERIAL PRIMARY KEY,
  manufacturer_id   INT NOT NULL REFERENCES manufacturer(id),
  name              TEXT NOT NULL,           -- 'N-BK7', 'S-FPL53', 'H-K9L'
  normalized_name   TEXT NOT NULL,           -- lowercase, punctuation-stripped, for matching
  aliases           TEXT[],                  -- former names, e.g. 'BK7'
  product_family    TEXT,                    -- 'optical glass', 'ZERODUR', 'HPFS', 'Dragontrail'
  chemical_family   TEXT,                    -- 'borosilicate crown', 'dense flint', ...
  status            TEXT,                    -- 'preferred'|'standard'|'inquiry'|'obsolete'
  description       TEXT,
  datasheet_url     TEXT,
  is_lead_free      BOOLEAN,
  is_arsenic_free   BOOLEAN,
  created_at        TIMESTAMPTZ DEFAULT now(),
  updated_at        TIMESTAMPTZ DEFAULT now(),
  UNIQUE (manufacturer_id, normalized_name)
);

CREATE TABLE source (
  id              SERIAL PRIMARY KEY,
  manufacturer_id INT REFERENCES manufacturer(id),
  title           TEXT NOT NULL,
  doc_type        TEXT,          -- 'datasheet'|'catalog'|'agf'|'literature'|'derived'
  version         TEXT,
  published_date  DATE,
  retrieved_date  DATE NOT NULL,
  url             TEXT,
  citation        TEXT           -- full citation for literature sources
);

-- Full-fidelity measurements with conditions and provenance
CREATE TABLE property_measurement (
  id              BIGSERIAL PRIMARY KEY,
  glass_id        INT NOT NULL REFERENCES glass(id) ON DELETE CASCADE,
  property_key    TEXT NOT NULL,   -- 'density'|'hardness_knoop'|'cte'|'fracture_toughness'|...
  value_num       DOUBLE PRECISION,
  value_text      TEXT,            -- for class-type values e.g. chemical resistance 'CR 2'
  unit            TEXT NOT NULL,
  uncertainty     DOUBLE PRECISION,
  conditions      JSONB NOT NULL DEFAULT '{}',
  -- conditions examples:
  --   CTE:       {"temp_min_c": -30, "temp_max_c": 70}
  --   Knoop:     {"load_kgf": 0.1, "dwell_s": 20}
  --   K_IC:      {"method": "SEPB", "environment": "ambient"}
  --   n:         {"wavelength_nm": 587.5618, "temp_c": 20}
  source_id       INT REFERENCES source(id),
  provenance_tier SMALLINT NOT NULL,   -- see 4.4
  notes           TEXT,
  verified_by     TEXT,
  verified_at     TIMESTAMPTZ
);

CREATE INDEX ON property_measurement (glass_id, property_key);
CREATE INDEX ON property_measurement USING GIN (conditions);

CREATE TABLE dispersion_formula (
  id                  SERIAL PRIMARY KEY,
  glass_id            INT NOT NULL REFERENCES glass(id) ON DELETE CASCADE,
  formula_type        TEXT NOT NULL,   -- 'sellmeier1'|'schott'|'laurent'|'herzberger'|'conrady'
  coefficients        DOUBLE PRECISION[] NOT NULL,
  wavelength_min_um   DOUBLE PRECISION NOT NULL,
  wavelength_max_um   DOUBLE PRECISION NOT NULL,
  temperature_c       DOUBLE PRECISION DEFAULT 20,
  source_id           INT REFERENCES source(id)
);

CREATE TABLE transmission_curve (
  id                 SERIAL PRIMARY KEY,
  glass_id           INT NOT NULL REFERENCES glass(id) ON DELETE CASCADE,
  reference_thickness_mm DOUBLE PRECISION NOT NULL,
  is_internal        BOOLEAN NOT NULL DEFAULT TRUE,
  points             JSONB NOT NULL,   -- [{"wl_nm": 250, "t": 0.02}, ...] sorted by wl
  wavelength_min_nm  DOUBLE PRECISION NOT NULL,
  wavelength_max_nm  DOUBLE PRECISION NOT NULL,
  source_id          INT REFERENCES source(id)
);

-- Denormalized filter projection. Regenerated from the above; never hand-edited.
CREATE TABLE glass_filter_view (
  glass_id              INT PRIMARY KEY REFERENCES glass(id) ON DELETE CASCADE,
  manufacturer_code     TEXT NOT NULL,
  name                  TEXT NOT NULL,
  density               DOUBLE PRECISION,
  n_d                   DOUBLE PRECISION,
  n_e                   DOUBLE PRECISION,
  abbe_d                DOUBLE PRECISION,
  abbe_e                DOUBLE PRECISION,
  hardness_knoop        DOUBLE PRECISION,
  hardness_vickers      DOUBLE PRECISION,
  fracture_toughness    DOUBLE PRECISION,
  elastic_modulus       DOUBLE PRECISION,
  poisson_ratio         DOUBLE PRECISION,
  cte_n30_70            DOUBLE PRECISION,   -- α(-30/+70 °C), 1e-6/K
  cte_20_300            DOUBLE PRECISION,   -- α(20/300 °C), 1e-6/K
  transformation_temp_c DOUBLE PRECISION,
  chemical_family       TEXT,
  status                TEXT,
  has_transmission_data BOOLEAN,
  has_dispersion_data   BOOLEAN
);

-- One b-tree index per filterable column; the planner will combine them.
CREATE INDEX ON glass_filter_view (density);
CREATE INDEX ON glass_filter_view (n_d);
CREATE INDEX ON glass_filter_view (abbe_d);
CREATE INDEX ON glass_filter_view (cte_n30_70);
-- ... etc for each filterable column

-- Precomputed transmission grid for fast filtering
CREATE TABLE transmission_grid (
  glass_id           INT NOT NULL REFERENCES glass(id) ON DELETE CASCADE,
  wavelength_nm      INT NOT NULL,      -- 10 nm steps
  internal_t_10mm    DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (glass_id, wavelength_nm)
);
CREATE INDEX ON transmission_grid (wavelength_nm, internal_t_10mm);

CREATE TABLE glass_equivalent (
  glass_a_id     INT NOT NULL REFERENCES glass(id) ON DELETE CASCADE,
  glass_b_id     INT NOT NULL REFERENCES glass(id) ON DELETE CASCADE,
  match_type     TEXT NOT NULL,   -- 'exact'|'near'|'functional'
  delta_n_d      DOUBLE PRECISION,
  delta_abbe     DOUBLE PRECISION,
  computed       BOOLEAN DEFAULT TRUE,
  PRIMARY KEY (glass_a_id, glass_b_id)
);
```

### 4.3 Canonicalization Policy

When multiple measurements exist for the same property, `glass_filter_view` picks one by this precedence:

1. Highest provenance tier (manufacturer datasheet beats literature)
2. Most recent source `published_date`
3. Preferred conditions where applicable (Knoop at 0.1/20; CTE at −30/+70; n at 587.5618 nm)
4. If still tied, lowest `id` for determinism

Document this policy in the UI. A user who sees 1.5168 should be able to find out exactly which document that came from.

### 4.4 Provenance Tiers

| Tier | Meaning | UI treatment |
|---|---|---|
| 1 | Manufacturer datasheet or official catalog | Plain value |
| 2 | Manufacturer-supplied machine data (`.agf`, Excel export) | Plain value |
| 3 | Computed from tier 1/2 data (e.g., n at 450 nm from Sellmeier; τ_i rescaled to 12 mm) | Italic, with a "calculated" marker |
| 4 | Peer-reviewed literature | Marked with source citation, distinct styling |
| 5 | Estimated or inferred | Marked clearly; **excluded from filters by default** |

Tier 5 values should be rare. If a property is mostly tier 5, reconsider shipping that property.

---

## 5. Search Behavior

### 5.1 The Null Problem

**This is the single most important UX decision in the app.**

If a user sets a fracture toughness range of 0.7–1.0, what happens to the 800 glasses with no published K_IC? Two wrong answers:

- Silently exclude them → the user concludes those glasses fail the requirement, which is false
- Silently include them → the result set is meaningless

The right answer: **exclude by default, but show the count of excluded-for-unknown glasses prominently, with a one-click toggle to include them.**

```
Fracture toughness: 0.7 – 1.0 MPa·m^0.5
  → 14 glasses match
  → 812 glasses excluded (no published value)  [Include unknowns]
```

Every range filter needs this. Track and report per-filter null exclusions, not just a global count.

### 5.2 Filter Semantics

- Filters combine with **AND**
- Each numeric filter is an independent min/max; either bound may be omitted (open-ended)
- Categorical filters (manufacturer, chemical family, status) are multi-select **OR** within the facet, **AND** across facets
- Inclusive bounds (`>=` / `<=`)
- Empty filter set returns everything, paginated

### 5.3 Condition-Dependent Filters

Three filters carry extra parameters:

| Filter | Extra parameters | Default |
|---|---|---|
| Refractive index | wavelength (nm) | 587.5618 |
| Transmission | wavelength (nm), thickness (mm), internal/external | 550 nm, 10 mm, internal |
| CTE | temperature range | −30/+70 °C |

Changing a parameter re-evaluates the filter. Make this visually obvious — the parameter belongs inside the filter card, not buried in settings.

### 5.4 Result Presentation

- Live result count that updates as filters change (debounce ~250 ms)
- Sortable table: any column, ascending/descending
- Default sort: manufacturer, then name
- Column visibility toggles; the columns the user is actively filtering on are shown automatically
- Pagination or virtualized scroll at 50 rows/page
- Row click opens the glass detail view

### 5.5 URL State

Encode the complete filter state in the query string so results are shareable and bookmarkable, and so the back button works. This substitutes for saved searches in v1.

```
/search?nd_min=1.60&nd_max=1.65&nd_wl=587.56
       &density_max=3.0
       &cte_min=&cte_max=8&cte_range=n30_70
       &trans_min=90&trans_wl=355&trans_thickness=10&trans_mode=internal
       &mfr=schott,ohara
       &include_unknown=fracture_toughness
```

Keep the parameter schema stable and versioned — people will paste these links into documents.

---

## 6. Application Features

### 6.1 Search Page (Primary Interface)

Layout: filter panel on the left (collapsible on mobile), results table on the right.

Each filter is a card containing:
- Property name and canonical unit
- Dual-handle range slider with the actual data min/max as endpoints
- Two numeric inputs (min, max) — **always provide these**; sliders alone are unusable for precise engineering values like a refractive index to four decimals
- Condition selectors where applicable
- Live match count and null-exclusion count
- Clear button

Above the results: active filter chips, total count, clear-all, export.

### 6.2 Glass Detail Page

- Header: name, manufacturer, family, status, link to manufacturer datasheet
- Property table with value, unit, conditions, source, provenance tier — every row cites its source
- Transmission curve chart (log-y for τ, wavelength on x, thickness selector)
- Dispersion curve chart (n vs. λ), with the valid range shaded and out-of-range regions visibly cut off
- Cross-manufacturer equivalents with Δn_d and Δv_d
- "Find similar" — nearest neighbors in normalized property space
- Copy-as-JSON / copy-as-CSV for a single glass

### 6.3 Comparison View

Select 2–6 glasses; get a side-by-side table with differences highlighted. Overlay transmission curves on one chart. This is heavily used — make it easy to get to from search results via checkboxes.

### 6.4 Glass Map (Abbe Diagram)

The classic n_d vs. v_d scatter plot, with v_d **descending** on the x-axis (that is the convention — reversing it will make optical designers distrust the whole tool). Color by manufacturer, size or opacity by an optional third property. Points respect the active filters. Click a point to open the glass. Box-select to filter.

This is the single highest-value differentiating feature for the optical audience. It is also the feature most likely to get the tool shared.

### 6.5 Export

CSV and JSON of the current result set, including active filter conditions and source citations in a header block. Engineers will paste this into reports and need the provenance to travel with it.

### 6.6 Unit Preferences

Global toggle for imperial/metric on density and CTE at minimum. Store canonical SI; convert only at the presentation layer. Never store converted values.

---

## 7. Data Contract and Optional API

Because the app ships static (§9), the primary "API" is a set of build-time generated JSON artifacts fetched by the client, not a live server. The shapes below define both — build the static artifacts first, and add the HTTP API later only if third parties want programmatic access.

### 7.1 Static Artifacts (Primary)

Generated at build time from Postgres, written to `/data/` and served as ordinary files:

```
/data/manifest.json          Build ID, generated-at timestamp, artifact hashes,
                             dataset version. Fetched first; everything else is
                             content-hashed and immutable-cacheable.

/data/glasses.json           All glasses, core scalar properties + dispersion
                             coefficients. ~1,200 records. This is the filter
                             corpus and loads on first paint.

/data/transmission-grid.bin  Quantized transmission grid (see 9.3). Binary, not
                             JSON. Lazy-loaded when the user first touches the
                             transmission filter.

/data/glass/{id}.json        Per-glass detail: full measurement records with
                             conditions and provenance, exact transmission curve,
                             equivalents. Lazy-loaded on detail page open.

/data/properties.json        Property metadata: keys, units, data min/max,
                             coverage %, condition schema. Drives filter UI config.

/data/sources.json           Source documents with citations and retrieval dates.
```

**Key property:** the client only needs `manifest.json` + `glasses.json` to run the entire search experience. Everything else is progressive enhancement.

### 7.2 Optional HTTP API (Later)

If you add a server, mirror the static shapes. Versioned under `/api/v1`:

```
GET  /api/v1/glasses
     Query params mirror the URL state schema in §5.5
     Returns: { results: [...], total: n, excluded_unknown: {property: count}, page, page_size }

GET  /api/v1/glasses/:id
     Full record with all measurements, conditions, sources, curves

GET  /api/v1/glasses/:id/transmission?thickness=10&mode=internal
     Interpolated curve at requested thickness

GET  /api/v1/glasses/:id/refractive-index?wavelength=1064
     Computed n with the formula type and validity flag

GET  /api/v1/glasses/:id/equivalents

POST /api/v1/compare
     Body: { glass_ids: [...] }

GET  /api/v1/manufacturers
GET  /api/v1/properties
     Property metadata: keys, units, ranges, coverage %, condition schema
GET  /api/v1/stats
     Coverage matrix — which manufacturers have which properties, and how complete
```

`properties.json` (or the `/properties` endpoint) should drive the UI's filter configuration so adding a property does not require a frontend change.

---

## 8. Ingestion Pipeline

Realistically 60–70% of total effort. Build it as a separate, well-tested module.

### 8.1 Stages

```
fetch → parse → normalize → validate → stage → review → publish → reproject
```

- **fetch** — download source documents; store the raw file with a content hash and retrieval date. Never parse a document you have not archived.
- **parse** — format-specific extractors:
  - `.agf` (Zemax ASCII glass catalog) — well-documented format containing dispersion formula type and coefficients, density, CTE, and relative partial dispersions. Best machine-readable source; write this parser first.
  - Excel/CSV catalogs — column mapping per manufacturer, kept in config not code
  - PDF datasheets — table extraction, then manual review. Assume this is semi-automatic at best. For Corning and AGC, plan for structured manual entry with a validation form.
- **normalize** — unit conversion to canonical, condition extraction, name normalization
- **validate** — see §8.2
- **stage** — write to a staging schema, never directly to production tables
- **review** — diff against current production values; anything that moved by more than a threshold requires human sign-off
- **publish** — transactional promotion from staging
- **reproject** — regenerate `glass_filter_view` and `transmission_grid`

### 8.2 Validation Rules

Reject or flag on:

- Value outside the physically plausible range for that property (density 0.5 or 15 → reject)
- Refractive index below 1.0 or above 4.0
- Abbe number outside 15–100
- Transmission outside [0, 1]
- Transmission curve non-monotonic in a way that suggests a parsing error (a sudden single-point spike)
- Sellmeier coefficients that produce a n_d differing from the tabulated n_d by more than 1×10⁻⁵ — **this catches most coefficient transcription errors and is the single most valuable check in the pipeline**
- CTE without a temperature range
- Hardness without a scale identifier
- Any measurement without a `source_id`
- Duplicate glass name within a manufacturer

### 8.3 Idempotency

Re-running ingestion on an unchanged source must produce zero changes. Use content hashing on source files and deterministic record keys.

---

## 9. Architecture and Technology Stack

### 9.1 Static-First Architecture

The deployed artifact is a **static site with the dataset embedded and all filtering done client-side.** There is no application server in the request path.

```
  BUILD TIME (your machine / CI)          RUNTIME (user's browser)
  ────────────────────────────────        ──────────────────────────────
  source docs → ingestion pipeline
                      ↓
                  PostgreSQL          ←── curation, provenance, audit
                      ↓                    (never exposed to users)
              build-time exporter
                      ↓
              static JSON + binary     ──→ fetched once, filtered in-memory
              + prerendered HTML       ──→ served from any CDN or file server
```

Postgres remains exactly as specified in §4. It is the source of truth for curation, provenance, and validation. It simply never serves a user request.

**Why this is the right call here, not over-engineering:**

- **Works behind the Great Firewall.** No cross-border database round trips, no serverless cold starts routed through DPI inspection. See §13.
- **Works offline.** The whole app runs from a laptop with no network — the single most reliable way to demo in a client's conference room.
- **Filtering is faster than a server round trip.** ~1,200 records in a typed array filter in well under 1 ms. A network call to even a nearby server costs 50–200 ms. Client-side filtering makes the live-updating result count in §5.4 feel instant.
- **Hosting becomes trivial and portable.** Any static host works, including a Chinese CDN later if you get an ICP filing.
- **Cheap.** Object storage plus CDN for a few dollars a month.

**Trade-offs, stated plainly:**

- Initial payload of roughly 300–600 KB gzipped before the app is interactive. Acceptable; mitigate with prerendered HTML for the landing and detail pages so first paint doesn't wait on the data.
- The full dataset is trivially scrapeable. Given §2, the data is published catalog information you are indexing and attributing anyway — but be deliberate about it rather than surprised by it.
- Rebuilding and redeploying is required for a data update. Fine at a quarterly catalog cadence; would be wrong at hourly.
- If the dataset ever grows past ~10,000 glasses or you add per-user features, revisit. The schema in §4 does not need to change to add a server later — §7.2 already defines the shapes.

### 9.2 Stack

| Layer | Choice | Why |
|---|---|---|
| Framework | Next.js (App Router) with `output: 'export'`, or Astro | Static export. Astro is arguably a better fit — less framework shipped to the client — but Next is fine if you prefer it. **Not** SSR, **not** serverless functions. |
| Language | TypeScript | Physics math needs types |
| Build-time DB | PostgreSQL (local or a cheap managed instance) | Curation and provenance per §4; not in the request path |
| ORM | Drizzle | Used by the exporter and ingestion only |
| UI | React + Tailwind + shadcn/ui | Range slider, table, combobox primitives already exist |
| Fonts | **Self-hosted woff2 via Fontsource or local files** | Non-negotiable — see §13.3 |
| Charts | visx or uPlot | Transmission curves and the Abbe diagram. uPlot is very small and fast for the curves; visx if the glass map needs box-select. Recharts is acceptable but heavier. |
| Client filtering | Plain TypeScript over typed arrays | No query library needed at this size |
| Ingestion | Python (pandas, pdfplumber) | Separate module; PDF extraction is heavy |
| Hosting | Static files on HK-region object storage + CDN | See §13.2 |
| Testing | Vitest + Playwright | Unit tests on the physics math, E2E on filter flows |

**Do not use:** Vercel or Netlify (see §13.1), Elasticsearch, a vector database, serverless functions in the request path, or a microservice architecture. The dataset is under 1,200 rows.

### 9.3 Client-Side Data Encoding

Payload size is the only real constraint on the static approach, so encode deliberately.

**Core scalars — `glasses.json`.** Roughly 20 numeric fields plus a few strings per glass. Emit as a **columnar structure** (parallel arrays per property, indexed by glass position) rather than an array of objects. This eliminates repeated key strings and compresses far better — expect 80–150 KB gzipped for ~1,200 glasses. It is also directly loadable into `Float64Array` for filtering.

Use `null` for unknown values and keep a parallel presence bitmap per property so the null-exclusion counts in §5.1 are computed by a cheap bitwise operation rather than a scan.

**Dispersion coefficients.** Six floats plus a validity range and formula type per glass. Small — bundle with the core scalars. Sellmeier evaluation runs in the browser.

**Transmission grid — `transmission-grid.bin`.** This is the bulky one. A 10 nm grid from 250–2500 nm is 226 points × ~1,200 glasses ≈ 271,000 values. Encode as **quantized `Uint8Array`**, mapping internal transmittance 0–1 to 0–255. That is ~271 KB raw and roughly 80–120 KB gzipped, versus several MB as JSON.

Quantization gives about 0.4% resolution, which is more than adequate for *filtering*. The exact curve for *display and detail-page math* comes from the per-glass JSON, which stores full precision. Filter on the approximation, display the real value — and make sure the filter's quantization never excludes a glass that would qualify at full precision (round bounds outward).

Lazy-load this file when the user first opens the transmission filter, not on initial page load.

**Per-glass detail — `glass/{id}.json`.** Full measurement records with conditions and provenance, exact transmission curve, equivalents. A few KB each, fetched on demand.

### 9.4 Physics in the Browser

Moving §3's math client-side is the main code change from a server architecture. Implement as a standalone, dependency-free TypeScript module — it should be unit-testable in isolation and reusable if you ever add a server.

- `evaluateDispersion(formula, coefficients, wavelengthUm)` → `{ n, inRange }`. Returns `inRange: false` rather than a number outside the fit's validity window. Never extrapolate.
- `rescaleTransmittance(tau, fromMm, toMm)` → Beer–Lambert power law
- `internalToExternal(tau, n)` → Fresnel correction
- `interpolateCurve(points, wavelengthNm)` → linear in log-τ, refusing to interpolate across a measurement gap or beyond the measured range

Run the transmission filter over the quantized grid in a **Web Worker** if profiling shows jank — but measure first. At this dataset size it is very likely fast enough on the main thread, and a worker adds real complexity.

---

## 10. Build Phases

### Phase 1 — Data Foundation
- Schema and migrations
- `.agf` parser
- Ingest SCHOTT optical catalog end to end (best-documented, most complete)
- Validation rules and golden-record tests
- Seed ~120 glasses

**Exit criterion:** N-BK7 and five other reference glasses match their published datasheets exactly on every stored property.

### Phase 2 — Build-Time Export and Core Search
- Build-time exporter: Postgres → columnar `glasses.json` + `properties.json` + `manifest.json`
- Static export configured and verified (no SSR, no serverless functions)
- Client-side filter engine over typed arrays, all eight properties
- Search UI with range filters and results table
- Null-handling with per-filter exclusion counts via presence bitmaps
- URL state encoding
- Glass detail page with lazy-loaded per-glass JSON

**Exit criterion:** a designer can answer "which SCHOTT glasses have n_d 1.60–1.65 and density under 3.0" in under 30 seconds — and the whole thing runs from `npx serve` with the network disconnected.

### Phase 3 — Physics
- Standalone physics module: Sellmeier evaluation at arbitrary wavelength
- Transmission interpolation, thickness rescaling, Fresnel correction
- Quantized transmission grid export and lazy loading
- Transmission and dispersion charts
- Wavelength/thickness/temperature-range selectors in filters

**Exit criterion:** computed n at 1064 nm and computed τ_i at 12 mm match hand-calculated values to 5 significant figures, and grid-quantized filter results are a superset of full-precision results (never a subset).

### Phase 4 — Deployment and China Readiness
- GFW dependency audit per §13.3, enforced by the CI check in §13.5
- Self-hosted fonts; remove all third-party runtime asset fetches
- Deploy to HK-region static hosting with a custom `.com` domain
- Offline demo build verified on the actual demo laptop
- Payload budget check: initial interactive load under 600 KB gzipped

**Exit criterion:** the site loads fully with an outbound blocklist applied for `*.googleapis.com`, `*.gstatic.com`, `*.vercel.app`, and the other domains in §13.3 — and the offline build works with WiFi off.

### Phase 5 — Breadth
- Ingest HOYA, OHARA, CDGM
- Cross-manufacturer equivalents (computed by Δn_d and Δv_d thresholds, then reviewed)
- Comparison view
- Glass map

### Phase 6 — The Hard Sources
- Corning and AGC via manual/semi-automatic entry
- Fracture toughness literature sourcing with citations
- Coverage/stats page showing exactly what is and is not known

### Phase 7 — Polish
- Export, unit preferences, mobile layout
- Simplified Chinese localization (§13.4) if the China audience matters commercially
- Performance pass
- Accessibility audit

---

## 11. Testing

### 11.1 Golden Records

Hardcode known reference values and assert against them on every build. Verify these numbers against current datasheets before committing them — catalogs get revised, and a stale golden record is worse than none.

Suggested starting set, spanning the property space:

| Glass | Properties to pin |
|---|---|
| SCHOTT N-BK7 | n_d, v_d, density, Knoop, E, ν, α(−30/+70), α(20/300), T_g |
| Corning HPFS 7980 (fused silica) | n_d, density, α, E, Knoop, deep-UV transmission |
| SCHOTT ZERODUR | near-zero α, density, E, Knoop |
| OHARA S-FPL53 | very low dispersion — tests the high-v_d end |
| A dense flint (e.g. SCHOTT N-SF11) | high n, high density — tests the other extreme |
| An IR glass | tests wavelength range handling well beyond the visible |

### 11.2 Physics Tests

- Sellmeier evaluation reproduces every tabulated n line to within 1×10⁻⁵
- Beer–Lambert thickness rescaling round-trips: rescale 5 mm → 25 mm → 5 mm returns the original
- Fresnel correction at normal incidence matches hand calculation
- Wavelength outside the fit range returns "unknown," never a number
- CTE across different temperature ranges never silently interconverts

### 11.3 Search Tests

- Every combination of two filters returns a subset of each filter alone
- Null exclusion counts are correct and per-filter
- URL state round-trips exactly
- Result count matches result rows

---

## 12. Open Questions to Resolve

1. **Confirm CDGM's exact legal entity name.** Resolved to CDGM — Chengdu Guangming Optoelectronic Co., Ltd. (成都光明光电股份有限公司), sometimes written CDGM Glass Co., Ltd. Use `cdgm` as the manufacturer code. Verify the exact English legal name against their own materials before it appears in user-facing attribution.
2. **How is fracture toughness sourced?** If literature-only, decide the citation standard and who does the sourcing. This property may need to ship in a later phase than the rest.
3. **Which AGC and Corning product lines are in scope?** Their display/cover glasses have a different property profile than optical glass (Vickers rather than Knoop, no Sellmeier coefficients, no τ_i curves). Mixing them in without care will make the coverage look worse than it is.
4. **Update cadence.** Quarterly catalog re-check? Who owns it?
5. **Do you need melt data?** Catalog values are nominal; actual melts vary in n_d by ±0.001 or so. Out of scope for v1, but worth knowing whether your users will ask.
6. **Public or gated?** Affects the legal review in §2 and whether you need accounts at all.
7. **Does the China audience become a commercial priority?** If yes, that triggers the ICP path in §13.6 and the localization work in §13.4 — both are months of lead time, so decide early.

---

## 13. Deployment and China Accessibility

Four of the six target manufacturers are Asian, and CDGM is mainland Chinese. The tool will be demoed and used inside mainland China. That is a hard architectural constraint, not a deployment detail.

### 13.1 Do Not Use Vercel or Netlify

`vercel.app` is heavily blocked in mainland China — the Great Firewall poisons its DNS, drops packets, and breaks TLS handshakes. As of August 2026, the large majority of tested `vercel.app` URLs fail from the mainland. Custom domains on Vercel mitigate but do not solve this, because the underlying routing and edge network are the problem. Vercel's own documentation states plainly that they cannot guarantee availability or performance within mainland China.

Netlify has the same class of problem. Neither is acceptable for this project.

This matters even beyond the China case: a demo that fails in front of a customer is worse than no demo.

### 13.2 Hosting Tiers

**Tier 0 — Local, for live demos. Use this in the room.**

The static build runs from a laptop with no network at all. This is the most reliable way to demo to a manufacturer, because conference-room WiFi is a bigger practical risk than the firewall.

- `npm run build` produces a static directory; serve it with any local static server
- **Note:** `file://` will not work — `fetch()` of the JSON artifacts is blocked by CORS on the file protocol. A local HTTP server is required. Ship a one-command script (`npm run demo`) that builds and serves, and document it.
- Verify the offline build on the actual demo laptop before travelling, not on the dev machine

**Tier 1 — Hong Kong static hosting. This is the default production deployment.**

Hong Kong is outside the Great Firewall and requires **no ICP filing**, since filing applies only to servers physically inside mainland China. Latency into the mainland is acceptable and peering is good.

- Alibaba Cloud (HK region) OSS + CDN, or Tencent Cloud (HK) COS + CDN — best mainland peering
- Alternatively a small HK VPS running nginx over the static directory; dead simple and cheap
- Use a `.com` domain. Avoid `.dev` and `.app` — they are HSTS-preloaded Google TLDs and have caused problems for China access and for later ICP filing.
- Serve over HTTPS, but **disable ECH/ESNI** if your provider offers it — it is blocked in China and will break the connection outright.

Expect variable performance from the mainland. Traffic still crosses the border and is subject to inspection; it will be slower and jitterier than a mainland-hosted site. The static architecture absorbs most of this, because after first load the app needs no further network.

**Tier 2 — Mainland hosting with ICP.** Only if this becomes a commercial product with Chinese customers. See §13.6.

**Optional: dual deploy.** Nothing stops you from also pushing the same static output to a global host (Cloudflare Pages, GitHub Pages, S3+CloudFront) for non-China users. Same artifact, different bucket. Keep HK as the canonical domain if the China audience is primary.

### 13.3 Blocked Dependency Audit

These fail from mainland China. The failure mode is the ugly one: the browser hangs for 10–20 seconds waiting on a timeout before rendering, which reads as "this app is broken" rather than "one asset failed."

| Blocked | Fix |
|---|---|
| `fonts.googleapis.com`, `fonts.gstatic.com` | **Self-host woff2.** Use Fontsource npm packages or download via google-webfonts-helper. Next.js `next/font/google` self-hosts at build time and is fine — but a raw `<link>` or CSS `@import` is not. This is the single most common cause of broken sites in China. |
| Google Analytics, Tag Manager | Omit, or use a self-hosted analytics option |
| Google reCAPTCHA | Not needed — no forms in v1 |
| Google Maps, YouTube embeds | Not needed |
| `ajax.googleapis.com` | Bundle everything; no CDN script tags |
| `cdnjs.cloudflare.com`, `unpkg.com`, `jsdelivr.net` | Inconsistent at best. Bundle all dependencies at build time. |
| Cross-border database calls | Eliminated by the static architecture — this is a large part of why §9.1 is structured that way |

**Rule for the implementer: the built site must make zero requests to any origin other than its own.** That is a simple, checkable invariant, and it happens to solve the China problem completely.

### 13.4 Localization (Defer, But Design For It)

Not required for v1, but do not paint yourself into a corner:

- Keep all UI strings in a message catalog from the start, not inline in components
- Glass names, manufacturer names, and property values are never translated — only UI chrome
- If you add Simplified Chinese, use a self-hosted CJK font subset (Noto Sans SC). Full CJK fonts are megabytes; subset aggressively or the payload budget in §9.1 blows up.
- Chemical family and property names have established Chinese technical terms — have a domain speaker review rather than machine-translating

### 13.5 CI Check

Add an automated check to the build so this cannot regress:

- Parse the built output for external origins in `<link>`, `<script>`, `@import`, `url()`, and `fetch()` calls
- Fail the build on any origin outside the deployment domain
- Maintain the §13.3 table as an explicit blocklist with clear error messages
- Run a Playwright test with external origins blocked at the network layer, asserting the app still reaches interactive

### 13.6 If ICP Becomes Necessary

Only relevant if you are selling into China, running Baidu ads, or need mainland-grade performance.

- A foreign entity **cannot** file directly. MIIT requires a registered Chinese entity first — a WFOE, a joint venture, or a sponsoring Chinese partner.
- Starting from zero, plan **3–6 months** end to end, with entity incorporation as the longest leg. With an entity already in place, the filing itself typically runs 20–60 working days.
- The filing itself is free for a non-commercial informational site (ICP备案). The costs are entity setup and mainland hosting. A commercial ICP license (ICP许可证) is a separate, stricter process required if you sell subscriptions or take payment.
- Hosting must be with an approved mainland provider — Alibaba Cloud, Tencent Cloud, or Huawei Cloud.
- Requirements include a Chinese-language site description of roughly 200–500 characters and a hosting agreement with the Chinese provider.
- **A sponsoring Chinese partner is a plausible shortcut here** — if a mainland glass manufacturer becomes a design partner, they may be able to sponsor the filing. Worth raising in conversations.

Because the deployed artifact is static, migrating to mainland hosting later is a bucket change, not a rewrite. That optionality is deliberate.

---

## Appendix A — Property Quick Reference

| Property | Canonical unit | Required conditions | Expected coverage |
|---|---|---|---|
| Density | g/cm³ | — | ~100% |
| Refractive index | — | wavelength, temp | ~100% optical, partial technical |
| Abbe number | — | d-line or e-line | ~100% optical |
| Hardness (Knoop) | HK | load, dwell | high optical, low technical |
| Hardness (Vickers) | HV | load, dwell | low optical, high technical |
| Fracture toughness | MPa·m^0.5 | method | **very low** |
| Elastic modulus | GPa | — | good |
| Poisson's ratio | — | — | good |
| Transmission | % | wavelength, thickness, int/ext | good optical, partial technical |
| CTE | 10⁻⁶/K | temperature range | good |

## Appendix B — Standard Spectral Lines

| Symbol | Wavelength (nm) | Source |
|---|---|---|
| i | 365.0146 | Hg |
| h | 404.6561 | Hg |
| g | 435.8343 | Hg |
| F′ | 479.9914 | Cd |
| F | 486.1327 | H |
| e | 546.0740 | Hg |
| d | 587.5618 | He |
| D | 589.2938 | Na |
| C′ | 643.8469 | Cd |
| C | 656.2725 | H |
| r | 706.5188 | He |
| t | 1013.98 | Hg |
