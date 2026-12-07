// map.js — "Compound Kestrel": een ommuurd terrein (140×140 m) ten oosten van de test range, met
//   kantoor (2 verdiepingen + trap), magazijn met stellingen, containerterrein, drie woonhuizen, twee
//   wachttorens, checkpoint met voertuigen/jersey-barriers/zandzakken en een navigatie-grid voor de AI.
// Alles is procedurele geometrie (dozen, extrusies, instanced zandzakken) — geen ingeladen 3D-modellen.
import * as THREE from 'three';
import { G } from './core.js';
import { addStatic, addRamp, getMat } from './world.js';
import { rbox, extrude, pbr, mapMat } from './geo.js';

export const MAP = {
  cx: 200, cz: 0, half: 70,
  spawn: { x: 200 - 64, z: 0, yaw: -Math.PI / 2 },
  nav: null,               // { x0, z0, cell, nx, nz, block: Uint8Array }
  patrol: [],              // patrouillepunten (wereld)
  spawns: [],              // vijand-spawnpunten (wereld)
  inside(p) { return Math.abs(p.x - this.cx) < this.half + 6 && Math.abs(p.z - this.cz) < this.half + 6; },
};
/** De test range (80×80 m ommuurd, oorsprong) als tweede AI-gebied: eigen nav-grid, patrouille- en spawnpunten. */
export const RANGE = {
  name: 'range', cx: 0, cz: 0, half: 39.5, spawn: { x: 0, z: 25, yaw: 0 }, nav: null, patrol: [], spawns: [],
  inside(p) { return Math.abs(p.x - this.cx) < this.half + 0.5 && Math.abs(p.z - this.cz) < this.half + 0.5; },
};
MAP.name = 'compound';
export const AREAS = [MAP, RANGE];
/** Het AI-gebied waarvan het nav-grid dit punt bevat (anders de compound). */
export function areaAt(p) { for (const a of AREAS) { const n = a.nav; if (n && p.x >= n.x0 && p.z >= n.z0 && p.x < n.x0 + n.nx * n.cell && p.z < n.z0 + n.nz * n.cell) return a; } return MAP; }
const X = (lx) => MAP.cx + lx, Z = (lz) => MAP.cz + lz;
const V = (lx, lz) => new THREE.Vector3(X(lx), 0, Z(lz));

/** Statisch blok in lokale kaartcoördinaten. */
function box(w, h, d, lx, y, lz, mat, vis, opts) { return addStatic(w, h, d, X(lx), y, Z(lz), mat, vis, opts); }
/** Onzichtbaar botsblok (voor voertuigen/barriers/zandzakken met eigen visuele geometrie). */
function hull(w, h, d, lx, y, lz, mat, bullet = true) { const m = box(w, h, d, lx, y, lz, mat, null, { shadow: false, noBullet: !bullet }); m.visible = false; return m; }
function addMesh(geo, mat, lx, y, lz, ry = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat); m.position.set(X(lx), y, Z(lz)); m.rotation.y = ry; m.castShadow = shadow; m.receiveShadow = true; G.scene.add(m); return m;
}

/**
 * Muur met openingen (deuren/ramen). axis 'x': loopt van a0 tot a1 langs x op z = c; axis 'z': langs z op x = c.
 * ops: [{ a: midden langs de muur, w: breedte, y: onderkant (0 = deur), h: hoogte, glass: true }]
 */
function wall(axis, a0, a1, c, y0, h, th, mat, vis, ops = []) {
  ops = [...ops].sort((p, q) => p.a - q.a);
  const seg = (s0, s1, yb, yt) => {
    if (s1 - s0 < 0.02 || yt - yb < 0.02) return;
    const L = s1 - s0, m = (s0 + s1) / 2, ym = (yb + yt) / 2;
    if (axis === 'x') box(L, yt - yb, th, m, ym, c, mat, vis); else box(th, yt - yb, L, c, ym, m, mat, vis);
  };
  let cur = a0;
  for (const o of ops) {
    const s0 = o.a - o.w / 2, s1 = o.a + o.w / 2, oy = o.y || 0;
    seg(cur, s0, y0, y0 + h);
    seg(s0, s1, y0, y0 + oy);                 // borstwering
    seg(s0, s1, y0 + oy + o.h, y0 + h);       // latei
    if (o.glass) {
      const gy = y0 + oy + o.h / 2;
      const pane = axis === 'x' ? G.physics.addGlassPane(X(o.a), gy, Z(c), o.w, o.h, 0.012) : G.physics.addGlassPane(X(c), gy, Z(o.a), 0.012, o.h, o.w);
      pane.keep = true;
    }
    if (o.frame !== false) frame(axis, o, c, y0, th);
    cur = s1;
  }
  seg(cur, a1, y0, y0 + h);
}
const frameMat = () => getMat('m:planks:4a4f55');
/** Kozijn rond een opening (alleen visueel, dunne lijsten). */
function frame(axis, o, c, y0, th) {
  const oy = y0 + (o.y || 0), t = 0.06, d = th + 0.04, mat = o.y ? getMat('frameDark') : frameMat();
  const parts = [[o.w + t * 2, t, oy + o.h + t / 2, 0], [t, o.h, oy + o.h / 2, -o.w / 2 - t / 2], [t, o.h, oy + o.h / 2, o.w / 2 + t / 2]];
  if (o.y) parts.push([o.w + t * 2, t * 1.4, oy - t * 0.7, 0]);
  for (const [w, h, y, off] of parts) {
    const g = axis === 'x' ? new THREE.BoxGeometry(w, h, d) : new THREE.BoxGeometry(d, h, w);
    const m = new THREE.Mesh(g, mat);
    if (axis === 'x') m.position.set(X(o.a + off), y, Z(c)); else m.position.set(X(c), y, Z(o.a + off));
    m.castShadow = true; G.scene.add(m);
  }
}

