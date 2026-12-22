// Pure astronomy maths. Positions are in parsecs, equatorial axes, Sun at 0,0,0.
export const LY_PER_PC = 3.26156;
export const NAKED_EYE = 6.5;
const DEG = Math.PI / 180;

/** Magnitude of a star with absolute magnitude M seen from d parsecs away. */
export function apparentMagnitude(M, d) {
  return M + 5 * Math.log10(Math.max(d, 1e-6) / 10);
}

export function distanceBetween(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Unit vector for a sky direction (degrees). */
export function toDirection(ra, dec) {
  const c = Math.cos(dec * DEG);
  return [c * Math.cos(ra * DEG), c * Math.sin(ra * DEG), Math.sin(dec * DEG)];
}

/** Sky coordinates (degrees) of a vector: ra 0-360, dec -90 to 90. */
export function toSky([x, y, z]) {
  const r = Math.hypot(x, y, z) || 1;
  const ra = Math.atan2(y, x) / DEG;
  return { ra: (ra + 360) % 360, dec: Math.asin(Math.max(-1, Math.min(1, z / r))) / DEG };
}

/**
 * Everything visible from `observer` down to `limit`, brightest first.
 * `hidden` holds the indices of the planet's own sun(s).
 */
export function visibleStars(catalog, observer, limit, hidden = []) {
  const { xyz, M, count } = catalog;
  const skip = new Set(hidden);
  const out = [];
  for (let i = 0; i < count; i++) {
    const dx = xyz[i * 3] - observer[0];
    const dy = xyz[i * 3 + 1] - observer[1];
    const dz = xyz[i * 3 + 2] - observer[2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-6 || skip.has(i)) continue;
    const mag = apparentMagnitude(M[i], d);
    if (mag <= limit) out.push({ i, mag, d, dir: [dx / d, dy / d, dz / d] });
  }
  return out.sort((a, b) => a.mag - b.mag);
}

/** Approximate on-screen colour of a star, as [r, g, b] from 0 to 1. */
export function starColor(teff) {
  const stops = [
    [2400, [1, 0.62, 0.36]], [3700, [1, 0.76, 0.52]], [5000, [1, 0.88, 0.74]],
    [6000, [1, 0.96, 0.9]], [7500, [0.95, 0.96, 1]], [10000, [0.8, 0.87, 1]],
    [30000, [0.63, 0.75, 1]],
  ];
  if (teff <= stops[0][0]) return stops[0][1];
  for (let k = 1; k < stops.length; k++) {
    if (teff <= stops[k][0]) {
      const [t0, a] = stops[k - 1];
      const [t1, b] = stops[k];
      const f = (teff - t0) / (t1 - t0);
      return a.map((v, j) => v + (b[j] - v) * f);
    }
  }
  return stops[stops.length - 1][1];
}

const CLASS_LIMITS = [['O', 30000], ['B', 10000], ['A', 7500], ['F', 6000], ['G', 5200], ['K', 3700], ['M', 0]];

/** Spectral class letter from a catalogue type if it has one, else from temperature. */
export function spectralClass(spect, teff) {
  const m = /^\s*(?:sd|d|g|c)?([OBAFGKM])/.exec(spect || '');
  if (m) return m[1];
  if (!teff) return null;
  return CLASS_LIMITS.find(([, t]) => teff >= t)[0];
}

export const CLASS_WORDS = {
  O: 'very hot blue star', B: 'hot blue-white star', A: 'white star', F: 'yellow-white star',
  G: 'yellow star like the Sun', K: 'orange star', M: 'cool red star',
};

/**
 * How trustworthy the sky is. The catalogues are brightness-limited from
 * Earth, so skies far from here are missing progressively more stars.
 */
export function skyCompleteness(distPc) {
  if (distPc <= 150) return 'good';
  if (distPc <= 1000) return 'partial'; // typically 3,500-7,000 stars, against about 8,900 near home
  return 'sparse';
}

export function formatNumber(v, digits = 3) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  const rounded = Number(v.toPrecision(Math.max(digits, Math.ceil(Math.log10(Math.abs(v) + 1)))));
  return rounded.toLocaleString('en', { maximumFractionDigits: 4 });
}

export const lightYears = (pc) => `${formatNumber(pc * LY_PER_PC)} light-years`;
