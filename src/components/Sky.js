import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { SkyEngine } from '../lib/skyEngine';

const Sky = forwardRef(function Sky(
  { catalog, planet, visible, figures, draft, selected, options, onTap, label }, ref
) {
  const gl = useRef(null);
  const overlay = useRef(null);
  const engine = useRef(null);
  const tap = useRef(onTap);
  const [failed, setFailed] = useState(false);
  tap.current = onTap;

  useEffect(() => {
    try {
      engine.current = new SkyEngine(gl.current, overlay.current, catalog, { onTap: (i) => tap.current(i) });
    } catch (err) {
      console.error(err);
      setFailed(true);
    }
    return () => {
      engine.current?.dispose();
      engine.current = null;
    };
  }, [catalog]);

  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    e.travelTo(planet, Boolean(e.started) && !still);
    // Open facing home: the Sun is the star everyone looks for first.
    if (!e.started && !planet.isEarth) e.lookAt(planet.xyz.map((v) => -v));
    e.started = true;
  }, [catalog, planet]);

  useEffect(() => {
    engine.current?.set({ visible, figures, draft, selected, options });
  }, [catalog, visible, figures, draft, selected, options]);

  useImperativeHandle(ref, () => ({
    lookAt: (dir) => engine.current?.lookAt(dir),
    zoom: (f) => engine.current?.zoom(f),
    toPicture: (caption) => engine.current
      ? engine.current.toPicture(caption)
      : Promise.reject(new Error('The sky is not showing')),
  }), []);

  if (failed) {
    return (
      <p className="sky-message" role="alert">
        This browser can’t draw 3D graphics (WebGL). Turn on hardware acceleration in its settings, or open Exosky in another browser.
      </p>
    );
  }
  return (
    <>
      <canvas ref={gl} className="sky-canvas" aria-hidden="true" />
      <canvas ref={overlay} className="sky-canvas sky-overlay" tabIndex={0} role="application" aria-label={label} />
    </>
  );
});

export default Sky;