// ---------------------------------------------------------------- materialen met kleur
const M = {};
function mats() {
  M.olive = pbr({ color: 0x4f5638, roughness: 0.55, metalness: 0.3, set: 'fine', nScale: 0.4 });
  M.white = pbr({ color: 0xd9dcd8, roughness: 0.4, metalness: 0.35, set: 'fine', nScale: 0.3 });
  M.red = pbr({ color: 0x7a1f1a, roughness: 0.45, metalness: 0.35, set: 'fine', nScale: 0.3 });
  M.charred = pbr({ color: 0x24201c, roughness: 0.95, metalness: 0.2, set: 'rubber', nScale: 1.5 });
  M.rust = mapMat('corrugated', 0x6b4a33);
  M.tire = pbr({ color: 0x1b1b1b, roughness: 0.92, set: 'rubber' });
  M.rim = pbr({ color: 0x5a5e62, roughness: 0.4, metalness: 0.8, set: 'brushed', nScale: 0.4 });
  M.glass = new THREE.MeshPhysicalMaterial({ color: 0x1d2a33, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.75 });
  M.light = new THREE.MeshStandardMaterial({ color: 0xfff6dd, emissive: 0xfff2c0, emissiveIntensity: 0.25 });
  M.redLight = new THREE.MeshStandardMaterial({ color: 0x9a1810, emissive: 0x500805 });
  M.chrome = pbr({ color: 0xaab0b5, roughness: 0.2, metalness: 1, set: 'brushed', nScale: 0.3 });
  M.dark = pbr({ color: 0x2a2c2e, roughness: 0.7, metalness: 0.4, set: 'fine' });
  M.canvas = pbr({ color: 0x6a6448, roughness: 1, set: 'fabric', nScale: 1.4 });
  M.bag = pbr({ color: 0xa48d62, roughness: 1, set: 'fabric', nScale: 2 });
  M.concrete = pbr({ map: getMat('concrete').map, roughness: 0.95, set: 'fine', nScale: 1.2 });
  M.wire = new THREE.MeshStandardMaterial({ color: 0x8c9196, roughness: 0.35, metalness: 0.9 });
  M.pole = pbr({ color: 0x5d6064, roughness: 0.5, metalness: 0.7, set: 'brushed' });
  M.bark = pbr({ color: 0x4a3a2a, roughness: 1, set: 'wood' });
  M.needles = pbr({ color: 0x2f4a2a, roughness: 0.95, set: 'fabric', nScale: 1.5 });
  M.paperw = new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.9 });
  M.screen = new THREE.MeshStandardMaterial({ color: 0x0b1015, emissive: 0x1a3550, emissiveIntensity: 0.6, roughness: 0.2 });
}

// ---------------------------------------------------------------- terrein, wegen, ommuring
function terrain() {
  box(170, 1, 170, 0, -0.5, 0, 'dirt', 'm:ground', { userData: { ground: true } });
  const road = (w, d, lx, lz) => box(w, 0.03, d, lx, 0.005, lz, 'concrete', 'm:asphalt', { shadow: false });
  road(150, 8, 0, 0); road(7, 132, 0, 0); road(8, 20, 32, -14);
  // wegmarkering: onderbroken middenlijn
  const lineM = new THREE.MeshStandardMaterial({ color: 0xd8d4c4, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
  for (let x = -74; x < 74; x += 4) if (Math.abs(x) > 5) { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 0.14), lineM); m.rotation.x = -Math.PI / 2; m.position.set(X(x), 0.023, Z(0)); m.receiveShadow = true; G.scene.add(m); }
  for (let z = -64; z < 64; z += 4) if (Math.abs(z) > 5) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 2), lineM); m.rotation.x = -Math.PI / 2; m.position.set(X(0), 0.023, Z(z)); m.receiveShadow = true; G.scene.add(m); }
  // stopstreep bij het checkpoint
  for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 3.6), lineM); m.rotation.x = -Math.PI / 2; m.position.set(X(s * 9), 0.023, Z(-s * 2)); G.scene.add(m); }

  // ommuring 3,5 m met vier poorten + prikkeldraadrol
  const H = 3.5, T = 0.4, half = MAP.half;
  const gate = { a: 0, w: 9, h: H + 1, frame: false };
  wall('x', -half, half, -half, 0, H, T, 'concrete', 'm:plaster:a8a293', [gate]);
  wall('x', -half, half, half, 0, H, T, 'concrete', 'm:plaster:a8a293', [gate]);
  wall('z', -half + T / 2, half - T / 2, -half, 0, H, T, 'concrete', 'm:plaster:a8a293', [{ ...gate, w: 10 }]);
  wall('z', -half + T / 2, half - T / 2, half, 0, H, T, 'concrete', 'm:plaster:a8a293', [{ ...gate, w: 10 }]);
  // poortposten en slagboom
  for (const [px, pz] of [[-4.9, -half], [4.9, -half], [-4.9, half], [4.9, half], [-half, -5.4], [-half, 5.4], [half, -5.4], [half, 5.4]]) box(0.8, 4.2, 0.8, px, 2.1, pz, 'concrete', 'concrete');
  barrierArm(-half, -5, 'z'); barrierArm(half, 5, 'z', true);
  // prikkeldraad (spiraal) bovenop de muur
  const coil = (ax, a0, a1, c) => {
    const pts = [], n = Math.floor((a1 - a0) / 0.06);
    for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * (a1 - a0), t = i * 0.8; const p = ax === 'x' ? new THREE.Vector3(X(a), H + 0.28 + Math.sin(t) * 0.25, Z(c) + Math.cos(t) * 0.25) : new THREE.Vector3(X(c) + Math.cos(t) * 0.25, H + 0.28 + Math.sin(t) * 0.25, Z(a)); pts.push(p); }
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, 0.008, 3), M.wire); m.castShadow = false; G.scene.add(m);
  };
  for (const s of [-1, 1]) { coil('x', -half, -5.3, s * half); coil('x', 5.3, half, s * half); coil('z', -half, -5.8, s * half); coil('z', 5.8, half, s * half); }
  // bomen buiten de muur
  const rnd = mulberry(7);
  for (let i = 0; i < 46; i++) {
    const side = i % 4, t = rnd() * 150 - 75, off = 74 + rnd() * 9;
    const [lx, lz] = side === 0 ? [t, -off] : side === 1 ? [t, off] : side === 2 ? [off, t] : [-off - 2, t];
    if (side === 3 && Math.abs(t) < 9) continue;
    tree(lx, lz, 0.8 + rnd() * 0.6);
  }
  // lantaarnpalen langs de hoofdweg
  for (const x of [-50, -25, 25, 50]) lamp(x, -5.2, 0); for (const z of [-40, 40]) lamp(4.5, z, Math.PI / 2);
}
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function tree(lx, lz, s) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.22 * s, 4 * s, 7), M.bark); trunk.position.y = 2 * s; g.add(trunk);
  for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry((2.2 - i * 0.45) * s, 2.6 * s, 8), M.needles); c.position.y = (2.6 + i * 1.3) * s; c.rotation.y = i; g.add(c); }
  g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; }); g.position.set(X(lx), 0, Z(lz)); G.scene.add(g);
  hull(0.4 * s, 4 * s, 0.4 * s, lx, 2 * s, lz, 'wood');
}
function lamp(lx, lz, ry) {
  const g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 7, 8), M.pole); p.position.y = 3.5; g.add(p);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.6), M.pole); arm.position.set(0, 6.95, 0.75); g.add(arm);
  const head = new THREE.Mesh(rbox(0.3, 0.12, 0.6, 0.04), M.dark); head.position.set(0, 6.88, 1.45); g.add(head);
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.02, 0.5), M.light); lens.position.set(0, 6.81, 1.45); g.add(lens);
  g.traverse((o) => { o.castShadow = true; }); g.position.set(X(lx), 0, Z(lz)); g.rotation.y = ry; G.scene.add(g);
  hull(0.2, 7, 0.2, lx, 3.5, lz, 'steel');
}
function barrierArm(lx, lz, ax, open = false) {
  const g = new THREE.Group();
  const post = new THREE.Mesh(rbox(0.35, 1.1, 0.35, 0.03), M.white); post.position.y = 0.55; g.add(post);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 8, 10), M.red); arm.rotation.x = Math.PI / 2; arm.position.set(0, 1.0, 4); g.add(arm);
  for (let i = 0; i < 4; i++) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 1, 10), M.white); st.rotation.x = Math.PI / 2; st.position.set(0, 1.0, 1.5 + i * 2); g.add(st); }
  if (open) { arm.rotation.set(0, 0, 0); arm.position.set(0, 5, 0); g.children.slice(2).forEach((s, i) => { s.rotation.set(0, 0, 0); s.position.set(0, 2.5 + i * 2, 0); }); }
  g.traverse((o) => { o.castShadow = true; }); g.position.set(X(lx + (ax === 'z' ? 0.6 : 0)), 0, Z(lz)); G.scene.add(g);
  hull(0.35, 1.1, 0.35, lx + 0.6, 0.55, lz, 'steel');
}

