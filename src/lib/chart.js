import { toSky } from './astro';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const R = 330;
const CENTRES = { north: [360, 470], south: [1080, 470] };

/** Azimuthal equidistant position inside one hemisphere's disc. */
export function project(dir, hemisphere) {
  const { ra, dec } = toSky(dir);
  const r = ((hemisphere === 'north' ? 90 - dec : 90 + dec) / 90) * R;
  // The sky is seen from inside, so the two discs turn in opposite directions.
  const a = (ra * Math.PI) / 180;
  const [cx, cy] = CENTRES[hemisphere];
  return [cx + (hemisphere === 'north' ? -1 : 1) * r * Math.sin(a), cy + r * Math.cos(a)];
}

const hemisphereOf = (dir) => (dir[2] >= 0 ? 'north' : 'south');

// Cut a line into short steps so it curves properly and splits at the equator.
function linePaths(a, b) {
  const paths = [];
  let current = null;
  for (let k = 0; k <= 24; k++) {
    const v = a.map((x, j) => x + ((b[j] - x) * k) / 24);
    const h = hemisphereOf(v);
    const [x, y] = project(v, h);
    const pt = `${x.toFixed(1)} ${y.toFixed(1)}`;
    if (!current || current.h !== h) paths.push((current = { h, pts: [pt] }));
    else current.pts.push(pt);
  }
  return paths.filter((p) => p.pts.length > 1).map((p) => `M${p.pts.join('L')}`).join('');
}

/**
 * A printable two-disc chart of the whole sky, dark ink on white.
 * figures: [{ name, lines: [[dirA, dirB], ...] }]
 */
export function buildChart({ title, subtitle, stars, figures, labels, limit }) {
  const dots = stars.map((s) => {
    const [x, y] = project(s.dir, hemisphereOf(s.dir));
    const r = Math.min(7, 0.45 + 0.62 * Math.max(0, limit - s.mag) ** 0.95);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}"/>`;
  }).join('');
  const lines = figures.map((f) => `<path d="${f.lines.map(([a, b]) => linePaths(a, b)).join('')}"/>`).join('');
  const names = figures.filter((f) => f.lines.length).map((f) => {
    const mid = [0, 1, 2].map((j) => f.lines.reduce((t, [a, b]) => t + a[j] + b[j], 0));
    const [x, y] = project(mid, hemisphereOf(mid));
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}">${esc(f.name)}</text>`;
  }).join('');
  const starNames = labels.map((l) => {
    const [x, y] = project(l.dir, hemisphereOf(l.dir));
    const left = x > 1330; // keep names on the page
    return `<text x="${(x + (left ? -8 : 8)).toFixed(1)}" y="${(y + 4).toFixed(1)}"${left ? ' text-anchor="end"' : ''}>${esc(l.name)}</text>`;
  }).join('');
  const discs = Object.entries(CENTRES).map(([h, [cx, cy]]) => `
    <circle cx="${cx}" cy="${cy}" r="${R}" fill="#fff" stroke="#1b2350" stroke-width="2"/>
    <g fill="none" stroke="#c9d1e4" stroke-width=".8"><circle cx="${cx}" cy="${cy}" r="${R / 3}"/><circle cx="${cx}" cy="${cy}" r="${(R * 2) / 3}"/>
    <path d="M${cx - R} ${cy}H${cx + R}M${cx} ${cy - R}V${cy + R}"/></g>
    <text x="${cx}" y="${cy + R + 34}" text-anchor="middle" font-size="18">${h === 'north' ? 'Northern' : 'Southern'} half of the sky</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 900" width="1440" height="900" font-family="Alegreya Sans, Gill Sans, sans-serif" fill="#1b2350">
<rect width="1440" height="900" fill="#fff"/>
<text x="30" y="62" font-size="38" font-weight="700">${esc(title)}</text>
<text x="30" y="94" font-size="18">${esc(subtitle)}</text>${discs}
<g>${dots}</g><g fill="none" stroke="#b4540a" stroke-width="2" stroke-linecap="round">${lines}</g>
<g font-size="13" stroke="#fff" stroke-width="3" paint-order="stroke">${starNames}</g><g font-size="18" font-weight="700" fill="#8f4106" text-anchor="middle" stroke="#fff" stroke-width="4" paint-order="stroke">${names}</g>
<text x="30" y="880" font-size="13">Stars: HYG 4.4 and ESA Gaia DR3. Planets: NASA Exoplanet Archive. Made with Exosky.</text>
</svg>`;
}
