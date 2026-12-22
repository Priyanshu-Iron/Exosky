// Turns data/raw/ into the compact files the app loads from public/data/.
// Run with: npm run data:build
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', 'raw');
const OUT = path.join(ROOT, 'public', 'data');

// Keep a star if it reaches this magnitude from Earth or any known planet.
// The app's brightness slider stops at the same value.
const FAINTEST = 6.5;
const DEG = Math.PI / 180;

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const header = rows.shift();
  return rows.filter((r) => r.length === header.length)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

const num = (s) => (s === '' || s == null || !Number.isFinite(Number(s)) ? null : Number(s));
const toXyz = (raDeg, decDeg, dist) => [
  dist * Math.cos(decDeg * DEG) * Math.cos(raDeg * DEG),
  dist * Math.cos(decDeg * DEG) * Math.sin(raDeg * DEG),
  dist * Math.sin(decDeg * DEG),
];
const absMag = (mag, dist) => mag - 5 * Math.log10(dist / 10);
function separation(a, b) { // arcseconds, small angles
  const dDec = a.dec - b.dec;
  let dRa = Math.abs(a.ra - b.ra);
  if (dRa > 180) dRa = 360 - dRa;
  return Math.hypot(dDec, dRa * Math.cos(a.dec * DEG)) * 3600;
}

// Gaia DR3 documentation, table 5.9: G - V as a function of BP - RP.
const gaiaToV = (g, c) => g - (-0.02704 + 0.01424 * c - 0.2156 * c * c + 0.01426 * c ** 3);
// Mucciarelli et al. 2021 colour-temperature relation (dwarfs, solar metallicity).
const teffFromBpRp = (c) => 5040 / (0.4929 + 0.5092 * c - 0.0353 * c * c);
// Ballesteros 2012.
const teffFromBv = (bv) => 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
const clampTeff = (t) => Math.round(Math.min(40000, Math.max(2000, t || 5800)));

const GREEK = {
  Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ', Eta: 'η', The: 'θ', Iot: 'ι',
  Kap: 'κ', Lam: 'λ', Mu: 'μ', Nu: 'ν', Xi: 'ξ', Omi: 'ο', Pi: 'π', Rho: 'ρ', Sig: 'σ',
  Tau: 'τ', Ups: 'υ', Phi: 'φ', Chi: 'χ', Psi: 'ψ', Ome: 'ω',
};
const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
function designation(s) {
  const [letter, n] = (s.bayer || '').split('-');
  if (GREEK[letter] && s.con) {
    return `${GREEK[letter]}${n ? [...n].map((d) => SUPERSCRIPT[d] ?? '').join('') : ''} ${s.con}`;
  }
  return s.flam && s.con ? `${s.flam} ${s.con}` : '';
}

// Sky grid so position lookups don't scan the whole catalogue.
class SkyIndex {
  cells = new Map();
  key(ra, dec) { return Math.floor(dec * 10) * 10000 + Math.floor((((ra % 360) + 360) % 360) * 10); }
  add(s) {
    const k = this.key(s.ra, s.dec);
    if (this.cells.has(k)) this.cells.get(k).push(s); else this.cells.set(k, [s]);
  }
  near(p, arcsec) {
    const r = arcsec / 3600;
    const rRa = Math.min(180, r / Math.max(0.001, Math.cos(p.dec * DEG)));
    const found = new Set();
    for (let d = Math.floor((p.dec - r) * 10); d <= Math.floor((p.dec + r) * 10); d++) {
      for (let a = Math.floor((p.ra - rRa) * 10); a <= Math.floor((p.ra + rRa) * 10); a++) {
        for (const s of this.cells.get(d * 10000 + ((a % 3600) + 3600) % 3600) || []) {
          if (separation(p, s) <= arcsec) found.add(s);
        }
      }
    }
    return [...found];
  }
}

const [hygRaw, gaiaText, planetText, iauText] = await Promise.all(
  ['hyg.csv', 'gaia.csv', 'planets.csv', 'constellations.json'].map((f) => readFile(path.join(RAW, f), 'utf8'))
);