// ---------------------------------------------------------------- kantoor (2 verdiepingen)
function office() {
  const x0 = -43, x1 = -21, z0 = -39, z1 = -25, T = 0.3, S = 3.2, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const BR = 'm:brick', win = (a) => ({ a, w: 1.4, y: 0.9, h: 1.3, glass: true });
  box(x1 - x0, 0.04, z1 - z0, cx, 0.02, cz, 'concrete', 'm:tile:8e887c', { shadow: false });
  // begane grond
  wall('x', x0, x1, z0, 0, S, T, 'concrete', BR, [win(-39), win(-34), win(-28.5)]);
  wall('x', x0, x1, z1, 0, S, T, 'concrete', BR, [win(-39.5), { a: -32, w: 1.6, h: 2.3 }, win(-26.5)]);
  wall('z', z0 + T / 2, z1 - T / 2, x0, 0, S, T, 'concrete', BR, [win(-35), win(-29)]);
  wall('z', z0 + T / 2, z1 - T / 2, x1, 0, S, T, 'concrete', BR, [{ a: -28, w: 1.6, h: 2.3 }]);
  // binnenmuren BG: gang aan de zuidkant, twee kamers noord
  wall('x', x0 + T / 2, -25.2, -33, 0, S, 0.12, 'drywall', 'drywall', [{ a: -38, w: 1.0, h: 2.1 }, { a: -29.5, w: 1.0, h: 2.1 }]);
  wall('z', z0 + T / 2, -33, -34, 0, S, 0.12, 'drywall', 'drywall');
  // trap (helling) langs de oostgevel: van z -38.6 tot -32, naar 3,45 m
  const rx0 = -24.4, rx1 = -22.8, rz0 = -38.7, rz1 = -32.2, top = S + 0.25;
  addRamp(X((rx0 + rx1) / 2), Z(rz0), rx1 - rx0, rz1 - rz0, top, 'wood', 'm:planks:5b4a3a', false);
  wall('z', rz0, rz1, rx0 - 0.06, 0, 1.0, 0.1, 'wood', 'm:planks:5b4a3a'); // zijwang
  // verdiepingsvloer met trapgat
  const fy = S + 0.125, ix0 = x0 + T / 2, ix1 = x1 - T / 2, iz0 = z0 + T / 2, iz1 = z1 - T / 2;
  box(rx0 - ix0, 0.25, iz1 - iz0, (ix0 + rx0) / 2, fy, cz, 'concrete', 'm:tile:9a958a');
  box(ix1 - rx0, 0.25, iz1 - rz1, (rx0 + ix1) / 2, fy, (rz1 + iz1) / 2, 'concrete', 'm:tile:9a958a');
  box(ix1 - rx1, 0.25, rz1 - iz0, (rx1 + ix1) / 2, fy, (iz0 + rz1) / 2, 'concrete', 'm:tile:9a958a');
  wall('z', rz0, rz1, rx0 - 0.05, top, 1.0, 0.08, 'steel', 'frameDark'); // reling langs het trapgat
  // eerste verdieping
  wall('x', x0, x1, z0, S, S, T, 'concrete', BR, [win(-39), win(-34), win(-28.5)]);
  wall('x', x0, x1, z1, S, S, T, 'concrete', BR, [win(-39.5), win(-32), win(-26.5)]);
  wall('z', z0 + T / 2, z1 - T / 2, x0, S, S, T, 'concrete', BR, [win(-35), win(-29)]);
  wall('z', z0 + T / 2, z1 - T / 2, x1, S, S, T, 'concrete', BR, [win(-28)]);
  wall('z', z0 + T / 2, z1 - T / 2, -32, top, S - 0.25, 0.12, 'drywall', 'drywall', [{ a: -28, w: 1.0, h: 2.1 }, { a: -36, w: 1.0, h: 2.1 }]);
  // dak + dakrand
  box(x1 - x0 + 0.4, 0.3, z1 - z0 + 0.4, cx, 2 * S + 0.15, cz, 'concrete', 'm:roof');
  for (const [w, d, lx, lz] of [[x1 - x0 + 0.4, 0.25, cx, z0 - 0.08], [x1 - x0 + 0.4, 0.25, cx, z1 + 0.08], [0.25, z1 - z0, x0 - 0.08, cz], [0.25, z1 - z0, x1 + 0.08, cz]]) box(w, 0.6, d, lx, 2 * S + 0.6, lz, 'concrete', 'concrete');
  // airco-units op het dak + gevelplaatje
  box(1.2, 0.8, 0.9, -38, 2 * S + 0.7, -30, 'steel', 'm:corrugated:9aa0a4'); box(1.2, 0.8, 0.9, -27, 2 * S + 0.7, -35, 'steel', 'm:corrugated:9aa0a4');
  // meubels BG
  desk(-40, -36); desk(-37, -36); desk(-30.5, -36.5); desk(-28, -36.5, true);
  cabinet(-42.4, -38, 'z'); cabinet(-42.4, -37, 'z'); cabinet(-25.5, -38.4, 'x');
  box(2.2, 0.9, 0.6, -37, 0.45, -25.6, 'wood', 'wood'); // balie
  // meubels 1e verdieping
  desk(-40, -36, false, top); desk(-36.5, -28, true, top); desk(-28, -36, false, top); cabinet(-31.5, -26, 'x', top);
  for (let i = 0; i < 3; i++) box(0.6, 0.6, 0.6, -29 + i * 0.7, top + 0.3, -26.2, 'cardboard', 'cardboard');
  sign(-32, 3.0, z1 + 0.17, 'KESTREL LOGISTIEK');
}
function desk(lx, lz, rot = false, y = 0) {
  const w = rot ? 0.8 : 1.6, d = rot ? 1.6 : 0.8;
  box(w, 0.05, d, lx, y + 0.74, lz, 'wood', 'm:planks:6b5a45');
  for (const sx of [-1, 1]) box(rot ? 0.7 : 0.05, 0.72, rot ? 0.05 : 0.7, lx + (rot ? 0 : sx * (w / 2 - 0.05)), y + 0.36, lz + (rot ? sx * (d / 2 - 0.05) : 0), 'steel', 'frameDark', { noPlayer: true });
  hull(w, 0.72, d, lx, y + 0.36, lz, 'wood', false); // romp alleen voor de speler (kogels gaan onder het blad door)
  // monitor + toetsenbord
  const mon = addMesh(rbox(0.5, 0.32, 0.03, 0.01), M.dark, lx, y + 1.0, lz + (rot ? 0 : -0.2), rot ? Math.PI / 2 : 0);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.28), M.screen); scr.position.z = 0.016; mon.add(scr);
  addMesh(new THREE.BoxGeometry(0.04, 0.12, 0.04), M.dark, lx, y + 0.82, lz + (rot ? 0 : -0.2), 0);
  addMesh(rbox(0.42, 0.02, 0.14, 0.005), M.dark, lx, y + 0.775, lz + (rot ? 0 : 0.12), rot ? Math.PI / 2 : 0);
  addMesh(new THREE.BoxGeometry(0.22, 0.01, 0.3), M.paperw, lx + 0.45 * (rot ? 0 : 1), y + 0.77, lz + (rot ? 0.45 : 0), 0.3);
}
function cabinet(lx, lz, ax, y = 0) { box(ax === 'x' ? 0.9 : 0.5, 1.9, ax === 'x' ? 0.5 : 0.9, lx, y + 0.95, lz, 'steel', 'm:corrugated:6f777d'); }
function sign(lx, y, lz, text) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const x = c.getContext('2d');
  x.fillStyle = '#1d2b36'; x.fillRect(0, 0, 512, 96); x.fillStyle = '#e8e2cf'; x.font = `bold ${Math.min(54, Math.floor(900 / text.length))}px Barlow Condensed, sans-serif`; x.textAlign = 'center'; x.fillText(text, 256, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.6), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 })); m.position.set(X(lx), y, Z(lz)); G.scene.add(m);
}

