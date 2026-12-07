// world.js — de test range: grond, wallen, schietbaan met afstandsbordjes, materiaalmuren, parkour-hoek, schuur (binnen-galm).
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G, MATS } from './core.js';
import { mapMat } from './geo.js';
import { gridTex, woodTex, concreteTex, steelTex, sandbagTex, drywallTex, crateTex, signTex, labelTex, meterBox } from './textures.js';

const matCache = {};
/** Materiaal per sleutel; grid-varianten voor de prototype-look. */
export function getMat(key) {
  if (matCache[key]) return matCache[key];
  let m;
  switch (key) {
    case 'gridGrey': m = new THREE.MeshStandardMaterial({ map: gridTex('#7a7d81', '#2b2d30'), roughness: 0.9 }); break;
    case 'gridDark': m = new THREE.MeshStandardMaterial({ map: gridTex('#55595e', '#1b1c1e'), roughness: 0.9 }); break;
    case 'gridOrange': m = new THREE.MeshStandardMaterial({ map: gridTex('#e27a35', '#6b2f0b'), roughness: 0.85 }); break;
    case 'gridBlue': m = new THREE.MeshStandardMaterial({ map: gridTex('#4b7ccc', '#16305e'), roughness: 0.85 }); break;
    case 'gridGreen': m = new THREE.MeshStandardMaterial({ map: gridTex('#5c9c5a', '#1f421e'), roughness: 0.9 }); break;
    case 'gridDirt': m = new THREE.MeshStandardMaterial({ map: gridTex('#7b6a50', '#3a2f20', false), roughness: 1 }); break;
    case 'wood': m = new THREE.MeshStandardMaterial({ map: woodTex(), roughness: 0.8 }); break;
    case 'concrete': m = new THREE.MeshStandardMaterial({ map: concreteTex(), roughness: 0.95 }); break;
    case 'steel': m = new THREE.MeshStandardMaterial({ map: steelTex(), roughness: 0.45, metalness: 0.7 }); break;
    case 'drywall': m = new THREE.MeshStandardMaterial({ map: drywallTex(), roughness: 0.95 }); break;
    case 'sand': m = new THREE.MeshStandardMaterial({ map: sandbagTex(), roughness: 1 }); break;
    case 'glass': m = new THREE.MeshPhysicalMaterial({ color: 0xbfe8f5, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }); break;
    case 'cardboard': m = new THREE.MeshStandardMaterial({ color: 0xc9a06a, roughness: 1 }); break;
    case 'crate': m = new THREE.MeshStandardMaterial({ map: crateTex(), roughness: 0.85 }); break;
    case 'frameDark': m = new THREE.MeshStandardMaterial({ color: 0x33373b, roughness: 0.55, metalness: 0.6 }); break;
    case 'rackOrange': m = new THREE.MeshStandardMaterial({ color: 0xc8571d, roughness: 0.5, metalness: 0.4 }); break;
    case 'target': m = new THREE.MeshStandardMaterial({ color: 0xf0f0ea, roughness: 0.6, metalness: 0.3 }); break;
    default: if (key.startsWith('m:')) { const [, k, t] = key.split(':'); m = mapMat(k, t ? parseInt(t, 16) : 0); } else m = new THREE.MeshStandardMaterial({ color: 0x888888 });
  }
  return (matCache[key] = m);
}

/**
 * Statisch blok: visueel + AABB voor de character controller + statisch cannon-lichaam + kogel-doelwit.
 * pos = midden van het blok.
 */
export function addStatic(w, h, d, x, y, z, mat, visual = null, opts = {}) {
  const mesh = new THREE.Mesh(meterBox(w, h, d, opts.uvScale || 1), getMat(visual || mat));
  mesh.position.set(x, y, z); mesh.castShadow = opts.shadow !== false; mesh.receiveShadow = true;
  mesh.userData = { mat, static: true, ...opts.userData };
  G.scene.add(mesh);
  if (!opts.noBullet) G.hitMeshes.push(mesh);
  if (!opts.noPlayer) G.statics.push({ min: new THREE.Vector3(x - w / 2, y - h / 2, z - d / 2), max: new THREE.Vector3(x + w / 2, y + h / 2, z + d / 2), mat, mesh });
  if (!opts.noPhysics) {
    const body = new CANNON.Body({ mass: 0, material: G.physics.cmat(mat) });
    body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2))); body.position.set(x, y, z);
    body.userData = { mat }; G.world.addBody(body); mesh.userData.body = body;
  }
  return mesh;
}

