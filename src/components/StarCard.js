import { CLASS_WORDS, apparentMagnitude, distanceBetween, formatNumber, lightYears, spectralClass } from '../lib/astro';
import { starName } from '../lib/catalog';

function brightness(mag) {
  return `${mag.toFixed(1)}${mag > 6.5 ? ' (too faint to see)' : mag < 1 ? ' (very bright)' : ''}`;
}

export default function StarCard({ catalog, index, planet, onClose }) {
  const at = Array.from(catalog.xyz.slice(index * 3, index * 3 + 3));
  const here = distanceBetween(at, planet.xyz);
  const fromEarth = Math.hypot(...at);
  const known = catalog.info.get(index);
  const kind = CLASS_WORDS[spectralClass(known?.spect, catalog.teff[index])];
  const name = starName(catalog, index);
  const rows = [
    [`From ${planet.name}`, lightYears(here)],
    !planet.isEarth && index !== 0 && ['From Earth', lightYears(fromEarth)],
    [planet.isEarth ? 'Magnitude' : 'Magnitude here', brightness(apparentMagnitude(catalog.M[index], here))],
    !planet.isEarth && index !== 0 && ['Magnitude from Earth', brightness(apparentMagnitude(catalog.M[index], fromEarth))],
    ['Surface', `about ${formatNumber(catalog.teff[index], 2)} K`],
    known?.spect && ['Spectral type', known.spect],
  ].filter(Boolean);

  return (
    <section className="star-card" aria-label="Selected star">
      <div className="star-top">
        <h2>{index === 0 ? 'Our Sun' : name}</h2>
        <button className="quiet" onClick={onClose}>Close</button>
      </div>
      <p>{index === 0 ? 'The star Earth goes around' : kind && kind[0].toUpperCase() + kind.slice(1)}{known?.name && known.des ? `, also called ${known.des}` : ''}</p>
      <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="hint">A lower magnitude means a brighter star.</p>
    </section>
  );
}