// ---------------------------------------------------------------- magazijn
function warehouse() {
  const x0 = 17, x1 = 47, z0 = -44, z1 = -24, H = 7.5, T = 0.16, CW = 'm:corrugated:7d878f';
  box(x1 - x0, 0.04, z1 - z0, (x0 + x1) / 2, 0.02, (z0 + z1) / 2, 'concrete', 'concrete', { shadow: false });
  wall('x', x0, x1, z0, 0, H, T, 'steel', CW, [{ a: 22, w: 1.6, h: 2.3 }]);
  wall('x', x0, x1, z1, 0, H, T, 'steel', CW, [{ a: 32, w: 6, h: 5 }]);
  wall('z', z0 + T / 2, z1 - T / 2, x0, 0, H, T, 'steel', CW, [{ a: -34, w: 1.6, h: 2.3 }]);
  wall('z', z0 + T / 2, z1 - T / 2, x1, 0, H, T, 'steel', CW, [{ a: -34, w: 5, h: 4.5 }]);
  // betonnen plint
  for (const [w, d, lx, lz] of [[x1 - x0, 0.3, 32, z0 - 0.1], [x1 - x0, 0.3, 32, z1 + 0.1]]) box(w, 0.6, d, lx, 0.3, lz, 'concrete', 'concrete', { noPlayer: true, noPhysics: true });
  // dak (golfplaat) + spanten
  box(x1 - x0 + 0.6, 0.15, z1 - z0 + 0.6, 32, H + 0.075, -34, 'steel', CW);
  for (let x = x0 + 3; x < x1; x += 4) addMesh(new THREE.BoxGeometry(0.2, 0.45, z1 - z0 - 0.3), M.pole, x, H - 0.25, -34);
  // stellingen
  for (const rz of [-41, -36.5]) for (const [a, b] of [[19.5, 29.5], [34.5, 44.5]]) rack(a, b, rz);
  rack(19.5, 27, -28.5);
  // pallets met zakken + een vorkheftruck-achtig blok
  for (let i = 0; i < 3; i++) { box(1.2, 0.15, 1.0, 41 + i * 1.5, 0.075, -27, 'wood', 'wood'); box(1.1, 0.9, 0.9, 41 + i * 1.5, 0.6, -27, 'cardboard', 'cardboard'); }
  forklift(36, -27.5);
  // ladingdeur-luifel
  box(8, 0.12, 2.2, 32, 5.6, z1 + 1.1, 'steel', CW, { noPlayer: true });
  sign(32, 6.4, z1 + 0.1, 'HAL 2 — LADEN & LOSSEN');
}
function rack(a, b, z) {
  const d = 1.1, L = b - a, cx = (a + b) / 2;
  for (const y of [0.12, 1.55, 2.95, 4.3]) box(L, 0.06, d, cx, y, z, 'steel', 'm:planks:7a6a55', { noPlayer: y > 0.5 });
  for (let x = a; x <= b + 0.01; x += L / 4) for (const s of [-1, 1]) box(0.08, 4.4, 0.08, x, 2.2, z + s * (d / 2 - 0.04), 'steel', 'rackOrange');
  hull(L, 4.4, d, cx, 2.2, z, 'steel', false); // speler-romp; kogels raken de echte delen
  const rnd = mulberry(Math.floor(a * 7 + z * 13));
  for (const y of [0.15, 1.58, 2.98]) for (let x = a + 0.7; x < b - 0.5; x += 1.25) {
    if (rnd() < 0.25) continue;
    const r = rnd(), s = 0.6 + rnd() * 0.5;
    if (r < 0.5) box(s, s * 0.8, 0.8, x, y + 0.03 + s * 0.4, z, 'cardboard', 'cardboard', { noPlayer: true });
    else if (r < 0.8) box(0.9, 0.9, 0.9, x, y + 0.48, z, 'wood', 'crate', { noPlayer: true });
    else box(0.8, 0.95, 0.8, x, y + 0.5, z, 'steel', 'm:container:3a5f3a', { noPlayer: true });
  }
}
function forklift(lx, lz) {
  const g = new THREE.Group(), y = pbr({ color: 0xc89a1e, roughness: 0.5, metalness: 0.3, set: 'fine', nScale: 0.3 });
  const body = new THREE.Mesh(rbox(1.1, 0.9, 2.0, 0.08), y); body.position.y = 0.75; g.add(body);
  const cw = new THREE.Mesh(rbox(1.1, 0.7, 0.5, 0.1), M.dark); cw.position.set(0, 0.85, 0.85); g.add(cw);
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.1, 0.08), M.dark); p.position.set(sx * 0.48, 1.6, -0.2); g.add(p); const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.6, 0.1), M.dark); m.position.set(sx * 0.35, 1.3, -1.05); g.add(m); const f = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 1.1), M.dark); f.position.set(sx * 0.3, 0.12, -1.6); g.add(f); }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 1.2), M.dark); roof.position.set(0, 2.65, -0.1); g.add(roof);
  const seat = new THREE.Mesh(rbox(0.5, 0.15, 0.45, 0.05), M.tire); seat.position.set(0, 1.25, 0.25); g.add(seat);
  for (const [sx, sz, r] of [[-0.5, -0.6, 0.3], [0.5, -0.6, 0.3], [-0.5, 0.7, 0.25], [0.5, 0.7, 0.25]]) wheel(g, sx, sz, r, 0.25);
  g.traverse((o) => { o.castShadow = o.receiveShadow = true; }); g.position.set(X(lx), 0, Z(lz)); G.scene.add(g);
  hull(1.2, 1.4, 2.4, lx, 0.7, lz - 0.2, 'steel');
}
function wheel(g, x, z, r, w) {
  const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 20), M.tire); t.rotation.z = Math.PI / 2; t.position.set(x, r, z); g.add(t);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.6, r * 0.6, w + 0.01, 14), M.rim); rim.rotation.z = Math.PI / 2; rim.position.set(x, r, z); g.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.18, r * 0.18, w + 0.04, 8), M.chrome); hub.rotation.z = Math.PI / 2; hub.position.set(x, r, z); g.add(hub);
}