function sign(text, sub, x, y, z, w, h, ry = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: signTex(text, sub) }));
  m.position.set(x, y, z); m.rotation.y = ry; G.scene.add(m);
  addStatic(0.12, y - h / 2, 0.12, x, (y - h / 2) / 2, z - 0.05, 'wood', 'gridDark', { noPlayer: true });
  return m;
}
function label(text, x, y, z, ry = 0, w = 3, bg = '#1d2733') {
  // twee vlakken rug-aan-rug, zodat de tekst van beide kanten leesbaar is
  const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ map: labelTex(text, bg) });
  for (const r of [0, Math.PI]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 96 / 512), mat); m.rotation.y = r; m.position.z = r ? -0.002 : 0.002; g.add(m); }
  g.position.set(x, y, z); g.rotation.y = ry; G.scene.add(g); return g;
}

export const RANGE_DISTANCES = [10, 25, 50, 100, 200, 400];
export const FIRING_LINE_Z = -20;

export function buildWorld() {
  const S = G.scene;
  // lucht + licht
  S.background = new THREE.Color(0x9fc3e0); S.fog = new THREE.Fog(0xa9c7de, 120, 900);
  const hemi = new THREE.HemisphereLight(0xcfe3f5, 0x5b4c3a, 0.55); S.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d8, 1.6); sun.position.set(40, 80, 25); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = sc.bottom = -45; sc.right = sc.top = 45; sc.near = 1; sc.far = 220;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; S.add(sun); S.add(sun.target); G.sun = sun;

  // grond (compound 80×80 + schietbaan van 400 m)
  addStatic(80, 1, 80, 0, -0.5, 0, 'concrete', 'gridGrey');
  addStatic(24, 1, 412, 0, -0.5, -40 - 206 + 0.01, 'dirt', 'gridDirt', { userData: { ground: true } });
  const far = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), new THREE.MeshStandardMaterial({ color: 0x6f6a55, roughness: 1 }));
  far.rotation.x = -Math.PI / 2; far.position.y = -0.03; far.receiveShadow = true; S.add(far);

  // omtrekmuren (4 m) met opening naar de baan
  const wh = 4;
  addStatic(80, wh, 0.5, 0, wh / 2, 40, 'concrete', 'gridDark');
  addStatic(0.5, wh, 80, -40, wh / 2, 0, 'concrete', 'gridDark');
  addStatic(0.5, wh, 80, 40, wh / 2, 0, 'concrete', 'gridDark');
  addStatic(28, wh, 0.5, -26, wh / 2, -40, 'concrete', 'gridDark');
  addStatic(28, wh, 0.5, 26, wh / 2, -40, 'concrete', 'gridDark');
  // baanwallen en kogelvanger
  addStatic(0.6, 3, 392, -12.3, 1.5, -236, 'concrete', 'gridBlue');
  addStatic(0.6, 3, 392, 12.3, 1.5, -236, 'concrete', 'gridBlue');
  addStatic(26, 14, 6, 0, 7, -436, 'dirt', 'gridDirt');

  // ---- schietbaan: vuurlijn, tafel, scheidingen
  const fz = FIRING_LINE_Z;
  addStatic(18, 0.08, 0.7, 0, 0.98, fz + 0.6, 'wood', 'wood');
  for (const x of [-9, -3, 3, 9]) addStatic(0.08, 0.94, 0.6, x, 0.47, fz + 0.6, 'wood', 'wood');
  for (const x of [-6, 0, 6]) addStatic(0.06, 2.2, 1.6, x, 1.1, fz + 0.9, 'wood', 'gridOrange');
  addStatic(24, 0.02, 0.3, 0, 0.01, fz + 1.6, 'concrete', 'gridOrange', { noPlayer: true, noPhysics: true, shadow: false });
  label('SCHIETBAAN — 10 / 25 / 50 / 100 / 200 / 400 m', 0, 3.2, fz + 2, Math.PI, 7);
  // afstandsbordjes langs de linkerwal + doelwitpalen (stalen platen zelf zijn physics, zie physics.js)
  const tx = { 10: -7, 25: -4.5, 50: -2, 100: 2, 200: 5, 400: 0 };
  for (const d of RANGE_DISTANCES) {
    const z = fz - d, sz = d >= 200 ? 3.4 : d >= 100 ? 2 : 1.2;
    sign(d + 'm', '', -10.8, 1.2 + sz * 0.5, z, sz * 1.6, sz * 0.8);
    sign(d + 'm', '', 10.8, 1.2 + sz * 0.5, z, sz * 1.6, sz * 0.8);
    G.physics.addRangeTarget(tx[d], z, d);
  }

  // ---- materiaalmuren (oost): penetratie en ricochet
  const walls = [
    ['HOUT 5cm', 'wood', 0.05, 'wood'], ['BALK 20cm', 'wood', 0.2, 'wood'], ['GIPS 12cm', 'drywall', 0.12, 'drywall'],
    ['STAAL 8mm', 'steel', 0.008, 'steel'], ['STAAL 25mm', 'steel', 0.025, 'steel'], ['BETON 30cm', 'concrete', 0.3, 'concrete'],
    ['GLAS', 'glass', 0.012, 'glass'], ['ZAND 60cm', 'sand', 0.6, 'sand'],
  ];
  walls.forEach(([name, mat, th, vis], i) => {
    const x = 14.5 + i * 3.1, z = -12;
    if (mat === 'glass') G.physics.addGlassPane(x, 1.35, z, 2.2, 2.5, th, true);
    else addStatic(2.2, 2.6, th, x, 1.3, z, mat, vis);
    // kartonnen getuigeplaat erachter laat zien of de kogel er doorheen ging
    addStatic(2.2, 2.4, 0.02, x, 1.2, z - 1.2, 'cardboard', 'cardboard', { noPlayer: true });
    label(name, x, 2.95, z + 0.2, 0, 2.2);
    addStatic(0.15, 0.15, 1.4, x - 1.2, 2.66, z - 0.6, 'steel', 'gridDark', { noPlayer: true });
  });
  label('MATERIALEN — penetratie & ricochet', 26, 3.6, -11.6, 0, 6, '#5a2a10');
  addStatic(0.4, 1.2, 8, 12.2, 0.6, -4, 'concrete', 'gridGrey'); // scheiding naar de baan

  // ---- parkour-hoek (zuidwest)
  const pz = 24;
  // trap: 10 treden van 0,2 m
  for (let i = 0; i < 10; i++) addStatic(2, 0.2 * (i + 1), 0.35, -16, 0.1 * (i + 1), pz + i * 0.35, 'concrete', 'gridOrange');
  addStatic(2, 2, 3, -16, 1, pz + 3.5 + 1.5, 'concrete', 'gridOrange'); // bordes op 2 m
  // kisten op verschillende hoogtes (vault 0,5 en 1,0 / climb 1,4 en 1,8)
  [[0.5, -20], [1.0, -22.5], [1.4, -25], [1.8, -27.5]].forEach(([h, x]) => {
    addStatic(1.6, h, 1.6, x, h / 2, pz, 'wood', 'gridBlue'); label(h.toFixed(1) + 'm', x, h + 0.35, pz + 0.81, 0, 1.2);
  });
  // kruipopening: balk op 0,7 m → alleen liggend
  addStatic(4, 1.3, 0.6, -21, 1.35, pz + 6, 'concrete', 'gridGrey');
  addStatic(0.5, 2, 0.6, -23.25, 1, pz + 6, 'concrete', 'gridGrey'); addStatic(0.5, 2, 0.6, -18.75, 1, pz + 6, 'concrete', 'gridGrey');
  label('KRUIPEN (liggend) 0,7 m', -21, 2.3, pz + 6.31, 0, 2.6);
  // bukopening op 1,2 m
  addStatic(4, 0.8, 0.6, -21, 1.6, pz + 9, 'concrete', 'gridGrey');
  addStatic(0.5, 2, 0.6, -23.25, 1, pz + 9, 'concrete', 'gridGrey'); addStatic(0.5, 2, 0.6, -18.75, 1, pz + 9, 'concrete', 'gridGrey');
  label('BUKKEN 1,2 m', -21, 2.3, pz + 9.31, 0, 2);
  // muur met raam (doorspringen) — raamopening 0,9–1,9 m
  const wx = -31, wz = pz + 2;
  addStatic(6, 0.9, 0.3, wx, 0.45, wz, 'concrete', 'gridGreen');
  addStatic(6, 1.1, 0.3, wx, 2.45, wz, 'concrete', 'gridGreen');
  addStatic(2.4, 1.0, 0.3, wx - 1.8, 1.4, wz, 'concrete', 'gridGreen'); addStatic(2.4, 1.0, 0.3, wx + 1.8, 1.4, wz, 'concrete', 'gridGreen');
  label('RAAM — spring erdoor', wx, 3.3, wz + 0.16, 0, 2.4);
  // schuur met dak: binnen-galm testen
  const sx = -33, sz = 34;
  addStatic(8, 3, 0.25, sx, 1.5, sz + 3.9, 'wood', 'wood');
  addStatic(0.25, 3, 8, sx - 3.9, 1.5, sz, 'wood', 'wood');
  addStatic(0.25, 3, 8, sx + 3.9, 1.5, sz, 'wood', 'wood');
  addStatic(2.5, 3, 0.25, sx - 2.75, 1.5, sz - 3.9, 'wood', 'wood'); addStatic(2.5, 3, 0.25, sx + 2.75, 1.5, sz - 3.9, 'wood', 'wood');
  addStatic(8.3, 0.2, 8.3, sx, 3.1, sz, 'wood', 'gridDark', { userData: { roof: true } });
  label('SCHUUR (binnen-akoestiek)', sx, 3.6, sz - 4.05, Math.PI, 3.2);

  // ---- scheidingsmuren tussen zones (laag, zodat je overzicht houdt)
  addStatic(24, 1.2, 0.4, -26, 0.6, -16, 'concrete', 'gridGrey');
  addStatic(24, 1.2, 0.4, -26, 0.6, 16, 'concrete', 'gridGrey');
  label('PHYSICS-ZONE', -26, 2.0, -15.7, Math.PI, 3);
  label('EXPLOSIEZONE', -26, 2.0, -16.3, 0, 3, '#5a1010');
  label('PARKOUR', -26, 2.0, 16.3, Math.PI, 2.4);
  label('TRAININGSPOPPEN', 26, 2.8, 8.0, Math.PI, 3.6);

  // explosiezone: zandzakken-bunker en betonnen dekking
  addStatic(3, 1.4, 0.8, -20, 0.7, -24, 'sand', 'sand');
  addStatic(3, 1.4, 0.8, -32, 0.7, -30, 'sand', 'sand');
  addStatic(0.4, 2.2, 3, -27, 1.1, -34, 'concrete', 'gridGrey');

  // hellingen (physics-zone) — opgeslagen als hoogtefunctie voor de speler
  addRamp(-34, -10, 4, 6, 1.5, 'wood');
}

