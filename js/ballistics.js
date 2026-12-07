// ballistics.js — projectielen met reistijd, zwaartekracht, luchtweerstand, penetratie, ricochet, energie-falloff en impulsen.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { G, MATS, rand, clamp } from './core.js';

const GRAV = 9.81;
const ray = new THREE.Raycaster();
const tmpM = new THREE.Matrix4(), tmpO = new THREE.Vector3(), tmpD = new THREE.Vector3();

/** Hoek (rad) waarmee de loop omhoog moet staan zodat de kogel de vizierlijn op `range` meter kruist. */
const zeroCache = new Map();
export function zeroAngle(v0, k, range, sightH) {
  const key = `${v0}|${k}|${range}|${sightH}`; if (zeroCache.has(key)) return zeroCache.get(key);
  const yAt = (th) => {
    let x = 0, y = -sightH, vx = v0 * Math.cos(th), vy = v0 * Math.sin(th); const h = 1 / 2000;
    while (x < range) { const v = Math.hypot(vx, vy); vx -= k * v * vx * h; vy -= (GRAV + k * v * vy) * h; x += vx * h; y += vy * h; if (vx < 1) break; }
    return y;
  };
  let lo = -0.01, hi = 0.06;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (yAt(m) > 0) hi = m; else lo = m; }
  const r = (lo + hi) / 2; zeroCache.set(key, r); return r;
}

/** Uittree-afstand van een straal binnen de lokale bounding box van een mesh (slab-methode) → materiaaldikte. */
function thickness(mesh, point, dir) {
  const geo = mesh.geometry; if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox;
  tmpM.copy(mesh.matrixWorld).invert();
  tmpO.copy(point).applyMatrix4(tmpM); tmpD.copy(dir).transformDirection(tmpM);
  let tmax = Infinity;
  for (const ax of ['x', 'y', 'z']) {
    const d = tmpD[ax]; if (Math.abs(d) < 1e-8) continue;
    const t1 = (bb.min[ax] - tmpO[ax]) / d, t2 = (bb.max[ax] - tmpO[ax]) / d;
    tmax = Math.min(tmax, Math.max(t1, t2));
  }
  return clamp(isFinite(tmax) ? tmax : 0.05, 0.001, 3);
}

