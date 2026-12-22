import { CLASS_WORDS, formatNumber, lightYears, skyCompleteness } from '../lib/astro';

const NOTES = {
  partial: 'Some fainter stars are missing here. Our star maps are made from Earth and thin out with distance.',
  sparse: 'Most stars are missing from this sky. The planet is so far away that the stars around it are too faint for our maps, which are made from Earth.',
};

export default function PlanetFacts({ planet: p, starCount, limit }) {
  const facts = [
    ['Size', p.radius && `${formatNumber(p.radius)} × Earth’s width`],
    ['Mass', p.mass && `${formatNumber(p.mass)} × Earth’s`],
    ['Year', p.period && (p.period < 1000 ? `${formatNumber(p.period)} Earth days` : `${formatNumber(p.period / 365.25)} Earth years`)],
    ['Temperature', p.temp && `about ${Math.round(p.temp - 273.15).toLocaleString('en').replace('-', '−')} °C, not counting any atmosphere`],
    ['Its star', [p.host, CLASS_WORDS[p.starClass]].filter(Boolean).join(', ')],
    ['Found', p.year && `${p.year}, ${p.method.toLowerCase()} method`],
  ].filter(([, v]) => v);
  const note = !p.isEarth && NOTES[skyCompleteness(p.dist)];

  return (
    <>
      <h1 className="planet-name">{p.name}</h1>
      <p className="lede">
        {p.isEarth ? 'The sky you know. ' : `${lightYears(p.dist)} from Earth. `}
        {starCount.toLocaleString('en')} mapped stars are bright enough to see{limit === 6.5 ? ' with your own eyes' : ' at this setting'}.
      </p>
      {note && <p className="note">{note}</p>}
      <dl className="facts">
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </>
  );
}