// --- Stars: HYG first (names, bright stars), then Gaia. ---------------------
const stars = [];
const index = new SkyIndex();
for (const r of parseCsv(hygRaw)) {
  const mag = num(r.mag);
  if (r.id === '0') {
    stars.push({ id: 0n, ra: 0, dec: 0, dist: 0, xyz: [0, 0, 0], M: 4.83, teff: 5772, name: 'Sun', des: '', spect: 'G2V', hip: null });
    continue;
  }
  const dist = num(r.dist);
  if (mag === null || !dist || dist >= 100000) continue; // 100000 marks "distance unknown"
  const hip = num(r.hip);
  const ra = Number(r.ra) * 15, dec = Number(r.dec);
  const s = {
    id: hip ? BigInt(hip) : 1_000_000_000n + BigInt(r.id),
    // Gaia positions are for 2016, HYG for 2000; move HYG forward to compare.
    ra: ra + ((num(r.pmra) || 0) * 16) / 3.6e6 / Math.max(0.001, Math.cos(dec * DEG)),
    dec: dec + ((num(r.pmdec) || 0) * 16) / 3.6e6,
    dist, mag, hip,
    // Arcseconds a year. Catalogue epochs disagree, so fast movers need slack.
    motion: Math.hypot(num(r.pmra) || 0, num(r.pmdec) || 0) / 1000,
    teff: clampTeff(num(r.ci) === null ? null : teffFromBv(num(r.ci))),
    name: r.proper, des: designation(r), spect: r.spect,
  };
  stars.push(s);
  index.add(s);
}
const hygCount = stars.length;

const byGaiaId = new Map();
let matched = 0;
const hygIndexSize = stars.length;
const additions = [];
for (const line of gaiaText.trim().split('\n').slice(1)) {
  const [id, raS, decS, plxS, gS, cS] = line.split(',');
  const ra = Number(raS), dec = Number(decS), g = Number(gS), c = cS === '' ? 0.8 : Number(cS);
  const dist = 1000 / Number(plxS);
  const mag = gaiaToV(g, Math.min(4, Math.max(-0.5, c)));
  const twin = index.near({ ra, dec }, 100)
    .filter((s) => {
      const gap = Math.abs(s.mag - mag);
      const sep = separation({ ra, dec }, s);
      if (sep <= 6) return gap < 1.5;
      return sep <= 6 + s.motion * 12 && gap < 0.9 && Math.abs(s.dist - dist) / dist < 0.1;
    })
    .sort((a, b) => Math.abs(a.mag - mag) - Math.abs(b.mag - mag))[0];
  if (twin) {
    matched++;
    byGaiaId.set(id, twin);
    // Gaia's distances are better except for the very brightest stars.
    if (g > 5 && !twin.gaiaDist) { twin.dist = dist; twin.gaiaDist = true; }
    continue;
  }
  const s = { id: BigInt(id), ra, dec, dist, mag, hip: null, teff: clampTeff(teffFromBpRp(c)), name: '', des: '', spect: '' };
  byGaiaId.set(id, s);
  additions.push(s);
}
for (const s of additions) { stars.push(s); index.add(s); }
for (const s of stars) {
  if (s.xyz) continue;
  s.xyz = toXyz(s.ra, s.dec, s.dist);
  s.M = absMag(s.mag, s.dist);
}
const byHip = new Map(stars.filter((s) => s.hip).map((s) => [s.hip, s]));
console.log(`Stars: ${hygIndexSize} HYG + ${additions.length} Gaia only (${matched} in both)`);

// --- Planets ----------------------------------------------------------------
const planets = [];
let snapped = 0, noDistance = 0;
for (const r of parseCsv(planetText)) {
  const dist = num(r.sy_dist);
  if (!dist) { noDistance++; continue; }
  const here = { ra: Number(r.ra), dec: Number(r.dec) };
  const agrees = (s) => s && s.dist && Math.abs(s.dist - dist) / dist < 0.25;
  const vmag = num(r.sy_vmag) ?? num(r.sy_gaiamag);
  let host = byGaiaId.get((r.gaia_dr3_id.match(/(\d+)\s*$/) || [])[1])
    || byHip.get(Number((r.hip_name.match(/HIP (\d+)/) || [])[1]));
  if (!agrees(host)) {
    host = index.near(here, 20)
      .filter((s) => agrees(s) && vmag !== null && Math.abs(s.mag - vmag) < 1)
      .sort((a, b) => separation(here, a) - separation(here, b))[0];
  }
  if (host) snapped++;
  // The planet's own sun must not appear as a night-sky star. Anything this
  // close on the sky at the same distance is the host or an unresolved twin.
  const hidden = index.near(here, 60).filter(agrees);
  if (host && !hidden.includes(host)) hidden.push(host);
  planets.push({
    name: r.pl_name, host: r.hostname, suns: num(r.sy_snum), siblings: num(r.sy_pnum),
    method: r.discoverymethod, year: num(r.disc_year), facility: r.disc_facility,
    period: num(r.pl_orbper), orbit: num(r.pl_orbsmax), radius: num(r.pl_rade),
    mass: num(r.pl_bmasse), temp: num(r.pl_eqt), light: num(r.pl_insol),
    spect: r.st_spectype, teff: num(r.st_teff), srad: num(r.st_rad),
    dist, xyz: host ? host.xyz : toXyz(here.ra, here.dec, dist), hidden,
  });
}
planets.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
console.log(`Planets: ${planets.length} placed, ${snapped} matched to a catalogue star, ${noDistance} skipped (no distance)`);

