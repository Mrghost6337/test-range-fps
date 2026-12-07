// geo.js — geometrie- en materiaalbouwstenen voor gedetailleerdere (nog steeds procedurele) modellen:
//   rbox     afgeronde doos (geen harde blokranden meer)
//   extrude  zijprofiel (z,y) uitgetrokken over de breedte (x) met afgeschuinde randen en gaten (trekkerbeugel, kolf)
//   lathe    rotatieprofiel (r,z) rond de z-as (lopen, mondingsremmen, kijkers, demper)
//   rail     picatinny-rail met tanden (één samengevoegde geometrie)
//   pbr      materialen met procedurele normal- en roughness-maps (geborsteld staal, gestippeld polymeer, houtnerf, stof)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Afgeronde doos; straal wordt begrensd zodat dunne platen niet breken. */
export function rbox(w, h, d, r = null, seg = 2) {
  const m = Math.min(w, h, d), rr = Math.min(r ?? Math.min(m * 0.2, 0.0035), m * 0.45);
  if (rr < 0.0003) return new THREE.BoxGeometry(w, h, d);
  return new RoundedBoxGeometry(w, h, d, seg, rr);
}

/** Bouw een THREE.Path/Shape uit punten [z,y] en kwadratische bochten ['q', cz,cy, z,y]. */
function pathFrom(P, pts) {
  pts.forEach((p, i) => {
    if (p[0] === 'q') P.quadraticCurveTo(p[1], p[2], p[3], p[4]);
    else if (i === 0) P.moveTo(p[0], p[1]); else P.lineTo(p[0], p[1]);
  });
  return P;
}
/**
 * Uitgetrokken zijprofiel. d = {pts, w (breedte in x), bev (afschuining), holes:[pts...]}.
 * Profielcoördinaten zijn (z, y) in modelruimte; de breedte ligt gecentreerd rond x = 0.
 */
export function extrude(d) {
  const shape = pathFrom(new THREE.Shape(), d.pts);
  for (const h of d.holes || []) shape.holes.push(pathFrom(new THREE.Path(), h));
  const bev = d.bev ?? 0.0015, depth = Math.max(0.0005, d.w - 2 * bev);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2); // profiel-x → model-z, extrusie → model-x
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 10, uv.getY(i) * 10); // 1 tegel = 10 cm
  g.computeVertexNormals();
  return g;
}
/** Rotatieprofiel rond de z-as: pts = [[r, z], ...] (z neemt af naar voren). */
export function lathe(pts, seg = 24) {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(Math.max(0.0001, r), z)), seg);
  g.rotateX(Math.PI / 2);
  return g;
}
/** Picatinny-rail: basisprofiel + tanden om de 10 mm, samengevoegd tot één geometrie. d = [lengte, breedte] */
export function rail(len, w = 0.022) {
  const parts = [new THREE.BoxGeometry(w * 0.8, 0.005, len)];
  const n = Math.floor(len / 0.01);
  for (let i = 0; i < n; i++) { const t = new THREE.BoxGeometry(w, 0.004, 0.0055); t.translate(0, 0.0045, -len / 2 + 0.005 + i * 0.01); parts.push(t); }
  const side = new THREE.BoxGeometry(w, 0.002, len); side.translate(0, 0.002, 0); parts.push(side);
  return mergeGeometries(parts.map((p) => p.toNonIndexed()));
}

// ---------------------------------------------------------------- procedurele texturen
const tex = {};
function cv(s) { const c = document.createElement('canvas'); c.width = c.height = s; return c; }
/** Hoogtekaart (Float32) → normal map. */
function normalFromHeight(h, s, strength) {
  const c = cv(s), x = c.getContext('2d'), id = x.createImageData(s, s);
  for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) {
    const i = yy * s + xx, l = h[yy * s + ((xx - 1 + s) % s)], r = h[yy * s + ((xx + 1) % s)], u = h[((yy - 1 + s) % s) * s + xx], dn = h[((yy + 1) % s) * s + xx];
    let nx = (l - r) * strength, ny = (u - dn) * strength, nz = 1; const L = Math.hypot(nx, ny, nz); nx /= L; ny /= L; nz /= L;
    id.data[i * 4] = (nx * 0.5 + 0.5) * 255; id.data[i * 4 + 1] = (ny * 0.5 + 0.5) * 255; id.data[i * 4 + 2] = nz * 255; id.data[i * 4 + 3] = 255;
  }
  x.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
