/* global BigUint64Array */
import { spectralClass } from './astro';

// The published site reads its data from a CDN copy of this repository, because
// GitHub Pages can be very slow with large files. Its own copy is the fallback.
const SOURCES = [process.env.REACT_APP_DATA_URL, `${process.env.PUBLIC_URL || ''}/data`].filter(Boolean);
const STALL_MS = 15000;
export const EARTH = {
  name: 'Earth', host: 'the Sun', isEarth: true, dist: 0, xyz: [0, 0, 0], hidden: [0],
  radius: 1, mass: 1, period: 365.25, orbit: 1, temp: 255, light: 1, spect: 'G2V', teff: 5772,
  siblings: 8, suns: 1,
};

/** Splits the packed star file: ids | xyz | absolute magnitude x 1000 | temperature. */
export function unpackStars(buffer, count) {
  if (buffer.byteLength !== count * 24) throw new Error('The star file is incomplete');
  return {
    count,
    ids: new BigUint64Array(buffer, 0, count),
    xyz: new Float32Array(buffer, count * 8, count * 3),
    M: Float32Array.from(new Int16Array(buffer, count * 20, count), (v) => v / 1000),
    teff: new Uint16Array(buffer, count * 22, count),
  };
}

/** Downloads a file, giving up if nothing arrives for a while. */
async function download(url, onBytes) {
  const abort = new AbortController();
  let timer;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(), STALL_MS);
  };
  try {
    alive();
    const res = await fetch(url, { signal: abort.signal });
    if (!res.ok) throw new Error(`The server answered ${res.status}`);
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      alive();
      chunks.push(value);
      size += value.length;
      onBytes(size);
    }
    const all = new Uint8Array(size);
    chunks.reduce((at, c) => { all.set(c, at); return at + c.length; }, 0);
    return all.buffer;
  } finally {
    clearTimeout(timer);
  }
}

export async function loadFrom(sources, file, onBytes = () => {}) {
  for (const source of sources) {
    try {
      return await download(`${source}/${file}`, onBytes);
    } catch (err) {
      console.warn(`${source}/${file}: ${err.message}`);
    }
  }
  throw new Error(`${file} could not be downloaded`);
}

/** onProgress receives the number of bytes loaded so far. */
export async function loadCatalog(onProgress = () => {}) {
  const loaded = {};
  const get = (file) => loadFrom(SOURCES, file, (n) => {
    loaded[file] = n;
    onProgress(Object.values(loaded).reduce((a, b) => a + b, 0));
  });
  const [metaBytes, buffer] = await Promise.all([get('catalog.json'), get('stars.bin')]);
  const meta = JSON.parse(new TextDecoder().decode(metaBytes));
  const stars = unpackStars(buffer, meta.starCount);
  const info = new Map(meta.labels.map(([i, name, des, spect]) => [i, { name, des, spect }]));
  const indexById = new Map();
  stars.ids.forEach((id, i) => indexById.set(String(id), i));
  return { ...stars, ...meta, planets: meta.planets.map(addFilterKeys), info, indexById };
}

function addFilterKeys(p) {
  return { ...p, starClass: spectralClass(p.spect, p.teff), search: `${p.name} ${p.host}`.toLowerCase() };
}

/** Best available name for a star. */
export function starName(catalog, i) {
  const known = catalog.info.get(i);
  if (known?.name) return known.name;
  if (known?.des) return known.des;
  const id = catalog.ids[i];
  if (id < 1000000000n) return `HIP ${id}`;
  if (id < 4000000000n) return `HYG ${id - 1000000000n}`;
  return `Gaia DR3 ${id}`;
}

export const SIZES = {
  rocky: { label: 'Earth-sized or smaller', test: (r) => r < 1.6 },
  middle: { label: 'Between Earth and Neptune', test: (r) => r >= 1.6 && r < 4 },
  giant: { label: 'Neptune-sized or larger', test: (r) => r >= 4 },
};
export const DISTANCES = {
  50: 'Within 50 light-years', 300: 'Within 300 light-years', 1500: 'Within 1,500 light-years',
};

export function filterPlanets(planets, { query = '', size = '', within = '', starClass = '', sort = 'name' }) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const maxPc = within ? Number(within) / 3.26156 : Infinity;
  const found = planets.filter((p) =>
    words.every((w) => p.search.includes(w)) &&
    p.dist <= maxPc &&
    (!size || (p.radius !== null && SIZES[size].test(p.radius))) &&
    (!starClass || p.starClass === starClass));
  if (sort === 'distance') found.sort((a, b) => a.dist - b.dist);
  if (sort === 'newest') found.sort((a, b) => b.year - a.year);
  return found;
}