/** Helling langs +z: van hoogte 0 naar h over lengte len. Visueel een gekanteld blok. */
export function addRamp(cx, z0, w, len, h, mat, vis = 'gridOrange', back = true) {
  const ang = Math.atan2(h, len), L = Math.hypot(len, h), th = 0.2;
  const mesh = new THREE.Mesh(meterBox(w, th, L), getMat(vis));
  mesh.rotation.x = -ang; // stijgt naar +z
  mesh.position.set(cx, h / 2 - Math.cos(ang) * th / 2, z0 + len / 2);
  mesh.castShadow = mesh.receiveShadow = true; mesh.userData = { mat, static: true }; G.scene.add(mesh); G.hitMeshes.push(mesh);
  const body = new CANNON.Body({ mass: 0, material: G.physics.cmat(mat) });
  body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, th / 2, L / 2)));
  body.position.set(mesh.position.x, mesh.position.y, mesh.position.z); body.quaternion.setFromEuler(-ang, 0, 0);
  G.world.addBody(body);
  G.ramps.push({ x0: cx - w / 2, x1: cx + w / 2, z0, z1: z0 + len, h, mat });
  if (back) addStatic(w, h, 0.3, cx, h / 2, z0 + len + 0.15, mat, vis); // achterwand
  return mesh;
}
export { MATS };