/** Grijswaarden-kaart (roughness-variatie). */
function grayTex(h, s, lo, hi) {
  const c = cv(s), x = c.getContext('2d'), id = x.createImageData(s, s);
  for (let i = 0; i < s * s; i++) { const v = (lo + (hi - lo) * h[i]) * 255; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
  x.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
/** Waardenruis met meerdere octaven (tileable). */
function fbm(s, oct = 4, sx = 1, sy = 1) {
  const out = new Float32Array(s * s);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const gx = Math.max(1, Math.round(4 * sx * 2 ** o)), gy = Math.max(1, Math.round(4 * sy * 2 ** o)), grid = new Float32Array(gx * gy).map(() => Math.random());
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const fx = (x / s) * gx, fy = (y / s) * gy, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const a = grid[(y0 % gy) * gx + (x0 % gx)], b = grid[(y0 % gy) * gx + ((x0 + 1) % gx)], c = grid[((y0 + 1) % gy) * gx + (x0 % gx)], d = grid[((y0 + 1) % gy) * gx + ((x0 + 1) % gx)];
      const sxx = tx * tx * (3 - 2 * tx), syy = ty * ty * (3 - 2 * ty);
      out[y * s + x] += amp * ((a * (1 - sxx) + b * sxx) * (1 - syy) + (c * (1 - sxx) + d * sxx) * syy);
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
/** Haal (of maak) een textuurset: {n: normal, r: roughness, c?: kleur}. */
export function texSet(kind) {
  if (tex[kind]) return tex[kind];
  const s = 256; let h, set;
  switch (kind) {
    case 'brushed': { // lange fijne krassen in één richting + lichte vlekken
      h = fbm(s, 3, 0.25, 6); const sp = fbm(s, 3);
      for (let i = 0; i < h.length; i++) h[i] = h[i] * 0.7 + Math.random() * 0.06 + sp[i] * 0.2;
      set = { n: normalFromHeight(h, s, 1.2), r: grayTex(sp, s, 0.75, 1.0) }; break;
    }
    case 'stipple': { // korrelige greep-textuur (stippling)
      h = new Float32Array(s * s);
      for (let k = 0; k < 2600; k++) { const cx = Math.random() * s, cy = Math.random() * s, r = 1.5 + Math.random() * 2.2; for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.hypot(x, y); if (d < r) { const i = (((Math.floor(cy) + y) % s + s) % s) * s + ((Math.floor(cx) + x) % s + s) % s; h[i] = Math.max(h[i], 1 - d / r); } } }
      set = { n: normalFromHeight(h, s, 3.5), r: grayTex(h, s, 0.85, 0.65) }; break;
    }
    case 'fine': { // licht gegoten/geanodiseerd oppervlak
      h = fbm(s, 5); for (let i = 0; i < h.length; i++) h[i] += Math.random() * 0.08;
      set = { n: normalFromHeight(h, s, 0.8), r: grayTex(fbm(s, 3), s, 0.85, 1.0) }; break;
    }
    case 'wood': { // houtnerf: kleur + reliëf
      const n = fbm(s, 4, 0.5, 4), c = cv(s), x = c.getContext('2d'), id = x.createImageData(s, s); h = new Float32Array(s * s);
      for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) { const i = yy * s + xx, v = Math.sin((yy / s) * 40 + n[i] * 12) * 0.5 + 0.5; h[i] = v; const k = 0.75 + v * 0.25; id.data[i * 4] = 120 * k; id.data[i * 4 + 1] = 78 * k; id.data[i * 4 + 2] = 44 * k; id.data[i * 4 + 3] = 255; }
      x.putImageData(id, 0, 0); const ct = new THREE.CanvasTexture(c); ct.colorSpace = THREE.SRGBColorSpace; ct.wrapS = ct.wrapT = THREE.RepeatWrapping;
      set = { n: normalFromHeight(h, s, 0.6), r: grayTex(h, s, 0.6, 0.75), c: ct }; break;
    }
    case 'fabric': { // weefsel (kleding, vest, handschoenen)
      h = new Float32Array(s * s); const n = fbm(s, 3);
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) h[y * s + x] = (Math.sin(x * 0.8) * Math.sin(y * 0.8) * 0.5 + 0.5) * 0.6 + n[y * s + x] * 0.4;
      set = { n: normalFromHeight(h, s, 1.2), r: grayTex(n, s, 0.85, 1) }; set.n.repeat.set(4, 4); set.r.repeat.set(4, 4); break;
    }
    case 'rubber': {
      h = fbm(s, 5); set = { n: normalFromHeight(h, s, 1.5), r: grayTex(h, s, 0.9, 1) }; break;
    }
  }
  return (tex[kind] = set);
}
/** PBR-materiaal met een textuurset. o = MeshStandard/Physical-opties + {set, nScale, physical} */
export function pbr(o) {
  const { set, nScale = 1, physical, ...rest } = o;
  const m = physical ? new THREE.MeshPhysicalMaterial(rest) : new THREE.MeshStandardMaterial(rest);
  if (set) {
    const t = texSet(set);
    m.normalMap = t.n; m.normalScale = new THREE.Vector2(nScale, nScale);
    if (t.r) m.roughnessMap = t.r;
    if (t.c && !rest.map) m.map = t.c;
  }
  return m;
}

