// attachments.js — wapen-attachments: modellen, montagepunten, werking en (de)monteren.
//   Vizieren: Fennec RD-1 reflex (rode stip), Halo H2 holografisch (ring + stip), Corvid 4× prisma en Talon 3–9×
//   richtkijker (beide met echte vergroting via de picture-in-picture-lens), Hush-demper (zachter schot, kleiner
//   mondingsvuur, vijanden horen je minder ver), Viper LX groene laser (straal + stip in de wereld) en Lumen 800
//   wapenlamp (echte spotlight). Alle namen zijn fictief; alle modellen zijn procedurele geometrie.
//   Laser en lamp aan/uit: T.
import * as THREE from 'three';
import { G, Input, settings, saveSettings } from './core.js';
import { rbox, lathe, extrude, rail, mergeChildren } from './geo.js';
import { vmMat, vmToWorld, vmDirToWorld } from './viewmodel.js';

const PI = Math.PI;
export const ATT = {
  optic: {
    stock: { name: 'Standaard (ingebouwd)' },
    dot: { name: 'Fennec RD-1 reflex', short: 'Reflex', axis: 0.024, rear: 0.012, eye: 0.24, fov: 0.86 },
    holo: { name: 'Halo H2 holografisch', short: 'Holo', axis: 0.03, rear: 0.034, eye: 0.24, fov: 0.84 },
    x4: { name: 'Corvid 4× prisma', short: '4×', axis: 0.034, rear: 0.052, eye: 0.075, fov: 0.9, scope: { min: 4, max: 4, step: 0, fov: 8 }, lensR: 0.0128 },
    scope: { name: 'Talon 3–9× richtkijker', short: '3–9×', axis: 0.044, rear: 0.165, eye: 0.08, fov: 0.9, scope: { min: 3, max: 9, step: 1, fov: 8 }, lensR: 0.0158 },
  },
  muzzle: { none: { name: 'Geen' }, supp: { name: 'Hush demper' } },
  laser: { none: { name: 'Geen' }, on: { name: 'Viper LX groene laser' } },
  light: { none: { name: 'Geen' }, on: { name: 'Lumen 800 wapenlamp' } },
};
/** Welke slots/opties per wapen. */
export const SUPPORT = {
  pistol: { optic: ['stock', 'dot'], muzzle: true, laser: true, light: true, under: true },
  ar: { optic: ['stock', 'dot', 'holo', 'x4', 'scope'], muzzle: true, laser: true, light: true },
  br: { optic: ['stock', 'dot', 'holo', 'x4', 'scope'], muzzle: true, laser: true, light: true },
  smg: { optic: ['stock', 'dot', 'holo', 'x4'], muzzle: true, laser: true, light: true },
  lmg: { optic: ['stock', 'dot', 'holo', 'x4'], muzzle: true, laser: true, light: true },
  dmr: { optic: ['stock', 'dot', 'holo', 'x4', 'scope'], muzzle: true, laser: true, light: true },
  sniper: { optic: ['stock'], muzzle: true, laser: false, light: false },
};
const DEF = { optic: 'stock', muzzle: 'none', laser: 'none', light: 'none' };

