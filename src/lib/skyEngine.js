import * as THREE from 'three';
import { starColor, toDirection, toSky } from './astro';
import { starName } from './catalog';

const COLORS = {
  sky: '#0f1540', grid: 'rgba(132,150,214,.22)', gridText: 'rgba(168,184,235,.6)',
  earth: 'rgba(143,166,240,.55)', earthText: 'rgba(170,188,246,.85)',
  star: '#dbe3fa', mine: '#ffc34d', select: '#ffffff', sun: '#ffe9a8',
};
const TRAVEL_MS = 2600;
const MIN_FOV = 8;
const MAX_FOV = 100;

const VERTEX = `
attribute float absMag; attribute vec3 tint; attribute float hide;
uniform vec3 observer; uniform float limit; uniform float scale;
varying vec3 vTint; varying float vAlpha;
void main() {
  vec3 away = position - observer;
  float d = max(length(away), 1e-5);
  float mag = absMag + 5.0 * log2(d / 10.0) * 0.30103;
  float depth = limit - mag;
  if (hide > 0.5 || depth < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  gl_Position = projectionMatrix * viewMatrix * vec4(away / d * 10.0, 1.0);
  gl_PointSize = scale * min(44.0, 3.2 + 1.9 * pow(depth, 1.25));
  vAlpha = min(1.0, 0.5 + 0.2 * depth);
  vTint = tint;
}`;
const FRAGMENT = `
varying vec3 vTint; varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float core = smoothstep(0.5, 0.2, r);
  float glow = pow(1.0 - r, 2.5) * 0.55;
  gl_FragColor = vec4(mix(vTint, vec3(1.0), core * 0.25), (core + glow) * vAlpha);
}`;

