// fx.js — visuele effecten: gepoolde GPU-particles (met rotatie en rook-/vuurtextuur), vonken als bewegingsonscherpe
// strepen, decals (kogelgaten), lichtflitsen, explosies (vuurbal, rookkolom, stofring, schokgolf), vuur, rook, vloeistof.
import * as THREE from 'three';
import { G, rand, clamp, MATS } from './core.js';
import { holeTex, softDot, smokeTex, fireTex } from './textures.js';

const VS = `attribute float size; attribute float alpha; attribute float rot; attribute vec3 color; varying float vA; varying vec3 vC; varying float vR;
uniform float scale; void main(){ vA=alpha; vC=color; vR=rot; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*scale/max(0.05,-mv.z); gl_Position=projectionMatrix*mv; }`;
// sprite draait per particle (rook en vuur lijken zo nooit op herhaalde stempels)
const FS = `uniform sampler2D map; varying float vA; varying vec3 vC; varying float vR; void main(){
  vec2 p=gl_PointCoord-0.5; float c=cos(vR), s=sin(vR); p=vec2(c*p.x-s*p.y, s*p.x+c*p.y)+0.5;
  vec4 t=texture2D(map,p); gl_FragColor=vec4(vC*t.rgb,t.a*vA); if(gl_FragColor.a<0.004) discard; }`;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

class ParticleSystem {
  constructor(max, blending, tex = softDot(), order = 5) {
    this.max = max; this.ps = [];
    const g = this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.rot = new Float32Array(max);
    const attr = (n, a, k) => g.setAttribute(n, new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage));
    attr('position', this.pos, 3); attr('color', this.col, 3); attr('size', this.size, 1); attr('alpha', this.alpha, 1); attr('rot', this.rot, 1);
    this.mat = new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, scale: { value: 600 } }, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = order;
  }
  /** o: {pos, vel, life, size0, size1, color, alpha, drag, grav, fadeIn, bounce, spin, grow} */
  add(o) {
    if (this.ps.length >= this.max) this.ps.shift();
    this.ps.push({ p: o.pos.clone(), v: o.vel ? o.vel.clone() : new THREE.Vector3(), age: 0, life: o.life || 1, s0: o.size0 ?? 0.1, s1: o.size1 ?? o.size0 ?? 0.1, c: o.color || [1, 1, 1], a: o.alpha ?? 1, drag: o.drag ?? 0, grav: o.grav ?? 0, fadeIn: o.fadeIn || 0, bounce: o.bounce, r: rand(0, 6.283), spin: o.spin ?? rand(-0.8, 0.8), grow: o.grow || 1 });
  }
  update(dt) {
    let k = 0;
    for (const q of this.ps) {
      q.age += dt; if (q.age >= q.life) continue;
      q.v.y -= q.grav * dt; q.v.multiplyScalar(Math.exp(-q.drag * dt)); q.p.addScaledVector(q.v, dt); q.r += q.spin * dt;
      if (q.bounce && q.p.y < 0.01) { q.p.y = 0.01; q.v.y *= -0.3; q.v.x *= 0.6; q.v.z *= 0.6; }
      const t = q.age / q.life, tg = q.grow === 1 ? t : 1 - Math.pow(1 - t, q.grow); // grow>1: snel uitzetten, dan vertragen (rook)
      this.pos[k * 3] = q.p.x; this.pos[k * 3 + 1] = q.p.y; this.pos[k * 3 + 2] = q.p.z;
      this.col[k * 3] = q.c[0]; this.col[k * 3 + 1] = q.c[1]; this.col[k * 3 + 2] = q.c[2];
      this.size[k] = q.s0 + (q.s1 - q.s0) * tg; this.rot[k] = q.r;
      this.alpha[k] = q.a * (1 - t) * (q.fadeIn ? clamp(q.age / q.fadeIn, 0, 1) : 1);
      k++;
    }
    if (k < this.ps.length) this.ps = this.ps.filter((q) => q.age < q.life);
    this.geo.setDrawRange(0, k);
    for (const a of ['position', 'color', 'size', 'alpha', 'rot']) this.geo.attributes[a].needsUpdate = true;
  }
}