// ---------------------------------------------------------------- texturen
function reticleTex(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const glow = (r, a) => { const g = x.createRadialGradient(64, 64, 0, 64, 64, r); g.addColorStop(0, `rgba(255,40,30,${a})`); g.addColorStop(0.45, `rgba(255,20,20,${a * 0.5})`); g.addColorStop(1, 'rgba(255,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); };
  if (kind === 'holo') {
    x.strokeStyle = 'rgba(255,30,25,1)'; x.lineWidth = 4.5; x.beginPath(); x.arc(64, 64, 46, 0, 7); x.stroke();
    for (const a of [0, PI / 2, PI, PI * 1.5]) { x.beginPath(); x.moveTo(64 + Math.cos(a) * 46, 64 + Math.sin(a) * 46); x.lineTo(64 + Math.cos(a) * 54, 64 + Math.sin(a) * 54); x.stroke(); }
  }
  glow(kind === 'holo' ? 10 : 22, 1); x.fillStyle = '#ff6a50'; x.beginPath(); x.arc(64, 64, kind === 'holo' ? 3.5 : 7, 0, 7); x.fill(); x.fillStyle = '#ffd8cc'; x.beginPath(); x.arc(64, 64, kind === 'holo' ? 1.6 : 3, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function knurlTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#777'; x.fillRect(0, 0, 64, 64); x.strokeStyle = '#333'; x.lineWidth = 2;
  for (let i = -64; i < 128; i += 6) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 64, 64); x.stroke(); x.beginPath(); x.moveTo(i + 64, 0); x.lineTo(i, 64); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 1); return t;
}
const MAT = {};
function mats() {
  if (MAT.ok) return MAT;
  MAT.ok = true;
  MAT.body = vmMat('dark'); MAT.alu = vmMat('parkerized'); MAT.blued = vmMat('blued'); MAT.rubber = vmMat('rubber'); MAT.steel = vmMat('steel');
  MAT.tan = vmMat('polyTan'); MAT.poly = vmMat('poly');
  MAT.glass = new THREE.MeshPhysicalMaterial({ color: 0x9fd6ff, roughness: 0.02, metalness: 0.0, transparent: true, opacity: 0.16, clearcoat: 1, depthWrite: false });
  MAT.coat = new THREE.MeshPhysicalMaterial({ color: 0x2a1048, roughness: 0.04, metalness: 0.6, clearcoat: 1, iridescence: 0.9 }); // objectief met coating
  // normale menging (geen additief): de stip blijft rood zichtbaar tegen een felle lucht
  MAT.dotR = new THREE.MeshBasicMaterial({ map: reticleTex('dot'), transparent: true, depthWrite: false, toneMapped: false });
  MAT.holoR = new THREE.MeshBasicMaterial({ map: reticleTex('holo'), transparent: true, depthWrite: false, toneMapped: false });
  MAT.knurl = new THREE.MeshStandardMaterial({ color: 0x2a2b2d, roughness: 0.6, metalness: 0.7, bumpMap: knurlTex(), bumpScale: 0.6 });
  MAT.emitG = new THREE.MeshBasicMaterial({ color: 0x40ff60, toneMapped: false });
  MAT.lensOff = new THREE.MeshPhysicalMaterial({ color: 0xdfe8ea, roughness: 0.05, metalness: 0.2, clearcoat: 1, emissive: 0x000000 });
  MAT.lensOn = new THREE.MeshBasicMaterial({ color: 0xfff6e6, toneMapped: false });
  MAT.lens = vmMat('lens');
  return MAT;
}
const mesh = (g, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
const cylZ = (r, len, r2 = r, seg = 20) => { const g = new THREE.CylinderGeometry(r2, r, len, seg); g.rotateX(PI / 2); return g; };
const cylX = (r, len, seg = 16) => { const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateZ(PI / 2); return g; };
const cylY = (r, len, seg = 16) => new THREE.CylinderGeometry(r, r, len, seg);

// ---------------------------------------------------------------- modellen (lokaal: oorsprong = montagepunt bovenop de rail, -z = vooruit)
/** Rail-klem (quick-detach hendel aan de rechterkant). */
function clamp_(g, len, w = 0.026) {
  const M = mats();
  mesh(g, rbox(w, 0.007, len, 0.002), M.alu, 0, 0.0035, 0);
  mesh(g, rbox(0.004, 0.009, len * 0.8, 0.0015), M.alu, w / 2 + 0.001, 0.003, 0);
  mesh(g, rbox(0.004, 0.012, 0.022, 0.0018), M.body, w / 2 + 0.004, 0.004, 0, 0, 0, 0.12); // QD-hendel
  mesh(g, cylX(0.0028, w + 0.012), M.steel, 0, 0.003, len * 0.25);
}
export function buildOptic(kind, small = false) {
  const g = new THREE.Group(), M = mats(), A = ATT.optic[kind];
  if (kind === 'dot') {
    const s = small ? 0.82 : 1; g.scale.setScalar(s);
    if (!small) clamp_(g, 0.034); else mesh(g, rbox(0.024, 0.004, 0.03, 0.0015), M.alu, 0, 0.002, 0);
    // behuizing: voet met batterijvak + open venster met kap
    mesh(g, rbox(0.03, 0.009, 0.042, 0.003), M.body, 0, 0.011, 0);
    mesh(g, rbox(0.006, 0.026, 0.008, 0.002), M.body, -0.0125, 0.026, -0.016); mesh(g, rbox(0.006, 0.026, 0.008, 0.002), M.body, 0.0125, 0.026, -0.016);
    mesh(g, new THREE.TorusGeometry(0.0145, 0.003, 8, 24, PI), M.body, 0, 0.032, -0.016, 0, 0, 0); // kap boven het venster
    mesh(g, new THREE.TorusGeometry(0.0145, 0.0022, 8, 24, PI), M.body, 0, 0.032, 0.006);
    mesh(g, rbox(0.004, 0.02, 0.026, 0.0015), M.body, -0.0135, 0.024, -0.005); mesh(g, rbox(0.004, 0.02, 0.026, 0.0015), M.body, 0.0135, 0.024, -0.005);
    mesh(g, cylX(0.0045, 0.006), M.knurl, 0.018, 0.012, 0.006); // batterijdeksel
    mesh(g, cylY(0.0036, 0.004), M.knurl, 0, 0.018, 0.012); // hoogteverstelling
    mesh(g, rbox(0.006, 0.004, 0.006, 0.0012), M.rubber, -0.009, 0.0165, 0.016); mesh(g, rbox(0.006, 0.004, 0.006, 0.0012), M.rubber, 0.009, 0.0165, 0.016); // knoppen
    const gl = mesh(g, new THREE.PlaneGeometry(0.024, 0.022), M.glass, 0, A.axis + 0.002, -0.016); gl.renderOrder = 3;
    const r = mesh(g, new THREE.PlaneGeometry(0.012, 0.012), M.dotR, 0, A.axis, -0.0175); r.renderOrder = 4; g.userData.reticle = r;
  } else if (kind === 'holo') {
    clamp_(g, 0.05, 0.028);
    mesh(g, rbox(0.034, 0.012, 0.07, 0.003), M.body, 0, 0.013, 0); // voet
    mesh(g, cylX(0.009, 0.034, 20), M.body, 0, 0.012, -0.024); // batterij (dwars)
    mesh(g, cylX(0.0095, 0.004, 20), M.knurl, 0.019, 0.012, -0.024);
    // venster-kap (rechthoekig) met twee staanders
    mesh(g, rbox(0.04, 0.005, 0.05, 0.002), M.body, 0, 0.051, 0.006);
    mesh(g, rbox(0.005, 0.034, 0.05, 0.002), M.body, -0.0185, 0.035, 0.006); mesh(g, rbox(0.005, 0.034, 0.05, 0.002), M.body, 0.0185, 0.035, 0.006);
    mesh(g, rbox(0.03, 0.012, 0.022, 0.002), M.body, 0, 0.024, 0.026); // laser-unit achter
    for (const [x, c] of [[-0.008, M.rubber], [0, M.rubber], [0.008, M.rubber]]) mesh(g, rbox(0.006, 0.004, 0.008, 0.0015), c, x, 0.031, 0.034);
    const gl1 = mesh(g, new THREE.PlaneGeometry(0.032, 0.026), M.glass, 0, A.axis + 0.004, -0.018); gl1.renderOrder = 3;
    const gl2 = mesh(g, new THREE.PlaneGeometry(0.032, 0.026), M.glass, 0, A.axis + 0.004, 0.028); gl2.renderOrder = 3;
    const r = mesh(g, new THREE.PlaneGeometry(0.018, 0.018), M.holoR, 0, A.axis, -0.0185); r.renderOrder = 4; g.userData.reticle = r;
  } else if (kind === 'x4') {
    clamp_(g, 0.06, 0.028);
    mesh(g, rbox(0.03, 0.016, 0.07, 0.004), M.body, 0, 0.012, 0.004); // prisma-huis
    mesh(g, lathe([[0.0001, -0.06], [0.019, -0.06], [0.0195, -0.054], [0.017, -0.045], [0.0155, -0.02], [0.0155, 0.02], [0.0001, 0.02]], 28), M.body, 0, A.axis, 0); // objectief
    mesh(g, lathe([[0.0001, 0.0], [0.0165, 0.0], [0.0165, 0.035], [0.0185, 0.045], [0.0185, 0.062], [0.0001, 0.062]], 28), M.rubber, 0, A.axis, 0); // oculair + rubberen oogschelp
    mesh(g, rbox(0.024, 0.026, 0.05, 0.004), M.body, 0, 0.028, 0.004); // prisma-blok
    mesh(g, cylY(0.006, 0.008), M.knurl, 0, 0.044, -0.005); mesh(g, cylX(0.006, 0.008), M.knurl, 0.016, 0.03, -0.005); // verstellingen
    mesh(g, rail(0.04, 0.016), M.body, 0, 0.047, -0.005); // mini-rail bovenop (voor een backup-dot)
    mesh(g, new THREE.CircleGeometry(0.0172, 28), M.coat, 0, A.axis, -0.0605, 0, PI, 0);
    g.userData.lensPos = new THREE.Vector3(0, A.axis, 0.0625);
  } else if (kind === 'scope') {
    // basis + twee ringen
    mesh(g, rbox(0.026, 0.008, 0.12, 0.002), M.alu, 0, 0.004, 0.02);
    for (const z of [-0.025, 0.07]) {
      mesh(g, rbox(0.022, 0.03, 0.016, 0.003), M.alu, 0, 0.018, z);
      mesh(g, new THREE.TorusGeometry(0.0172, 0.0035, 10, 28), M.alu, 0, A.axis, z);
      mesh(g, cylX(0.0022, 0.03), M.steel, 0, A.axis + 0.012, z); mesh(g, cylX(0.0022, 0.03), M.steel, 0, A.axis - 0.012, z);
    }
    // buis (30 mm), objectiefklok (44 mm), turret-zadel, vergrotingsring, oculair
    mesh(g, lathe([
      [0.0001, -0.16], [0.0225, -0.16], [0.0232, -0.155], [0.0232, -0.11], [0.0215, -0.1], [0.016, -0.075], [0.015, -0.07], [0.015, 0.0],
      [0.0172, 0.004], [0.0172, 0.04], [0.015, 0.045], [0.015, 0.09], [0.0175, 0.11], [0.0185, 0.12], [0.0185, 0.17], [0.0001, 0.17]], 32), M.body, 0, A.axis, 0);
    mesh(g, cylZ(0.0195, 0.024, 0.0195, 32), M.knurl, 0, A.axis, 0.133); // vergrotingsring
    for (let i = 0; i < 12; i++) { const a = (i / 12) * PI * 2; mesh(g, rbox(0.003, 0.002, 0.022, 0.0008), M.rubber, Math.cos(a) * 0.0197, A.axis + Math.sin(a) * 0.0197, 0.133, 0, 0, a); }
    mesh(g, rbox(0.03, 0.026, 0.04, 0.006), M.body, 0, A.axis, 0.022); // zadel
    mesh(g, cylY(0.009, 0.022, 24), M.knurl, 0, A.axis + 0.024, 0.022); mesh(g, cylY(0.0095, 0.004, 24), M.body, 0, A.axis + 0.036, 0.022); // hoogte-turret
    mesh(g, cylX(0.009, 0.02, 24), M.knurl, 0.023, A.axis, 0.022); // zij-turret
    mesh(g, cylX(0.0085, 0.016, 24), M.knurl, -0.021, A.axis, 0.022); // parallax
    mesh(g, new THREE.CircleGeometry(0.021, 32), M.coat, 0, A.axis, -0.1605, 0, PI, 0);
    g.userData.lensPos = new THREE.Vector3(0, A.axis, 0.1705);
  }
  g.userData.kind = kind;
  return g;
}
/** Demper: lokaal +z = achterkant (op de loop), -z = voorkant. */
export function buildSuppressor(r = 0.019, len = 0.17) {
  const g = new THREE.Group(), M = mats();
  mesh(g, lathe([[0.0001, 0.0], [r * 0.62, 0.0], [r * 0.7, -0.004], [r, -0.012], [r, -len + 0.012], [r * 0.82, -len + 0.002], [r * 0.32, -len], [0.0001, -len]], 32), M.body, 0, 0, 0);
  mesh(g, cylZ(r * 1.02, 0.03, r * 1.02, 32), M.knurl, 0, 0, -0.024); // greep-ring om op te schroeven
  for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; mesh(g, rbox(0.004, 0.0015, len * 0.55, 0.0006), M.alu, Math.cos(a) * r * 1.002, Math.sin(a) * r * 1.002, -len * 0.55, 0, 0, a); } // vlakken
  mesh(g, new THREE.RingGeometry(r * 0.18, r * 0.32, 20), M.steel, 0, 0, -len - 0.0002, 0, PI, 0);
  mesh(g, new THREE.CircleGeometry(r * 0.18, 16), vmMat('dark'), 0, 0, -len - 0.0004, 0, PI, 0);
  return g;
}
/** Laser-module: lokaal staat hij "bovenop" (klem onder, -y); gemonteerd op de zijrail via rotatie. */
export function buildLaser() {
  const g = new THREE.Group(), M = mats();
  clamp_(g, 0.03, 0.02);
  mesh(g, rbox(0.03, 0.02, 0.052, 0.004), M.tan, 0, 0.017, -0.004);
  mesh(g, cylZ(0.0055, 0.008), M.body, -0.006, 0.019, -0.033); mesh(g, cylZ(0.0045, 0.008), M.body, 0.007, 0.016, -0.033);
  const em = mesh(g, new THREE.CircleGeometry(0.0028, 14), M.emitG, -0.006, 0.019, -0.0372, 0, PI, 0); em.userData.emitter = true;
  mesh(g, new THREE.CircleGeometry(0.0034, 14), M.lens, 0.007, 0.016, -0.0372, 0, PI, 0);
  mesh(g, rbox(0.012, 0.006, 0.012, 0.002), M.rubber, 0, 0.0295, 0.01); // drukschakelaar
  mesh(g, cylY(0.0035, 0.004), M.knurl, -0.009, 0.0285, -0.012); mesh(g, cylX(0.0035, 0.004), M.knurl, 0.016, 0.017, -0.012);
  const beam = new THREE.Object3D(); beam.position.set(-0.006, 0.019, -0.04); g.add(beam); g.userData.beam = beam;
  return g;
}
/** Wapenlamp: klem + cilinderbody + kop met reflector. */
export function buildLight() {
  const g = new THREE.Group(), M = mats();
  clamp_(g, 0.026, 0.02);
  mesh(g, rbox(0.016, 0.012, 0.03, 0.003), M.alu, 0, 0.011, -0.002);
  const ay = 0.027;
  mesh(g, lathe([[0.0001, -0.06], [0.0165, -0.06], [0.0168, -0.056], [0.0168, -0.034], [0.0122, -0.026], [0.0118, 0.035], [0.0124, 0.04], [0.0124, 0.05], [0.0001, 0.05]], 28), M.body, 0, ay, 0);
  mesh(g, cylZ(0.0127, 0.016, 0.0127, 24), M.knurl, 0, ay, 0.026);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; mesh(g, rbox(0.003, 0.0016, 0.016, 0.0006), M.alu, Math.cos(a) * 0.017, ay + Math.sin(a) * 0.017, -0.046, 0, 0, a); } // koelribben
  mesh(g, cylZ(0.008, 0.006), M.rubber, 0, ay, 0.053); // staartschakelaar
  const lens = mesh(g, new THREE.CircleGeometry(0.0145, 24), M.lensOff, 0, ay, -0.0602, 0, PI, 0); g.userData.lens = lens;
  mesh(g, new THREE.RingGeometry(0.0145, 0.0168, 24), M.steel, 0, ay, -0.0603, 0, PI, 0);
  const beam = new THREE.Object3D(); beam.position.set(0, ay, -0.062); g.add(beam); g.userData.beam = beam;
  return g;
}

