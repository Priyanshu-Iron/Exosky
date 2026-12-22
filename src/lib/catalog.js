/* global BigUint64Array */
import { spectralClass } from './astro';

const BASE = `${process.env.PUBLIC_URL || ''}/data`;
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

export async function loadCatalog() {
  const get = async (file) => {
    const res = await fetch(`${BASE}/${file}`);
    if (!res.ok) throw new Error(`${file} could not be loaded (${res.status})`);
    return res;
  };
  const [meta, buffer] = await Promise.all([
    get('catalog.json').then((r) => r.json()),
    get('stars.bin').then((r) => r.arrayBuffer()),
  ]);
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
