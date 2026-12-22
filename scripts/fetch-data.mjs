// Downloads the raw catalogues into data/raw/. Run with: npm run data:fetch
// Files already present are reused; pass --force to download everything again.
import { mkdir, writeFile, access, rename } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAW = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'raw');
const FORCE = process.argv.includes('--force');

const NASA = 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync';
const GAIA = 'https://gea.esac.esa.int/tap-server/tap/sync';
const HYG =
  'https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz';
const IAU =
  'https://raw.githubusercontent.com/Stellarium/stellarium/master/skycultures/modern_iau/index.json';

// The Gaia archive silently truncates anonymous synchronous queries here.
const GAIA_ROW_CAP = 50000;

const NASA_COLUMNS = [
  'pl_name', 'hostname', 'sy_snum', 'sy_pnum', 'discoverymethod', 'disc_year', 'disc_facility',
  'pl_controv_flag', 'pl_orbper', 'pl_orbsmax', 'pl_rade', 'pl_bmasse', 'pl_eqt', 'pl_insol',
  'st_spectype', 'st_teff', 'st_rad', 'st_mass', 'st_lum', 'ra', 'dec', 'sy_dist', 'sy_vmag',
  'sy_gaiamag', 'hip_name', 'gaia_dr3_id',
];

async function request(url, options, attempts = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { ...options, signal: AbortSignal.timeout(100_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (i >= attempts) throw err;
      await new Promise((r) => setTimeout(r, 2000 * i));
    }
  }
}

async function cached(name, produce) {
  const file = path.join(RAW, name);
  if (!FORCE) {
    try {
      await access(file);
      console.log(`${name}: already downloaded`);
      return;
    } catch { /* not there yet */ }
  }
  const body = await produce();
  await writeFile(`${file}.part`, body);
  await rename(`${file}.part`, file);
  console.log(`${name}: ${(body.length / 1e6).toFixed(1)} MB`);
}

async function gaiaQuery(where) {
  const body = new URLSearchParams({
    REQUEST: 'doQuery',
    LANG: 'ADQL',
    FORMAT: 'csv',
    QUERY: `SELECT source_id,ra,dec,parallax,phot_g_mean_mag,bp_rp FROM gaiadr3.gaia_source WHERE ${where}`,
  });
  const text = (await request(GAIA, { method: 'POST', body })).toString('utf8').trim();
  if (!text.startsWith('source_id')) throw new Error(`Unexpected Gaia reply: ${text.slice(0, 200)}`);
  return text.split('\n').slice(1);
}

// Split a magnitude range in half whenever the reply hits the row cap.
async function gaiaMagnitudes(lo, hi, extra) {
  const rows = await gaiaQuery(
    `phot_g_mean_mag>=${lo} AND phot_g_mean_mag<${hi} AND parallax_over_error>5${extra}`
  );
  if (rows.length < GAIA_ROW_CAP) {
    console.log(`  Gaia G ${lo}-${hi}: ${rows.length} stars`);
    return rows;
  }
  const mid = Number(((lo + hi) / 2).toFixed(4));
  return [...(await gaiaMagnitudes(lo, mid, extra)), ...(await gaiaMagnitudes(mid, hi, extra))];
}

async function gaiaAll() {
  // Beyond G=9, only stars with absolute magnitude < 3 can matter to a distant
  // planet. Nearby fainter ones come from the parallax query instead.
  const luminous = ' AND parallax<POWER(10,(13-phot_g_mean_mag)/5)';
  const jobs = [
    () => gaiaMagnitudes(-5, 7.5, ''),
    ...[[7.5, 8], [8, 8.5], [8.5, 8.75], [8.75, 9]].map(([a, b]) => () => gaiaMagnitudes(a, b, '')),
    ...[9, 9.2, 9.4, 9.6, 9.8, 10, 10.1, 10.2, 10.3, 10.4].map((a) => () =>
      gaiaMagnitudes(a, Number((a + (a < 10 ? 0.2 : 0.1)).toFixed(1)), luminous)),
    async () => {
      const rows = await gaiaQuery(
        'parallax>30 AND parallax_over_error>10 AND phot_g_mean_mag>=9 AND phot_g_mean_mag<14 AND ruwe<5'
      );
      if (rows.length >= GAIA_ROW_CAP) throw new Error('Nearby-star query was truncated');
      return rows;
    },
  ];
  const seen = new Map();
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      for (const row of await job()) seen.set(row.slice(0, row.indexOf(',')), row);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log(`  Gaia total: ${seen.size} stars`);
  return Buffer.from(`source_id,ra,dec,parallax,phot_g_mean_mag,bp_rp\n${[...seen.values()].join('\n')}\n`);
}

await mkdir(RAW, { recursive: true });
const results = await Promise.allSettled([
  cached('planets.csv', async () => {
    const query = `select ${NASA_COLUMNS.join(',')} from pscomppars`;
    const body = await request(`${NASA}?${new URLSearchParams({ query, format: 'csv' })}`);
    if (!body.toString('utf8', 0, 7).startsWith('pl_name')) throw new Error('Unexpected NASA reply');
    return body;
  }),
  cached('hyg.csv', async () => gunzipSync(await request(HYG))),
  cached('constellations.json', () => request(IAU)),
  cached('gaia.csv', gaiaAll),
]);
for (const r of results) {
  if (r.status === 'rejected') {
    console.error('Download failed:', r.reason.message);
    process.exitCode = 1;
  }
}