// ---------------------------------------------------------------- montagepunten (in root-coördinaten van het wapenmodel)
export function mountsFor(id, spec) {
  if (id === 'pistol') return {
    optic: { p: [0, 0.098 + 0.017, -0.045 + 0.03], small: true }, muzzle: { p: [0, 0.095, -0.188] }, bore: 0.095,
    laser: { p: [0, 0.0495, -0.13], rz: PI }, light: { p: [0, 0.0495, -0.13], rz: PI }, supp: [0.016, 0.135],
  };
  if (id === 'sniper') return { muzzle: { p: [0, 0.035, -0.79 + 0.004] }, bore: 0.035, supp: [0.022, 0.2] };
  const I = spec.info; if (!I) return null;
  const devZ = I.front - I.hg + 0.055;
  return {
    optic: { p: [0, I.lmg ? 0.087 : 0.075, -0.045] }, muzzle: { p: [0, 0.035, I.muz + 0.006] }, bore: 0.035,
    laser: { p: [-0.026, 0.034, devZ], rz: PI / 2 }, light: { p: [0.026, 0.034, devZ - 0.012], rz: -PI / 2 },
    supp: id === 'smg' ? [0.019, 0.15] : id === 'br' || id === 'dmr' ? [0.021, 0.18] : [0.019, 0.17],
  };
}

