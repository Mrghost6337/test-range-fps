// core.js — gedeelde context, hulpfuncties, springs, instellingen en het input-systeem.
import * as THREE from 'three';

/** Globale context: elk systeem registreert zich hier, zodat modules elkaar los gekoppeld kunnen gebruiken. */
export const G = {
  scene: null, camera: null, renderer: null,
  vmScene: null, vmCamera: null,
  world: null,            // CANNON.World
  player: null, weapons: null, audio: null, fx: null, ballistics: null, physics: null, ui: null,
  hitMeshes: [],          // alles waar kogels tegenaan kunnen (THREE.Mesh met userData.mat)
  statics: [],            // statische AABB's voor de character controller
  ramps: [],              // hellingen (hoogtefunctie)
  time: 0,                // spel-tijd (geschaald)
  timeScale: 1,           // resultaat van debug * wapenwiel * bulletcam
  debug: { slowmo: 1, infiniteAmmo: false, showPaths: false, showHitboxes: false, physicsDebug: false, fps: true, bulletCam: false },
};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export const rand = (a, b) => a + Math.random() * (b - a);
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const TAU = Math.PI * 2;

/** Gedempte veer (semi-impliciete Euler met substeps) voor sway/recoil/inertie. */
export class Spring {
  constructor(k = 120, c = 14, n = 1) { this.k = k; this.c = c; this.x = new Float32Array(n); this.v = new Float32Array(n); this.t = new Float32Array(n); }
  impulse(i, v) { this.v[i] += v; }
  update(dt) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let s = 0; s < steps; s++)
      for (let i = 0; i < this.x.length; i++) {
        this.v[i] += (this.k * (this.t[i] - this.x[i]) - this.c * this.v[i]) * h;
        this.x[i] += this.v[i] * h;
      }
  }
}

/** Uniforme Catmull-Rom interpolatie over sleutels [[t, ...waarden]] → organische animatiecurves. */
export function sampleCurve(keys, t, out) {
  const n = keys.length, dim = keys[0].length - 1;
  if (t <= keys[0][0]) { for (let d = 0; d < dim; d++) out[d] = keys[0][d + 1]; return out; }
  if (t >= keys[n - 1][0]) { for (let d = 0; d < dim; d++) out[d] = keys[n - 1][d + 1]; return out; }
  let i = 0; while (i < n - 2 && t > keys[i + 1][0]) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
  const u = (t - k1[0]) / Math.max(1e-6, k2[0] - k1[0]);
  const u2 = u * u, u3 = u2 * u;
  for (let d = 1; d <= dim; d++) {
    // eindpunten met gelijke buren geven een zachte ease-in/out
    const p0 = k0[d], p1 = k1[d], p2 = k2[d], p3 = k3[d];
    out[d - 1] = 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
  }
  return out;
}

/** Eenvoudige object-pool. */
export class Pool {
  constructor(make, max) { this.make = make; this.max = max; this.items = []; this.i = 0; }
  next() { if (this.items.length < this.max) { const o = this.make(); this.items.push(o); return o; } const o = this.items[this.i]; this.i = (this.i + 1) % this.max; return o; }
}

// ---------------------------------------------------------------- instellingen
const DEFAULT_BINDS = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', sprint: 'ShiftLeft',
  crouch: 'ControlLeft', prone: 'KeyZ', leanMod: 'AltLeft', reload: 'KeyR', inspect: 'KeyI', inventory: 'KeyE',
  interact: 'KeyF', grenade: 'KeyG', firemode: 'KeyB', zeroUp: 'PageUp', zeroDown: 'PageDown', debug: 'F1', settings: 'Escape',
  melee: 'KeyV', device: 'KeyT',
};
export const BIND_LABELS = {
  forward: 'Vooruit', back: 'Achteruit', left: 'Links', right: 'Rechts', jump: 'Springen', sprint: 'Sprinten (2× = tactical)',
  crouch: 'Bukken / sliden', prone: 'Liggen', leanMod: 'Leunen-modifier (+A/D)', reload: 'Herladen', inspect: 'Inspecteren',
  inventory: 'Wapenwiel (houd) / vorige (tik)', interact: 'Oppakken / gooien', grenade: 'Snelle granaat', firemode: 'Vuurmodus',
  zeroUp: 'Zeroing omhoog', zeroDown: 'Zeroing omlaag', debug: 'Debugmenu', melee: 'Snelle mesaanval', device: 'Laser / lamp aan-uit',
};
export const settings = {
  fov: 90, vmFov: 62, sensHip: 1.0, sensAds: 0.75, headBob: true, motionScale: 1.0, crouchToggle: false, adsToggle: false,
  volume: 0.8, gore: 2, quality: 1, binds: { ...DEFAULT_BINDS },
};
export function loadSettings() {
  try { const s = JSON.parse(localStorage.getItem('fpsrange.settings') || 'null'); if (s) { Object.assign(settings, s); settings.binds = { ...DEFAULT_BINDS, ...(s.binds || {}) }; } } catch (e) { /* opslag niet beschikbaar */ }
}
export function saveSettings() { try { localStorage.setItem('fpsrange.settings', JSON.stringify(settings)); } catch (e) { /* negeren */ } }
export function resetBinds() { settings.binds = { ...DEFAULT_BINDS }; saveSettings(); }

