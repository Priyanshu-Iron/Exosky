import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import Sky from './components/Sky';
import PlanetPicker from './components/PlanetPicker';
import PlanetFacts from './components/PlanetFacts';
import StarCard from './components/StarCard';
import { NAKED_EYE, lightYears, visibleStars } from './lib/astro';
import { EARTH, loadCatalog, starName } from './lib/catalog';
import { EMPTY_DRAFT, readDrawings, tapStar, undoTap, writeDrawings } from './lib/drawings';
import { buildChart } from './lib/chart';
import { download, fileName, printSvg } from './lib/download';

const FIRST_PLANET = 'TRAPPIST-1 e';
const NONE = [];

function planetFromAddress(catalog) {
  let wanted = '';
  try { wanted = decodeURIComponent(window.location.hash.slice(1)); } catch { /* malformed link */ }
  if (wanted === 'Earth') return EARTH;
  return catalog.planets.find((p) => p.name === wanted)
    || catalog.planets.find((p) => p.name === FIRST_PLANET) || catalog.planets[0] || EARTH;
}

export default function App() {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState(null);
  const [megabytes, setMegabytes] = useState(0);
  const load = useCallback(() => {
    setError(null);
    loadCatalog((bytes) => setMegabytes(Math.floor(bytes / 1e6))).then(setCatalog, (e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  if (error) {
    return (
      <main className="loading" role="alert">
        <h1>The star map didn’t load</h1>
        <p>{error}. Check your connection, then try again.</p>
        <button className="primary" onClick={load}>Try again</button>
      </main>
    );
  }
  if (!catalog) return (
    <main className="loading">
      <p role="status">Loading the star map…</p>
      <p>{megabytes > 0 ? `${megabytes} MB so far` : 'Connecting'}</p>
    </main>
  );
  return <Observatory catalog={catalog} />;
}

function Observatory({ catalog }) {
  const sky = useRef(null);
  const [planet, setPlanet] = useState(() => planetFromAddress(catalog));
  const [lastPlanet, setLastPlanet] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const [names, setNames] = useState(true);
  const [earth, setEarth] = useState(false);
  const [grid, setGrid] = useState(false);
  const [limit, setLimit] = useState(NAKED_EYE);
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(null); // null when not drawing
  const [title, setTitle] = useState('');
  const [drawings, setDrawings] = useState(() => readDrawings());
  const [message, setMessage] = useState('');

  const visible = useMemo(
    () => visibleStars(catalog, planet.xyz, limit, planet.hidden), [catalog, planet, limit]);
  const options = useMemo(() => ({ names, earth, grid, limit }), [names, earth, grid, limit]);
  const figures = drawings[planet.name] || NONE;

  const goTo = useCallback((next) => {
    setPlanet((now) => {
      if (now.name !== next.name) setLastPlanet(now);
      return next;
    });
    setChoosing(false);
    setSelected(null);
    setDraft(null);
    setTitle('');
    setMessage('');
  }, []);

  useEffect(() => {
    document.title = `The sky from ${planet.name} | Exosky`;
    const hash = `#${encodeURIComponent(planet.name)}`;
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  }, [planet]);

  useEffect(() => {
    const follow = () => goTo(planetFromAddress(catalog));
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [catalog, goTo]);

  const direction = (i) => {
    const v = [0, 1, 2].map((j) => catalog.xyz[i * 3 + j] - planet.xyz[j]);
    const r = Math.hypot(...v) || 1;
    return v.map((x) => x / r);
  };
  const figureDirections = (f) => f.lines
    .map((l) => l.map((id) => catalog.indexById.get(id)))
    .filter((l) => l.every((i) => i !== undefined))
    .map((l) => l.map(direction));

  const onTap = (i) => {
    if (draft) {
      if (i !== null) setDraft(tapStar(draft, String(catalog.ids[i])));
    } else setSelected(i);
  };

  const saveAll = (list, done) => {
    const all = { ...drawings, [planet.name]: list };
    if (!list.length) delete all[planet.name];
    setDrawings(all);
    setMessage(writeDrawings(all) ? done : 'This browser is blocking storage, so your constellations will be lost when you close the page.');
  };

  const saveDrawing = (e) => {
    e.preventDefault();
    const name = title.trim();
    if (!name || !draft.lines.length) return;
    saveAll([...figures, { id: `${Date.now()}`, name, lines: draft.lines }], `Saved ${name}.`);
    setDraft(null);
    setTitle('');
  };

  const startDrawing = () => {
    setDraft(EMPTY_DRAFT);
    setSelected(null);
    setMessage('');
  };

  const chart = () => buildChart({
    title: `The sky from ${planet.name}`,
    subtitle: planet.isEarth ? 'As seen from home' : `${lightYears(planet.dist)} from Earth`,
    stars: visible,
    limit,
    figures: figures.map((f) => ({ name: f.name, lines: figureDirections(f) })),
    labels: names ? visible.filter((s) => catalog.info.get(s.i)?.name).slice(0, 25)
      .map((s) => ({ name: starName(catalog, s.i), dir: s.dir })) : [],
  });

  const savePicture = async () => {
    try {
      download(await sky.current.toPicture(`The sky from ${planet.name}. Made with Exosky.`), fileName(planet.name, 'png'));
      setMessage('Saved a picture of this view.');
    } catch (err) {
      setMessage(`${err.message}. Try again.`);
    }
  };
  const saveChart = () => {
    download(new Blob([chart()], { type: 'image/svg+xml' }), fileName(planet.name, 'svg'));
    setMessage('Saved a chart of the whole sky.');
  };

  return (
    <div className="app">
      <aside className="panel">
        {choosing ? (
          <PlanetPicker planets={catalog.planets} current={planet} onPick={goTo} onClose={() => setChoosing(false)} />
        ) : (
          <>
            <p className="brand">Exosky</p>
            <PlanetFacts planet={planet} starCount={visible.length} limit={limit} />
            <div className="row">
              <button className="primary" onClick={() => setChoosing(true)}>Choose a planet</button>
              {planet.isEarth
                ? lastPlanet && <button onClick={() => goTo(lastPlanet)}>Back to {lastPlanet.name}</button>
                : <button onClick={() => goTo(EARTH)}>Compare with Earth</button>}
            </div>

            <h2>Show in the sky</h2>
            <label className="check"><input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} />Star names</label>
            <label className="check"><input type="checkbox" checked={earth} onChange={(e) => setEarth(e.target.checked)} />
              {planet.isEarth ? 'Constellations' : 'Earth’s constellations, as they look from here'}</label>
            <label className="check"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />Sky grid</label>
            <label className="slider">
              <span>Faintest stars shown: magnitude {limit}</span>
              <input type="range" min="2" max={NAKED_EYE} step="0.5" value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
            </label>

            <h2>Your constellations</h2>
            {figures.length === 0 && <p>None here yet. Join up some stars and name what you see.</p>}
            <ul className="figures">
              {figures.map((f) => (
                <li key={f.id}>
                  <button className="link figure-name" onClick={() => {
                    const lines = figureDirections(f);
                    if (lines.length) sky.current.lookAt([0, 1, 2].map((j) => lines.reduce((t, [a, b]) => t + a[j] + b[j], 0)));
                  }}>{f.name}</button>
                  <button className="link" aria-label={`Delete ${f.name}`} onClick={() => {
                    if (window.confirm(`Delete the constellation ${f.name}?`)) saveAll(figures.filter((x) => x.id !== f.id), `Deleted ${f.name}.`);
                  }}>Delete</button>
                </li>
              ))}
            </ul>
            <button onClick={startDrawing} disabled={Boolean(draft)}>Draw a constellation</button>

            <h2>Save or print</h2>
            <div className="row">
              <button onClick={savePicture}>Save this view</button>
              <button onClick={saveChart}>Save sky chart</button>
              <button onClick={() => printSvg(chart())}>Print sky chart</button>
            </div>
            <p className="status" role="status">{message}</p>
            <p className="credits">
              Planets from the <a href="https://exoplanetarchive.ipac.caltech.edu/">NASA Exoplanet Archive</a>, updated {catalog.updated}.
              Stars from <a href="https://www.cosmos.esa.int/gaia">ESA Gaia DR3</a> and <a href="https://codeberg.org/astronexus/hyg">HYG 4.4</a>.
              Constellation lines from <a href="https://stellarium.org/">Stellarium</a>.
              The star map is shared under <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
            </p>
          </>
        )}
      </aside>

      <main className="sky">
        <Sky
          ref={sky} catalog={catalog} planet={planet} visible={visible} figures={figures}
          draft={draft || EMPTY_DRAFT} selected={selected} options={options} onTap={onTap}
          label={`Night sky from ${planet.name}. Use the arrow keys to look around, plus and minus to zoom, and Enter to choose the star in the middle.`}
        />
        <div className="sky-tools">
          <button onClick={() => sky.current.zoom(0.75)} aria-label="Zoom in">+</button>
          <button onClick={() => sky.current.zoom(1.33)} aria-label="Zoom out">−</button>
          {!planet.isEarth && <button onClick={() => sky.current.lookAt(direction(0))}>Find our Sun</button>}
        </div>
        {selected !== null && !draft && (
          <StarCard catalog={catalog} index={selected} planet={planet} onClose={() => setSelected(null)} />
        )}
        {draft && (
          <form className="draw-bar" onSubmit={saveDrawing}>
            <p>{draft.lines.length ? 'Keep tapping stars to add lines. Tap the circled star to start a new line.'
              : draft.pen ? 'Now tap another star to draw a line.' : 'Tap a star to begin. Drag to look around.'}</p>
            <div className="row">
              <input aria-label="Constellation name" placeholder="Name your constellation" maxLength={40}
                value={title} onChange={(e) => setTitle(e.target.value)} />
              <button className="primary" type="submit" disabled={!title.trim() || !draft.lines.length}>Save constellation</button>
              <button type="button" onClick={() => setDraft(undoTap(draft))} disabled={draft.pen === null && !draft.lines.length}>Undo</button>
              <button type="button" onClick={() => { setDraft(null); setTitle(''); }}>Cancel</button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
