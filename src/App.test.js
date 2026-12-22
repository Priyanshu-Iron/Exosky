import { act, fireEvent, render, screen } from '@testing-library/react';
import App from './App';
import { loadCatalog } from './lib/catalog';

let mockTap;
jest.mock('./lib/skyEngine', () => ({
  SkyEngine: function SkyEngine(gl, overlay, catalog, { onTap }) {
    mockTap = onTap;
    return { set() {}, travelTo() {}, lookAt() {}, zoom() {}, dispose() {} };
  },
}));
jest.mock('./lib/catalog', () => ({ ...jest.requireActual('./lib/catalog'), loadCatalog: jest.fn() }));

const planet = (name, x) => ({
  name, host: 'Star', search: name.toLowerCase(), dist: x, xyz: [x, 0, 0], hidden: [], radius: 1, mass: 1,
  period: 10, temp: 300, starClass: 'G', year: 2020, method: 'Transit',
});
const catalog = {
  count: 3, ids: [0n, 11n, 12n], xyz: new Float32Array([0, 0, 0, 5, 5, 0, 5, -5, 0]),
  M: new Float32Array([4.83, 0, 1]), teff: new Uint16Array([5772, 9000, 4000]),
  info: new Map([[0, { name: 'Sun', des: '', spect: 'G2V' }]]),
  indexById: new Map([['0', 0], ['11', 1], ['12', 2]]),
  constellations: [], planets: [planet('Alpha b', 4), planet('Beta c', 9)], updated: '2026-12-22',
};

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  loadCatalog.mockResolvedValue(catalog);
});

test('a student can choose a planet, draw a constellation and find it again later', async () => {
  const { unmount } = render(<App />);
  fireEvent.click(await screen.findByText('Choose a planet'));
  fireEvent.change(screen.getByLabelText('Planet or star name'), { target: { value: 'beta' } });
  fireEvent.click(await screen.findByRole('button', { name: /Beta c/ }));
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Beta c');

  fireEvent.click(screen.getByText('Draw a constellation'));
  act(() => mockTap(1));
  act(() => mockTap(2));
  fireEvent.change(screen.getByLabelText('Constellation name'), { target: { value: 'The Kite' } });
  fireEvent.click(screen.getByText('Save constellation'));
  expect(screen.getByRole('button', { name: 'The Kite' })).toBeInTheDocument();

  unmount();
  render(<App />); // the address remembers the planet, the browser the drawing
  expect(await screen.findByRole('button', { name: 'The Kite' })).toBeInTheDocument();
});

test('a failed download explains itself and can be retried', async () => {
  loadCatalog.mockRejectedValueOnce(new Error('stars.bin could not be loaded (404)'));
  render(<App />);
  fireEvent.click(await screen.findByText('Try again'));
  expect(await screen.findByText('Choose a planet')).toBeInTheDocument();
});