/** Draws the sky and handles looking around. React only tells it what to show. */
export class SkyEngine {
  constructor(glCanvas, overlay, catalog, { onTap, onMove }) {
    this.gl = glCanvas;
    this.overlay = overlay;
    this.ctx = overlay.getContext('2d');
    this.catalog = catalog;
    this.onTap = onTap;
    this.onMove = onMove;
    this.view = { ra: 0, dec: 0, fov: 70 };
    this.observer = [0, 0, 0];
    this.visible = [];
    this.figures = [];
    this.draft = { lines: [], pen: null };
    this.selected = null;
    this.options = { names: true, earth: false, grid: false, limit: 6.5 };

    this.renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: false });
    this.renderer.setClearColor(COLORS.sky);
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
    this.camera.up.set(0, 0, 1);
    this.scene = new THREE.Scene();

    const { count, xyz, M, teff } = catalog;
    const tint = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) tint.set(starColor(teff[i]), i * 3);
    this.hide = new THREE.BufferAttribute(new Float32Array(count), 1);
    this.geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(xyz, 3))
      .setAttribute('absMag', new THREE.BufferAttribute(M, 1))
      .setAttribute('tint', new THREE.BufferAttribute(tint, 3))
      .setAttribute('hide', this.hide);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthTest: false,
      blending: THREE.AdditiveBlending,
      uniforms: { observer: { value: new THREE.Vector3() }, limit: { value: 6.5 }, scale: { value: 1 } },
    });
    const points = new THREE.Points(this.geometry, this.material);
    points.frustumCulled = false;
    this.scene.add(points);

    this.pointers = new Map();
    this.listeners = [
      ['pointerdown', this.pointerDown], ['pointermove', this.pointerMove],
      ['pointerup', this.pointerUp], ['pointercancel', this.pointerCancel],
      ['wheel', this.wheel], ['keydown', this.keyDown],
    ];
    this.listeners.forEach(([n, f]) => overlay.addEventListener(n, f, { passive: false }));
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(overlay.parentElement);
    this.resize();
    document.fonts?.ready.then(() => this.requestRender());
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.listeners.forEach(([n, f]) => this.overlay.removeEventListener(n, f));
    this.resizer.disconnect();
    this.geometry.dispose();
    this.material.dispose();
    this.renderer.dispose();
  }

  // --- What to show -------------------------------------------------------
  travelTo(planet, animate) {
    this.hide.array.fill(0);
    planet.hidden.forEach((i) => { this.hide.array[i] = 1; });
    this.hide.needsUpdate = true;
    this.travel = animate ? { from: [...this.observer], to: planet.xyz, start: performance.now() } : null;
    if (!animate) this.observer = [...planet.xyz];
    this.requestRender();
  }

  set(changes) {
    Object.assign(this, changes);
    this.requestRender();
  }

  lookAt(dir) {
    const { ra, dec } = toSky(dir);
    this.view.ra = ra;
    this.view.dec = Math.max(-89, Math.min(89, dec));
    this.requestRender();
  }

  zoom(factor) {
    this.view.fov = Math.max(MIN_FOV, Math.min(MAX_FOV, this.view.fov * factor));
    this.requestRender();
  }

  // --- Drawing --------------------------------------------------------------
  requestRender = () => {
    if (!this.frame && !this.disposed) this.frame = requestAnimationFrame(this.tick);
  };

  tick = (now) => {
    this.frame = null;
    if (this.travel) {
      const { from, to, start } = this.travel;
      const t = Math.max(0, Math.min(1, (now - start) / TRAVEL_MS));
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      this.observer = from.map((v, j) => v + (to[j] - v) * e);
      if (t >= 1) { this.observer = [...to]; this.travel = null; } else this.requestRender();
    }
    this.render();
  };

  resize() {
    const { clientWidth: w, clientHeight: h } = this.overlay.parentElement;
    if (!w || !h) return;
    this.width = w;
    this.height = h;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.overlay.width = Math.round(w * this.dpr);
    this.overlay.height = Math.round(h * this.dpr);
    this.camera.aspect = w / h;
    this.requestRender();
  }

  render() {
    if (!this.width) return;
    const { ra, dec, fov } = this.view;
    this.camera.fov = fov;
    this.camera.lookAt(...toDirection(ra, dec));
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.focal = this.height / 2 / Math.tan((fov * Math.PI) / 360);
    const u = this.material.uniforms;
    u.observer.value.set(...this.observer);
    u.limit.value = this.options.limit;
    u.scale.value = this.dpr * Math.min(1.7, Math.max(0.85, (70 / fov) ** 0.35));
    this.renderer.render(this.scene, this.camera);
    this.drawOverlay();
    this.onMove?.({ ...this.view });
  }

  toCamera(dir) {
    const m = this.camera.matrixWorldInverse.elements;
    return [0, 1, 2].map((r) => m[r] * dir[0] + m[r + 4] * dir[1] + m[r + 8] * dir[2]);
  }

  toScreen([x, y, z]) {
    return [this.width / 2 + (x / -z) * this.focal, this.height / 2 - (y / -z) * this.focal];
  }

  /** Screen position of a sky direction, or null if it is out of view. */
  locate(dir) {
    const c = this.toCamera(dir);
    if (c[2] > -0.05) return null;
    const p = this.toScreen(c);
    return p[0] < -40 || p[1] < -40 || p[0] > this.width + 40 || p[1] > this.height + 40 ? null : p;
  }

  dirOf(i) {
    const { xyz } = this.catalog;
    const v = [0, 1, 2].map((j) => xyz[i * 3 + j] - this.observer[j]);
    const r = Math.hypot(...v) || 1;
    return v.map((x) => x / r);
  }

  segment(a, b) {
    const NEAR = -0.05;
    let p = this.toCamera(a);
    let q = this.toCamera(b);
    if (p[2] > NEAR && q[2] > NEAR) return;
    const cut = (inside, outside) => {
      const t = (NEAR - inside[2]) / (outside[2] - inside[2]);
      return inside.map((v, j) => v + (outside[j] - v) * t);
    };
    if (p[2] > NEAR) p = cut(q, p);
    else if (q[2] > NEAR) q = cut(p, q);
    this.ctx.moveTo(...this.toScreen(p));
    this.ctx.lineTo(...this.toScreen(q));
  }

  strokeLines(lines, color, width) {
    const { ctx } = this;
    ctx.beginPath();
    lines.forEach(([a, b]) => this.segment(a, b));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  text(str, x, y, color, font, align = 'left') {
    const { ctx } = this;
    ctx.font = font;
    ctx.textAlign = align;
    ctx.lineWidth = 4;
    ctx.strokeStyle = COLORS.sky;
    ctx.strokeText(str, x, y);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  ring(p, radius, color, width = 1.5) {
    this.ctx.beginPath();
    this.ctx.arc(p[0], p[1], radius, 0, Math.PI * 2);
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = width;
    this.ctx.stroke();
  }

  drawOverlay() {
    const { ctx, options, catalog } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (options.grid) this.drawGrid();

    if (options.earth) {
      const name = '500 15px "Alegreya Sans", sans-serif';
      const lines = [];
      const labels = [];
      catalog.constellations.forEach((c) => {
        const sum = [0, 0, 0];
        c.lines.forEach((l) => {
          const dirs = l.map((i) => this.dirOf(i));
          dirs.forEach((d, k) => {
            if (k) lines.push([dirs[k - 1], d]);
            d.forEach((v, j) => { sum[j] += v; });
          });
        });
        labels.push([c.name, sum]);
      });
      this.strokeLines(lines, COLORS.earth, 1.2);
      labels.forEach(([n, s]) => {
        const r = Math.hypot(...s);
        const p = r && this.locate(s.map((v) => v / r));
        if (p) this.text(n, p[0], p[1], COLORS.earthText, name, 'center');
      });
    }

    const byIds = (lines) => lines
      .map((l) => l.map((id) => catalog.indexById.get(id)))
      .filter((l) => l.every((i) => i !== undefined))
      .map((l) => l.map((i) => this.dirOf(i)));
    this.figures.forEach((f) => {
      const lines = byIds(f.lines);
      this.strokeLines(lines, COLORS.mine, 2);
      const mid = [0, 1, 2].map((j) => lines.reduce((t, [a, b]) => t + a[j] + b[j], 0));
      const r = Math.hypot(...mid);
      const p = r && this.locate(mid.map((v) => v / r));
      if (p) this.text(f.name, p[0], p[1] - 10, COLORS.mine, 'italic 500 21px "Alegreya", serif', 'center');
    });
    this.strokeLines(byIds(this.draft.lines), COLORS.mine, 2.5);
    const pen = this.draft.pen !== null && catalog.indexById.get(this.draft.pen);
    if (pen !== false && pen !== undefined) {
      const p = this.locate(this.dirOf(pen));
      if (p) this.ring(p, 13, COLORS.mine, 2.5);
    }

    if (this.travel) return; // labels wait until arrival
    if (options.names) this.drawNames();
    this.drawSun();
    if (this.selected !== null) {
      const p = this.locate(this.dirOf(this.selected));
      if (p) this.ring(p, 17, COLORS.select);
    }
  }

  drawNames() {
    const boxes = [];
    const max = this.view.fov < 35 ? 60 : 28;
    for (const s of this.visible) {
      if (boxes.length >= max) break;
      if (s.i === 0 || !this.catalog.info.get(s.i)?.name) continue;
      const p = this.locate(s.dir);
      if (!p) continue;
      if (boxes.some((b) => Math.abs(b[0] - p[0]) < 90 && Math.abs(b[1] - p[1]) < 18)) continue;
      boxes.push(p);
      this.text(starName(this.catalog, s.i), p[0] + 13, p[1] + 5, COLORS.star, 'italic 16px "Alegreya", serif');
    }
  }

  drawSun() {
    if (Math.hypot(...this.observer) < 1e-6) return;
    const p = this.locate(this.dirOf(0));
    if (!p) return;
    const seen = this.visible.some((s) => s.i === 0);
    this.ring(p, 10, COLORS.sun);
    this.text(seen ? 'Our Sun' : 'Our Sun (too faint to see)', p[0] + 22, p[1] + 6, COLORS.sun, 'italic 500 18px "Alegreya", serif');
  }

  drawGrid() {
    const lines = [];
    for (let ra = 0; ra < 360; ra += 30) {
      for (let d = -80; d < 80; d += 10) lines.push([toDirection(ra, d), toDirection(ra, d + 10)]);
    }
    for (let d = -60; d <= 60; d += 30) {
      for (let ra = 0; ra < 360; ra += 5) lines.push([toDirection(ra, d), toDirection(ra + 5, d)]);
    }
    this.strokeLines(lines, COLORS.grid, 1);
    const font = '14px "Alegreya Sans", sans-serif';
    for (let ra = 0; ra < 360; ra += 30) {
      const p = this.locate(toDirection(ra, 0));
      if (p) this.text(`${ra / 15}h`, p[0] + 5, p[1] - 5, COLORS.gridText, font);
    }
    [-60, -30, 30, 60].forEach((d) => {
      const p = this.locate(toDirection(Math.round(this.view.ra / 30) * 30, d));
      if (p) this.text(`${d > 0 ? '+' : '−'}${Math.abs(d)}°`, p[0] + 5, p[1] - 5, COLORS.gridText, font);
    });
  }

  // --- Input ------------------------------------------------------------------
  point(e) {
    const box = this.overlay.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  }

  pointerDown = (e) => {
    if (e.button) return;
    this.overlay.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, this.point(e));
    this.moved = this.pointers.size > 1 ? Infinity : 0;
  };

  pointerMove = (e) => {
    const old = this.pointers.get(e.pointerId);
    if (!old) return;
    const p = this.point(e);
    if (this.pointers.size === 2) {
      const other = [...this.pointers].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(old[0] - other[0], old[1] - other[1]);
      const after = Math.hypot(p[0] - other[0], p[1] - other[1]);
      if (after > 1) this.zoom(before / after);
    } else {
      this.moved += Math.hypot(p[0] - old[0], p[1] - old[1]);
      if (this.moved > 6) this.pan(p[0] - old[0], p[1] - old[1]);
    }
    this.pointers.set(e.pointerId, p);
  };

  pointerUp = (e) => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.moved <= 6 && !this.travel) this.onTap(this.pick(this.point(e), e.pointerType === 'touch' ? 30 : 18));
  };

  pointerCancel = (e) => this.pointers.delete(e.pointerId);

  pan(dx, dy) {
    const perPixel = this.view.fov / this.height;
    const stretch = Math.max(0.2, Math.cos((this.view.dec * Math.PI) / 180));
    this.view.ra = (this.view.ra + (dx * perPixel) / stretch + 360) % 360;
    this.view.dec = Math.max(-89, Math.min(89, this.view.dec + dy * perPixel));
    this.requestRender();
  }

  wheel = (e) => {
    e.preventDefault();
    this.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004));
  };

  keyDown = (e) => {
    const step = 60;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) this.pan(...moves[e.key]);
    else if (e.key === '+' || e.key === '=') this.zoom(0.85);
    else if (e.key === '-') this.zoom(1.18);
    else if (e.key === 'Enter' && !this.travel) this.onTap(this.pick([this.width / 2, this.height / 2], 60));
    else return;
    e.preventDefault();
  };

  /** Index of the star nearest a screen point, favouring brighter ones. */
  pick([x, y], radius) {
    let best = null;
    let bestScore = Infinity;
    for (const s of this.visible) {
      const p = this.locate(s.dir);
      if (!p) continue;
      const d = Math.hypot(p[0] - x, p[1] - y);
      const score = d + s.mag * 1.5;
      if (d <= radius && score < bestScore) { best = s.i; bestScore = score; }
    }
    return best;
  }

  /** The current view as a picture with a caption strip. */
  toPicture(caption) {
    this.render();
    const out = document.createElement('canvas');
    const strip = Math.round(46 * this.dpr);
    out.width = this.overlay.width;
    out.height = this.overlay.height + strip;
    const c = out.getContext('2d');
    c.fillStyle = '#dde5f3';
    c.fillRect(0, 0, out.width, out.height);
    c.drawImage(this.gl, 0, 0, out.width, this.overlay.height);
    c.drawImage(this.overlay, 0, 0);
    c.fillStyle = '#1b2350';
    c.font = `500 ${18 * this.dpr}px "Alegreya Sans", sans-serif`;
    c.fillText(caption, 16 * this.dpr, out.height - 16 * this.dpr, out.width - 32 * this.dpr);
    return new Promise((resolve, reject) => {
      out.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be created'))), 'image/png');
    });
  }
}
