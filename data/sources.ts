import type { SeedManufacturer, SeedSource } from './types';

export const manufacturers: SeedManufacturer[] = [
  {
    code: 'schott',
    name: 'SCHOTT',
    fullName: 'SCHOTT AG',
    country: 'Germany',
    websiteUrl: 'https://www.schott.com',
  },
  {
    code: 'hoya',
    name: 'HOYA',
    fullName: 'HOYA Corporation',
    country: 'Japan',
    websiteUrl: 'https://www.hoya-opticalworld.com',
  },
  {
    code: 'ohara',
    name: 'OHARA',
    fullName: 'OHARA Inc.',
    country: 'Japan',
    websiteUrl: 'https://www.oharacorp.com',
  },
  {
    code: 'cdgm',
    name: 'CDGM',
    fullName: 'CDGM — Chengdu Guangming Optoelectronic Co., Ltd.',
    country: 'China',
    websiteUrl: 'http://www.cdgmgd.com',
  },
  {
    code: 'corning',
    name: 'Corning',
    fullName: 'Corning Incorporated',
    country: 'USA',
    websiteUrl: 'https://www.corning.com',
  },
  {
    code: 'agc',
    name: 'AGC',
    fullName: 'AGC Inc. (Asahi Glass Company)',
    country: 'Japan',
    websiteUrl: 'https://www.agc.com',
  },
];

/**
 * Source documents (spec §2, §4.2 `source`).
 *
 * NOTE (seed dataset): retrieved_date marks when these values were curated
 * into the seed set. Before public launch every value must be re-verified
 * against the current manufacturer document and the version/publishedDate
 * fields filled from that document (spec §11.1).
 */