/** Vonken/gloeiende brokjes als lijnstukjes langs hun snelheid (bewegingsonscherpte) — veel echter dan stipjes. */
class Streaks {
  constructor(max) {
    this.max = max; this.ps = [];
    this.pos = new Float32Array(max * 6); this.col = new Float32Array(max * 6);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.lines.frustumCulled = false; this.lines.renderOrder = 6;
  }
  /** o: {pos, vel, life, color, len (s aan bewegingsonscherpte), grav, drag, bounce} */
  add(o) { if (this.ps.length >= this.max) this.ps.shift(); this.ps.push({ p: o.pos.clone(), v: o.vel.clone(), age: 0, life: o.life || 0.4, c: o.color || [1, 0.7, 0.3], len: o.len ?? 0.025, grav: o.grav ?? 9.8, drag: o.drag ?? 0.5, bounce: o.bounce ?? true }); }
  update(dt) {
    let k = 0;
    for (const q of this.ps) {
      q.age += dt; if (q.age >= q.life) continue;
      q.v.y -= q.grav * dt; q.v.multiplyScalar(Math.exp(-q.drag * dt)); q.p.addScaledVector(q.v, dt);
      if (q.bounce && q.p.y < 0.01) { q.p.y = 0.01; q.v.y *= -0.35; q.v.x *= 0.5; q.v.z *= 0.5; }
      const f = Math.pow(1 - q.age / q.life, 1.5), o = k * 6;
      this.pos[o] = q.p.x; this.pos[o + 1] = q.p.y; this.pos[o + 2] = q.p.z;
      this.pos[o + 3] = q.p.x - q.v.x * q.len; this.pos[o + 4] = q.p.y - q.v.y * q.len; this.pos[o + 5] = q.p.z - q.v.z * q.len;
      for (let j = 0; j < 3; j++) { this.col[o + j] = q.c[j] * f; this.col[o + 3 + j] = q.c[j] * f * 0.15; } // staart vervaagt
      k++;
    }
    if (k < this.ps.length) this.ps = this.ps.filter((q) => q.age < q.life);
    this.geo.setDrawRange(0, k * 2);
    this.geo.attributes.position.needsUpdate = this.geo.attributes.color.needsUpdate = true;
  }
}