/** Camouflage-kleurtextuur (organische vlekken in 4 tinten), tileable. palette: 4 hex-kleuren. */
export function camoTex(name, palette) {
  const key = 'camo_' + name; if (tex[key]) return tex[key];
  const s = 256, c = cv(s), x = c.getContext('2d');
  x.fillStyle = palette[0]; x.fillRect(0, 0, s, s);
  for (let layer = 1; layer < palette.length; layer++) {
    x.fillStyle = palette[layer];
    for (let k = 0; k < 14 - layer * 2; k++) {
      const cx = Math.random() * s, cy = Math.random() * s, r = 14 + Math.random() * 30 / layer;
      for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) { // tileable
        x.beginPath();
        for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI * 2, rr = r * (0.6 + Math.random() * 0.7); x.lineTo(cx + ox + Math.cos(a) * rr * 1.4, cy + oy + Math.sin(a) * rr); }
        x.fill();
      }
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
  return (tex[key] = t);
}

// ---------------------------------------------------------------- kaartmaterialen (meter-UV: 1 tegel = 1 m)
function colorTex(s, fn) {
  const c = cv(s), x = c.getContext('2d'), id = x.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let xx = 0; xx < s; xx++) { const i = y * s + xx, [r, g, b] = fn(xx, y, i); id.data[i * 4] = r; id.data[i * 4 + 1] = g; id.data[i * 4 + 2] = b; id.data[i * 4 + 3] = 255; }
  x.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