export class Ballistics {
  constructor() {
    this.bullets = []; this.rockets = [];
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0, -0.5);
    this.tracerMat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    this.tracerPool = [];
    for (let i = 0; i < 80; i++) { const m = new THREE.Mesh(geo, this.tracerMat); m.visible = false; m.frustumCulled = false; G.scene.add(m); this.tracerPool.push(m); }
  }
  /**
   * Vuur een kogel af.
   * o: {pos, dir, speed, mass, drag, damage, pen, impulse, weapon, tracer, pellet}
   */
  fire(o) {
    const b = {
      pos: o.pos.clone(), vel: o.dir.clone().multiplyScalar(o.speed), mass: o.mass, k: o.drag, dmg: o.damage, pen: o.pen || 1,
      impulse: o.impulse || 20, e0: 0.5 * o.mass * o.speed * o.speed, age: 0, dist: 0, start: o.pos.clone(), aim: (o.aimDir || o.dir).clone(),
      owner: o.owner || 'player', weapon: o.weapon, path: G.debug.showPaths ? [o.pos.clone()] : null, tracer: null, hits: 0, pellet: !!o.pellet, cam: !!o.cam, flyby: false,
    };
    if (o.tracer !== false) { const t = this.tracerPool.find((m) => !m.visible); if (t) { b.tracer = t; t.visible = true; t.scale.set(0, 0, 0); } }
    this.bullets.push(b);
    if (b.cam) G.player.startBulletCam(b);
    return b;
  }
  update(dt) {
    for (const b of this.bullets) {
      let remaining = dt;
      while (remaining > 0 && !b.dead) {
        const h = Math.min(remaining, 1 / 240); remaining -= h;
        this.step(b, h);
      }
      if (b.tracer) {
        const sp = b.vel.length();
        if (b.dead || b.dist < 4) b.tracer.scale.set(0, 0, 0);
        else {
          b.tracer.position.copy(b.pos); b.tracer.lookAt(b.pos.clone().add(b.vel));
          const w = clamp(0.004 + b.pos.distanceTo(G.camera.position) * 0.0016, 0.004, 0.5);
          b.tracer.scale.set(w, w, Math.min(sp * 0.02, b.dist));
        }
      }
    }
    for (const b of this.bullets) if (b.dead) { if (b.tracer) b.tracer.visible = false; if (b.path) G.fx.path(b.path, b.pellet ? 0xff8040 : 0xffff40); }
    this.bullets = this.bullets.filter((b) => !b.dead);
    this.updateRockets(dt);
  }
  step(b, h) {
    const v = b.vel.length();
    // a = g + luchtweerstand (kwadratisch): -k·|v|·v
    b.vel.x -= b.k * v * b.vel.x * h; b.vel.y -= (GRAV + b.k * v * b.vel.y) * h; b.vel.z -= b.k * v * b.vel.z * h;
    const seg = b.vel.clone().multiplyScalar(h), len = seg.length();
    b.age += h;
    if (b.age > 5 || b.pos.y < -5 || len < 1e-5) { b.dead = true; return; }
    ray.set(b.pos, seg.clone().divideScalar(len)); ray.far = len; ray.near = 0;
    let hits = ray.intersectObjects(G.hitMeshes, false);
    if (b.owner === 'enemy' && G.ai) { // vijandelijke kogels: eigen team negeren, speler-capsule testen
      hits = hits.filter((h) => !h.object.userData.enemy);
      const ph = G.ai.constructor.hitPlayer(b.pos, tmpO.copy(b.pos).add(seg));
      if (ph && (!hits.length || ph.t * len < hits[0].distance)) {
        const sp = b.vel.length(), dmg = b.dmg * Math.pow(0.5 * b.mass * sp * sp / b.e0, 0.75) * (ph.head ? 2.2 : 1);
        G.player.damage(dmg, 'vijand', b.start); G.player.shake(ph.head ? 0.5 : 0.22); G.gore?.playerHit(dmg, ph.head);
        if (dmg > 12) G.player.bleed = Math.min(3, (G.player.bleed || 0) + dmg * 0.045); // zware treffer: bloedverlies
        G.audio.impact('flesh', 0.5, ph.head ? 1.4 : 0.9); b.dead = true; return;
      }
    }
    // flyby-crack bij de speler (bijv. kogels van ricochets)
    if (!b.flyby && b.age > 0.05) { const d = G.camera.position.distanceToSquared(b.pos); if (d < 4) { b.flyby = true; G.audio.flyby(b.pos); } }
    if (hits.length) {
      const hit = hits[0];
      b.pos.copy(hit.point); b.dist += hit.distance;
      if (b.path) b.path.push(hit.point.clone());
      this.onHit(b, hit, len - hit.distance);
    } else { b.pos.add(seg); b.dist += len; if (b.path && b.path.length < 400 && Math.floor(b.age * 60) !== Math.floor((b.age - h) * 60)) b.path.push(b.pos.clone()); }
  }
  onHit(b, hit, rest) {
    const mesh = hit.object, ud = mesh.userData, matKey = ud.mat || 'concrete', M = MATS[matKey] || MATS.concrete;
    const dir = b.vel.clone().normalize();
    let n = hit.face ? hit.face.normal.clone().transformDirection(mesh.matrixWorld) : dir.clone().negate();
    if (n.dot(dir) > 0) n.negate();
    const speed = b.vel.length(), E = 0.5 * b.mass * speed * speed;
    const energyRatio = E / b.e0;
    const distToPlayer = G.camera.position.distanceTo(hit.point);
    const momentum = b.mass * speed * b.impulse;
    b.hits++;

    // ---- doelwit-specifieke reacties
    if (ud.enemy) {
      const dmg = b.dmg * Math.pow(energyRatio, 0.75);
      const pr = ud.enemy.h.parts[ud.part];
      G.gore ? G.gore.bulletHit({ part: pr, point: hit.point.clone(), dir, energy: E, head: ud.part === 'head', exit: E > 650 && !b.pellet }) : G.fx.burst('flesh', hit.point, n, 10);
      const dealt = G.ai.damage(ud.enemy, ud.part, dmg, hit.point, dir.clone().multiplyScalar(momentum * 0.9));
      G.audio.impact('flesh', distToPlayer, 1, hit.point);
      if (dealt > 0) { G.ui.hit(ud.part === 'head', ud.enemy.hp <= 0, dealt, hit.point); G.audio.hitmarker(ud.part === 'head'); if (ud.enemy.hp <= 0) G.ui.kill?.(ud.part === 'head', b.start.distanceTo(hit.point)); }
    } else if (ud.dummy) {
      const dmg = b.dmg * Math.pow(energyRatio, 0.75);
      const dealt = G.physics.damageDummy(ud.dummy, ud.part, dmg, hit.point, dir.clone().multiplyScalar(momentum * 0.9));
      G.fx.burst('flesh', hit.point, n, 8);
      G.audio.impact('flesh', distToPlayer, 1, hit.point);
      G.ui.hit(ud.part === 'head', ud.dummy.hp <= 0, dealt, hit.point);
      G.audio.hitmarker(ud.part === 'head');
    } else if (ud.pane) {
      G.physics.shatterPane(ud.pane, hit.point, dir, 2 + speed / 300);
    } else if (ud.prop) {
      const p = ud.prop, body = p.body;
      const rel = new CANNON.Vec3(hit.point.x - body.position.x, hit.point.y - body.position.y, hit.point.z - body.position.z);
      body.wakeUp(); body.applyImpulse(new CANNON.Vec3(dir.x * momentum, dir.y * momentum, dir.z * momentum), rel);
      G.physics.damageProp(p, b.dmg * Math.pow(energyRatio, 0.75), hit.point.clone(), dir);
      if (p.kind === 'target') {
        const flat = new THREE.Vector3(hit.point.x - b.start.x, 0, hit.point.z - b.start.z).length();
        const aimY = b.start.y + b.aim.y / Math.hypot(b.aim.x, b.aim.z) * flat;
        const info = { dist: flat, tof: b.age, v: speed, e: E, drop: aimY - hit.point.y, nominal: p.extra.dist };
        G.ui.lastHit(info); G.screens?.hit(p, p.mesh.worldToLocal(hit.point.clone()), info);
        G.ui.hit(false, false, 0, null, true);
      }
    }

    // ---- visueel + geluid per materiaal
    if (b.owner !== 'enemy' && G.ai && !ud.enemy) G.ai.noise(hit.point, 9, false, G.player.pos);
    if (!ud.dummy && !ud.enemy) {
      G.fx.burst(M.fx, hit.point, n, b.pellet ? 5 : 12);
      if (!ud.pane) G.fx.decal(mesh, hit.point, n, matKey, b.pellet ? 0.035 : clamp(0.03 + b.mass * 3, 0.04, 0.09));
      G.audio.impact(matKey, distToPlayer, b.pellet ? 0.5 : 1, hit.point);
    }

    // ---- ricochet: lage invalshoek op hard materiaal
    const incidence = Math.asin(clamp(-dir.dot(n), 0, 1)) * 180 / Math.PI;
    if (M.ricochet > 0 && incidence < M.ricochet && Math.random() < 0.8 && !ud.dummy && !ud.enemy) {
      const refl = dir.clone().addScaledVector(n, -2 * dir.dot(n));
      refl.add(new THREE.Vector3(rand(-0.08, 0.08), rand(0, 0.08), rand(-0.08, 0.08))).normalize();
      const keep = 0.55 + 0.3 * (1 - incidence / M.ricochet);
      b.vel.copy(refl).multiplyScalar(speed * keep); b.pos.addScaledVector(n, 0.003);
      b.dmg *= 0.6; G.audio.ricochet(distToPlayer, hit.point); G.fx.burst('sparks', hit.point, n, 6);
      return;
    }
    // ---- penetratie: energieverlies = dikte × materiaalweerstand / penetratiekracht
    if (ud.pane) { b.vel.multiplyScalar(0.97); b.pos.addScaledVector(dir, 0.03); return; }
    const t = thickness(mesh, hit.point, dir);
    const armor = ud.prop?.extra?.armor ? 12 : 1;
    const cost = t * M.resist * armor / b.pen;
    if (E > cost * 1.02 && b.hits < 6) {
      const E2 = E - cost, s2 = Math.sqrt(2 * E2 / b.mass);
      const dev = clamp(cost / E, 0, 1) * 0.12;
      const nd = dir.clone().add(new THREE.Vector3(rand(-dev, dev), rand(-dev, dev), rand(-dev, dev))).normalize();
      const exit = hit.point.clone().addScaledVector(dir, t + 0.002);
      if (!ud.dummy && !ud.enemy && matKey !== 'glass') G.fx.decal(mesh, exit, dir, matKey, clamp(0.04 + b.mass * 4, 0.05, 0.12)), G.fx.burst(M.fx, exit, dir, 6);
      b.pos.copy(exit); b.vel.copy(nd).multiplyScalar(s2); b.dmg *= 0.92;
      if (b.path) b.path.push(exit.clone());
    } else {
      b.dead = true;
      if (b.cam) G.player.endBulletCam(hit.point);
    }
  }

  // ---------------------------------------------------------------- raketten / 40 mm
  /** Raket met zichtbare rookstaart, accelereert en explodeert bij contact. */
  fireRocket(pos, dir, mesh) {
    mesh.position.copy(pos); mesh.lookAt(pos.clone().add(dir)); G.scene.add(mesh);
    this.rockets.push({ pos: pos.clone(), vel: dir.clone().multiplyScalar(45), dir: dir.clone(), age: 0, mesh });
  }
  updateRockets(dt) {
    for (const r of this.rockets) {
      r.age += dt;
      const sp = r.vel.length();
      if (r.age > 0.12 && r.age < 2.2) r.vel.addScaledVector(r.dir, 140 * dt); // motor
      r.vel.y -= GRAV * 0.25 * dt; r.vel.multiplyScalar(Math.exp(-0.02 * dt));
      const seg = r.vel.clone().multiplyScalar(dt), len = seg.length();
      ray.set(r.pos, seg.clone().normalize()); ray.far = len;
      const hits = ray.intersectObjects(G.hitMeshes, false);
      if (hits.length || r.age > 8) {
        const p = hits.length ? hits[0].point.clone().addScaledVector(seg.clone().normalize(), -0.2) : r.pos;
        G.scene.remove(r.mesh); r.dead = true; G.physics.explode(p, 1.6, 10, 'rocket');
        continue;
      }
      r.pos.add(seg); r.mesh.position.copy(r.pos); r.mesh.lookAt(r.pos.clone().add(r.vel));
      if (r.age > 0.08) for (let i = 0; i < 3; i++) G.fx.rocketTrail(r.pos.clone().addScaledVector(seg, -i / 3), r.vel.clone().normalize());
      if (sp > 0 && r.age < 2.2) G.fx.flashLight(r.pos, 0xffaa55, 2, 8, 0.03);
    }
    this.rockets = this.rockets.filter((r) => !r.dead);
  }
}