// ---------------------------------------------------------------- containers
const CTINT = ['8a2e22', '2d5d8a', '3c6b3a', 'b06a1c', '6e6e70', '5b3a6b', '9c8a2a'];
function container(lx, lz, ax, stack, ci) {
  const L = 6.06, W = 2.44, H = 2.59;
  for (let s = 0; s < stack; s++) {
    const tint = CTINT[(ci + s * 3) % CTINT.length], y = s * H + H / 2;
    const m = ax === 'x' ? box(L, H, W, lx, y, lz, 'steel', 'm:container:' + tint) : box(W, H, L, lx, y, lz, 'steel', 'm:container:' + tint);
    // hoekbeslag + deurstangen (visueel)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const sy of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.18), M.dark);
      c.position.set(X(lx) + sx * ((ax === 'x' ? L : W) / 2 - 0.08), y + sy * (H / 2 - 0.06), Z(lz) + sz * ((ax === 'x' ? W : L) / 2 - 0.08)); G.scene.add(c);
    }
    for (let i = 0; i < 4; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, H - 0.2, 6), M.chrome), off = -0.9 + i * 0.6;
      if (ax === 'x') bar.position.set(X(lx) + L / 2 + 0.03, y, Z(lz) + off); else bar.position.set(X(lx) + off, y, Z(lz) + L / 2 + 0.03);
      G.scene.add(bar);
    }
    m.userData.container = true;
  }
}
function containerYard() {
  const C = [[21, 19, 'x', 2], [28, 19, 'x', 1], [41, 18, 'x', 1], [48, 18, 'x', 2], [58, 22, 'z', 1],
    [17.5, 30, 'z', 1], [30, 30, 'x', 2], [38.5, 32, 'z', 1], [50, 29, 'x', 1], [50, 31.6, 'x', 2],
    [24, 42, 'x', 1], [24, 44.6, 'x', 1], [36, 44, 'z', 2], [48, 42, 'x', 1], [57, 48, 'z', 1],
    [20, 55, 'x', 2], [32, 57, 'x', 1], [44, 55, 'x', 2], [57, 61, 'x', 1]];
  C.forEach(([x, z, ax, n], i) => container(x, z, ax, n, i));
  // kratten om op de containers te klimmen (mantle)
  box(1.3, 1.3, 1.3, 28, 0.65, 21.1, 'wood', 'crate'); box(1.2, 1.2, 1.2, 41, 0.6, 19.9, 'wood', 'crate');
  box(1.2, 1.2, 1.2, 24, 0.6, 39.9, 'wood', 'crate'); box(1.2, 1.2, 1.2, 32, 0.6, 55.0, 'wood', 'crate');
  // losse kratten en vaten (dynamisch)
  G.physics.crate(X(34), 0, Z(24), 1.0); G.physics.crate(X(35.1), 0, Z(24.3)); G.physics.crate(X(34.4), 1.0, Z(24.1), 0.6);
  G.physics.barrel(X(44), 0, Z(24)); G.physics.barrel(X(44.7), 0, Z(24.4), true); G.physics.barrel(X(43.6), 0, Z(36.8), true);
  G.physics.barrel(X(15), 0, Z(-22)); G.physics.barrel(X(15.6), 0, Z(-22.5), true);
}

// ---------------------------------------------------------------- woonhuizen
function house(cx, cz, w, d, tint, door) {
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, H = 2.9, T = 0.25, P = 'm:plaster:' + tint;
  const win = (a) => ({ a, w: 1.2, y: 0.9, h: 1.2, glass: true });
  box(w, 0.04, d, cx, 0.02, cz, 'wood', 'm:planks:6b5844', { shadow: false });
  const dr = { a: door === 'n' || door === 's' ? cx - w / 4 : cz + d / 5, w: 1.1, h: 2.15 };
  wall('x', x0, x1, z0, 0, H, T, 'concrete', P, door === 'n' ? [dr, win(cx + w / 4)] : [win(cx - w / 4), win(cx + w / 4)]);
  wall('x', x0, x1, z1, 0, H, T, 'concrete', P, door === 's' ? [dr, win(cx + w / 4)] : [win(cx - w / 4), win(cx + w / 4)]);
  wall('z', z0 + T / 2, z1 - T / 2, x0, 0, H, T, 'concrete', P, door === 'w' ? [dr, win(cz - d / 4)] : [win(cz)]);
  wall('z', z0 + T / 2, z1 - T / 2, x1, 0, H, T, 'concrete', P, door === 'e' ? [dr, win(cz - d / 4)] : [win(cz)]);
  // binnenmuur met doorgang
  wall('x', x0 + T / 2, x1 - T / 2, cz - 0.4, 0, H, 0.1, 'drywall', 'm:plaster:e0d9c8', [{ a: cx + w / 5, w: 0.9, h: 2.05 }]);
  // plafond + zadeldak (visueel, kogels raken het)
  box(w + 0.1, 0.18, d + 0.1, cx, H + 0.09, cz, 'wood', 'm:planks:8a8170');
  const rh = 1.5, sh = new THREE.Shape([new THREE.Vector2(-d / 2 - 0.4, 0), new THREE.Vector2(d / 2 + 0.4, 0), new THREE.Vector2(0, rh)]);
  const rg = new THREE.ExtrudeGeometry(sh, { depth: w + 0.6, bevelEnabled: false }); rg.translate(0, 0, -(w + 0.6) / 2); rg.rotateY(Math.PI / 2);
  const roof = addMesh(rg, getMat('m:roof'), cx, H + 0.18, cz); roof.userData = { mat: 'wood', static: true }; G.hitMeshes.push(roof);
  // schoorsteen
  box(0.6, 1.6, 0.6, cx + w / 4, H + 1.2, cz + d / 6, 'concrete', 'm:brick', { noPlayer: true });
  // inrichting
  box(1.4, 0.75, 0.8, cx - w / 4, 0.375, cz + d / 4, 'wood', 'm:planks:6b5a45'); // tafel
  box(2.0, 0.5, 1.4, cx + w / 4, 0.25, cz - d / 4 - 0.1, 'wood', 'm:planks:5d6b7a'); // bed
  box(0.4, 1.8, 1.0, x0 + T / 2 + 0.22, 0.9, cz - d / 4, 'wood', 'wood'); // kast
  box(1.8, 0.85, 0.85, cx + w / 4, 0.425, z1 - T / 2 - 0.45, 'wood', 'm:plaster:7a7f84'); // bank
}

