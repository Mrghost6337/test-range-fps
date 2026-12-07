// gore.js — bloed en verwondingen (instelbaar: settings.gore 0 = uit, 1 = gematigd, 2 = realistisch).
//   • Inslag: fijne bloednevel terug naar de schutter (back-spatter) + bij doorschot een kegel druppels uit het
//     uittreegat die met zwaartekracht vallen en op vloer/muur spatten (spatpatroon richting de vuurlijn).
//   • Wonden: in- en uittreewond als decal óp het lichaamsdeel; vers bloed loopt er vanaf in een groeiende streep.
//   • Bloeden: elke wond lekt druppels (spoor op de grond), stilstaan → plas die langzaam uitloopt, glanzend als vloeistof.
//   • Zware treffers/explosies: weefsel- en botsplinters, grote spatten.
//   • Speler: bloed op het scherm en bloedverlies na zware treffers.
import * as THREE from 'three';
import { G, settings, rand, clamp } from './core.js';
import { softDot } from './textures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const MAXD = 2400;
const BLOOD = [0.36, 0.015, 0.02], BLOOD_LIGHT = [0.5, 0.04, 0.035], TISSUE = [0.42, 0.08, 0.07], BONE = [0.86, 0.82, 0.72];

// ---------------------------------------------------------------- texturen
const T = {};
function cvs(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
const red = (a, l = 0) => `rgba(${105 + l * 55 | 0},${3 + l * 8 | 0},${6 + l * 5 | 0},${a})`;
/** Blob met onregelmatige rand. */
function blob(x, cx, cy, r, irr = 0.35, n = 18) {
  x.beginPath();
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, rr = r * (1 - irr / 2 + Math.random() * irr); x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
  x.fill();
}
/** Spatpatroon; dir = true → druppels uitgerekt naar +x (richting van de vlucht). */
function splatTex(v, dir) {
  const key = 'sp' + v + dir; if (T[key]) return T[key];
  const s = 256, c = cvs(s), x = c.getContext('2d'); x.translate(s / 2, s / 2);
  x.fillStyle = red(0.95); blob(x, dir ? -30 : 0, 0, 34 + Math.random() * 14, 0.5);
  x.fillStyle = red(0.9, 0.3); blob(x, dir ? -34 : -4, -3, 18, 0.6);
  for (let i = 0; i < (dir ? 70 : 45); i++) {
    const a = dir ? rand(-0.55, 0.55) : rand(0, 6.28), d = dir ? rand(10, 125) : rand(30, 118), r = rand(1.5, 7) * (1 - d / 160);
    const px = Math.cos(a) * d - (dir ? 30 : 0), py = Math.sin(a) * d;
    x.fillStyle = red(rand(0.7, 0.95), Math.random() * 0.4);
    x.save(); x.translate(px, py); x.rotate(a); x.scale(dir ? 1 + d / 40 : 1.2, 1); x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); x.restore();
  }
  return (T[key] = tex(c));
}
/** Plas: donker midden, iets lichtere rand, golvende contour. */
function poolTex(v) {
  const key = 'pool' + v; if (T[key]) return T[key];
  const s = 256, c = cvs(s), x = c.getContext('2d'); x.translate(s / 2, s / 2);
  const g = x.createRadialGradient(0, 0, 10, 0, 0, 120); g.addColorStop(0, 'rgba(72,0,4,0.98)'); g.addColorStop(0.7, 'rgba(105,4,7,0.97)'); g.addColorStop(1, 'rgba(130,10,10,0.92)');
  x.fillStyle = g; blob(x, 0, 0, 100, 0.28, 26);
  for (let i = 0; i < 6; i++) { const a = rand(0, 6.28); blob(x, Math.cos(a) * 80, Math.sin(a) * 80, rand(18, 34), 0.4); }
  return (T[key] = tex(c));
}
/** Wond: entree = klein donker gat met kneuzingsrand; uittree = grotere gescheurde wond. */
function woundTex(exit) {
  const key = 'w' + exit; if (T[key]) return T[key];
  const s = 128, c = cvs(s), x = c.getContext('2d'); x.translate(64, 64);
  const g = x.createRadialGradient(0, 0, 4, 0, 0, exit ? 60 : 40);
  g.addColorStop(0, 'rgba(60,2,4,0.95)'); g.addColorStop(0.5, 'rgba(85,6,8,0.75)'); g.addColorStop(1, 'rgba(70,10,10,0)');
  x.fillStyle = g; x.beginPath(); x.arc(0, 0, exit ? 60 : 40, 0, 7); x.fill();
  x.fillStyle = 'rgba(18,0,0,1)'; blob(x, 0, 0, exit ? 17 : 8, exit ? 0.8 : 0.3, 14);
  if (exit) { x.fillStyle = 'rgba(120,20,18,0.9)'; for (let i = 0; i < 9; i++) { const a = rand(0, 6.28); blob(x, Math.cos(a) * 18, Math.sin(a) * 18, rand(4, 8), 0.6, 8); } }
  return (T[key] = tex(c));
}
/** Verticale bloedstreep (loopt naar beneden, druppel onderaan). Bovenkant = y 1, onderkant = y 0. */
function streakTex() {
  if (T.streak) return T.streak;
  const c = cvs(32, 128), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, 'rgba(70,2,4,0.95)'); g.addColorStop(1, 'rgba(90,6,6,0.85)');
  x.fillStyle = g; x.beginPath(); x.moveTo(10, 0); x.lineTo(22, 0); x.quadraticCurveTo(19, 60, 18, 112); x.lineTo(14, 112); x.quadraticCurveTo(13, 60, 10, 0); x.fill();
  x.beginPath(); x.arc(16, 116, 5, 0, 7); x.fill();
  return (T.streak = tex(c));
}