const hexRGB = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
/** Kaarttextuurset {c, n, r, rep}: rep = aantal meters per tegel. */
export function mapSet(kind, tint = 0) {
  const key = 'map_' + kind + tint; if (tex[key]) return tex[key];
  const s = 256, h = new Float32Array(s * s), n = fbm(s, 5), n2 = fbm(s, 3, 2, 2); let c, rep = 1, str = 2, rlo = 0.8, rhi = 1;
  switch (kind) {
    case 'brick': { // 8 rijen × 4 stenen per tegel (2 m), voegen verdiept, per steen kleurvariatie
      rep = 2; const bh = s / 8, bw = s / 4, col = new Float32Array(64).map(() => Math.random());
      c = colorTex(s, (x, y, i) => {
        const row = Math.floor(y / bh), off = row % 2 ? bw / 2 : 0, bx = Math.floor(((x + off) % s) / bw), ly = y % bh, lx = (x + off) % bw;
        const mortar = ly < 3 || lx < 3; h[i] = mortar ? 0 : 0.7 + n[i] * 0.3;
        if (mortar) { const v = 150 + n[i] * 40; return [v, v * 0.97, v * 0.9]; }
        const k = col[(row * 4 + bx) % 64], v = 0.75 + n[i] * 0.35 + (Math.random() - 0.5) * 0.08;
        return [(140 + k * 40) * v, (62 + k * 20) * v, (45 + k * 10) * v];
      }); str = 3; break;
    }
    case 'plaster': { // gestuukte muur, verweerd + vochtvlekken onderaan
      rep = 4; const [R, Gc, B] = hexRGB(tint || 0xd8cdb4);
      c = colorTex(s, (x, y, i) => { h[i] = n[i] * 0.6 + Math.random() * 0.15; const v = 0.86 + n2[i] * 0.18 - (y > s * 0.85 ? (y / s - 0.85) * 1.2 * n[i] : 0); return [R * v, Gc * v, B * v]; });
      str = 1.6; break;
    }
    case 'corrugated': { // golfplaat: sinusgolven om de 0,125 m + roest
      rep = 2; const [R, Gc, B] = hexRGB(tint || 0x8a9097);
      c = colorTex(s, (x, y, i) => { const w = Math.sin((x / s) * Math.PI * 32); h[i] = w * 0.5 + 0.5; const rust = Math.max(0, n2[i] - 0.68) * 2.2 * (0.4 + n[i]) + (y > s * 0.9 ? (y / s - 0.9) * 2.5 * n[i] : 0); const v = 0.8 + w * 0.12 + n[i] * 0.1 + n2[i] * 0.08;
        return [R * v * (1 - rust) + 120 * rust, Gc * v * (1 - rust) + 62 * rust, B * v * (1 - rust) + 30 * rust]; });
      str = 6; rlo = 0.45; rhi = 0.8; break;
    }
    case 'container': { // verticale ribbels per 0,28 m, verf + roest + krassen
      rep = 2.24; const [R, Gc, B] = hexRGB(tint || 0x2d5d8a);
      c = colorTex(s, (x, y, i) => { const p = (x / s) * 8 % 1, rib = p < 0.15 ? p / 0.15 : p < 0.5 ? 1 : p < 0.65 ? 1 - (p - 0.5) / 0.15 : 0; h[i] = rib * 0.8 + n[i] * 0.15;
        const rust = Math.max(0, n2[i] - 0.7) * 2 * (0.5 + n[i]) + (y > s * 0.94 ? 0.25 * n[i] : 0), v = 0.82 + rib * 0.1 + n[i] * 0.12;
        return [R * v * (1 - rust) + 110 * rust, Gc * v * (1 - rust) + 55 * rust, B * v * (1 - rust) + 28 * rust]; });
      str = 5; rlo = 0.55; rhi = 0.85; break;
    }
    case 'asphalt': {
      rep = 4;
      c = colorTex(s, (x, y, i) => { const g = Math.random(); h[i] = g * 0.5 + n[i] * 0.5; const v = 55 + n[i] * 30 + g * 25 + (Math.random() < 0.01 ? 50 : 0); return [v, v, v * 1.02]; });
      str = 2.5; rlo = 0.75; rhi = 1; break;
    }
    case 'tile': { // vloertegels 0,5 m
      rep = 2; const [R, Gc, B] = hexRGB(tint || 0xb9b2a4), t4 = s / 4, col = new Float32Array(16).map(() => Math.random());
      c = colorTex(s, (x, y, i) => { const grout = x % t4 < 2 || y % t4 < 2; h[i] = grout ? 0 : 1; const k = col[Math.floor(y / t4) * 4 + Math.floor(x / t4)], v = grout ? 0.55 : 0.88 + k * 0.1 + n[i] * 0.08; return [R * v, Gc * v, B * v]; });
      str = 2; rlo = 0.35; rhi = 0.7; break;
    }
    case 'ground': { // aangestampte aarde met grind en gras-plukjes
      rep = 6;
      c = colorTex(s, (x, y, i) => { const g = Math.random(), grass = Math.max(0, n2[i] - 0.55) * 2.2; h[i] = n[i] * 0.7 + g * 0.3; const v = 0.7 + n[i] * 0.4 + (g > 0.96 ? 0.25 : 0);
        return [(118 * (1 - grass) + 82 * grass) * v, (100 * (1 - grass) + 98 * grass) * v, (74 * (1 - grass) + 48 * grass) * v]; });
      str = 2; break;
    }
    case 'planks': { // geschilderde houten planken (0,2 m)
      rep = 2; const [R, Gc, B] = hexRGB(tint || 0x7d8b6a);
      c = colorTex(s, (x, y, i) => { const p = (y / s) * 10 % 1, gap = p < 0.05; h[i] = gap ? 0 : 0.8 + n[i] * 0.2; const peel = Math.max(0, n2[i] - 0.6) * 2.5, v = gap ? 0.4 : 0.85 + n[i] * 0.2;
        return [(R * (1 - peel) + 120 * peel) * v, (Gc * (1 - peel) + 90 * peel) * v, (B * (1 - peel) + 60 * peel) * v]; });
      str = 2.5; break;
    }
    case 'roof': { // bitumen dakbedekking
      rep = 3;
      c = colorTex(s, (x, y, i) => { const v = 45 + n[i] * 25 + Math.random() * 18; h[i] = Math.random() * 0.5 + n[i] * 0.5; return [v, v * 0.98, v * 0.95]; }); break;
    }
  }
  const set = { c, n: normalFromHeight(h, s, str), r: grayTex(n2, s, rlo, rhi), rep };
  for (const t of [set.c, set.n, set.r]) t.repeat.set(1 / rep, 1 / rep);
  return (tex[key] = set);
}
/** Standaard-materiaal voor de kaart. */
export function mapMat(kind, tint = 0, o = {}) {
  const t = mapSet(kind, tint);
  return new THREE.MeshStandardMaterial({ map: t.c, normalMap: t.n, roughnessMap: t.r, roughness: 1, metalness: ['corrugated', 'container'].includes(kind) ? 0.35 : 0, ...o });
}

/**
 * Performance: voeg de directe mesh-kinderen van een groep samen per materiaal (minder draw calls).
 * skip(o) → true om een mesh apart te houden (hitboxen, lenzen, ...).
 */
export function mergeChildren(group, skip = () => false) {
  const by = new Map();
  for (const o of group.children) {
    if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || o.children.length || skip(o)) continue;
    const g = o.geometry, key = o.material.uuid + '|' + Object.keys(g.attributes).sort().join(',') + '|' + (g.index ? 1 : 0) + '|' + o.castShadow;
    let a = by.get(key); if (!a) by.set(key, (a = [])); a.push(o);
  }
  for (const list of by.values()) {
    if (list.length < 2) continue;
    const geos = list.map((o) => { o.updateMatrix(); const g = o.geometry.clone(); g.applyMatrix4(o.matrix); return g; });
    const mg = mergeGeometries(geos, false); geos.forEach((g) => g.dispose()); if (!mg) continue;
    const m = new THREE.Mesh(mg, list[0].material); m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow;
    for (const o of list) group.remove(o);
    group.add(m);
  }
  return group;
}