// ---------------------------------------------------------------- wachttorens
function tower(cx, cz, rampX) {
  const s = 1.8, pf = 5.0;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.22, pf + 2.7, 0.22, cx + sx * s, (pf + 2.7) / 2, cz + sz * s, 'steel', 'frameDark');
  // kruisverbanden (visueel)
  for (const sz of [-1, 1]) for (const k of [-1, 1]) { const b = addMesh(new THREE.BoxGeometry(0.06, 0.06, Math.hypot(2 * s, pf)), M.pole, cx, pf / 2, cz + sz * s); b.rotation.set(0, Math.PI / 2, k * Math.atan2(pf, 2 * s)); }
  box(2 * s + 0.3, 0.2, 2 * s + 0.3, cx, pf, cz, 'wood', 'm:planks:5b4a3a');
  const side = rampX < cx ? -1 : 1;
  for (const sz of [-1, 1]) box(2 * s + 0.3, 1.0, 0.08, cx, pf + 0.6, cz + sz * (s + 0.11), 'wood', 'm:planks:5b4a3a');
  box(0.08, 1.0, 2 * s + 0.3, cx - side * (s + 0.11), pf + 0.6, cz, 'wood', 'm:planks:5b4a3a');
  box(0.08, 1.0, 2 * s - 1.2, cx + side * (s + 0.11), pf + 0.6, cz - 0.6, 'wood', 'm:planks:5b4a3a'); // opening bij de trap (zuidkant)
  // zandzakken op het platform + dak
  sandbags(cx, cz - s + 0.3, 2.6, 'x', 2, pf + 0.1);
  box(2 * s + 0.8, 0.12, 2 * s + 0.8, cx, pf + 2.7, cz, 'steel', 'm:corrugated:6b7076');
  // trap (helling langs +z) naast het platform
  addRamp(X(rampX), Z(cz - 9 + s - 0.4), 1.2, 9 - 0.4, pf + 0.1, 'wood', 'm:planks:5b4a3a', false);
  // schijnwerper
  const lampG = addMesh(new THREE.CylinderGeometry(0.16, 0.2, 0.35, 12), M.dark, cx + side * -1.2, pf + 1.35, cz - 1.2); lampG.rotation.x = Math.PI / 2.4;
}