// ---------------------------------------------------------------- beheer
export class Attachments {
  constructor() {
    this.cfg = settings.attach || {}; G.attach = this; this.devOn = true;
    // wereld-objecten voor laser en lamp (altijd in de scène: geen shader-hercompilatie bij aan/uit)
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x30ff50, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.beam.visible = false; this.beam.frustumCulled = false; G.scene.add(this.beam);
    const dc = document.createElement('canvas'); dc.width = dc.height = 64; const dx = dc.getContext('2d'); const gr = dx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(230,255,230,1)'); gr.addColorStop(0.15, 'rgba(60,255,90,0.95)'); gr.addColorStop(1, 'rgba(0,255,40,0)'); dx.fillStyle = gr; dx.fillRect(0, 0, 64, 64);
    this.dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(dc), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.dot.visible = false; G.scene.add(this.dot);
    this.spot = new THREE.SpotLight(0xfff2e0, 0, 70, 0.3, 0.55, 1.4); this.spot.castShadow = false; G.scene.add(this.spot, this.spot.target);
    this.ray = new THREE.Raycaster(); this.rayT = 0; this.hitDist = 50; this.hitP = new THREE.Vector3(); this.hitN = new THREE.Vector3();
  }
  get(id) { return { ...DEF, ...(this.cfg[id] || {}) }; }
  set(id, slot, val) {
    const c = this.get(id); c[slot] = val;
    if (SUPPORT[id]?.under && val !== 'none' && (slot === 'laser' || slot === 'light')) c[slot === 'laser' ? 'light' : 'laser'] = 'none'; // pistool: één onderrail
    this.cfg[id] = c; settings.attach = this.cfg; saveSettings();
    return c;
  }
  /**
   * Bouw/vervang de attachments op een wapeninstantie (viewmodel) of op een losse modelkopie (tafel).
   * target = { id, m (buildModel), d? (inst), lens?, flash? }; lensMat = PiP-materiaal (alleen viewmodel).
   */
  apply(t, lensMat = null, cfg = this.get(t.id)) {
    const m = t.m, mt = mountsFor(t.id, t.spec || t.d?.model || t.baseD?.model);
    // opruimen
    for (const o of t.attObjs || []) o.parent?.remove(o);
    t.attObjs = []; t.att = {};
    if (!t.base) t.base = { d: t.d, sight: m.sockets.sight, lens: t.lens || null, muzzle: m.sockets.muzzle, flashParent: t.flash?.parent };
    const B = t.base;
    m.sockets.sight = B.sight; m.sockets.muzzle = B.muzzle; if (t.flash && B.flashParent) B.flashParent.add(t.flash);
    if (B.lens) B.lens.visible = true; t.lens = B.lens; t.supp = false; t.laserSock = null; t.lightSock = null;
    if (t.d) t.d = B.d;
    if (!mt) return t;
    const add = (slot, g, p, rz = 0) => { g.position.set(...p); g.rotation.z = rz; m.root.add(g); t.attObjs.push(g); t.att[slot] = g; return g; };
    // vizier
    const op = SUPPORT[t.id]?.optic.includes(cfg.optic) ? cfg.optic : 'stock';
    if (m.groups.optic) m.groups.optic.visible = op === 'stock';
    if (op !== 'stock' && mt.optic) {
      const A = ATT.optic[op], small = !!mt.optic.small, sc = small ? 0.82 : 1;
      const g = add('optic', buildOptic(op, small), mt.optic.p);
      const s = new THREE.Object3D(); s.position.set(mt.optic.p[0], mt.optic.p[1] + A.axis * sc, mt.optic.p[2] + A.rear * sc); m.root.add(s); t.attObjs.push(s); m.sockets.sight = s;
      if (B.lens) B.lens.visible = false; t.lens = null;
      if (A.scope) {
        const lens = new THREE.Mesh(new THREE.CircleGeometry(A.lensR, 40), lensMat || MAT.lens); lens.position.copy(g.userData.lensPos); g.add(lens);
        if (lensMat) t.lens = lens;
      }
      if (t.d) t.d = { ...B.d, scope: A.scope || undefined, adsEye: small ? 0.4 : A.eye, adsFov: A.fov, sightH: (mt.optic.p[1] + A.axis * sc) - mt.bore };
    }
    // demper
    if (cfg.muzzle === 'supp' && mt.muzzle && SUPPORT[t.id]?.muzzle) {
      const [r, len] = mt.supp, g = add('muzzle', buildSuppressor(r, len), mt.muzzle.p);
      const s = new THREE.Object3D(); s.position.set(mt.muzzle.p[0], mt.muzzle.p[1], mt.muzzle.p[2] - len - 0.004); m.root.add(s); t.attObjs.push(s);
      m.sockets.muzzle = s; if (t.flash) s.add(t.flash); t.supp = true;
    }
    if (cfg.laser === 'on' && mt.laser && SUPPORT[t.id]?.laser) { const g = add('laser', buildLaser(), mt.laser.p, mt.laser.rz); t.laserSock = g.userData.beam; }
    if (cfg.light === 'on' && mt.light && SUPPORT[t.id]?.light) { const g = add('light', buildLight(), mt.light.p, mt.light.rz); t.lightSock = g.userData.beam; t.lightLens = g.userData.lens; }
    for (const g of t.attObjs) if (g.isGroup) { g.traverse((o) => { if (o.isMesh) { o.castShadow = !!t.world; o.receiveShadow = !!t.world; } }); }
    return t;
  }

