// rangescreens.js — elektronische doelschermen op de schietbaan.
//   Boven elk stalen doel hangt een LED-scherm (groter naarmate het doel verder weg staat) met de afstand en,
//   na een treffer, de treffer op een mini-doel + afwijking t.o.v. het midden, vliegtijd, snelheid en energie.
//   Op de vuurlijn staat een monitor die de laatste treffer van elk doel groot laat zien.
//   Canvas-texturen worden alleen opnieuw getekend bij een treffer (geen kosten per frame).
import * as THREE from 'three';
import { G } from './core.js';
import { FIRING_LINE_Z } from './world.js';

const C = { bg: '#06120c', grid: '#0f2d1e', led: '#3dff8a', dim: '#1e7a46', hit: '#ff4a3a', amber: '#ffb83d' };

function screenMesh(w, h, cw, ch) {
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
  const g = new THREE.Group();
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); scr.position.z = 0.031; g.add(scr);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.06), new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.6, metalness: 0.4 }));
  frame.castShadow = true; g.add(frame);
  return { g, c, x: c.getContext('2d'), t };
}

export class RangeScreens {
  constructor() { this.list = []; this.byTarget = new Map(); G.screens = this; }
  /** Bouw een scherm voor elk doel (physics.targets) + de monitor op de vuurlijn. */
  build() {
    for (const p of G.physics.targets) {
      const d = p.extra.dist, w = Math.max(0.7, d * 0.0125), h = w * 0.56;
      const s = screenMesh(w, h, 320, 180);
      const tp = p.body.position; // doel hangt aan een scharnier: scherm boven de dwarsbalk
      s.g.position.set(tp.x, (p.mesh.geometry.parameters.height / 2 + tp.y) + 0.45 + h / 2 + 0.1, tp.z - 0.05);
      s.g.rotation.y = 0; // kijkt naar +z (de vuurlijn)
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.06), new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.7 }));
      pole.position.set(0, -h / 2 - 0.2, -0.02); s.g.add(pole);
      G.scene.add(s.g);
      const scr = { ...s, p, d, hits: [], last: null, size: p.mesh.geometry.parameters.width, hgt: p.mesh.geometry.parameters.height };
      this.list.push(scr); this.byTarget.set(p, scr); this.draw(scr);
    }
    // monitor op de vuurlijn (links van het midden, op de tafel)
    const m = screenMesh(0.62, 0.38, 480, 300); m.g.position.set(-1.6, 1.32, FIRING_LINE_Z + 0.45); m.g.rotation.x = -0.18;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.05), new THREE.MeshStandardMaterial({ color: 0x222, roughness: 0.6 })); foot.position.set(0, -0.3, -0.03); m.g.add(foot);
    G.scene.add(m.g); this.mon = { ...m, last: null }; this.drawMonitor();
  }
  /** Treffer op doel p. local = treffer in doel-coördinaten (m), info = {dist, tof, v, e, drop} */
  hit(p, local, info) {
    const s = this.byTarget.get(p); if (!s) return;
    const h = { x: local.x, y: local.y, t: G.time, ...info };
    s.hits.push(h); if (s.hits.length > 8) s.hits.shift(); s.last = h; this.draw(s);
    this.mon.last = { ...h, nominal: s.d, size: s.size, hgt: s.hgt, hits: s.hits.slice() }; this.drawMonitor();
    s.flashUntil = performance.now() + 600;
  }
  /** Mini-doel met treffers. */
  target(x, cx, cy, r, s, hits, hgtRatio = 1) {
    x.fillStyle = '#e8e8e0'; x.fillRect(cx - r, cy - r * hgtRatio, r * 2, r * 2 * hgtRatio);
    x.strokeStyle = '#c0392b'; x.lineWidth = Math.max(1.5, r * 0.06);
    for (const k of [0.14, 0.45, 0.8]) { x.beginPath(); x.arc(cx, cy, r * k, 0, 7); x.stroke(); }
    hits.forEach((h, i) => {
      const px = cx + (h.x / (s / 2)) * r, py = cy - (h.y / (s / 2)) * r, last = i === hits.length - 1;
      x.fillStyle = last ? C.hit : '#333'; x.beginPath(); x.arc(px, py, last ? Math.max(3, r * 0.07) : Math.max(2, r * 0.045), 0, 7); x.fill();
      if (last) { x.strokeStyle = C.hit; x.lineWidth = 2; x.beginPath(); x.arc(px, py, r * 0.14, 0, 7); x.stroke(); }
    });
  }
  draw(s) {
    const x = s.x, W = s.c.width, H = s.c.height;
    x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
    x.strokeStyle = C.grid; x.lineWidth = 1; for (let i = 0; i < W; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
    x.fillStyle = C.led; x.font = 'bold 54px monospace'; x.textAlign = 'left'; x.textBaseline = 'top';
    x.fillText(`${s.d} m`, 14, 10);
    const r = 66; this.target(x, W - r - 14, H / 2 + 6, r, s.size, s.hits, Math.min(1.25, s.hgt / s.size));
    x.font = 'bold 22px monospace';
    if (s.last) {
      const L = s.last, off = Math.hypot(L.x, L.y) * 100;
      x.fillStyle = C.hit; x.fillText('RAAK!', 16, 72);
      x.fillStyle = C.led; x.fillText(`${off.toFixed(1)} cm ${L.y >= 0 ? 'hoog' : 'laag'}`, 16, 100);
      x.fillStyle = C.amber; x.fillText(`${L.v.toFixed(0)} m/s  ${(L.e).toFixed(0)} J`, 16, 128);
      x.fillStyle = C.dim; x.fillText(`treffers: ${s.hits.length}`, 16, 154);
    } else { x.fillStyle = C.dim; x.fillText('WACHT OP TREFFER', 16, 90); }
    s.t.needsUpdate = true;
  }
  drawMonitor() {
    const m = this.mon, x = m.x, W = m.c.width, H = m.c.height;
    x.fillStyle = '#0a0f14'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#7fd4ff'; x.font = 'bold 26px sans-serif'; x.textAlign = 'left'; x.textBaseline = 'top';
    x.fillText('BAANCOMPUTER — LAATSTE TREFFER', 16, 12);
    x.fillStyle = '#1d2a36'; x.fillRect(16, 46, W - 32, 2);
    const L = m.last;
    if (!L) { x.fillStyle = '#5a7a90'; x.font = '22px sans-serif'; x.fillText('Schiet op een doel (10 – 400 m)', 16, 70); m.t.needsUpdate = true; return; }
    const off = Math.hypot(L.x, L.y) * 100, moa = L.dist > 0 ? (Math.hypot(L.x, L.y) / L.dist) * 3437.75 : 0;
    const rows = [['Doel', `${L.nominal} m`], ['Gemeten afstand', `${L.dist.toFixed(1)} m`], ['Afwijking', `${off.toFixed(1)} cm (${moa.toFixed(1)} MOA)`],
      ['Links/rechts', `${(L.x * 100).toFixed(1)} cm ${L.x >= 0 ? 'R' : 'L'}`], ['Hoog/laag', `${(L.y * 100).toFixed(1)} cm ${L.y >= 0 ? 'H' : 'L'}`],
      ['Vliegtijd', `${L.tof.toFixed(3)} s`], ['Snelheid', `${L.v.toFixed(0)} m/s`], ['Energie', `${L.e.toFixed(0)} J`], ['Kogelval', `${(L.drop * 100).toFixed(1)} cm`]];
    x.font = '20px monospace';
    rows.forEach(([k, v], i) => { x.fillStyle = '#5a7a90'; x.fillText(k, 16, 60 + i * 25); x.fillStyle = '#e6f4ff'; x.fillText(v, 190, 60 + i * 25); });
    this.target(x, W - 92, 165, 74, L.size, L.hits, Math.min(1.25, L.hgt / L.size));
    m.t.needsUpdate = true;
  }
}
