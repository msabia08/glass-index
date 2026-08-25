import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadDataset, loadTransmissionGrid, type Dataset } from '../lib/dataset';
import { applyFilters, type FilterState } from '../lib/filters';
import { decodeState, encodeState, type AppState, type View } from '../lib/urlstate';
import type { UnitSystem } from '../lib/format';
import { SearchView } from './SearchView';
import { DetailView } from './DetailView';
import { CompareView } from './CompareView';
import { MapView } from './MapView';
import { STR } from './strings';

function readUnits(): UnitSystem {
  try {
    return localStorage.getItem('gpi-units') === 'imperial' ? 'imperial' : 'metric';
  } catch {
    return 'metric';
  }
}

export function App() {
  const [ds, setDs] = useState<Dataset | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [grid, setGrid] = useState<Uint8Array | null>(null);
  const [gridLoading, setGridLoading] = useState(false);
  const [state, setState] = useState<AppState>(() => decodeState(window.location.search));
  const [units, setUnits] = useState<UnitSystem>(readUnits);
  const urlTimer = useRef<number | null>(null);

  useEffect(() => {
    loadDataset().then(setDs).catch((e) => setLoadError(String(e)));
  }, []);

  useEffect(() => {
    const onPop = () => setState(decodeState(window.location.search));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // lazy-load the transmission grid the first time the filter is touched (§9.3)
  const transWanted = state.filters.trans !== undefined;
  useEffect(() => {
    if (transWanted && !grid && !gridLoading) {
      setGridLoading(true);
      loadTransmissionGrid()
        .then(setGrid)
        .finally(() => setGridLoading(false));
    }
  }, [transWanted, grid, gridLoading]);

  const syncUrl = useCallback((s: AppState, push: boolean) => {
    const qs = encodeState(s);
    const url = qs ? `?${qs}` : window.location.pathname;
    if (urlTimer.current !== null) window.clearTimeout(urlTimer.current);
    if (push) {
      window.history.pushState(null, '', url);
    } else {
      // debounce replace so slider drags don't spam history (§5.4)
      urlTimer.current = window.setTimeout(() => {
        window.history.replaceState(null, '', url);
      }, 250);
    }
  }, []);

  const update = useCallback(
    (patch: Partial<AppState>, push = false) => {
      setState((prev) => {
        const next = { ...prev, ...patch };
        syncUrl(next, push);
        return next;
      });
    },
    [syncUrl],
  );

  const result = useMemo(
    () => (ds ? applyFilters(ds, state.filters, grid) : null),
    [ds, state.filters, grid],
  );

  const setFilters = (filters: FilterState) => update({ filters, page: 1 });

  const openGlass = (id: string) => update({ view: 'detail', glassId: id }, true);

  const toggleCompare = (id: string) => {
    const cur = state.compareIds;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(0, 6);
    update({ compareIds: next });
  };

  const nav = (view: View) => update({ view }, true);

  const setUnitsPersist = (u: UnitSystem) => {
    setUnits(u);
    try {
      localStorage.setItem('gpi-units', u);
    } catch {
      /* ignore */
    }
  };

  if (loadError) {
    return (
      <div className="app-error">
        <h1>{STR.appTitle}</h1>
        <p className="error">{loadError}</p>
        <p className="note">
          If you opened this from the file system: the data files cannot be fetched over
          file:// — run <code>npm run demo</code> (or any local static server) instead.
        </p>
      </div>
    );
  }
  if (!ds || !result) {
    return <div className="app-loading">{STR.loading}</div>;
  }

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand" onClick={() => nav('search')} role="button" tabIndex={0}>
          <h1>{STR.appTitle}</h1>
          <span className="tagline">{STR.tagline}</span>
        </div>
        <nav>
          {(
            [
              ['search', STR.nav.search],
              ['map', STR.nav.map],
              ['compare', `${STR.nav.compare}${state.compareIds.length ? ` (${state.compareIds.length})` : ''}`],
              ['about', STR.nav.about],
            ] as Array<[View, string]>
          ).map(([v, label]) => (
            <button
              key={v}
              className={`nav-btn${state.view === v ? ' current' : ''}`}
              onClick={() => nav(v)}
            >
              {label}
            </button>
          ))}
          <label className="units-toggle">
            {STR.units}
            <select value={units} onChange={(e) => setUnitsPersist(e.target.value as UnitSystem)}>
              <option value="metric">{STR.metric}</option>
              <option value="imperial">{STR.imperial}</option>
            </select>
          </label>
        </nav>
      </header>

      <div className="seed-banner">{STR.seedBanner}</div>

      <main>
        {state.view === 'search' && (
          <SearchView
            ds={ds}
            grid={grid}
            gridLoading={gridLoading}
            filters={state.filters}
            result={result}
            sort={state.sort}
            sortDir={state.sortDir}
            page={state.page}
            query={state.query}
            compareIds={state.compareIds}
            units={units}
            onFilters={setFilters}
            onSort={(sort, sortDir) => update({ sort, sortDir })}
            onPage={(page) => update({ page })}
            onQuery={(query) => update({ query, page: 1 })}
            onOpenGlass={openGlass}
            onToggleCompare={toggleCompare}
          />
        )}
        {state.view === 'detail' && state.glassId && (
          <DetailView
            glassId={state.glassId}
            onBack={() => window.history.length > 1 ? window.history.back() : nav('search')}
            onOpenGlass={openGlass}
          />
        )}
        {state.view === 'compare' && (
          <CompareView
            ids={state.compareIds}
            onOpenGlass={openGlass}
            onRemove={toggleCompare}
          />
        )}
        {state.view === 'map' && (
          <MapView
            ds={ds}
            result={result}
            filters={state.filters}
            onOpenGlass={openGlass}
            onFilters={setFilters}
          />
        )}
        {state.view === 'about' && <About ds={ds} />}
      </main>

      <footer className="app-footer">
        dataset {ds.manifest.datasetVersion} · build {ds.manifest.buildId} ·{' '}
        {ds.count} glasses · fully static, no external requests
      </footer>
    </div>
  );
}

function About({ ds }: { ds: Dataset }) {
  return (
    <div className="about">
      <h1>{STR.appTitle}</h1>
      <p>{STR.tagline}</p>
      <h2>Provenance</h2>
      <p>{STR.aboutProvenance}</p>
      <h2>Data coverage</h2>
      <div className="table-wrap">
        <table className="prop-table">
          <thead>
            <tr><th>Property</th><th>Unit</th><th>Coverage</th></tr>
          </thead>
          <tbody>
            {ds.properties.properties.map((p) => (
              <tr key={p.key}>
                <td>{p.label}</td>
                <td>{p.unit || '—'}</td>
                <td className="num">
                  {p.coverage}/{ds.count} ({Math.round((100 * p.coverage) / ds.count)}%)
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>Method notes</h2>
      <ul className="notes-list">
        <li>Refractive index at arbitrary wavelength is evaluated from each glass's dispersion formula, never extrapolated outside its stated validity range — outside it the answer is "unknown".</li>
        <li>Transmission is stored as internal transmittance τ_i; thickness rescaling uses Beer–Lambert, external mode adds Fresnel losses computed from n at the same wavelength.</li>
        <li>Hardness scales (Knoop vs Vickers) are never interconverted. CTE values for different temperature ranges are never interconverted.</li>
        <li>Unknown ≠ zero: glasses with no published value for a filtered property are excluded by default and counted, with a per-filter toggle to include them.</li>
      </ul>
    </div>
  );
}