// ---------------------------------------------------------------- input
/** Actie-gebaseerd input-systeem: code vraagt acties op, niet toetsen. Alle toetsen zijn opnieuw in te stellen. */
export const Input = {
  keys: new Set(), pressed: new Set(), released: new Set(),
  mouse: { dx: 0, dy: 0, wheel: 0, left: false, right: false, leftPressed: false, rightPressed: false, leftReleased: false, rightReleased: false },
  locked: false, rebindCallback: null,
  init(canvas) {
    addEventListener('keydown', (e) => {
      if (this.rebindCallback) { e.preventDefault(); this.rebindCallback(e.code); this.rebindCallback = null; return; }
      if (['F1', 'AltLeft', 'AltRight', 'Space', 'Tab', 'PageUp', 'PageDown'].includes(e.code) || (this.locked && e.ctrlKey)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.released.add(e.code); if (e.code.startsWith('Alt')) e.preventDefault(); });
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousemove', (e) => { if (this.locked) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; } });
    addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) { this.mouse.right = true; this.mouse.rightPressed = true; }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) { this.mouse.left = false; this.mouse.leftReleased = true; }
      if (e.button === 2) { this.mouse.right = false; this.mouse.rightReleased = true; }
    });
    addEventListener('wheel', (e) => { if (this.locked) this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; if (!this.locked) { this.mouse.left = this.mouse.right = false; } });
  },
  down(action) { return this.keys.has(settings.binds[action]); },
  hit(action) { return this.pressed.has(settings.binds[action]); },
  up(action) { return this.released.has(settings.binds[action]); },
  key(code) { return this.keys.has(code); },
  endFrame() { this.pressed.clear(); this.released.clear(); const m = this.mouse; m.dx = m.dy = m.wheel = 0; m.leftPressed = m.rightPressed = m.leftReleased = m.rightReleased = false; },
};

// ---------------------------------------------------------------- materialen (gedeeld door ballistiek, physics, audio, fx)
/**
 * resist: energieverlies in J per meter doorboord materiaal.
 * ricochet: maximale invalshoek (graden t.o.v. het oppervlak) waaronder een kogel kan afketsen.
 */
export const MATS = {
  concrete: { resist: 42000, ricochet: 14, friction: 0.6, rest: 0.15, fx: 'dust', color: 0x9a9a96, step: 'concrete', density: 2400 },
  wood: { resist: 5500, ricochet: 4, friction: 0.5, rest: 0.25, fx: 'splinter', color: 0x9c7446, step: 'wood', density: 600 },
  drywall: { resist: 2200, ricochet: 0, friction: 0.5, rest: 0.1, fx: 'plaster', color: 0xe5e2da, step: 'wood', density: 800 },
  steel: { resist: 95000, ricochet: 22, friction: 0.35, rest: 0.3, fx: 'sparks', color: 0x6d737a, step: 'metal', density: 7800 },
  glass: { resist: 900, ricochet: 0, friction: 0.3, rest: 0.2, fx: 'glass', color: 0xaee3f2, step: 'glass', density: 2500 },
  sand: { resist: 16000, ricochet: 2, friction: 0.8, rest: 0.05, fx: 'sand', color: 0xb9a172, step: 'sand', density: 1600 },
  dirt: { resist: 30000, ricochet: 6, friction: 0.7, rest: 0.1, fx: 'sand', color: 0x7d6a4f, step: 'sand', density: 1500 },
  flesh: { resist: 3000, ricochet: 0, friction: 0.6, rest: 0.05, fx: 'flesh', color: 0xcc8a5a, step: 'concrete', density: 1000 },
  rubber: { resist: 4000, ricochet: 3, friction: 0.9, rest: 0.75, fx: 'dust', color: 0x333333, step: 'concrete', density: 1100 },
  plastic: { resist: 1500, ricochet: 2, friction: 0.5, rest: 0.4, fx: 'dust', color: 0xff7a1a, step: 'wood', density: 950 },
  cardboard: { resist: 600, ricochet: 0, friction: 0.6, rest: 0.1, fx: 'plaster', color: 0xb98f5c, step: 'wood', density: 200 },
};

export const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