// --- Keep only stars that someone, somewhere, could see. ---------------------
const constellations = JSON.parse(iauText).constellations;
const needed = new Set([stars[0]]);
for (const c of constellations) for (const l of c.lines) for (const hip of l) if (byHip.has(hip)) needed.add(byHip.get(hip));

const sites = new Float64Array([
  0, 0, 0,
  ...[...new Map(planets.map((p) => [p.xyz.join(), p.xyz])).values()].flat(),
]);
const kept = stars.filter((s) => {
  if (needed.has(s)) return true;
  const reach = 10 ** ((FAINTEST - s.M + 5) / 5);
  const reach2 = reach * reach;
  const [x, y, z] = s.xyz;
  for (let i = 0; i < sites.length; i += 3) {
    const dx = sites[i] - x, dy = sites[i + 1] - y, dz = sites[i + 2] - z;
    if (dx * dx + dy * dy + dz * dz < reach2) return true;
  }
  return false;
});
const order = new Map(kept.map((s, i) => [s, i]));
console.log(`Kept ${kept.length} of ${stars.length} stars visible to magnitude ${FAINTEST} from Earth or a planet`);

// --- Write ------------------------------------------------------------------
await mkdir(OUT, { recursive: true });
const n = kept.length;
const xyz = new Float32Array(n * 3), M = new Int16Array(n), teff = new Uint16Array(n), ids = new BigUint64Array(n);
kept.forEach((s, i) => { xyz.set(s.xyz, i * 3); M[i] = Math.round(s.M * 1000); teff[i] = s.teff; ids[i] = s.id; });
// Layout: ids (8 bytes) | xyz (12) | absolute magnitude x 1000 (2) | temperature in K (2)
await writeFile(path.join(OUT, 'stars.bin'),
  Buffer.concat([ids, xyz, M, teff].map((a) => Buffer.from(a.buffer))));

const labels = [];
kept.forEach((s, i) => { if (s.name || s.des || (s.spect && s.mag < 7.5)) labels.push([i, s.name, s.des, s.spect]); });
const round = (v, p = 4) => (v === null ? null : Number(v.toPrecision(p)));
await writeFile(path.join(OUT, 'catalog.json'), JSON.stringify({
  updated: (await stat(path.join(RAW, 'planets.csv'))).mtime.toISOString().slice(0, 10),
  starCount: n,
  labels,
  constellations: constellations.map((c) => ({
    name: c.common_name.native || c.common_name.english,
    lines: c.lines.map((l) => l.filter((h) => byHip.has(h)).map((h) => order.get(byHip.get(h)))).filter((l) => l.length > 1),
  })),
  planets: planets.map((p) => ({
    ...p,
    period: round(p.period), orbit: round(p.orbit), radius: round(p.radius, 3), mass: round(p.mass, 3),
    temp: round(p.temp), light: round(p.light, 3), teff: round(p.teff), srad: round(p.srad, 3), dist: round(p.dist, 5),
    xyz: p.xyz.map((v) => Number(v.toPrecision(8))),
    hidden: p.hidden.filter((s) => order.has(s)).map((s) => order.get(s)),
  })),
}));
for (const f of ['stars.bin', 'catalog.json']) {
  console.log(`${f}: ${((await stat(path.join(OUT, f))).size / 1e6).toFixed(2)} MB`);
}

// --- Sanity checks ------------------------------------------------------------
const nakedEye = kept.filter((s) => s.dist > 0 && s.mag < 6.5).length;
console.log(`Visible from Earth to magnitude 6.5: ${nakedEye} (expected about 8,900-9,100)`);
if (nakedEye < 8500 || nakedEye > 9500) throw new Error('Star counts look wrong');
if (hygCount < 100000 || planets.length < 5000) throw new Error('A catalogue is incomplete');