export class FX {
  constructor() {
    this.add = new ParticleSystem(3000, THREE.AdditiveBlending, softDot(), 6);   // gloed, flitsen, glas
    this.norm = new ParticleSystem(4000, THREE.NormalBlending, softDot(), 5);    // vaste brokjes, druppels
    this.smoke = new ParticleSystem(2500, THREE.NormalBlending, smokeTex(), 4);  // rook, stof, gruiswolkjes
    this.fireP = new ParticleSystem(1200, THREE.AdditiveBlending, fireTex(), 6); // vuur en vuurballen
    this.sparks = new Streaks(1500);
    G.scene.add(this.add.points, this.norm.points, this.smoke.points, this.fireP.points, this.sparks.lines);
    this.decals = []; this.maxDecals = 260;
    this.decalGeo = new THREE.PlaneGeometry(1, 1);
    this.decalMats = {};
    this.lights = [];
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xffaa55, 0, 12, 2); l.userData.until = 0; G.scene.add(l); this.lights.push(l); }
    this.paths = []; this.smokes = []; this.rings = [];
  }
  setScale(h) { for (const s of [this.add, this.norm, this.smoke, this.fireP]) s.mat.uniforms.scale.value = h * 0.55; }
  flashLight(pos, color, intensity, dist, dur) {
    const l = this.lights.reduce((a, b) => (a.userData.until < b.userData.until ? a : b));
    l.position.copy(pos); l.color.setHex(color); l.intensity = intensity; l.distance = dist; l.userData.i0 = intensity; l.userData.t0 = G.time; l.userData.until = G.time + dur;
  }
  /** Inslag-effect per materiaal. Opbouw zoals in echte high-speed-opnames: een snelle "jet" langs de normaal,
   *  een trager uitdijend wolkje, en brokjes die vallen en stuiteren. */
  burst(kind, pos, n, count = 12) {
    const N = n.clone().normalize();
    const around = (spread, sp) => N.clone().add(V(rand(-spread, spread), rand(-spread, spread), rand(-spread, spread))).normalize().multiplyScalar(sp);
    const tint = (c, j = 0.06) => { const f = 1 + rand(-j, j); return [c[0] * f, c[1] * f, c[2] * f]; };
    const jet = (c, n2, sp, size, a = 0.6) => { for (let i = 0; i < n2; i++) this.smoke.add({ pos, vel: around(0.25, rand(sp * 0.5, sp)), life: rand(0.35, 0.8), size0: size * 0.3, size1: size, color: tint(c), alpha: a, drag: 7, grow: 3 }); };
    const puff = (c, n2, size, a = 0.5, life = 1.6) => { for (let i = 0; i < n2; i++) this.smoke.add({ pos: pos.clone().addScaledVector(N, 0.05), vel: around(0.9, rand(0.3, 1.2)), life: rand(life * 0.6, life), size0: size * 0.25, size1: size * rand(0.8, 1.3), color: tint(c), alpha: a, drag: 2.5, grav: -0.15, grow: 2.5 }); };
    const chunks = (c, n2, sp, size = 0.02) => { for (let i = 0; i < n2; i++) this.norm.add({ pos, vel: around(1, rand(sp * 0.4, sp)), life: rand(0.6, 1.4), size0: size * rand(0.6, 1.4), color: tint(c, 0.15), grav: 9.8, drag: 0.3, bounce: true }); };
    switch (kind) {
      case 'sparks':
        for (let i = 0; i < count * 1.5; i++) this.sparks.add({ pos, vel: around(1.1, rand(4, 14)), life: rand(0.15, 0.6), color: [1, rand(0.55, 0.85), rand(0.2, 0.4)], len: rand(0.015, 0.03) });
        this.add.add({ pos, life: 0.05, size0: 0.4, size1: 0.12, color: [1, 0.9, 0.7] });
        puff([0.5, 0.5, 0.5], 1, 0.3, 0.25, 0.8);
        this.flashLight(pos, 0xffcc88, 2.5, 4, 0.05);
        break;
      case 'splinter':
        chunks([0.55, 0.38, 0.2], count, 6, 0.035);
        jet([0.62, 0.5, 0.36], 3, 4, 0.35, 0.45); puff([0.6, 0.5, 0.38], 2, 0.45, 0.35);
        break;
      case 'dust':
        jet([0.66, 0.65, 0.62], 4 + count / 4, 7, 0.45, 0.6); puff([0.64, 0.63, 0.6], 3 + count / 6, 0.8, 0.45, 2.2);
        chunks([0.42, 0.42, 0.4], count / 2 + 2, 6, 0.025);
        break;
      case 'plaster':
        jet([0.93, 0.92, 0.89], 4, 6, 0.5, 0.7); puff([0.92, 0.91, 0.88], 4, 0.9, 0.6, 2.4);
        chunks([0.85, 0.84, 0.8], count / 2, 4, 0.03);
        break;
      case 'glass':
        for (let i = 0; i < count; i++) this.add.add({ pos, vel: around(1, rand(1, 6)), life: rand(0.4, 1.0), size0: rand(0.015, 0.035), color: [0.7, 0.85, 0.9], alpha: 0.8, grav: 9.8, bounce: true });
        puff([0.9, 0.95, 0.97], 1, 0.3, 0.2, 0.6);
        break;
      case 'sand':
        // zand: hoge pluim omhoog + korrels die terugregenen
        for (let i = 0; i < 5; i++) this.smoke.add({ pos, vel: V(rand(-0.6, 0.6), rand(2.5, 5.5), rand(-0.6, 0.6)).addScaledVector(N, 1.5), life: rand(0.8, 1.6), size0: 0.12, size1: rand(0.5, 0.9), color: tint([0.74, 0.64, 0.44]), alpha: 0.6, drag: 3, grav: 1.5, grow: 2 });
        puff([0.72, 0.62, 0.42], 3, 0.7, 0.45, 1.8);
        for (let i = 0; i < count * 1.5; i++) this.norm.add({ pos, vel: around(0.6, rand(2, 6)).add(V(0, 2, 0)), life: rand(0.5, 1.1), size0: 0.015, color: [0.6, 0.5, 0.35], grav: 9.8, bounce: true });
        break;
      case 'flesh':
        jet([0.78, 0.62, 0.46], 3, 3, 0.25, 0.5); chunks([0.7, 0.55, 0.4], 4, 2, 0.02);
        break;
    }
  }
  /** Kogelgat: decal op het oppervlak; bij dynamische objecten als kind, zodat hij meebeweegt. */
  decal(mesh, point, normal, mat, size = 0.06) {
    const kind = mat === 'glass' ? 'glass' : mat === 'steel' ? 'steel' : mat === 'wood' ? 'wood' : mat === 'drywall' || mat === 'cardboard' ? 'drywall' : 'concrete';
    if (mat === 'flesh' || mat === 'rubber') return;
    let m = this.decalMats[kind];
    if (!m) m = this.decalMats[kind] = new THREE.MeshBasicMaterial({ map: holeTex(kind), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, side: THREE.DoubleSide });
    const d = this.decals.length >= this.maxDecals ? this.decals.shift() : new THREE.Mesh(this.decalGeo, m);
    d.material = m; if (d.parent) d.parent.remove(d);
    const s = (kind === 'glass' ? size * 3 : size) * rand(0.85, 1.2);
    d.scale.set(s, s, s);
    d.position.copy(point).addScaledVector(normal, 0.002);
    d.lookAt(point.clone().add(normal)); d.rotateZ(rand(0, 6.28));
    G.scene.add(d);
    if (mesh && !mesh.userData.static) mesh.attach(d);
    this.decals.push(d);
  }
  scorch(pos) {
    const m = this.scorchMat ||= new THREE.MeshBasicMaterial({ map: smokeTex(), color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    if (pos.y > 1.5) return;
    const d = new THREE.Mesh(this.decalGeo, m); d.rotation.x = -Math.PI / 2; d.rotation.z = rand(0, 6.28); d.position.set(pos.x, 0.01, pos.z); d.scale.setScalar(rand(3.2, 4));
    G.scene.add(d); this.decals.push(d); if (this.decals.length > this.maxDecals) { const o = this.decals.shift(); o.parent?.remove(o); }
  }
  clearDecals() { for (const d of this.decals) d.parent?.remove(d); this.decals = []; for (const p of this.paths) G.scene.remove(p); this.paths = []; this.smokes = []; }
  /** Mondingseffect in de wereld: kruitrook (lagere snelheid, lang blijven hangen), onverbrand kruit als vonkjes, lichtflits. */
  muzzle(pos, dir, big = 1) {
    const side = V(-dir.z, 0, dir.x).normalize();
    for (let i = 0; i < 2 + big * 2; i++) this.smoke.add({ pos, vel: dir.clone().multiplyScalar(rand(1.5, 5) * big).addScaledVector(side, rand(-0.8, 0.8)).add(V(0, rand(0, 0.5), 0)), life: rand(0.8, 1.8), size0: 0.04 * big, size1: rand(0.35, 0.6) * big, color: [0.78, 0.78, 0.76], alpha: 0.22, drag: 4, grav: -0.35, grow: 3 });
    // zijwaartse rookpluimpjes uit de flash hider / mondingsrem
    for (const s of [-1, 1]) this.smoke.add({ pos, vel: side.clone().multiplyScalar(s * rand(1, 2.5)), life: rand(0.5, 0.9), size0: 0.03, size1: 0.25 * big, color: [0.8, 0.8, 0.78], alpha: 0.18, drag: 5, grow: 3 });
    for (let i = 0; i < 3 * big; i++) this.sparks.add({ pos, vel: dir.clone().multiplyScalar(rand(15, 35)).add(V(rand(-1.5, 1.5), rand(-1.5, 1.5), rand(-1.5, 1.5))), life: rand(0.04, 0.12), color: [1, 0.7, 0.35], len: 0.012, grav: 0, drag: 2, bounce: false });
    this.flashLight(pos, 0xffb060, 3.5 * big, 8, 0.05);
  }
  barrelSmoke(pos) { this.smoke.add({ pos, vel: V(rand(-0.05, 0.05), rand(0.25, 0.5), rand(-0.05, 0.05)), life: rand(1.2, 2.2), size0: 0.02, size1: 0.16, color: [0.86, 0.86, 0.86], alpha: 0.2, drag: 1, fadeIn: 0.2, spin: rand(-1.5, 1.5) }); }
  /** Explosie: flits, vuurbal, schokgolf-ring, stofring over de grond, rookkolom, aarde-ejecta, gloeiende scherven. */
  explosion(pos, power = 1) {
    const p = pos.clone(); p.y = Math.max(p.y, 0.15);
    const ground = p.y < 1.2;
    this.flashLight(p, 0xffa040, 40 * power, 35, 0.4);
    this.add.add({ pos: p, life: 0.08, size0: 7 * power, size1: 9 * power, color: [1, 0.95, 0.85] });
    for (let i = 0; i < 26 * power; i++) { const v = V(rand(-1, 1), rand(-0.1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(2, 8) * power); this.fireP.add({ pos: p, vel: v, life: rand(0.3, 0.7), size0: rand(0.8, 1.4) * power, size1: rand(2.5, 4) * power, color: [1, rand(0.7, 0.9), rand(0.5, 0.7)], drag: 6, grav: -2, grow: 2.5, spin: rand(-2, 2) }); }
    for (let i = 0; i < 40 * power; i++) { const v = V(rand(-1, 1), rand(0.2, 1.5), rand(-1, 1)).normalize().multiplyScalar(rand(1, 5) * power); const sh = rand(0.13, 0.24); this.smoke.add({ pos: p.clone().add(V(rand(-0.5, 0.5), rand(0, 0.6), rand(-0.5, 0.5))), vel: v, life: rand(4, 8), size0: 1.0 * power, size1: rand(4, 7) * power, color: [sh, sh * 0.95, sh * 0.9], alpha: 0.75, drag: 1.6, grav: -0.5, fadeIn: 0.12, grow: 2.5 }); }
    if (ground) {
      for (let i = 0; i < 30; i++) { const a = (i / 30) * 6.283 + rand(-0.1, 0.1); this.smoke.add({ pos: V(p.x, 0.25, p.z), vel: V(Math.cos(a), 0.06, Math.sin(a)).multiplyScalar(rand(8, 15) * Math.sqrt(power)), life: rand(1.8, 3.2), size0: 0.6, size1: rand(2.5, 4), color: [0.58, 0.53, 0.45], alpha: 0.5, drag: 3.2, grow: 2 }); }
      for (let i = 0; i < 70 * power; i++) { const v = V(rand(-1, 1), rand(0.6, 2), rand(-1, 1)).normalize().multiplyScalar(rand(4, 14) * power); this.norm.add({ pos: p, vel: v, life: rand(1, 2.5), size0: rand(0.03, 0.08), color: [0.3, 0.26, 0.2], grav: 9.8, drag: 0.4, bounce: true }); }
    }
    for (let i = 0; i < 80; i++) { const v = V(rand(-1, 1), rand(-0.1, 1.2), rand(-1, 1)).normalize().multiplyScalar(rand(10, 35)); this.sparks.add({ pos: p, vel: v, life: rand(0.3, 1.4), color: [1, rand(0.5, 0.75), 0.25], len: 0.02, grav: 9.8, drag: 0.8 }); }
    // schokgolf: snel uitdijende, vervagende ring
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    ring.position.set(p.x, ground ? 0.05 : p.y, p.z); if (ground) ring.rotation.x = -Math.PI / 2; else ring.lookAt(G.camera.position);
    G.scene.add(ring); this.rings.push({ m: ring, t0: G.time, r: 10 * Math.sqrt(power) });
  }
  fire(pos, s = 1) {
    this.fireP.add({ pos, vel: V(rand(-0.3, 0.3), rand(1, 2.5), rand(-0.3, 0.3)), life: rand(0.3, 0.7), size0: 0.5 * s, size1: 0.1, color: [1, rand(0.6, 0.85), 0.45], drag: 1, spin: rand(-3, 3) });
    if (Math.random() < 0.3) this.smoke.add({ pos: pos.clone().add(V(0, 0.6, 0)), vel: V(rand(-0.2, 0.2), rand(1, 2), rand(-0.2, 0.2)), life: rand(1.5, 3), size0: 0.3, size1: 1.6 * s, color: [0.13, 0.12, 0.11], alpha: 0.45, drag: 0.8, fadeIn: 0.2, grow: 2 });
    if (Math.random() < 0.08) this.sparks.add({ pos, vel: V(rand(-0.5, 0.5), rand(2, 4), rand(-0.5, 0.5)), life: rand(0.5, 1.2), color: [1, 0.6, 0.2], len: 0.03, grav: -1, drag: 0.5, bounce: false });
  }
  liquid(pos, n) { this.norm.add({ pos, vel: n.clone().multiplyScalar(rand(1.2, 2)).add(V(rand(-0.1, 0.1), 0, rand(-0.1, 0.1))), life: 0.8, size0: 0.025, size1: 0.04, color: [0.25, 0.22, 0.12], alpha: 0.9, grav: 9.8, bounce: true }); }
  smokeCloud(pos, dur = 16) { this.smokes.push({ pos: pos.clone(), until: G.time + dur, t0: G.time }); }
  rocketTrail(pos, dir) {
    this.fireP.add({ pos, vel: dir.clone().multiplyScalar(-4), life: 0.1, size0: 0.35, size1: 0.08, color: [1, 0.85, 0.6] });
    this.smoke.add({ pos, vel: V(rand(-0.3, 0.3), rand(0, 0.4), rand(-0.3, 0.3)), life: rand(2.5, 4), size0: 0.15, size1: rand(0.9, 1.4), color: [0.85, 0.85, 0.83], alpha: 0.5, drag: 1.2, fadeIn: 0.05, grow: 2.5 });
  }
  path(points, color) {
    const g = new THREE.BufferGeometry().setFromPoints(points); const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color }));
    G.scene.add(l); this.paths.push(l); if (this.paths.length > 60) { const o = this.paths.shift(); G.scene.remove(o); o.geometry.dispose(); }
  }
  update(dt) {
    this.add.update(dt); this.norm.update(dt); this.smoke.update(dt); this.fireP.update(dt); this.sparks.update(dt);
    for (const l of this.lights) { if (G.time >= l.userData.until) l.intensity = 0; else l.intensity = l.userData.i0 * (1 - (G.time - l.userData.t0) / (l.userData.until - l.userData.t0)); }
    for (const s of this.smokes) if (G.time < s.until) for (let i = 0; i < 2; i++) {
      const age = G.time - s.t0;
      this.smoke.add({ pos: s.pos.clone().add(V(rand(-0.3, 0.3), 0.2, rand(-0.3, 0.3))), vel: V(rand(-1, 1), rand(0.2, 0.9), rand(-1, 1)).multiplyScalar(age < 2 ? 2.5 : 1.2), life: rand(6, 9), size0: 0.8, size1: rand(4.5, 6.5), color: [0.82, 0.83, 0.85], alpha: 0.55, drag: 0.6, fadeIn: 0.4, grow: 2 });
    }
    this.smokes = this.smokes.filter((s) => G.time < s.until);
    for (const r of this.rings) {
      const u = (G.time - r.t0) / 0.35;
      if (u >= 1) { G.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); r.done = true; continue; }
      r.m.scale.setScalar(0.5 + r.r * Math.sqrt(u)); r.m.material.opacity = 0.35 * (1 - u);
    }
    this.rings = this.rings.filter((r) => !r.done);
  }
}
export { MATS };