  // ---------------------------------------------------------------- laser + lamp in de wereld
  update(dt) {
    const W = G.weapons, i = W?.cur, P = G.player;
    if (Input.hit('device')) { this.devOn = !this.devOn; G.audio?.mech('selector', 0.6); if (i && (i.laserSock || i.lightSock)) G.ui?.toast(this.devOn ? 'Laser / lamp aan' : 'Laser / lamp uit'); }
    const ok = i && !P.dead && !G.bench?.open && W.state !== 'holster' && this.devOn;
    const las = ok && i.laserSock, lit = ok && i.lightSock;
    if (i?.lightLens) i.lightLens.material = lit ? MAT.lensOn : MAT.lensOff;
    // lamp
    if (lit) {
      i.lightSock.updateWorldMatrix(true, false);
      const p = vmToWorld(new THREE.Vector3().setFromMatrixPosition(i.lightSock.matrixWorld)), dir = vmDirToWorld(new THREE.Vector3(0, 0, -1).applyQuaternion(i.lightSock.getWorldQuaternion(new THREE.Quaternion())));
      this.spot.position.copy(p); this.spot.target.position.copy(p).addScaledVector(dir, 10); this.spot.intensity = 60; this.spot.target.updateMatrixWorld();
    } else this.spot.intensity = 0;
    // laser: straal + stip op het eerste oppervlak (raycast om de frame)
    if (las) {
      i.laserSock.updateWorldMatrix(true, false);
      const p = vmToWorld(new THREE.Vector3().setFromMatrixPosition(i.laserSock.matrixWorld)), dir = vmDirToWorld(new THREE.Vector3(0, 0, -1).applyQuaternion(i.laserSock.getWorldQuaternion(new THREE.Quaternion())));
      if ((this.rayT = (this.rayT + 1) % 2) === 0) {
        this.ray.set(p, dir); this.ray.far = 450;
        const h = this.ray.intersectObjects(G.hitMeshes, false).find((x) => !x.object.userData.ownPlayer);
        this.hitDist = h ? h.distance : 450; if (h) this.hitP.copy(h.point); this.hitOk = !!h;
      } else if (this.hitOk) this.hitDist = p.distanceTo(this.hitP);
      const L = this.hitDist; this.beam.visible = true; this.beam.position.copy(p); this.beam.lookAt(p.clone().add(dir)); this.beam.scale.set(1 + L * 0.02, 1 + L * 0.02, L);
      this.beam.material.opacity = 0.22 + 0.15 * (W.adsT || 0) * 0;
      if (this.hitOk) { this.dot.visible = true; this.dot.position.copy(p).addScaledVector(dir, L - 0.01); this.dot.scale.setScalar(0.02 + L * 0.0025); } else this.dot.visible = false;
    } else { this.beam.visible = false; this.dot.visible = false; }
  }
}