export const sources: SeedSource[] = [
  {
    ref: 'schott-catalog',
    manufacturer: 'schott',
    title: 'SCHOTT Optical Glass — Datasheets / Catalog',
    docType: 'catalog',
    retrievedDate: '2026-08-20',
    url: 'https://www.schott.com/en-us/products/optical-glass',
  },
  {
    ref: 'schott-agf',
    manufacturer: 'schott',
    title: 'SCHOTT Zemax glass catalog (schott.agf)',
    docType: 'agf',
    version: 'status as of 1 June 2018',
    retrievedDate: '2026-08-21',
    url: 'https://github.com/nzhagen/zemaxglass',
    citation:
      'Zemax .agf distribution mirrored by the zemaxglass project; "Reproduced here by permission of RadiantZemax". Verify redistribution terms and refresh from the current SCHOTT release before launch (spec §2).',
  },
  {
    ref: 'ohara-agf',
    manufacturer: 'ohara',
    title: 'OHARA Zemax glass catalog (ohara.agf)',
    docType: 'agf',
    retrievedDate: '2026-08-21',
    url: 'https://github.com/nzhagen/zemaxglass',
    citation:
      'Zemax .agf distribution mirrored by the zemaxglass project. Verify redistribution terms and refresh from the current OHARA release before launch (spec §2).',
  },
  {
    ref: 'hoya-agf',
    manufacturer: 'hoya',
    title: 'HOYA Zemax glass catalog (hoya.agf)',
    docType: 'agf',
    retrievedDate: '2026-08-21',
    url: 'https://github.com/nzhagen/zemaxglass',
    citation:
      'Zemax .agf distribution mirrored by the zemaxglass project. Verify redistribution terms and refresh from the current HOYA release before launch (spec §2).',
  },
  {
    ref: 'cdgm-agf',
    manufacturer: 'cdgm',
    title: 'CDGM Zemax glass catalog (cdgm.agf)',
    docType: 'agf',
    retrievedDate: '2026-08-21',
    url: 'https://github.com/nzhagen/zemaxglass',
    citation:
      'Zemax .agf distribution mirrored by the zemaxglass project. Verify redistribution terms and refresh from the current CDGM release before launch (spec §2).',
  },
  {
    ref: 'schott-technical',
    manufacturer: 'schott',
    title: 'SCHOTT Technical Glass datasheets (ZERODUR, BOROFLOAT, D 263, AF 32)',
    docType: 'datasheet',
    retrievedDate: '2026-08-20',
    url: 'https://www.schott.com/en-us/products',
  },
  {
    ref: 'hoya-catalog',
    manufacturer: 'hoya',
    title: 'HOYA Optical Glass Master Datasheet',
    docType: 'catalog',
    retrievedDate: '2026-08-20',
    url: 'https://www.hoya-opticalworld.com',
  },
  {
    ref: 'ohara-catalog',
    manufacturer: 'ohara',
    title: 'OHARA Optical Glass Catalog',
    docType: 'catalog',
    retrievedDate: '2026-08-20',
    url: 'https://www.oharacorp.com/catalog.html',
  },
  {
    ref: 'cdgm-catalog',
    manufacturer: 'cdgm',
    title: 'CDGM Optical Glass Catalog',
    docType: 'catalog',
    retrievedDate: '2026-08-20',
    url: 'http://www.cdgmgd.com',
  },
  {
    ref: 'corning-hpfs',
    manufacturer: 'corning',
    title: 'Corning HPFS 7979/7980/8655 Fused Silica product sheet',
    docType: 'datasheet',
    retrievedDate: '2026-08-20',
    url: 'https://www.corning.com/advanced-optics',
  },
  {
    ref: 'corning-ule',
    manufacturer: 'corning',
    title: 'Corning ULE 7972 product sheet',
    docType: 'datasheet',
    retrievedDate: '2026-08-20',
  },
  {
    ref: 'corning-pyrex',
    manufacturer: 'corning',
    title: 'Corning Pyrex 7740 properties sheet',
    docType: 'datasheet',
    retrievedDate: '2026-08-20',
  },
  {
    ref: 'corning-gorilla',
    manufacturer: 'corning',
    title: 'Corning Gorilla Glass 3 product information sheet',
    docType: 'datasheet',
    retrievedDate: '2026-08-20',
  },
  {
    ref: 'corning-eaglexg-pi',
    manufacturer: 'corning',
    title: 'Corning EAGLE XG Slim Glass — Product Information Sheet',
    docType: 'datasheet',
    version: 'August 2013',
    publishedDate: '2013-08-01',
    retrievedDate: '2026-08-24',
    url: 'https://www.corning.com/worldwide/en/products/display-glass.html',
    citation:
      'Corning Display Technologies, EAGLE XG Slim Product Information Sheet (Aug 2013). Retrieved from a public mirror; corning.com blocks automated retrieval — re-verify against the current corning.com document before launch.',
  },
  {
    ref: 'corning-gg5-pi',
    manufacturer: 'corning',
    title: 'Corning Gorilla Glass 5 — Product Information Sheet (2016)',
    docType: 'datasheet',
    version: '2016',
    publishedDate: '2016-07-01',
    retrievedDate: '2026-08-24',
    url: 'https://www.corning.com/gorillaglass',
    citation:
      'Values from the 2016 Gorilla Glass 5 PI sheet as republished by secondary catalogs (directindustry/scribd); the original PDF is not directly retrievable by automation. Re-verify against Corning before launch.',
  },
  {
    ref: 'corning-willow-fact',
    manufacturer: 'corning',
    title: 'Corning Willow Glass Fact Sheet',
    docType: 'datasheet',
    version: 'August 2019',
    publishedDate: '2019-08-01',
    retrievedDate: '2026-08-24',
    url: 'https://www.corning.com/worldwide/en/innovation/corning-emerging-innovations/corning-willow-glass.html',
    citation:
      'Corning Willow Glass Fact Sheets (Aug 2019), values as republished in search indices; corning.com blocks automated retrieval — re-verify before launch.',
  },
  {
    ref: 'pgo-corning',
    manufacturer: 'corning',
    title: 'PGO (Präzisions Glas & Optik) distributor datasheets for Corning 0211 and VYCOR 7913',
    docType: 'datasheet',
    retrievedDate: '2026-08-24',
    url: 'https://www.pgo-online.com/intl/0211.html',
    citation:
      'Distributor republication of Corning data for discontinued products (0211 microsheet, VYCOR 7913). Both products are discontinued by Corning; PGO sells remaining stock.',
  },
  {
    ref: 'matweb-corning',
    manufacturer: 'corning',
    title: 'MatWeb / third-party compilations of Corning datasheet values',
    docType: 'literature',
    retrievedDate: '2026-08-24',
    url: 'https://www.matweb.com',
    citation:
      'Engineering-database compilations (MatWeb; Songhan/lookpolymers mirror) of values credited "Information provided by Corning Incorporated". Used for MACOR and VYCOR mechanicals; re-verify against Corning documents before launch.',
  },
  {
    ref: 'agc-datasheets',
    manufacturer: 'agc',
    title: 'AGC display/cover glass datasheets (Dragontrail, AN100)',
    docType: 'datasheet',
    retrievedDate: '2026-08-20',
  },
  {
    ref: 'lit-malitson-1965',
    title: 'Malitson, fused silica dispersion',
    docType: 'literature',
    retrievedDate: '2026-08-20',
    citation:
      'I. H. Malitson, "Interspecimen Comparison of the Refractive Index of Fused Silica", J. Opt. Soc. Am. 55, 1205–1209 (1965)',
  },
  {
    ref: 'lit-glass-kic',
    title: 'Literature compilation — fracture toughness of optical glasses',
    docType: 'literature',
    retrievedDate: '2026-08-20',
    citation:
      'Compiled from published SEPB/IF measurements on commercial silicate glasses; method noted per value. Values vary 20–30% between methods.',
  },
  {
    ref: 'seed-estimate',
    title: 'Seed estimate (unverified) — pending catalog verification',
    docType: 'derived',
    retrievedDate: '2026-08-20',
    citation:
      'Approximate value entered during seed curation; representative shape/magnitude only. Must be replaced by catalog data before launch.',
  },
];
