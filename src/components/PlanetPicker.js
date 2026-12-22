import { useDeferredValue, useMemo, useState } from 'react';
import { DISTANCES, EARTH, SIZES, filterPlanets } from '../lib/catalog';
import { lightYears } from '../lib/astro';

const PAGE = 60;
const START = { query: '', size: '', within: '', starClass: '', sort: 'name' };
const STAR_TYPES = { O: 'O, very hot blue', B: 'B, hot blue-white', A: 'A, white', F: 'F, yellow-white', G: 'G, like the Sun', K: 'K, orange', M: 'M, cool red' };

function Choice({ label, value, onChange, options, any }) {
  return (
    <label className="choice">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {any && <option value="">{any}</option>}
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

export default function PlanetPicker({ planets, current, onPick, onClose }) {
  const [filters, setFilters] = useState(START);
  const [shown, setShown] = useState(PAGE);
  const applied = useDeferredValue(filters);
  const found = useMemo(() => filterPlanets(planets, applied), [planets, applied]);
  const change = (key) => (value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setShown(PAGE);
  };

  return (
    <div className="picker">
      <div className="picker-top">
        <h1>Choose a planet</h1>
        <button className="quiet" onClick={onClose}>Close</button>
      </div>
      <label className="search">
        <span>Planet or star name</span>
        <input
          type="search" autoFocus value={filters.query} placeholder="Try Kepler-186"
          onChange={(e) => change('query')(e.target.value)}
        />
      </label>
      <div className="choices">
        <Choice label="Size" value={filters.size} onChange={change('size')} any="Any size"
          options={Object.entries(SIZES).map(([k, s]) => [k, s.label])} />
        <Choice label="Distance" value={filters.within} onChange={change('within')} any="Any distance"
          options={Object.entries(DISTANCES)} />
        <Choice label="Its star" value={filters.starClass} onChange={change('starClass')} any="Any type"
          options={Object.entries(STAR_TYPES)} />
        <Choice label="Order" value={filters.sort} onChange={change('sort')}
          options={[['name', 'By name'], ['distance', 'Nearest first'], ['newest', 'Newest first']]} />
      </div>
      <p className="count" role="status">
        {found.length === 1 ? '1 planet' : `${found.length.toLocaleString('en')} planets`}
        {found.length > 0 && (
          <button className="link" onClick={() => onPick(found[Math.floor(Math.random() * found.length)])}>
            Pick one at random
          </button>
        )}
      </p>
      {found.length === 0 && (
        <p>
          No planets match. <button className="link" onClick={() => setFilters(START)}>Clear the search and filters</button>
        </p>
      )}
      <ul className="planets">
        {!filters.query && (
          <li><button onClick={() => onPick(EARTH)} aria-current={current.isEarth || undefined}>
            <strong>Earth</strong><span>Home, for comparison</span>
          </button></li>
        )}
        {found.slice(0, shown).map((p) => (
          <li key={p.name}>
            <button onClick={() => onPick(p)} aria-current={p.name === current.name || undefined}>
              <strong>{p.name}</strong><span>{lightYears(p.dist)}</span>
            </button>
          </li>
        ))}
      </ul>
      {found.length > shown && (
        <button className="wide" onClick={() => setShown(shown + PAGE)}>Show more planets</button>
      )}
    </div>
  );
}