// ---------------------------------------------------------------- module
const tv = new THREE.Vector3(), tn = new THREE.Vector3(), tq = new THREE.Quaternion();
/** Kloon van een kledingmateriaal met 'doorweekt'-shader: donker natrood + glanzender rond wereldposities in U (xyz, straal). */
function soakMat(base, U) {
  const m = base.clone();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSoak = U;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSoakW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSoakW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uSoak[8];\nvarying vec3 vSoakW;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float soak = 0.0;
        for (int i = 0; i < 8; i++) { vec4 s = uSoak[i]; if (s.w <= 0.0) continue;
          vec3 d = vSoakW - s.xyz; d.y = d.y > 0.0 ? d.y * 1.8 : d.y * 0.6; // zakt uit naar beneden
          float n = sin(vSoakW.x * 83.0 + vSoakW.y * 57.0) * sin(vSoakW.z * 71.0 - vSoakW.y * 49.0) * 0.16 + sin(vSoakW.y * 23.0 + vSoakW.x * 17.0) * 0.08;
          float r = length(d) / s.w + n; soak = max(soak, smoothstep(1.0, 0.7, r) * (0.75 + 0.25 * smoothstep(0.6, 0.0, r)));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.38, 0.045, 0.04) + vec3(0.045, 0.0, 0.002), soak * 0.94);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.3, soak);');
  };
  m.customProgramCacheKey = () => 'soak-' + base.uuid; return m;
}