// ---------------------------------------------------------------- checkpoint, voertuigen, barriers, zandzakken
let bagGeo;
/** Zandzak-muur: individuele zakken (instanced), verspringend gestapeld; onzichtbare botsdoos. */
function sandbags(lx, lz, len, ax, rows, y0 = 0) {
  bagGeo ||= rbox(0.56, 0.17, 0.33, 0.075, 3);
  const per = Math.max(1, Math.round(len / 0.55)), n = per * rows + rows;
  const im = new THREE.InstancedMesh(bagGeo, M.bag, n), o = new THREE.Object3D(); let k = 0;
  for (let r = 0; r < rows; r++) {
    const cnt = per + (r % 2 ? 0 : -1) + 1;
    for (let i = 0; i < cnt; i++) {
      const a = -len / 2 + (i + (r % 2 ? 0.5 : 0.5)) * (len / cnt) + (r % 2 ? 0 : 0);
      o.position.set(X(lx) + (ax === 'x' ? a : 0), y0 + 0.085 + r * 0.155, Z(lz) + (ax === 'x' ? 0 : a));
      o.rotation.set((Math.random() - 0.5) * 0.06, (ax === 'x' ? 0 : Math.PI / 2) + (Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.06);
      o.scale.set(len / cnt / 0.52, 1, 1); o.updateMatrix(); if (k < n) im.setMatrixAt(k++, o.matrix);
    }
  }
  im.count = k; im.castShadow = im.receiveShadow = true; G.scene.add(im);
  const h = rows * 0.155 + 0.02;
  if (ax === 'x') hull(len, h, 0.36, lx, y0 + h / 2, lz, 'sand'); else hull(0.36, h, len, lx, y0 + h / 2, lz, 'sand');
}
let jerseyGeo;
function jersey(lx, lz, ax) {
  if (!jerseyGeo) {
    jerseyGeo = extrude({ pts: [[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.13, 0.3], [0.08, 0.81], [-0.08, 0.81], [-0.13, 0.3], [-0.3, 0.08]], w: 3, bev: 0.015 });
    const uv = jerseyGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.1, uv.getY(i) * 0.1);
  }
  addMesh(jerseyGeo, M.concrete, lx, 0, lz, ax === 'x' ? 0 : Math.PI / 2);
  if (ax === 'x') hull(3, 0.81, 0.5, lx, 0.405, lz, 'concrete'); else hull(0.5, 0.81, 3, lx, 0.405, lz, 'concrete');
}
/** Vrachtwagen met laadbak + huif (lengte langs z, cabine naar -z). ry = 0 of π. */
function truck(lx, lz, flip = false, paint = M.olive) {
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  add(new THREE.BoxGeometry(1.2, 0.25, 6.6), M.dark, 0, 0.75, 0.2);                          // chassis
  const cab = extrude({ pts: [[-3.1, 0.9], [-1.4, 0.9], [-1.4, 3.0], [-2.2, 3.05], ['q', -2.9, 3.0, -3.0, 2.2], [-3.2, 1.9], [-3.25, 0.9]], w: 2.35, bev: 0.06 });
  add(cab, paint, 0, 0, 0);
  add(new THREE.BoxGeometry(2.0, 0.75, 0.04), M.glass, 0, 2.45, -3.0).rotation.x = -0.25;    // voorruit
  for (const s of [-1, 1]) { add(new THREE.BoxGeometry(0.04, 0.6, 1.0), M.glass, s * 1.18, 2.45, -2.0); add(rbox(0.06, 0.25, 0.15, 0.02), M.dark, s * 1.35, 2.3, -2.7); }
  add(rbox(2.45, 0.3, 0.2, 0.05), M.dark, 0, 1.0, -3.3);                                       // bumper
  add(new THREE.BoxGeometry(1.4, 0.5, 0.05), M.dark, 0, 1.6, -3.24);                           // grille
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 14), M.light, s * 0.85, 1.55, -3.26).rotation.x = Math.PI / 2;
  // laadbak + huif
  add(new THREE.BoxGeometry(2.4, 0.12, 4.4), M.dark, 0, 1.05, 1.3);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.55, 4.4), paint, s * 1.2, 1.38, 1.3);
  add(new THREE.BoxGeometry(2.4, 0.55, 0.06), paint, 0, 1.38, 3.5);
  const hoop = new THREE.Shape(); hoop.moveTo(-1.22, 0); hoop.lineTo(-1.22, 1.0); hoop.quadraticCurveTo(-1.22, 1.5, -0.7, 1.55); hoop.lineTo(0.7, 1.55); hoop.quadraticCurveTo(1.22, 1.5, 1.22, 1.0); hoop.lineTo(1.22, 0);
  hoop.lineTo(1.18, 0); hoop.lineTo(1.18, 1.0); hoop.quadraticCurveTo(1.18, 1.46, 0.7, 1.51); hoop.lineTo(-0.7, 1.51); hoop.quadraticCurveTo(-1.18, 1.46, -1.18, 1.0); hoop.lineTo(-1.18, 0);
  const cover = new THREE.ExtrudeGeometry(hoop, { depth: 4.3, bevelEnabled: false, curveSegments: 8 }); cover.translate(0, 0, -2.15);
  add(cover, M.canvas, 0, 1.65, 1.3);
  const back = new THREE.Mesh(new THREE.ShapeGeometry(hoop), M.canvas); // achterflap half open
  back.position.set(0, 1.65, -0.85); g.add(back);
  for (const [z, r] of [[-2.3, 0.52], [0.9, 0.52], [2.3, 0.52]]) for (const s of [-1, 1]) wheel(g, s * 1.0, z, r, 0.42);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.5, 0.05, 1.4), M.dark, s * 1.1, 1.12, -2.3); // spatborden
  add(new THREE.CylinderGeometry(0.28, 0.28, 1.2, 14), M.chrome, 1.25, 0.95, -0.9).rotation.x = Math.PI / 2; // tank
  g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  g.position.set(X(lx), 0, Z(lz)); g.rotation.y = flip ? Math.PI : 0; G.scene.add(g);
  const f = flip ? -1 : 1;
  hull(2.5, 2.2, 2.0, lx, 1.1 + 0.3, lz - 2.25 * f, 'steel'); hull(2.5, 1.6, 4.6, lx, 0.8, lz + 1.2 * f, 'steel'); hull(2.5, 1.6, 4.4, lx, 2.45, lz + 1.3 * f, 'cardboard');
}
/** Personenauto (sedan), lengte langs z. */
function car(lx, lz, paint, ry = 0, burnt = false) {
  const g = new THREE.Group(), P = burnt ? M.charred : paint;
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const body = extrude({ pts: [[-2.2, 0.35], [2.2, 0.35], [2.25, 0.75], [2.1, 0.9], [1.0, 0.95], [0.9, 0.98], [-1.2, 0.98], [-2.1, 0.88], [-2.25, 0.62]], w: 1.78, bev: 0.08 });
  add(body, P, 0, 0, 0);
  const cabin = extrude({ pts: [[-1.15, 0.95], [1.0, 0.95], [0.55, 1.42], [-0.65, 1.44], [-1.05, 1.0]], w: 1.6, bev: 0.06 });
  add(cabin, burnt ? M.charred : M.glass, 0, 0, 0);
  if (!burnt) { add(new THREE.BoxGeometry(1.5, 0.05, 1.05), P, 0, 1.45, -0.05); for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.45, 0.06), P, s * 0.78, 1.2, -0.1); }
  for (const s of [-1, 1]) { add(rbox(0.3, 0.1, 0.05, 0.02), burnt ? M.charred : M.light, s * 0.6, 0.75, -2.24); add(rbox(0.3, 0.1, 0.05, 0.02), burnt ? M.charred : M.redLight, s * 0.6, 0.78, 2.24); }
  for (const z of [-1.35, 1.35]) for (const s of [-1, 1]) {
    if (burnt) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.18, 14), M.rust); r.rotation.z = Math.PI / 2; r.position.set(s * 0.75, 0.22, z); g.add(r); }
    else wheel(g, s * 0.78, z, 0.33, 0.22);
  }
  g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  g.position.set(X(lx), burnt ? -0.08 : 0, Z(lz)); g.rotation.y = ry; G.scene.add(g);
  const along = Math.abs(Math.sin(ry)) < 0.5;
  hull(along ? 1.8 : 4.5, 1.0, along ? 4.5 : 1.8, lx, 0.5 + 0.1, lz, 'steel');
  hull(along ? 1.5 : 2.0, 0.5, along ? 2.0 : 1.5, lx, 1.2, lz, burnt ? 'steel' : 'glass');
}
function checkpoint() {
  // jersey-barriers als slalom
  jersey(-8, -2.5, 'x'); jersey(8, 2.5, 'x'); jersey(-14, 2.5, 'x'); jersey(14, -2.5, 'x');
  jersey(-2.5, -12, 'z'); jersey(2.5, 12, 'z'); jersey(-2.5, 30, 'z'); jersey(2.5, -30, 'z');
  // zandzak-posten (U-vorm) op de hoeken van de kruising
  for (const [x, z] of [[-7, -7], [7, 7]]) { sandbags(x, z + (z < 0 ? -1.4 : 1.4), 3.2, 'x', 7); sandbags(x + (x < 0 ? -1.6 : 1.6), z, 2.6, 'z', 7); }
  sandbags(-20, 6, 4, 'x', 6); sandbags(20, -6.5, 4, 'x', 6); sandbags(-58, -8, 3.5, 'x', 6); sandbags(-58, 8, 3.5, 'x', 6);
  // wachthuisje
  box(2.6, 0.04, 2.6, 10, 0.02, -8, 'concrete', 'concrete', { shadow: false });
  wall('x', 8.7, 11.3, -9.3, 0, 2.5, 0.12, 'wood', 'm:planks:6f7a5c', [{ a: 10, w: 1.4, y: 1.0, h: 0.9, glass: true }]);
  wall('z', -9.24, -6.76, 11.24, 0, 2.5, 0.12, 'wood', 'm:planks:6f7a5c', [{ a: -8, w: 1.2, y: 1.0, h: 0.9 }]);
  wall('z', -9.24, -6.76, 8.76, 0, 2.5, 0.12, 'wood', 'm:planks:6f7a5c', [{ a: -8, w: 0.9, h: 2.05 }]);
  wall('x', 8.7, 11.3, -6.7, 0, 2.5, 0.12, 'wood', 'm:planks:6f7a5c', [{ a: 10, w: 1.4, y: 1.0, h: 0.9 }]);
  box(3.0, 0.12, 3.0, 10, 2.56, -8, 'steel', 'm:corrugated:7d878f');
  // voertuigen
  truck(12, 14, false); truck(-30, -13.5, true, M.olive);
  car(-12, -9, pbr({ color: 0x3a4f63, roughness: 0.35, metalness: 0.5, set: 'fine', nScale: 0.2, physical: true, clearcoat: 0.6 }), 0.1);
  car(40, 6, null, Math.PI / 2, true); car(-48, 18, pbr({ color: 0x8a8578, roughness: 0.45, metalness: 0.4, set: 'fine', nScale: 0.2 }), Math.PI / 2);
  car(-8, 40, null, 0, true);
  // vlaggenmast
  addMesh(new THREE.CylinderGeometry(0.05, 0.07, 9, 10), M.pole, -6, 4.5, 6);
  const fl = addMesh(new THREE.PlaneGeometry(1.8, 1.1, 8, 4), new THREE.MeshStandardMaterial({ color: 0x6b7b4a, side: THREE.DoubleSide, roughness: 0.9 }), -6 + 0.9, 8.3, 6);
  MAP.flag = fl; hull(0.12, 9, 0.12, -6, 4.5, 6, 'steel');
}

