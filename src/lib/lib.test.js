import { apparentMagnitude, formatNumber, spectralClass, toDirection, toSky, visibleStars } from './astro';
import { filterPlanets, loadFrom, unpackStars } from './catalog';
import { EMPTY_DRAFT, readDrawings, tapStar, undoTap, writeDrawings } from './drawings';
import { buildChart, project } from './chart';

describe('astronomy', () => {
  test('a star at 10 parsecs shows its absolute magnitude, and fades 5 magnitudes per factor of 10', () => {
    expect(apparentMagnitude(4.83, 10)).toBeCloseTo(4.83);
    expect(apparentMagnitude(4.83, 100)).toBeCloseTo(9.83);
  });
  test('the Sun is about magnitude 0.4 from Proxima Centauri', () => {
    expect(apparentMagnitude(4.83, 1.3012)).toBeCloseTo(0.4, 1);
  });
  test('sky coordinates survive a round trip', () => {
    const { ra, dec } = toSky(toDirection(217.4, -62.7));
    expect(ra).toBeCloseTo(217.4);
    expect(dec).toBeCloseTo(-62.7);
  });
  test('visible stars leave out hidden and faint ones, brightest first', () => {
    const catalog = { count: 4, xyz: [10, 0, 0, 0, 10, 0, 0, 0, 10, 1000, 0, 0], M: [5, 1, 0, 5] };
    expect(visibleStars(catalog, [0, 0, 0], 6.5, [2]).map((s) => s.i)).toEqual([1, 0]);
  });
  test('moving the observer changes a star’s direction', () => {
    const [s] = visibleStars({ count: 1, xyz: [10, 0, 0], M: [0] }, [20, 0, 0], 6.5);
    expect(s.dir).toEqual([-1, 0, 0]);
  });
  test('spectral class uses the type, then falls back to temperature', () => {
    expect(spectralClass('M5Ve', 9000)).toBe('M');
    expect(spectralClass('', 5772)).toBe('G');
    expect(spectralClass('', null)).toBeNull();
  });
  test('numbers are readable', () => {
    expect(formatNumber(4914.9)).toBe('4,915');
    expect(formatNumber(0.6921)).toBe('0.692');
    expect(formatNumber(null)).toBe('');
  });
});

describe('catalogue', () => {
  test('a truncated star file is rejected', () => {
    expect(() => unpackStars(new ArrayBuffer(47), 2)).toThrow('incomplete');
  });
  test('data falls back to the second source when the first fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const parts = [new Uint8Array([1, 2]), new Uint8Array([3])];
    global.fetch = jest.fn(async (url) => (url.startsWith('cdn')
      ? { ok: false, status: 503 }
      : { ok: true, body: { getReader: () => ({ read: async () => ({ done: !parts.length, value: parts.shift() }) }) } }));
    expect([...new Uint8Array(await loadFrom(['cdn', 'own'], 'f'))]).toEqual([1, 2, 3]);
    await expect(loadFrom(['cdn'], 'f')).rejects.toThrow('could not be downloaded');
    warn.mockRestore();
    delete global.fetch;
  });
  test('packed magnitudes are restored', () => {
    const buffer = new ArrayBuffer(24);
    new DataView(buffer).setInt16(20, -1460, true);
    expect(unpackStars(buffer, 1).M[0]).toBeCloseTo(-1.46);
  });
  const planets = [
    { name: 'Far b', search: 'far b far', dist: 900, radius: 11, starClass: 'G', year: 2020 },
    { name: 'Near c', search: 'near c near', dist: 5, radius: 1.1, starClass: 'M', year: 2026 },
    { name: 'Unknown d', search: 'unknown d', dist: 8, radius: null, starClass: 'M', year: 2001 },
  ];
  const names = (f) => filterPlanets(planets, f).map((p) => p.name);
  test('filters combine, and unknown sizes never match a size filter', () => {
    expect(names({ within: '50', size: 'rocky' })).toEqual(['Near c']);
    expect(names({ starClass: 'M', sort: 'newest' })).toEqual(['Near c', 'Unknown d']);
    expect(names({ query: 'FAR b' })).toEqual(['Far b']);
  });
});

describe('drawing', () => {
  const tap = (...ids) => ids.reduce(tapStar, EMPTY_DRAFT);
  test('tapping stars joins them; tapping the last again lifts the pen', () => {
    expect(tap('a', 'b', 'c').lines).toEqual([['a', 'b'], ['b', 'c']]);
    expect(tap('a', 'b', 'b', 'c', 'd').lines).toEqual([['a', 'b'], ['c', 'd']]);
  });
  test('the same line is not drawn twice', () => {
    expect(tap('a', 'b', 'a').lines).toHaveLength(1);
  });
  test('undo steps back to an empty drawing', () => {
    const once = undoTap(tap('a', 'b', 'c'));
    expect(once).toEqual({ lines: [['a', 'b']], pen: 'b' });
    expect(undoTap(undoTap(once))).toEqual(EMPTY_DRAFT);
  });
  test('storage problems do not crash the app', () => {
    expect(readDrawings({ getItem: () => '{broken' })).toEqual({});
    expect(writeDrawings({}, { setItem: () => { throw new Error('full'); } })).toBe(false);
  });
});

describe('printed chart', () => {
  test('right ascension runs clockwise around the north pole and the other way in the south', () => {
    const at = (ra, dec, h) => project(toDirection(ra, dec), h);
    expect(at(0, 45, 'north')[1]).toBeGreaterThan(470);
    expect(at(90, 45, 'north')[0]).toBeLessThan(360);
    expect(at(90, -45, 'south')[0]).toBeGreaterThan(1080);
  });
  test('student text is escaped', () => {
    const svg = buildChart({
      title: 'T', subtitle: '', stars: [], labels: [], limit: 6.5,
      figures: [{ name: '<script>x</script>', lines: [[[1, 0, 0.1], [0, 1, 0.1]]] }],
    });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&#60;script&#62;');
  });
});