export class Gore {
  constructor() {
    this.splats = []; this.pools = []; this.drops = []; this.bleeders = []; this.maxSplats = 220; this.maxPools = 40;
    this.geo = new THREE.PlaneGeometry(1, 1);
    this.splatMats = [0, 1, 2, 3].map((v) => this.wet(splatTex(v, false), 0.35));
    this.dirMats = [0, 1, 2].map((v) => this.wet(splatTex(v, true), 0.35));
    this.poolMats = [0, 1, 2].map((v) => this.wet(poolTex(v), 0.08));
    this.woundMats = [false, true].map((e) => new THREE.MeshStandardMaterial({ map: woundTex(e), transparent: true, depthWrite: false, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -3 }));
    this.streakMat = this.wet(streakTex(), 0.25);
    // druppels: eigen puntenshader (grootte per druppel in meters, glanzend bolletje) + bewegingsspoor (lijnen)
    const g = new THREE.BufferGeometry(); this.dp = new Float32Array(MAXD * 3); this.ds = new Float32Array(MAXD);
    g.setAttribute('position', new THREE.BufferAttribute(this.dp, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.ds, 1).setUsage(THREE.DynamicDrawUsage));
    this.dropMat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 } }, transparent: false, depthWrite: true,
      vertexShader: `attribute float aSize; uniform float uScale;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aSize * uScale / -mv.z, 1.5, 64.0); }`,
      fragmentShader: `void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float r = dot(c, c); if (r > 1.0) discard;
        float hl = smoothstep(0.32, 0.0, length(c - vec2(-0.32, -0.36)));
        vec3 col = mix(vec3(0.05, 0.001, 0.002), vec3(0.24, 0.008, 0.01), sqrt(1.0 - r)) + vec3(0.5, 0.35, 0.35) * hl * 0.55;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    });
    this.dropPts = new THREE.Points(g, this.dropMat); this.dropPts.frustumCulled = false; G.scene.add(this.dropPts);
    const lg = new THREE.BufferGeometry(); this.dl = new Float32Array(MAXD * 6); lg.setAttribute('position', new THREE.BufferAttribute(this.dl, 3).setUsage(THREE.DynamicDrawUsage));
    this.dropLines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x5a0408, transparent: true, opacity: 0.85, depthWrite: false }));
    this.dropLines.frustumCulled = false; G.scene.add(this.dropLines);
    this.spurts = []; this.soaked = new Set();
    this.ray = new THREE.Raycaster();
    G.gore = this;
  }
  get level() { return settings.gore ?? 2; }
  wet(map, rough) { return new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: rough, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -4, envMapIntensity: 1.4 }); }

  // ---------------------------------------------------------------- hulpfuncties
  /** Hoogste statische vloer onder p (AABB's). */
  floorY(p) {
    let y = -Infinity;
    for (const b of G.statics) if (b.max.y <= p.y + 0.05 && b.max.y > y && p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z && b.mat !== 'glass') y = b.max.y;
    return y === -Infinity ? 0 : y;
  }
  /** Decal op een oppervlak (wereld). */
  splat(point, normal, size, dirMat = null, roll = rand(0, 6.28)) {
    if (this.level <= 0) return;
    const m = new THREE.Mesh(this.geo, dirMat || this.splatMats[(Math.random() * 4) | 0]);
    m.position.copy(point).addScaledVector(normal, 0.003 + Math.random() * 0.002); m.lookAt(point.clone().add(normal)); m.rotateZ(roll);
    m.scale.setScalar(size); m.renderOrder = 2; G.scene.add(m); this.splats.push(m);
    if (this.splats.length > this.maxSplats) { const o = this.splats.shift(); G.scene.remove(o); }
    return m;
  }
  /** Plas op de vloer die in `grow` seconden uitloopt tot straal r. */
  pool(p, r, grow = 12) {
    if (this.level <= 0) return null;
    const y = this.floorY(V(p.x, p.y + 0.3, p.z));
    // bestaande plas vlakbij? laat die verder uitlopen i.p.v. een nieuwe te stapelen
    for (const pl of this.pools) if (Math.hypot(pl.m.position.x - p.x, pl.m.position.z - p.z) < pl.r * 0.6 && Math.abs(pl.m.position.y - y) < 0.1) { pl.target = Math.min(1.6, Math.max(pl.target, r) + r * 0.25); pl.rate = Math.max(pl.rate, 1 / grow); return pl; }
    const m = new THREE.Mesh(this.geo, this.poolMats[(Math.random() * 3) | 0]);
    m.rotation.set(-Math.PI / 2, 0, rand(0, 6.28)); m.position.set(p.x, y + 0.006 + this.pools.length * 0.0002, p.z); m.scale.setScalar(0.01); m.renderOrder = 1;
    G.scene.add(m);
    const pl = { m, r: 0.01, target: r * (this.level >= 2 ? 1 : 0.6), rate: 1 / grow, stretch: rand(1, 1.35) };
    this.pools.push(pl); if (this.pools.length > this.maxPools) { const o = this.pools.shift(); G.scene.remove(o.m); }
    return pl;
  }
  /** Losse vallende druppel (landt als kleine spat). */
  drop(p, v, size = rand(0.012, 0.022), feed = false) { if (this.drops.length < MAXD) this.drops.push({ p: p.clone(), v: v.clone(), floor: this.floorY(p), size, feed }); }

  // ---------------------------------------------------------------- slagaderlijk bloeden
  /**
   * Slagader geraakt: pulserende straal uit de wond, op het ritme van het hart.
   * owner = vijand (met .hp, .h.dead), part = humanoid part, lp/ln = lokale positie/normaal van de wond, k = sterkte 0..1.5
   */
  artery(owner, part, lp, ln, k = 1) {
    if (this.level <= 0) return;
    if (this.spurts.filter((s) => s.owner === owner).length >= 3) { const s = this.spurts.find((x) => x.owner === owner); s.k = Math.min(1.6, s.k + k * 0.5); return; }
    this.spurts.push({ owner, g: part.g, lp: lp.clone(), ln: ln.clone().normalize(), k: k * (this.level >= 2 ? 1 : 0.5), ph: Math.random(), acc: 0, stop: 0, age: 0, wob: rand(0, 6) });
  }
  /** Hartslag (slagen/min) en druk van de eigenaar: adrenaline hoog, zakt mee met bloedverlies; na de dood nog enkele zwakke slagen. */
  heart(s, dt) {
    const o = s.owner, hp = Math.max(0, o.hp ?? 100);
    if (hp <= 0 || o.h?.dead) { s.stop += dt; return { bpm: Math.max(28, 120 - s.stop * 18), p: Math.max(0, 0.7 - s.stop * 0.14) }; }
    return { bpm: 95 + 75 * clamp(1 - hp / 100, 0, 1) * (hp > 25 ? 1 : 0.7), p: clamp(0.35 + hp / 110, 0.25, 1) };
  }
  /** Bloed trekt in kleding/huid rond de wond (shader op gekloonde materialen van deze humanoid). */
  soak(h, part, lp, r0 = 0.03, target = 0.12) {
    if (this.level <= 0 || !h) return;
    if (!h.soak) {
      const U = { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, -99, 0, 0)) }, clones = new Map();
      for (const pr of Object.values(h.parts)) pr.g.traverse((o) => {
        if (!o.isMesh || o === pr.hit || !o.material?.isMeshStandardMaterial) return;
        let c = clones.get(o.material); if (!c) { c = soakMat(o.material, U); clones.set(o.material, c); } o.material = c;
      });
      h.soak = { U, list: [], clones }; this.soaked.add(h);
    }
    const L = h.soak.list;
    const near = L.find((x) => x.g === part.g && x.lp.distanceTo(lp) < 0.08);
    if (near) { near.target = Math.min(0.42, near.target + target * 0.4); return; }
    if (L.length >= 8) L.shift();
    L.push({ g: part.g, lp: lp.clone(), r: r0, target, w: new THREE.Vector3() });
  }

  // ---------------------------------------------------------------- treffers
  /**
   * Kogel raakt een lichaamsdeel. o = { part (humanoid part {g, hit}), point, dir, energy (J), head, exit (bool) }
   * Geeft het uittreepunt terug (of null).
   */
  bulletHit(o) {
    const L = this.level, dir = o.dir.clone().normalize();
    if (L <= 0) { G.fx.burst('flesh', o.point, dir.clone().negate(), 6); return null; }
    const E = clamp(o.energy / 1500, 0.15, 2.5);
    // back-spatter: fijne nevel en een paar druppels terug naar de schutter
    for (let i = 0; i < 6 + E * 6; i++) G.fx.smoke.add({ pos: o.point, vel: dir.clone().multiplyScalar(-rand(0.4, 1.6)).add(V(rand(-0.6, 0.6), rand(-0.3, 0.6), rand(-0.6, 0.6))), life: rand(0.25, 0.6), size0: 0.02, size1: rand(0.12, 0.25) * (o.head ? 1.5 : 1), color: BLOOD_LIGHT, alpha: 0.55, drag: 6, grow: 3 });
    for (let i = 0; i < 4; i++) this.drop(o.point, dir.clone().multiplyScalar(-rand(0.5, 2)).add(V(rand(-0.5, 0.5), rand(0, 1), rand(-0.5, 0.5))));
    // wonden op het lichaam
    let exitP = null;
    if (o.part) {
      this.wound(o.part, o.point, dir.clone().negate(), false, o.head);
      if (o.exit) {
        exitP = this.exitPoint(o.part.hit, o.point, dir);
        if (exitP) this.wound(o.part, exitP.p, exitP.n, true, o.head);
      }
    }
    // uittree-spray: kegel van druppels + nevel + spatten op wat erachter staat
    if (o.exit) {
      const ep = exitP ? exitP.p : o.point.clone().addScaledVector(dir, 0.2);
      const n = Math.round((16 + E * 22) * (L >= 2 ? 1 : 0.5) * (o.head ? 1.6 : 1));
      for (let i = 0; i < n; i++) this.drop(ep, dir.clone().multiplyScalar(rand(2, 7) * Math.sqrt(E)).add(V(rand(-1, 1), rand(-0.6, 1.2), rand(-1, 1)).multiplyScalar(1.4)));
      for (let i = 0; i < 5 + E * 5; i++) G.fx.smoke.add({ pos: ep, vel: dir.clone().multiplyScalar(rand(1.5, 4.5)).add(V(rand(-0.6, 0.6), rand(-0.3, 0.5), rand(-0.6, 0.6))), life: rand(0.4, 0.9), size0: 0.04, size1: rand(0.25, 0.5) * (o.head ? 1.6 : 1), color: BLOOD, alpha: 0.6, drag: 5, grow: 3, grav: 1 });
      // muur/vloer achter het doel: gerichte spat, groter naarmate de afstand groter is (waaiert uit)
      this.ray.set(ep, dir); this.ray.far = 3.5;
      const hit = this.ray.intersectObjects(G.hitMeshes.filter((m) => m.userData.static), false)[0];
      if (hit) {
        const nrm = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : dir.clone().negate();
        const along = dir.clone().projectOnPlane(nrm); const roll = Math.atan2(along.y, along.length() > 1e-3 ? along.x : 1);
        this.splat(hit.point, nrm, (0.55 + hit.distance * 0.5) * Math.sqrt(E) * (o.head ? 1.5 : 1), this.dirMats[(Math.random() * 3) | 0], hit.distance > 0.1 ? roll : rand(0, 6.28));
      }
      if (L >= 2 && (o.head || E > 1.4)) this.gibs(ep, dir, o.head ? 14 : 6);
    }
    return exitP;
  }
  /** Uittreepunt: straal van achteren terug op de hitbox. */
  exitPoint(hitbox, point, dir) {
    if (!hitbox) return null;
    this.ray.set(point.clone().addScaledVector(dir, 0.7), dir.clone().negate()); this.ray.far = 0.7;
    const h = this.ray.intersectObject(hitbox, false)[0];
    if (!h) return null;
    const n = h.face ? h.face.normal.clone().transformDirection(hitbox.matrixWorld) : dir.clone();
    return { p: h.point, n };
  }
  /** Wond-decal op het lichaamsdeel + bloedstreep die naar beneden groeit. */
  wound(part, point, normal, exit, head) {
    const g = part.g, L = this.level;
    const m = new THREE.Mesh(this.geo, this.woundMats[exit ? 1 : 0]);
    const s = (exit ? rand(0.07, 0.11) : rand(0.035, 0.05)) * (head ? 1.3 : 1);
    m.scale.setScalar(s); m.position.copy(point).addScaledVector(normal, 0.004); m.lookAt(point.clone().add(normal)); m.rotateZ(rand(0, 6.28));
    G.scene.add(m); g.attach(m);
    if (L >= 2) { // streep: bovenkant op de wond, loopt langs het oppervlak omlaag (zwaartekracht op het moment van de treffer)
      const down = V(0, -1, 0).projectOnPlane(normal); if (down.lengthSq() < 0.05) return; down.normalize();
      const up = down.clone().negate(), xAx = up.clone().cross(normal).normalize();
      const st = new THREE.Mesh(this.geo, this.streakMat);
      st.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAx, up, normal));
      st.position.copy(point).addScaledVector(normal, 0.005); st.scale.set(0.022, 0.001, 1);
      G.scene.add(st); g.attach(st);
      const localDown = down.clone().applyQuaternion(g.getWorldQuaternion(new THREE.Quaternion()).invert());
      (this.streaks ||= []).push({ m: st, len: rand(0.12, exit ? 0.35 : 0.22), t: 0, dir: localDown, base: st.position.clone(), dur: rand(3, 6) });
    }
  }
  /** Weefsel- en botsplinters. */
  gibs(p, dir, n) {
    for (let i = 0; i < n; i++) {
      const bone = Math.random() < 0.3, v = dir.clone().multiplyScalar(rand(1.5, 5)).add(V(rand(-1.5, 1.5), rand(0, 2.5), rand(-1.5, 1.5)));
      G.fx.norm.add({ pos: p, vel: v, life: rand(1.5, 3), size0: bone ? rand(0.012, 0.022) : rand(0.015, 0.035), color: bone ? BONE : TISSUE, grav: 9.8, drag: 0.4, bounce: true });
      if (!bone) this.drop(p, v.multiplyScalar(0.9));
    }
  }
  /** Explosie-slachtoffer: grote spatten rondom + plas. */
  blast(p, dir) {
    if (this.level <= 0) return;
    for (let i = 0; i < 40; i++) this.drop(p, V(rand(-4, 4), rand(1, 5), rand(-4, 4)).addScaledVector(dir, 3));
    if (this.level >= 2) this.gibs(p, dir, 18);
    for (let i = 0; i < 5; i++) { const q = p.clone().add(V(rand(-1.5, 1.5), 0, rand(-1.5, 1.5))); this.splat(V(q.x, this.floorY(V(q.x, p.y, q.z)), q.z), V(0, 1, 0), rand(0.4, 0.9)); }
  }

  // ---------------------------------------------------------------- bloeden
  /** Registreer een bloedende bron. getPos() → wereldpositie van de wond; rate in druppels/s. */
  bleed(owner, getPos, rate) {
    if (this.level <= 0) return;
    const b = this.bleeders.find((x) => x.owner === owner);
    if (b) { b.rate = Math.min(24, b.rate + rate); b.srcs.push(getPos); return; }
    this.bleeders.push({ owner, srcs: [getPos], rate, acc: 0, still: 0, last: null, poolT: 0 });
  }
  stopBleeding(owner) { this.bleeders = this.bleeders.filter((b) => b.owner !== owner); this.spurts = this.spurts.filter((s) => s.owner !== owner); if (owner?.h) this.soaked.delete(owner.h); }

  // ---------------------------------------------------------------- speler
  playerHit(dmg, head) {
    if (this.level <= 0) return;
    const el = this.screen ||= this.makeScreen(); const x = el.getContext('2d'), w = el.width, h = el.height;
    const n = Math.round(clamp(dmg / 6, 2, 9) * (head ? 1.6 : 1));
    for (let i = 0; i < n; i++) {
      const side = Math.random() < 0.5 ? 0 : 1, px = side ? (Math.random() < 0.5 ? rand(0, w * 0.22) : rand(w * 0.78, w)) : rand(0, w), py = side ? rand(0, h) : (Math.random() < 0.6 ? rand(h * 0.75, h) : rand(0, h * 0.18));
      const r = rand(6, 22) * (head ? 1.4 : 1);
      x.fillStyle = `rgba(${90 + Math.random() * 40 | 0},0,0,${rand(0.55, 0.85)})`; blob(x, px, py, r, 0.6, 14);
      if (Math.random() < 0.6) { x.fillRect(px - r * 0.18, py, r * 0.36, rand(r, r * 4)); x.beginPath(); x.arc(px, py + r * 3, r * 0.3, 0, 7); x.fill(); } // druppel loopt omlaag
    }
    this.screenA = 1;
  }
  makeScreen() {
    const c = document.createElement('canvas'); c.width = 480; c.height = 270; c.className = 'hud'; c.id = 'bloodscreen';
    Object.assign(c.style, { inset: '0', width: '100%', height: '100%', mixBlendMode: 'multiply', opacity: 0 }); document.body.appendChild(c); return c;
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    // druppels: ballistisch, landen als spatje (of maken een bestaande plas groter)
    let k = 0;
    for (const d of this.drops) {
      d.v.y -= 9.81 * dt; d.v.multiplyScalar(Math.exp(-0.6 * dt)); d.p.addScaledVector(d.v, dt);
      if (d.p.y <= d.floor + 0.004) {
        d.dead = true;
        // in een plas: die wordt groter (bloed blijft stromen en loopt uit als water)
        const pl = this.pools.find((q) => Math.hypot(q.m.position.x - d.p.x, q.m.position.z - d.p.z) < q.r * 1.05 && Math.abs(q.m.position.y - d.floor) < 0.15);
        if (pl) { pl.target = Math.min(1.8, pl.target + d.size * (d.feed ? 0.06 : 0.03)); pl.rate = Math.max(pl.rate, 0.15); if (Math.random() < 0.85) continue; }
        else if (d.feed && this.level > 0 && Math.random() < 0.06) { this.pool(d.p, rand(0.08, 0.16), 3); continue; }
        if (this.level > 0 && Math.random() < 0.7) {
          const sp = Math.hypot(d.v.x, d.v.z), roll = Math.atan2(-d.v.z, d.v.x);
          this.splat(V(d.p.x, d.floor, d.p.z), V(0, 1, 0), rand(0.07, 0.16) * (1 + Math.min(1.5, sp * 0.2)), sp > 2 ? this.dirMats[(Math.random() * 3) | 0] : null, sp > 2 ? roll : rand(0, 6.28));
        }
        continue;
      }
      if (k < MAXD) {
        this.dp[k * 3] = d.p.x; this.dp[k * 3 + 1] = d.p.y; this.dp[k * 3 + 2] = d.p.z; this.ds[k] = d.size;
        const tl = Math.min(0.03, 0.12 / (Math.hypot(d.v.x, d.v.y, d.v.z) + 1e-3)) ; // spoor ≈ 1 frame bewegingsonscherpte
        const j = k * 6; this.dl[j] = d.p.x; this.dl[j + 1] = d.p.y; this.dl[j + 2] = d.p.z; this.dl[j + 3] = d.p.x - d.v.x * tl * 1.6; this.dl[j + 4] = d.p.y - d.v.y * tl * 1.6; this.dl[j + 5] = d.p.z - d.v.z * tl * 1.6;
        k++;
      }
    }
    this.drops = this.drops.filter((d) => !d.dead);
    const dg = this.dropPts.geometry; dg.setDrawRange(0, k); dg.attributes.position.needsUpdate = true; dg.attributes.aSize.needsUpdate = true;
    this.dropLines.geometry.setDrawRange(0, k * 2); this.dropLines.geometry.attributes.position.needsUpdate = true;
    if (G.renderer && G.camera) this.dropMat.uniforms.uScale.value = G.renderer.domElement.height * 0.5 * G.camera.projectionMatrix.elements[5];
    // slagaderstralen: systole = krachtige stoot, diastole = zwak doorlopen
    this.spurts = this.spurts.filter((s) => {
      if (!s.g.parent) return false;
      const hb = this.heart(s, dt); s.age += dt; s.ph += (hb.bpm / 60) * dt; const f = s.ph % 1;
      const pulse = f < 0.28 ? Math.pow(Math.sin((f / 0.28) * Math.PI), 1.5) : 0.08 * (1 - (f - 0.28) / 0.72);
      const k = s.k * hb.p * Math.exp(-s.age / 70); if (k < 0.03 && hb.p <= 0) return false;
      const wp = s.g.localToWorld(tv.copy(s.lp)), q = s.g.getWorldQuaternion(tq), n = tn.copy(s.ln).applyQuaternion(q);
      s.acc += (12 + 280 * pulse) * k * dt;
      const sp0 = (0.6 + 4.2 * pulse) * Math.sqrt(k);
      while (s.acc >= 1) {
        s.acc -= 1;
        const wob = Math.sin(G.time * 7 + s.wob) * 0.12, v = n.clone().multiplyScalar(sp0 * rand(0.85, 1.1)).add(V(rand(-0.18, 0.18) + wob, rand(-0.1, 0.25), rand(-0.18, 0.18) - wob));
        this.drop(wp.clone().addScaledVector(n, 0.01).add(V(rand(-0.008, 0.008), rand(-0.008, 0.008), rand(-0.008, 0.008))), v, pulse > 0.3 ? rand(0.02, 0.04) : rand(0.01, 0.02), true);
      }
      return true;
    });
    // doorweekte kleding: vlek groeit, positie volgt het lichaamsdeel
    for (const h of this.soaked) {
      if (!h.parts.torso.g.parent) { this.soaked.delete(h); continue; }
      const L = h.soak.list, U = h.soak.U.value;
      for (let i = 0; i < 8; i++) {
        const x = L[i]; if (!x) { U[i].w = 0; continue; }
        if (x.r < x.target) x.r += (x.target - x.r) * (1 - Math.exp(-dt / 9)) + dt * 0.0015;
        x.g.localToWorld(x.w.copy(x.lp)); U[i].set(x.w.x, x.w.y, x.w.z, x.r);
      }
    }
    // bloedstrepen groeien langzaam (vers bloed loopt omlaag)
    for (const s of this.streaks || []) if (s.t < 1) { s.t = Math.min(1, s.t + dt / s.dur); const l = s.len * Math.sqrt(s.t); s.m.scale.y = l; s.m.position.copy(s.base).addScaledVector(s.dir, l * 0.5); }
    if (this.streaks && this.streaks.length > 300) this.streaks = this.streaks.filter((s) => s.t < 1 && s.m.parent);
    // plassen lopen uit (eerst snel, dan trager — vloeistof die zich verspreidt)
    for (const p of this.pools) if (p.r < p.target) { p.r += (p.target - p.r) * (1 - Math.exp(-p.rate * 2.2 * dt)) + dt * 0.002; p.m.scale.set(p.r * 2 * p.stretch, p.r * 2, 1); }
    // bloedende bronnen: druppels, spoor bij lopen, plas bij stilstaan
    for (const b of this.bleeders) {
      b.acc += b.rate * dt;
      const p0 = b.srcs[0]?.(); if (!p0) continue;
      const moved = b.last ? Math.hypot(p0.x - b.last.x, p0.z - b.last.z) : 0; b.last = p0.clone();
      b.still = moved < 0.01 ? b.still + dt : 0;
      while (b.acc >= 1) {
        b.acc -= 1; const src = b.srcs[(Math.random() * b.srcs.length) | 0](); if (!src) break;
        this.drop(src, V(rand(-0.15, 0.15), rand(-0.3, 0), rand(-0.15, 0.15)));
      }
      if (b.still > 1.2) { b.poolT -= dt; if (b.poolT <= 0) { b.poolT = 2.5; this.pool(p0, clamp(0.12 + b.rate * 0.05, 0.12, 0.9), 14); } }
    }
    // schermbloed vervaagt
    if (this.screen) {
      this.screenA = Math.max(0, (this.screenA || 0) - dt * 0.35); this.screen.style.opacity = Math.min(1, this.screenA * 1.4);
      if (this.screenA <= 0 && !this.cleared) { this.screen.getContext('2d').clearRect(0, 0, 480, 270); this.cleared = true; } else if (this.screenA > 0) this.cleared = false;
    }
  }
  clear() {
    for (const m of this.splats) G.scene.remove(m); for (const p of this.pools) G.scene.remove(p.m);
    this.splats = []; this.pools = []; this.drops = []; this.bleeders = []; this.spurts = [];
  }
}