// ---------------------------------------------------------------- navigatie-grid
/** 0,5 m cellen; geblokkeerd waar een statisch obstakel tussen 0,35 en 1,6 m hoogte (+0,25 m marge) staat. */
function buildNav(A = MAP, pad = 2) {
  const cell = 0.5, half = A.half + pad, nx = Math.round(half * 2 / cell), x0 = A.cx - half, z0 = A.cz - half, block = new Uint8Array(nx * nx), r = 0.28;
  for (const b of G.statics) {
    if (b.max.y < 0.35 || b.min.y > 1.6) continue;
    if (b.max.x < x0 || b.min.x > x0 + half * 2 || b.max.z < z0 || b.min.z > z0 + half * 2) continue;
    const i0 = Math.max(0, Math.floor((b.min.x - r - x0) / cell)), i1 = Math.min(nx - 1, Math.floor((b.max.x + r - x0) / cell));
    const j0 = Math.max(0, Math.floor((b.min.z - r - z0) / cell)), j1 = Math.min(nx - 1, Math.floor((b.max.z + r - z0) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx = x0 + (i + 0.5) * cell, cz = z0 + (j + 0.5) * cell;
      if (cx > b.min.x - r && cx < b.max.x + r && cz > b.min.z - r && cz < b.max.z + r) block[j * nx + i] = 1;
    }
  }
  for (const rp of G.ramps) { // hellingen: de onderkant is geen looppad op de grond
    if (rp.x1 < x0 || rp.x0 > x0 + half * 2) continue;
    for (let z = rp.z0; z <= rp.z1; z += cell / 2) for (let x = rp.x0; x <= rp.x1; x += cell / 2) { const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell); if (i >= 0 && j >= 0 && i < nx && j < nx) block[j * nx + i] = 1; }
  }
  A.nav = { x0, z0, cell, nx, nz: nx, block };
}

// ---------------------------------------------------------------- opbouw
export function buildMap() {
  mats();
  const start = G.statics.length;
  terrain(); office(); warehouse(); containerYard(); checkpoint();
  house(-46, 30, 9, 8, 'd8cdb4', 'e'); house(-24, 46, 8, 7.5, 'c9b9a0', 'n'); house(-50, 54, 8, 8, 'b8c0b0', 'e');
  tower(60, -60, 57.5); tower(-60, 60, -62.5);
  buildNav();
  // patrouillepunten (buiten + binnen) en spawnpunten
  const P = [[-55, 0], [-30, -6], [-10, -18], [-32, -29], [-38, -36], [-26.5, -35], [-32, -22], [20, -7], [32, -20], [25, -30], [40, -34], [32, -40],
    [10, 10], [25, 24], [44, 26], [36, 38], [52, 50], [28, 50], [-10, 25], [-46, 30], [-24, 46], [-36, 42], [-50, 54], [-60, 40], [0, 55], [0, -55], [-52, -50], [55, -45]];
  MAP.patrol = P.map(([x, z]) => V(x, z)).filter((p) => navFree(p));
  MAP.spawns = [[30, -34], [-36, -29], [40, 40], [-46, 30], [20, 55], [-24, 46], [55, -10], [10, -40], [-10, 60], [0, -62]].map(([x, z]) => V(x, z)).filter((p) => navFree(p));
  // test range: alleen het ommuurde deel (de lange schietbaan erachter blijft dicht)
  buildNav(RANGE, 0);
  const RV = (x, z) => new THREE.Vector3(x, 0, z), rp = [];
  for (let x = -34; x <= 34; x += 6) for (let z = -34; z <= 34; z += 6) rp.push(RV(x, z));
  RANGE.patrol = rp.filter((p) => navFree(p, RANGE));
  RANGE.spawns = [[-34, -34], [34, -34], [-34, -18], [34, -18], [-22, -36], [22, -36], [35, 4], [-35, 2], [0, -30], [28, -8]].map(([x, z]) => RV(x, z)).filter((p) => navFree(p, RANGE));
  G.map = MAP; G.areas = AREAS;
  return G.statics.length - start;
}
export function navCell(p, A = areaAt(p)) { const n = A.nav; return [Math.floor((p.x - n.x0) / n.cell), Math.floor((p.z - n.z0) / n.cell)]; }
export function navFree(p, A = areaAt(p)) { const n = A.nav, [i, j] = navCell(p, A); return i >= 0 && j >= 0 && i < n.nx && j < n.nz && !n.block[j * n.nx + i]; }
export function updateMap(t) { if (MAP.flag) { const g = MAP.flag.geometry, pa = g.attributes.position; if (!g.userData.base) g.userData.base = pa.array.slice(); const b = g.userData.base; for (let i = 0; i < pa.count; i++) { const x = b[i * 3] + 0.9; pa.setZ(i, Math.sin(x * 3 - t * 5) * 0.12 * x); } pa.needsUpdate = true; g.computeVertexNormals(); } }