/**
 * Performance: voeg alle statische, ondoorzichtige meshes samen per materiaal (en per 64 m-vak voor frustum culling).
 * De originelen blijven onzichtbaar bestaan: kogels/raycasts, physics en decals werken er nog gewoon mee.
 * Van ~2000 draw calls (+ ~1500 in de schaduwpass) naar enkele tientallen.
 */
export function batchStatics(exclude = new Set()) {
  G.scene.updateMatrixWorld(true);
  const hit = new Set(G.hitMeshes), groups = new Map();
  const visibleChain = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  G.scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || exclude.has(o) || Array.isArray(o.material)) return;
    const ud = o.userData, m = o.material;
    if (ud.pane || ud.noBatch || ud.mat === 'glass' || m.transparent || !m.isMaterial || !visibleChain(o)) return;
    if (hit.has(o) && !ud.static) return; // dynamisch kogeldoel: decals hangen eraan
    const g = o.geometry; if (!g.attributes.position || !g.attributes.normal || g.morphAttributes.position) return;
    const attrs = Object.keys(g.attributes).sort().join(',');
    const wp = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
    const key = [m.uuid, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0, attrs, g.index ? 1 : 0, Math.floor(wp.x / 64), Math.floor(wp.z / 64)].join('|');
    let e = groups.get(key); if (!e) groups.set(key, (e = { m, cast: o.castShadow, recv: o.receiveShadow, list: [] }));
    e.list.push(o);
  });
  let merged = 0, made = 0;
  for (const e of groups.values()) {
    if (e.list.length < 2) continue;
    const geos = e.list.map((o) => { const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'uv1', 'color', 'tangent'].includes(k)) g.deleteAttribute(k); return g; });
    const mg = mergeGeometries(geos, false); geos.forEach((g) => g.dispose());
    if (!mg) continue;
    const mesh = new THREE.Mesh(mg, e.m); mesh.castShadow = e.cast; mesh.receiveShadow = e.recv; mesh.matrixAutoUpdate = false; mesh.userData.batch = true;
    G.scene.add(mesh); made++;
    for (const o of e.list) { o.visible = false; merged++; }
  }
  return { merged, made };
}
