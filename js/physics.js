// physics.js — cannon-es wereld, rigidbody-props, destructibles, explosies, staalplaten, ragdoll-poppen, hulzen/magazijnen, debris-beheer.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { G, MATS, rand, clamp, tmpV } from './core.js';
import { crateTex, barrelTex, meterBox, labelTex } from './textures.js';
import { getMat, addStatic } from './world.js';

const v3 = (v) => new CANNON.Vec3(v.x, v.y, v.z);
const GROUP = { world: 1, prop: 2, dummy: 4, debris: 8, small: 16 };

/**
 * Broadphase voor een wereld met veel statische blokken en weinig bewegende lichamen:
 * statics staan één keer in een ruimtelijk grid (4 m cellen); per stap worden alleen wakkere/kinematische lichamen
 * tegen het grid en tegen elkaar getest. Statisch-statisch, slapend-slapend en kinematisch-statisch worden overgeslagen.
 */
// Spaarse botsingsmatrix: cannon's ArrayCollisionMatrix wist elke stap n²/2 (~400k) vakjes; dit wist alleen wat gezet is.
class SparseMatrix {
  constructor() { this.m = new Set(); }
  k(a, b) { let i = a.id, j = b.id; if (j > i) { const t = j; j = i; i = t; } return i * 1048576 + j; }
  get(a, b) { return this.m.has(this.k(a, b)); }
  set(a, b, v) { const k = this.k(a, b); if (v) this.m.add(k); else this.m.delete(k); }
  reset() { this.m.clear(); }
  setNumObjects() {}
}
class FastBroadphase extends CANNON.Broadphase {
  constructor() { super(); this.useBoundingBoxes = true; this.cell = 4; this.grid = new Map(); this.nStatic = -1; this.stamp = 0; this.movers = []; this.sleepers = []; }
  key(i, k) { return i * 73856093 ^ k * 19349663; }
  rebuild(world) {
    this.grid.clear(); let n = 0; const c = this.cell;
    for (const b of world.bodies) {
      if (b.type !== CANNON.Body.STATIC) continue; n++;
      if (b.aabbNeedsUpdate) b.updateAABB();
      const i0 = Math.floor(b.aabb.lowerBound.x / c), i1 = Math.floor(b.aabb.upperBound.x / c), k0 = Math.floor(b.aabb.lowerBound.z / c), k1 = Math.floor(b.aabb.upperBound.z / c);
      for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) { const key = this.key(i, k); let a = this.grid.get(key); if (!a) this.grid.set(key, (a = [])); a.push(b); }
    }
    this.nStatic = n; this.dirtyStatic = false;
  }
  collisionPairs(world, p1, p2) {
    const S = CANNON.Body.STATIC, K = CANNON.Body.KINEMATIC, SL = CANNON.Body.SLEEPING;
    let ns = 0; const mv = this.movers, sl = this.sleepers; mv.length = 0; sl.length = 0;
    for (const b of world.bodies) { if (b.type === S) ns++; else if (b.type === K || b.sleepState !== SL) mv.push(b); else sl.push(b); }
    if (ns !== this.nStatic || this.dirtyStatic) this.rebuild(world);
    const c = this.cell;
    for (let m = 0; m < mv.length; m++) {
      const a = mv[m]; if (a.aabbNeedsUpdate) a.updateAABB();
      if (a.type !== K) { // tegen statics via het grid
        const st = ++this.stamp, i0 = Math.floor(a.aabb.lowerBound.x / c), i1 = Math.floor(a.aabb.upperBound.x / c), k0 = Math.floor(a.aabb.lowerBound.z / c), k1 = Math.floor(a.aabb.upperBound.z / c);
        for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
          const cellA = this.grid.get(this.key(i, k)); if (!cellA) continue;
          for (const s of cellA) { if (s._bpStamp === st) continue; s._bpStamp = st; if (this.needBroadphaseCollision(a, s)) this.intersectionTest(a, s, p1, p2); }
        }
      }
      for (let n = m + 1; n < mv.length; n++) { const b = mv[n]; if (a.type === K && b.type === K) continue; if (this.needBroadphaseCollision(a, b)) this.intersectionTest(a, b, p1, p2); }
      if (a.type !== K || true) for (const b of sl) if (this.needBroadphaseCollision(a, b)) this.intersectionTest(a, b, p1, p2);
    }
  }
}

export class Physics {
  constructor() {
    const w = this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
    w.broadphase = new FastBroadphase(); w.broadphase.world = w; w.allowSleep = true; w.collisionMatrix = new SparseMatrix(); w.collisionMatrixPrevious = new SparseMatrix();
    w.solver.iterations = 10; w.defaultContactMaterial.friction = 0.4; w.defaultContactMaterial.restitution = 0.15;
    w.defaultContactMaterial.contactEquationStiffness = 1e7; w.defaultContactMaterial.contactEquationRelaxation = 3;
    G.world = w; G.physics = this;
    this.cmats = {};
    const keys = Object.keys(MATS);
    keys.forEach((k) => (this.cmats[k] = new CANNON.Material(k)));
    for (let i = 0; i < keys.length; i++) for (let j = i; j < keys.length; j++) {
      const a = MATS[keys[i]], b = MATS[keys[j]];
      w.addContactMaterial(new CANNON.ContactMaterial(this.cmats[keys[i]], this.cmats[keys[j]], { friction: Math.sqrt(a.friction * b.friction), restitution: Math.max(a.rest, b.rest) * 0.9 }));
    }
    this.props = []; this.debris = []; this.dummies = []; this.targets = []; this.throwables = []; this.fires = []; this.leaks = []; this.timers = [];
    this.casings = []; this.casingIdx = 0; this.mags = [];
    this.spawners = []; // functies die de beginopstelling (her)bouwen
    this.debugGroup = new THREE.Group(); this.debugMeshes = new Map();
    this.lastHit = null;
  }
  cmat(k) { return this.cmats[k] || this.cmats.concrete; }

  // ------------------------------------------------------------------ props
  /** Generieke prop: mesh + body. opts: mat, mass, hp, kind, explosive, breakable */
  addProp(mesh, shape, pos, opts) {
    const body = new CANNON.Body({ mass: opts.mass, material: this.cmat(opts.mat), linearDamping: 0.05, angularDamping: 0.08, collisionFilterGroup: opts.group || GROUP.prop });
    if (Array.isArray(shape)) shape.forEach(([s, o, q]) => body.addShape(s, o, q)); else body.addShape(shape);
    body.position.copy(v3(pos)); if (opts.quat) body.quaternion.copy(opts.quat);
    body.sleepSpeedLimit = 0.15; body.sleepTimeLimit = 0.7;
    if (opts.vel) body.velocity.copy(v3(opts.vel));
    if (opts.angVel) body.angularVelocity.copy(v3(opts.angVel));
    this.world.addBody(body);
    mesh.castShadow = true; mesh.receiveShadow = true; G.scene.add(mesh);
    const prop = { mesh, body, kind: opts.kind || 'prop', mat: opts.mat, hp: opts.hp ?? Infinity, maxHp: opts.hp ?? Infinity, explosive: !!opts.explosive, lastSound: 0, debris: !!opts.debris, born: G.time, onBreak: opts.onBreak, extra: opts.extra || {} };
    mesh.userData = { mat: opts.mat, prop, body };
    body.userData = { prop };
    if (!opts.debris || opts.hittable) G.hitMeshes.push(mesh);
    body.addEventListener('collide', (e) => this.onCollide(prop, e));
    (opts.debris ? this.debris : this.props).push(prop);
    if (opts.debris) this.trimDebris();
    return prop;
  }
  onCollide(prop, e) {
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
    if (v < 1.2 || G.time - prop.lastSound < 0.08) return;
    prop.lastSound = G.time;
    const other = e.body.userData?.prop?.mat || e.body.userData?.mat || 'concrete';
    const dist = G.player ? G.player.pos.distanceTo(prop.mesh.position) : 5;
    G.audio.thud(prop.body.mass, v, prop.mat === 'steel' || other === 'steel' ? 'steel' : prop.mat, dist, prop.mesh.position);
    if (prop.kind === 'bottle' && v > 4.5) this.timers.push({ t: G.time + 0.001, fn: () => this.breakProp(prop, prop.mesh.position.clone(), new THREE.Vector3(0, 1, 0), 2) });
    if (prop.kind === 'crate' && v > 11) this.damageProp(prop, v * 3, prop.mesh.position.clone(), new THREE.Vector3(0, -1, 0));
  }
  removeProp(prop) {
    G.scene.remove(prop.mesh); this.world.removeBody(prop.body);
    const i = G.hitMeshes.indexOf(prop.mesh); if (i >= 0) G.hitMeshes.splice(i, 1);
    const arr = prop.debris ? this.debris : this.props; const j = arr.indexOf(prop); if (j >= 0) arr.splice(j, 1);
    prop.removed = true;
  }
  trimDebris() { while (this.debris.length > 140) this.removeProp(this.debris[0]); }

  crate(x, y, z, s = 0.8, quat) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshStandardMaterial({ map: crateTex(), roughness: 0.85 }));
    return this.addProp(mesh, new CANNON.Box(new CANNON.Vec3(s / 2, s / 2, s / 2)), new THREE.Vector3(x, y + s / 2, z), { mass: 18 * s * s * s / 0.512, mat: 'wood', hp: 60, kind: 'crate', quat, extra: { s } });
  }
  box(x, y, z, w = 0.5, h = 0.4, d = 0.4) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), getMat('cardboard'));
    return this.addProp(mesh, new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)), new THREE.Vector3(x, y + h / 2, z), { mass: 2.5, mat: 'cardboard', hp: 25, kind: 'box', extra: { w, h, d } });
  }
  barrel(x, y, z, explosive = false) {
    const r = 0.29, h = 0.88;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20), new THREE.MeshStandardMaterial({ map: barrelTex(explosive ? '#b3271d' : '#3f6f8f', explosive ? '#f2c230' : null), roughness: 0.5, metalness: 0.5 }));
    return this.addProp(mesh, new CANNON.Cylinder(r, r, h, 12), new THREE.Vector3(x, y + h / 2, z), { mass: explosive ? 60 : 45, mat: 'steel', hp: explosive ? 35 : Infinity, explosive, kind: 'barrel' });
  }
  bottle(x, y, z) {
    const g = new THREE.CylinderGeometry(0.035, 0.035, 0.22, 10); const neck = new THREE.CylinderGeometry(0.012, 0.03, 0.09, 8); neck.translate(0, 0.155, 0);
    const mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: 0x2f7a3a, roughness: 0.1, transparent: true, opacity: 0.75 }));
    mesh.add(new THREE.Mesh(neck, mesh.material));
    return this.addProp(mesh, [[new CANNON.Box(new CANNON.Vec3(0.03, 0.11, 0.03)), new CANNON.Vec3(0, 0, 0)], [new CANNON.Box(new CANNON.Vec3(0.015, 0.045, 0.015)), new CANNON.Vec3(0, 0.155, 0)]], new THREE.Vector3(x, y + 0.11, z), { mass: 0.45, mat: 'glass', hp: 1, kind: 'bottle' });
  }
  can(x, y, z) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.12, 12), new THREE.MeshStandardMaterial({ color: 0xc0392b, metalness: 0.8, roughness: 0.3 }));
    return this.addProp(mesh, new CANNON.Box(new CANNON.Vec3(0.029, 0.06, 0.029)), new THREE.Vector3(x, y + 0.06, z), { mass: 0.06, mat: 'steel', kind: 'can' });
  }
  cone(x, y, z) {
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 16), getMat('gridOrange'));
    return this.addProp(mesh, new CANNON.Cylinder(0.02, 0.16, 0.5, 10), new THREE.Vector3(x, y + 0.25, z), { mass: 1.2, mat: 'plastic', kind: 'cone' });
  }
  ball(x, y, z, r = 0.2) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, map: getMat('gridBlue').map, roughness: 0.6 }));
    return this.addProp(mesh, new CANNON.Sphere(r), new THREE.Vector3(x, y + r, z), { mass: 0.6 * r / 0.2, mat: 'rubber', kind: 'ball' });
  }
  plank(x, y, z, len = 2.2, ry = 0) {
    const mesh = new THREE.Mesh(meterBox(0.25, 0.04, len), getMat('wood'));
    const q = new CANNON.Quaternion(); q.setFromEuler(0, ry, 0);
    return this.addProp(mesh, new CANNON.Box(new CANNON.Vec3(0.125, 0.02, len / 2)), new THREE.Vector3(x, y + 0.02, z), { mass: 4 * len / 2.2, mat: 'wood', hp: 30, kind: 'plank', quat: q, extra: { len } });
  }
  /** Wip: plank op scharnier. */
  seesaw(x, z) {
    addStatic(0.4, 0.5, 0.6, x, 0.25, z, 'steel', 'gridDark');
    const p = this.plank(x, 0.52, z, 4, Math.PI / 2);
    const pivot = new CANNON.Body({ mass: 0 }); pivot.position.set(x, 0.54, z); this.world.addBody(pivot);
    const c = new CANNON.HingeConstraint(pivot, p.body, { pivotA: new CANNON.Vec3(0, 0, 0), axisA: new CANNON.Vec3(0, 0, 1), pivotB: new CANNON.Vec3(0, 0, 0), axisB: new CANNON.Vec3(1, 0, 0) });
    this.world.addConstraint(c); p.extra.constraint = c; p.extra.pivot = pivot; p.hp = Infinity;
    return p;
  }

  /** Breekbare glasplaat (statisch tot hij versplintert). */
  addGlassPane(x, y, z, w, h, th, permanent) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, th), getMat('glass'));
    mesh.position.set(x, y, z); G.scene.add(mesh);
    const stat = { min: new THREE.Vector3(x - w / 2, y - h / 2, z - th / 2), max: new THREE.Vector3(x + w / 2, y + h / 2, z + th / 2), mat: 'glass', mesh };
    G.statics.push(stat);
    const body = new CANNON.Body({ mass: 0, material: this.cmat('glass') }); body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, th / 2))); body.position.set(x, y, z); this.world.addBody(body);
    const pane = { mesh, body, stat, w, h, th, kind: 'glass', mat: 'glass', hp: 1, props: true };
    mesh.userData = { mat: 'glass', pane }; G.hitMeshes.push(mesh);
    (this.panes ||= []).push(pane);
    return pane;
  }
  shatterPane(pane, point, dir, force = 3) {
    if (pane.broken) return; pane.broken = true;
    G.scene.remove(pane.mesh); this.world.removeBody(pane.body);
    G.statics.splice(G.statics.indexOf(pane.stat), 1); G.hitMeshes.splice(G.hitMeshes.indexOf(pane.mesh), 1);
    const c = pane.mesh.position, n = 26;
    for (let i = 0; i < n; i++) {
      const sw = rand(0.08, 0.3), sh = rand(0.08, 0.3);
      const ax = pane.w >= pane.th, span = ax ? pane.w : pane.th, thin = ax ? pane.th : pane.w, o = rand(-span / 2 + sw / 2, span / 2 - sw / 2); // ruit langs x of langs z
      const p = new THREE.Vector3(c.x + (ax ? o : 0), c.y + rand(-pane.h / 2 + sh / 2, pane.h / 2 - sh / 2), c.z + (ax ? 0 : o));
      const mesh = new THREE.Mesh(ax ? new THREE.BoxGeometry(sw, sh, thin) : new THREE.BoxGeometry(thin, sh, sw), getMat('glass'));
      const away = p.clone().sub(point); const d = away.length(); const k = force * Math.max(0, 1.5 - d) + 0.3;
      const vel = dir.clone().multiplyScalar(k * rand(0.5, 1.3)).add(away.normalize().multiplyScalar(k * 0.4));
      this.addProp(mesh, new CANNON.Box(ax ? new CANNON.Vec3(sw / 2, sh / 2, thin / 2) : new CANNON.Vec3(thin / 2, sh / 2, sw / 2)), p, { mass: 0.3, mat: 'glass', debris: true, vel, angVel: new THREE.Vector3(rand(-8, 8), rand(-8, 8), rand(-8, 8)), group: GROUP.debris, kind: 'shard' });
    }
    G.audio.impact('glass', G.player.pos.distanceTo(point), 1.6, point);
    G.fx.burst('glass', point, dir.clone().negate(), 30);
  }

  /** Stalen doelplaat aan een scharnier (schietbaan). */
  addRangeTarget(x, z, dist) {
    const size = { 10: 0.3, 25: 0.4, 50: 0.5, 100: 0.7, 200: 1.0, 400: 1.5 }[dist];
    const top = 1.5 + size / 2 + 0.25;
    addStatic(0.08, top, 0.08, x - size / 2 - 0.25, top / 2, z, 'steel', 'gridDark', { noPlayer: dist > 60 });
    addStatic(0.08, top, 0.08, x + size / 2 + 0.25, top / 2, z, 'steel', 'gridDark', { noPlayer: dist > 60 });
    addStatic(size + 0.6, 0.08, 0.08, x, top, z, 'steel', 'gridDark', { noPlayer: true });
    const th = 0.015;
    const geo = dist === 400 || dist === 200 ? new THREE.BoxGeometry(size, size * 1.6, th) : new THREE.BoxGeometry(size, size, th);
    const ph = geo.parameters.height;
    const mesh = new THREE.Mesh(geo, getMat('target'));
    // concentrische ringen als oriëntatie
    const ring = new THREE.Mesh(new THREE.RingGeometry(size * 0.12, size * 0.16, 24), new THREE.MeshBasicMaterial({ color: 0xc0392b })); ring.position.z = th / 2 + 0.001; mesh.add(ring);
    const pos = new THREE.Vector3(x, top - 0.15 - ph / 2, z);
    const prop = this.addProp(mesh, new CANNON.Box(new CANNON.Vec3(size / 2, ph / 2, th / 2)), pos, { mass: 8 + size * 10, mat: 'steel', kind: 'target', extra: { dist, armor: true } });
    prop.body.allowSleep = true; prop.body.angularDamping = 0.25;
    const anchor = new CANNON.Body({ mass: 0 }); anchor.position.set(x, top - 0.1, z); this.world.addBody(anchor);
    const c = new CANNON.HingeConstraint(anchor, prop.body, { pivotA: new CANNON.Vec3(0, 0, 0), axisA: new CANNON.Vec3(1, 0, 0), pivotB: new CANNON.Vec3(0, ph / 2 + 0.05, 0), axisB: new CANNON.Vec3(1, 0, 0) });
    this.world.addConstraint(c);
    prop.permanent = true; this.targets.push(prop);
  }

  // ------------------------------------------------------------------ schade / breken
  damageProp(prop, dmg, point, dir) {
    if (prop.removed || prop.hp === Infinity) {
      if (prop.kind === 'barrel' && !prop.explosive && dir) this.addLeak(prop, point, dir);
      return;
    }
    prop.hp -= dmg;
    if (prop.kind === 'barrel' && prop.explosive) { if (prop.hp <= 0 && !prop.extra.lit) this.ignite(prop, rand(0.25, 0.9)); else if (dir) this.addLeak(prop, point, dir, true); return; }
    if (prop.hp <= 0) this.breakProp(prop, point, dir, dmg / 20);
  }
  /** Lek in een vat: positie wordt lokaal opgeslagen zodat de straal meedraait met het vat. */
  addLeak(prop, point, dir, fire = false) {
    if (this.leaks.length > 20) this.leaks.shift();
    const inv = new THREE.Matrix4().copy(prop.mesh.matrixWorld).invert();
    const local = point.clone().applyMatrix4(inv);
    const n = local.clone().setY(0).normalize();
    this.leaks.push({ prop, local, n, until: G.time + (fire ? 4 : 12), fire });
  }
  ignite(prop, delay) {
    prop.extra.lit = true;
    this.fires.push({ prop, until: G.time + delay });
    this.timers.push({ t: G.time + delay, fn: () => { if (!prop.removed) { const p = prop.mesh.position.clone(); this.removeProp(prop); this.explode(p, 1.4, 9, 'barrel'); } } });
  }
  breakProp(prop, point, dir, force = 1) {
    if (prop.removed) return;
    const p = prop.mesh.position.clone(), q = prop.mesh.quaternion.clone(), vel = new THREE.Vector3().copy(prop.body.velocity);
    this.removeProp(prop);
    const fdir = (dir || new THREE.Vector3(0, 1, 0)).clone();
    const kick = (o) => vel.clone().add(fdir.clone().multiplyScalar(rand(1, 3) * force)).add(o.clone().sub(p).normalize().multiplyScalar(rand(1, 3) * force));
    if (prop.kind === 'crate') {
      const s = prop.extra.s;
      // zes wanden → planken
      for (let f = 0; f < 6; f++) for (let k = 0; k < 2; k++) {
        const axis = f >> 1, sgn = f & 1 ? 1 : -1;
        const off = new THREE.Vector3(); off.setComponent(axis, sgn * s / 2);
        const o2 = (axis + 1) % 3; off.setComponent(o2, (k - 0.5) * s / 2);
        const dims = [s, s, s]; dims[axis] = 0.025; dims[o2] = s / 2 - 0.01;
        const pos = off.applyQuaternion(q).add(p);
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(...dims), getMat('wood'));
        this.addProp(mesh, new CANNON.Box(new CANNON.Vec3(dims[0] / 2, dims[1] / 2, dims[2] / 2)), pos, { mass: 1.4, mat: 'wood', debris: true, hittable: true, quat: new CANNON.Quaternion(q.x, q.y, q.z, q.w), vel: kick(pos), angVel: new THREE.Vector3(rand(-6, 6), rand(-6, 6), rand(-6, 6)), group: GROUP.debris, kind: 'debris' });
      }
      G.audio.impact('wood', G.player.pos.distanceTo(p), 2, p); G.fx.burst('splinter', p, fdir.clone().negate(), 40);
    } else if (prop.kind === 'plank') {
      // plank breekt op het inslagpunt in tweeën
      const len = prop.extra.len; const local = point.clone().sub(p).applyQuaternion(q.clone().invert());
      const cut = clamp(local.z, -len / 2 + 0.2, len / 2 - 0.2);
      for (const [a, b] of [[-len / 2, cut], [cut, len / 2]]) {
        const l = b - a, cz = (a + b) / 2, pos = new THREE.Vector3(0, 0, cz).applyQuaternion(q).add(p);
        const mesh = new THREE.Mesh(meterBox(0.25, 0.04, l), getMat('wood'));
        this.addProp(mesh, new CANNON.Box(new CANNON.Vec3(0.125, 0.02, l / 2)), pos, { mass: 4 * l / 2.2, mat: 'wood', debris: true, hittable: true, quat: new CANNON.Quaternion(q.x, q.y, q.z, q.w), vel: kick(pos), angVel: new THREE.Vector3(rand(-3, 3), rand(-3, 3), rand(-3, 3)), kind: 'debris' });
      }
      G.audio.impact('wood', G.player.pos.distanceTo(p), 1.5, p); G.fx.burst('splinter', point, fdir.clone().negate(), 20);
    } else if (prop.kind === 'bottle') {
      for (let i = 0; i < 9; i++) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(rand(0.01, 0.04), rand(0.02, 0.06), 0.004), prop.mesh.material);
        const pos = p.clone().add(new THREE.Vector3(rand(-0.04, 0.04), rand(-0.1, 0.1), rand(-0.04, 0.04)));
        this.addProp(mesh, new CANNON.Box(new CANNON.Vec3(0.015, 0.02, 0.003)), pos, { mass: 0.03, mat: 'glass', debris: true, vel: kick(pos), angVel: new THREE.Vector3(rand(-20, 20), rand(-20, 20), rand(-20, 20)), group: GROUP.debris, kind: 'shard' });
      }
      G.audio.impact('glass', G.player.pos.distanceTo(p), 1, p); G.fx.burst('glass', p, fdir.clone().negate(), 15);
    } else if (prop.kind === 'box') {
      for (let i = 0; i < 5; i++) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.01, 0.2), getMat('cardboard'));
        const pos = p.clone().add(new THREE.Vector3(rand(-0.15, 0.15), rand(-0.1, 0.1), rand(-0.15, 0.15)));
        this.addProp(mesh, new CANNON.Box(new CANNON.Vec3(0.125, 0.005, 0.1)), pos, { mass: 0.2, mat: 'cardboard', debris: true, vel: kick(pos), angVel: new THREE.Vector3(rand(-5, 5), rand(-5, 5), rand(-5, 5)), group: GROUP.debris, kind: 'debris' });
      }
      G.fx.burst('plaster', p, fdir.clone().negate(), 15);
    }
  }

  /** Explosie: radiale impuls met falloff, schade via line-of-sight, camerashake, ketting-reacties. */
  explode(pos, power = 1, radius = 8, kind = 'frag') {
    const dist = G.player.pos.distanceTo(pos);
    G.audio.explosion(dist, power, pos);
    G.fx.explosion(pos, power);
    G.player.shake(clamp(1.4 * power * (1 - dist / (radius * 4)), 0, 1.5));
    const blocked = (target) => {
      const ray = new THREE.Raycaster(pos, target.clone().sub(pos).normalize(), 0.05, pos.distanceTo(target) - 0.3);
      const hits = ray.intersectObjects(G.hitMeshes.filter((m) => m.userData.static), false);
      return hits.length > 0;
    };
    // props & debris
    for (const prop of [...this.props, ...this.debris]) {
      if (prop.removed) continue;
      const p = prop.mesh.position, d = p.distanceTo(pos); if (d > radius) continue;
      const los = blocked(p) ? 0.12 : 1, f = Math.pow(1 - d / radius, 2) * los;
      const dir = p.clone().sub(pos).normalize(); dir.y += 0.45; dir.normalize();
      const imp = dir.multiplyScalar(power * 520 * f * Math.min(1, Math.sqrt(prop.body.mass / 4)));
      prop.body.wakeUp(); prop.body.applyImpulse(v3(imp), new CANNON.Vec3(rand(-0.1, 0.1), rand(-0.1, 0.1), rand(-0.1, 0.1)));
      if (prop.explosive && !prop.extra.lit && f > 0.05) this.ignite(prop, rand(0.12, 0.45));
      else if (prop.hp !== Infinity && f > 0.02) this.damageProp(prop, 200 * f * power, p.clone(), dir);
    }
    for (const pane of this.panes || []) if (!pane.broken && pane.mesh.position.distanceTo(pos) < radius * 1.3) this.shatterPane(pane, pane.mesh.position.clone(), pane.mesh.position.clone().sub(pos).normalize(), 8 * power);
    for (const dm of this.dummies) {
      const p = dm.parts.torso.mesh.position, d = p.distanceTo(pos); if (d > radius * 1.2) continue;
      const los = blocked(p) ? 0.1 : 1, f = Math.pow(1 - d / (radius * 1.2), 1.5) * los;
      if (f <= 0) continue;
      const dir = p.clone().sub(pos).normalize(); dir.y += 0.5; dir.normalize();
      this.damageDummy(dm, 'torso', 260 * f * power, p.clone(), dir.multiplyScalar(220 * f * power), true);
    }
    if (G.ai) {
      G.ai.noise(pos, 220, false, pos);
      for (const e of G.ai.enemies) {
        const p = e.h.parts.torso.g.position, d = p.distanceTo(pos); if (d > radius * 1.2) continue;
        const los = blocked(p) ? 0.1 : 1, f = Math.pow(1 - d / (radius * 1.2), 1.5) * los; if (f <= 0) continue;
        const dir = p.clone().sub(pos).normalize(); dir.y += 0.5; dir.normalize();
        if (f > 0.25) G.gore?.blast(p.clone(), dir.clone());
        const alive = e.hp > 0, dealt = G.ai.damage(e, 'torso', 260 * f * power, p.clone(), dir.multiplyScalar(260 * f * power), true);
        if (alive && dealt > 0) { G.ui.hit(false, e.hp <= 0, dealt, p.clone()); if (e.hp <= 0) G.ui.kill?.(false, d, true); }
      }
    }
    for (const t of this.throwables) if (!t.done && t.body.position.distanceTo(v3(pos)) < radius) { const dir = new CANNON.Vec3().copy(t.body.position).vsub(v3(pos)); dir.normalize(); t.body.applyImpulse(dir.scale(3 * power)); }
    // speler
    if (dist < radius) { const los = blocked(G.player.eyePos()) ? 0.1 : 1; G.player.damage(110 * Math.pow(1 - dist / radius, 2) * los * power, 'explosie'); }
    G.fx.scorch(pos);
  }

  // ------------------------------------------------------------------ ragdoll-trainingspoppen
  addDummy(x, z, yaw = 0, type = 'static', opts = {}) {
    const P = { // [grootte, lokale positie, massa, vorm]
      pelvis: [[0.32, 0.18, 0.18], [0, 0.98, 0], 10, 'box'],
      torso: [[0.38, 0.5, 0.22], [0, 1.33, 0], 22, 'box'],
      head: [[0.11], [0, 1.72, 0], 5, 'sphere'],
      uArmL: [[0.09, 0.3, 0.09], [-0.25, 1.42, 0], 2.5, 'box'], lArmL: [[0.08, 0.28, 0.08], [-0.25, 1.12, 0], 1.8, 'box'],
      uArmR: [[0.09, 0.3, 0.09], [0.25, 1.42, 0], 2.5, 'box'], lArmR: [[0.08, 0.28, 0.08], [0.25, 1.12, 0], 1.8, 'box'],
      thighL: [[0.13, 0.42, 0.13], [-0.1, 0.67, 0], 7, 'box'], shinL: [[0.11, 0.44, 0.11], [-0.1, 0.23, 0], 4, 'box'],
      thighR: [[0.13, 0.42, 0.13], [0.1, 0.67, 0], 7, 'box'], shinR: [[0.11, 0.44, 0.11], [0.1, 0.23, 0], 4, 'box'],
    };
    const skin = new THREE.MeshStandardMaterial({ color: opts.color || 0xc9a273, roughness: 0.7 });
    const dm = { parts: {}, base: new THREE.Vector3(x, 0, z), origin: new THREE.Vector3(x, 0, z), yaw, type, hp: 100, mode: 'alive', t: rand(0, 5), flinch: new THREE.Vector3(), flinchV: new THREE.Vector3(), constraints: [], deadAt: 0, opts };
    for (const [name, [size, lp, mass, shape]] of Object.entries(P)) {
      const geo = shape === 'sphere' ? new THREE.SphereGeometry(size[0], 16, 12) : new THREE.BoxGeometry(...size);
      const mesh = new THREE.Mesh(geo, name === 'head' ? new THREE.MeshStandardMaterial({ color: 0xd9b48a, roughness: 0.6 }) : skin);
      mesh.castShadow = true; G.scene.add(mesh);
      const body = new CANNON.Body({ mass, type: CANNON.Body.KINEMATIC, material: this.cmat('flesh'), collisionFilterGroup: GROUP.dummy, collisionFilterMask: GROUP.world | GROUP.prop | GROUP.debris, linearDamping: 0.1, angularDamping: 0.4 });
      body.addShape(shape === 'sphere' ? new CANNON.Sphere(size[0]) : new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2)));
      body.allowSleep = false; this.world.addBody(body);
      const part = { name, mesh, body, local: new THREE.Vector3(...lp), size };
      const hb = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: name === 'head' ? 0xff3030 : name === 'torso' || name === 'pelvis' ? 0xffd030 : 0x30ff60, depthTest: false }));
      hb.visible = false; hb.renderOrder = 10; mesh.add(hb); part.hitbox = hb;
      mesh.userData = { mat: 'flesh', dummy: dm, part: name, body };
      G.hitMeshes.push(mesh); dm.parts[name] = part;
    }
    // gewrichten (cone-twist) met grenzen, pivots in lokale coördinaten
    const J = (a, b, pivotWorldY, pivotX = 0, angle = 0.6, twist = 0.3) => {
      const pa = dm.parts[a], pb = dm.parts[b];
      const piv = new CANNON.Vec3(pivotX, pivotWorldY, 0);
      const c = new CANNON.ConeTwistConstraint(pa.body, pb.body, {
        pivotA: new CANNON.Vec3(piv.x - pa.local.x, piv.y - pa.local.y, 0), pivotB: new CANNON.Vec3(piv.x - pb.local.x, piv.y - pb.local.y, 0),
        axisA: CANNON.Vec3.UNIT_Y, axisB: CANNON.Vec3.UNIT_Y, angle, twistAngle: twist,
      });
      c.collideConnected = false; dm.constraints.push(c);
    };
    J('pelvis', 'torso', 1.07, 0, 0.4, 0.3); J('torso', 'head', 1.6, 0, 0.5, 0.6);
    J('torso', 'uArmL', 1.56, -0.25, 1.4, 0.5); J('uArmL', 'lArmL', 1.27, -0.25, 1.0, 0.2);
    J('torso', 'uArmR', 1.56, 0.25, 1.4, 0.5); J('uArmR', 'lArmR', 1.27, 0.25, 1.0, 0.2);
    J('pelvis', 'thighL', 0.89, -0.1, 0.9, 0.3); J('thighL', 'shinL', 0.45, -0.1, 0.9, 0.1);
    J('pelvis', 'thighR', 0.89, 0.1, 0.9, 0.3); J('thighR', 'shinR', 0.45, 0.1, 0.9, 0.1);
    // HP-bord
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; dm.hpCanvas = cv;
    dm.hpTex = new THREE.CanvasTexture(cv);
    dm.hpSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: dm.hpTex, depthTest: true })); dm.hpSprite.scale.set(0.8, 0.2, 1); G.scene.add(dm.hpSprite);
    this.drawHp(dm, null);
    // standaard voetstuk
    if (type !== 'rail') { const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 0.05, 20), getMat('gridDark')); base.position.set(x, 0.025, z); base.receiveShadow = true; G.scene.add(base); }
    this.dummies.push(dm); this.poseDummy(dm, 0);
    return dm;
  }
  drawHp(dm, last) {
    const x = dm.hpCanvas.getContext('2d'); x.clearRect(0, 0, 256, 64);
    x.fillStyle = 'rgba(0,0,0,0.6)'; x.fillRect(0, 0, 256, 64);
    x.fillStyle = dm.hp > 50 ? '#5fd35f' : dm.hp > 20 ? '#f2c230' : '#e74c3c'; x.fillRect(6, 40, 244 * Math.max(0, dm.hp) / 100, 16);
    x.fillStyle = '#fff'; x.font = 'bold 26px sans-serif'; x.fillText(dm.mode === 'alive' ? `HP ${Math.max(0, Math.round(dm.hp))}` : 'NEER', 8, 30);
    if (last) { x.textAlign = 'right'; x.fillStyle = last.head ? '#ff6b6b' : '#ffd166'; x.fillText(`-${Math.round(last.dmg)} ${last.part}`, 250, 30); x.textAlign = 'left'; }
    dm.hpTex.needsUpdate = true;
  }
  /** Zet kinematische onderdelen in de staande pose (met flinch). */
  poseDummy(dm, dt) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dm.yaw);
    const fl = new THREE.Quaternion().setFromEuler(new THREE.Euler(dm.flinch.x, dm.flinch.y, dm.flinch.z));
    const hip = new THREE.Vector3(0, 0.98, 0);
    for (const part of Object.values(dm.parts)) {
      const lp = part.local.clone(); let pq = q.clone();
      if (part.name !== 'pelvis' && !part.name.startsWith('thigh') && !part.name.startsWith('shin')) { lp.sub(hip).applyQuaternion(fl).add(hip); pq.multiply(fl); }
      const wp = lp.applyQuaternion(q).add(dm.base);
      const b = part.body;
      if (dt > 0) b.velocity.set((wp.x - b.position.x) / dt, (wp.y - b.position.y) / dt, (wp.z - b.position.z) / dt);
      b.position.set(wp.x, wp.y, wp.z); b.quaternion.set(pq.x, pq.y, pq.z, pq.w);
      part.mesh.position.copy(wp); part.mesh.quaternion.copy(pq);
    }
    dm.hpSprite.position.copy(dm.parts.head.mesh.position).y += 0.32;
  }
  /** Schade op een lichaamsdeel. impulse = kogelimpuls (Ns, al versterkt). */
  damageDummy(dm, partName, dmg, point, impulse, explosion = false) {
    const mult = { head: 4, torso: 1, pelvis: 0.9, uArmL: 0.6, lArmL: 0.5, uArmR: 0.6, lArmR: 0.5, thighL: 0.7, thighR: 0.7, shinL: 0.55, shinR: 0.55 }[partName] ?? 1;
    const total = explosion ? dmg : dmg * mult;
    const part = dm.parts[partName];
    if (dm.mode === 'alive') {
      dm.hp -= total;
      const loc = impulse.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -dm.yaw).multiplyScalar(0.02);
      dm.flinchV.x += clamp(-loc.z * (partName === 'head' ? 2 : 1), -3, 3); dm.flinchV.z += clamp(loc.x, -3, 3); dm.flinchV.y += rand(-0.5, 0.5);
      if (dm.hp <= 0) this.ragdoll(dm);
      this.drawHp(dm, { dmg: total, part: partLabel(partName), head: partName === 'head' });
    }
    if (dm.mode === 'ragdoll') {
      const rel = new CANNON.Vec3(point.x - part.body.position.x, point.y - part.body.position.y, point.z - part.body.position.z);
      part.body.applyImpulse(v3(impulse), rel);
    }
    return total;
  }
  ragdoll(dm) {
    dm.mode = 'ragdoll'; dm.deadAt = G.time;
    for (const c of dm.constraints) this.world.addConstraint(c);
    for (const p of Object.values(dm.parts)) { p.body.type = CANNON.Body.DYNAMIC; p.body.updateMassProperties(); p.body.wakeUp(); }
  }
  resetDummy(dm) {
    dm.mode = 'alive'; dm.hp = 100; dm.flinch.set(0, 0, 0); dm.flinchV.set(0, 0, 0);
    for (const c of dm.constraints) this.world.removeConstraint(c);
    for (const p of Object.values(dm.parts)) { p.body.type = CANNON.Body.KINEMATIC; p.body.velocity.setZero(); p.body.angularVelocity.setZero(); p.body.updateMassProperties(); }
    this.poseDummy(dm, 0); this.drawHp(dm, null);
  }
  updateDummies(dt) {
    for (const dm of this.dummies) {
      dm.t += dt;
      if (dm.mode === 'alive') {
        if (dm.type === 'rail') { const r = dm.opts.range || 9; dm.base.x = dm.origin.x + Math.sin(dm.t * (dm.opts.speed || 2.3) / r) * r; }
        if (dm.type === 'duck') { const c = (dm.t % 4.2); const up = c < 2.4 ? 1 : c < 2.7 ? 1 - (c - 2.4) / 0.3 : c < 3.9 ? 0 : (c - 3.9) / 0.3; dm.base.y = dm.origin.y - (1 - up) * 0.95; }
        // flinch-veer
        dm.flinchV.addScaledVector(dm.flinch, -90 * dt); dm.flinchV.multiplyScalar(Math.exp(-9 * dt)); dm.flinch.addScaledVector(dm.flinchV, dt);
        this.poseDummy(dm, dt);
      } else {
        for (const p of Object.values(dm.parts)) { p.mesh.position.copy(p.body.interpolatedPosition || p.body.position); p.mesh.quaternion.copy(p.body.interpolatedQuaternion || p.body.quaternion); }
        dm.hpSprite.position.copy(dm.parts.head.mesh.position).y += 0.35;
        if (G.time - dm.deadAt > 5) this.resetDummy(dm);
      }
    }
  }

  // ------------------------------------------------------------------ hulzen, magazijnen, gooibare objecten
  spawnCasing(pos, vel, kind = 'small') {
    const dims = { small: [0.0048, 0.019, 0xc9a43b], large: [0.006, 0.05, 0xc9a43b], shell: [0.0105, 0.065, 0xa82020], rocket: [0.02, 0.1, 0x444444] }[kind];
    let c = this.casings[this.casingIdx];
    if (!c || c.kind !== kind) {
      if (c) { G.scene.remove(c.mesh); this.world.removeBody(c.body); }
      const g = new THREE.CylinderGeometry(dims[0], dims[0], dims[1], 8); g.rotateZ(Math.PI / 2);
      const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: dims[2], metalness: kind === 'shell' ? 0.2 : 0.9, roughness: 0.3 }));
      if (kind === 'shell') { const cap = new THREE.Mesh(new THREE.CylinderGeometry(dims[0] * 1.05, dims[0] * 1.05, 0.012, 8).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xc9a43b, metalness: 0.9, roughness: 0.3 })); cap.position.x = dims[1] / 2 - 0.006; mesh.add(cap); }
      mesh.castShadow = true;
      const body = new CANNON.Body({ mass: 0.012, material: this.cmat('steel'), collisionFilterGroup: GROUP.small, collisionFilterMask: GROUP.world | GROUP.prop, linearDamping: 0.01, angularDamping: 0.05 });
      body.addShape(new CANNON.Box(new CANNON.Vec3(dims[1] / 2, dims[0], dims[0])));
      body.sleepSpeedLimit = 0.05;
      c = { mesh, body, kind, bounces: 0, last: 0 };
      body.addEventListener('collide', (e) => {
        const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
        if (v > 0.4 && c.bounces < 4 && G.time - c.last > 0.05) { c.bounces++; c.last = G.time; G.audio.casing(c.kind === 'shell' ? 'shell' : c.kind, MATS[e.body.userData?.mat]?.step || 'concrete', v, body.position); }
      });
      this.casings[this.casingIdx] = c;
    }
    this.casingIdx = (this.casingIdx + 1) % 50;
    if (!c.mesh.parent) { G.scene.add(c.mesh); this.world.addBody(c.body); }
    c.body.position.set(pos.x, pos.y, pos.z); c.body.velocity.set(vel.x, vel.y, vel.z);
    c.body.angularVelocity.set(rand(-20, 20), rand(-30, 30), rand(-20, 20)); c.body.quaternion.setFromEuler(0, G.player.yaw, 0);
    c.body.wakeUp(); c.bounces = 0; c.born = G.time; c.mesh.visible = true;
  }
  /** Leeg magazijn (of granaatpin/lepel) als physics-object. */
  spawnLoose(mesh, pos, quat, vel, angVel, mass = 0.15, kind = 'mag', size) {
    mesh.traverse((o) => { o.castShadow = true; });
    const bb = new THREE.Box3().setFromObject(mesh); const sz = size || bb.getSize(new THREE.Vector3());
    mesh.position.set(0, 0, 0); mesh.quaternion.identity();
    const wrap = new THREE.Group(); wrap.add(mesh);
    const prop = this.addProp(wrap, new CANNON.Box(new CANNON.Vec3(Math.max(0.004, sz.x / 2), Math.max(0.004, sz.y / 2), Math.max(0.004, sz.z / 2))), pos, { mass, mat: kind === 'mag' ? 'steel' : 'steel', debris: true, quat: new CANNON.Quaternion(quat.x, quat.y, quat.z, quat.w), vel, angVel, group: GROUP.small, kind });
    prop.body.collisionFilterMask = GROUP.world | GROUP.prop;
    return prop;
  }
  /** Gooibaar explosief (granaat / 40mm). opts: fuse, contact, type, onDetonate */
  spawnThrowable(mesh, pos, vel, opts) {
    const r = opts.radius || 0.04;
    const body = new CANNON.Body({ mass: opts.mass || 0.4, material: this.cmat(opts.mat || 'steel'), linearDamping: 0.02, angularDamping: 0.3, collisionFilterGroup: GROUP.small, collisionFilterMask: GROUP.world | GROUP.prop | GROUP.dummy | GROUP.debris });
    body.addShape(new CANNON.Sphere(r)); body.position.copy(v3(pos)); body.velocity.copy(v3(vel));
    body.angularVelocity.set(rand(-10, 10), rand(-10, 10), rand(-10, 10)); body.allowSleep = false;
    this.world.addBody(body); mesh.castShadow = true; G.scene.add(mesh);
    const t = { mesh, body, born: G.time, done: false, ...opts, lastSound: 0 };
    body.addEventListener('collide', (e) => {
      const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (v > 1 && G.time - t.lastSound > 0.1) { t.lastSound = G.time; G.audio.thud(0.5, v * 2, e.body.userData?.mat === 'steel' ? 'steel' : 'concrete', G.player.pos.distanceTo(mesh.position), mesh.position); }
      if (t.contact && G.time - t.born > (t.armTime || 0.05) && !t.done) { t.done = true; this.timers.push({ t: G.time, fn: () => this.detonate(t) }); }
      else if (t.contact && !t.done) t.contact = false; // niet-gewapende 40mm stuitert alleen (te dichtbij)
    });
    this.throwables.push(t); return t;
  }
  detonate(t) {
    t.done = true; G.scene.remove(t.mesh); this.world.removeBody(t.body);
    const p = new THREE.Vector3().copy(t.body.position);
    t.onDetonate ? t.onDetonate(p, t) : this.explode(p, 1, 8);
    this.throwables.splice(this.throwables.indexOf(t), 1);
  }

  // ------------------------------------------------------------------ hoofdlus
  update(dt) {
    this.world.step(1 / 100, dt, 3); // max 3 substeps: geen vertragingsspiraal bij lage fps
    for (const arr of [this.props, this.debris]) for (const p of arr) {
      const b = p.body; if (b.sleepState === CANNON.Body.SLEEPING && p.synced) continue;
      p.mesh.position.copy(b.interpolatedPosition); p.mesh.quaternion.copy(b.interpolatedQuaternion); p.synced = true;
      if (b.position.y < -20) this.timers.push({ t: G.time, fn: () => this.removeProp(p) });
    }
    for (const c of this.casings) if (c && c.mesh.parent) {
      c.mesh.position.copy(c.body.interpolatedPosition); c.mesh.quaternion.copy(c.body.interpolatedQuaternion);
      if (G.time - c.born > 25) { G.scene.remove(c.mesh); this.world.removeBody(c.body); }
    }
    for (const t of this.throwables) {
      t.mesh.position.copy(t.body.interpolatedPosition); t.mesh.quaternion.copy(t.body.interpolatedQuaternion);
      if (t.fuse && !t.done && G.time >= t.fuseAt) this.timers.push({ t: G.time, fn: () => { if (!t.done) this.detonate(t); } });
      if (t.update) t.update(t, dt);
    }
    // debris na 20 s opruimen (alleen als niet in beeld dichtbij)
    for (const d of this.debris) if (G.time - d.born > 30 && d.kind !== 'mag') this.timers.push({ t: G.time, fn: () => this.removeProp(d) });
    for (const m of this.debris) if (m.kind === 'mag' && G.time - m.born > 60) this.timers.push({ t: G.time, fn: () => this.removeProp(m) });
    // timers
    const due = this.timers.filter((x) => G.time >= x.t); this.timers = this.timers.filter((x) => G.time < x.t);
    for (const x of due) x.fn();
    // brandende vaten en lekken
    for (const f of this.fires) if (!f.prop.removed) G.fx.fire(f.prop.mesh.position.clone().add(new THREE.Vector3(rand(-0.15, 0.15), 0.5, rand(-0.15, 0.15))), 1);
    this.fires = this.fires.filter((f) => !f.prop.removed && G.time < f.until + 0.1);
    for (const l of this.leaks) {
      if (l.prop.removed || G.time > l.until) continue;
      const wp = l.local.clone().applyMatrix4(l.prop.mesh.matrixWorld);
      const wn = l.n.clone().applyQuaternion(l.prop.mesh.quaternion);
      if (l.fire) G.fx.fire(wp, 0.5); else G.fx.liquid(wp, wn);
    }
    this.leaks = this.leaks.filter((l) => !l.prop.removed && G.time < l.until);
    this.updateDummies(dt);
    if (G.debug.physicsDebug) this.updateDebug(); else if (this.debugGroup.parent) G.scene.remove(this.debugGroup);
  }
  /** Physics-debug: draadmodellen van alle lichamen (groen = wakker, blauw = slapend). */
  updateDebug() {
    if (!this.debugGroup.parent) G.scene.add(this.debugGroup);
    const seen = new Set();
    for (const b of this.world.bodies) {
      if (b.mass === 0 && b.type !== CANNON.Body.KINEMATIC) continue;
      seen.add(b.id);
      let m = this.debugMeshes.get(b.id);
      if (!m) {
        m = new THREE.Group();
        b.shapes.forEach((s, i) => {
          let g;
          if (s instanceof CANNON.Box) g = new THREE.BoxGeometry(s.halfExtents.x * 2, s.halfExtents.y * 2, s.halfExtents.z * 2);
          else if (s instanceof CANNON.Sphere) g = new THREE.SphereGeometry(s.radius, 8, 6);
          else if (s instanceof CANNON.Cylinder) g = new THREE.CylinderGeometry(s.radiusTop, s.radiusBottom, s.height, 8);
          else return;
          const w = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0x00ff66, depthTest: false }));
          w.position.copy(b.shapeOffsets[i]); w.quaternion.copy(b.shapeOrientations[i]); w.renderOrder = 11; m.add(w);
        });
        this.debugGroup.add(m); this.debugMeshes.set(b.id, m);
      }
      m.position.copy(b.position); m.quaternion.copy(b.quaternion);
      const col = b.sleepState === CANNON.Body.SLEEPING ? 0x3070ff : 0x00ff66;
      m.children.forEach((c) => c.material.color.setHex(col));
    }
    for (const [id, m] of this.debugMeshes) if (!seen.has(id)) { this.debugGroup.remove(m); this.debugMeshes.delete(id); }
  }

  /** Bouw de begin-opstelling van alle losse objecten (ook gebruikt bij reset). */
  spawnInitial() {
    // physics-zone (west)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3 - i; j++) this.crate(-30 + j * 0.85 + i * 0.42, i * 0.8, -6);
    this.crate(-24, 0, -10, 1.0); this.crate(-22.6, 0, -10, 0.6);
    this.barrel(-20, 0, -8); this.barrel(-20.7, 0, -8.3); this.barrel(-20.3, 0, -7.4);
    this.barrel(-18, 0, -12, true); this.barrel(-17.3, 0, -12.2, true);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4 - i; j++) this.box(-26 + j * 0.52 + i * 0.26, i * 0.4, 2);
    addStatic(1.6, 0.9, 0.7, -21, 0.45, 4, 'wood', 'wood'); // tafel voor flessen
    for (let i = 0; i < 6; i++) this.bottle(-21.6 + i * 0.24, 0.9, 4);
    for (let i = 0; i < 4; i++) this.can(-21.4 + i * 0.25, 0.9, 4.25);
    for (let i = 0; i < 5; i++) this.cone(-30 + i * 1.2, 0, 8);
    this.ball(-24, 0, 8); this.ball(-23, 0, 9, 0.12); this.ball(-25, 0, 10, 0.35);
    for (let i = 0; i < 4; i++) this.plank(-36 + i * 0.4, 0, 2, 2.2);
    this.seesaw(-30, 12);
    this.crate(-34, 1.5, -6.2, 0.6); this.ball(-34, 1.6, -7.5, 0.2); // op de helling
    // explosiezone
    this.barrel(-24, 0, -30, true); this.barrel(-23.3, 0, -30.4, true); this.barrel(-22.8, 0, -29.8, true);
    this.barrel(-30, 0, -24, true); this.barrel(-34, 0, -22);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) this.crate(-28 + j * 0.9, i * 0.8, -36);
    for (let i = 0; i < 6; i++) this.box(-35 + i * 0.6, 0, -36);
    if (!this.zonePanesBuilt) { this.zonePanesBuilt = true; }
    this.addGlassPane(-34, 1.2, -27, 2, 2, 0.01); this.addGlassPane(-20, 1.2, -36, 2, 2, 0.01);
  }
  spawnDummies() {
    this.addDummy(18, 14, Math.PI, 'static'); this.addDummy(22, 14, Math.PI, 'static'); this.addDummy(26, 14, Math.PI, 'static', { color: 0x8aa0b8 });
    this.addDummy(27, 30, Math.PI, 'rail', { range: 9, speed: 2.4 });
    addStatic(20, 0.08, 0.2, 27, 0.04, 30, 'steel', 'gridDark', { noPlayer: true }); // rail
    this.addDummy(33, 21, Math.PI, 'duck'); addStatic(1.4, 1.1, 0.4, 33, 0.55, 20.4, 'concrete', 'gridGrey');
    this.addDummy(-26, -26, 0, 'static'); this.addDummy(-31, -33, 0.6, 'static');
  }
  /** Reset: verwijder alle losse objecten en bouw opnieuw op. */
  resetAll() {
    for (const p of [...this.props]) if (!p.permanent) this.removeProp(p);
    for (const d of [...this.debris]) this.removeProp(d);
    for (const p of this.props) if (p.permanent) { p.body.velocity.setZero(); p.body.angularVelocity.setZero(); }
    for (const pane of this.panes || []) if (pane.broken) { pane.broken = false; G.scene.add(pane.mesh); this.world.addBody(pane.body); G.statics.push(pane.stat); G.hitMeshes.push(pane.mesh); }
    for (const pane of this.panes || []) if (pane.temp) { /* niet gebruikt */ }
    // zone-ruiten uit spawnInitial niet dubbel toevoegen
    const keep = (this.panes || []).filter((p, i) => i === 0 || p.keep); // materiaalmuur-ruit + kaartramen
    for (const pane of (this.panes || []).filter((p) => !keep.includes(p))) { if (!pane.broken) { G.scene.remove(pane.mesh); this.world.removeBody(pane.body); const si = G.statics.indexOf(pane.stat); if (si >= 0) G.statics.splice(si, 1); const hi = G.hitMeshes.indexOf(pane.mesh); if (hi >= 0) G.hitMeshes.splice(hi, 1); } }
    this.panes = keep;
    for (const t of [...this.throwables]) { G.scene.remove(t.mesh); this.world.removeBody(t.body); }
    this.throwables = []; this.fires = []; this.leaks = []; this.timers = [];
    for (const dm of this.dummies) this.resetDummy(dm);
    this.spawnInitial();
    G.fx.clearDecals();
  }
  /** Debug-spawnmenu. */
  spawn(kind, pos) {
    const { x, y, z } = pos;
    switch (kind) {
      case 'crate': return this.crate(x, y, z);
      case 'barrel': return this.barrel(x, y, z);
      case 'explosive': return this.barrel(x, y, z, true);
      case 'box': return this.box(x, y, z);
      case 'bottle': return this.bottle(x, y, z);
      case 'ball': return this.ball(x, y, z);
      case 'cone': return this.cone(x, y, z);
      case 'plank': return this.plank(x, y, z);
      case 'dummy': return this.addDummy(x, z, G.player.yaw + Math.PI, 'static');
    }
  }
}
function partLabel(n) { return { head: 'HOOFD', torso: 'TORSO', pelvis: 'BEKKEN', uArmL: 'ARM', lArmL: 'ARM', uArmR: 'ARM', lArmR: 'ARM', thighL: 'BEEN', thighR: 'BEEN', shinL: 'BEEN', shinR: 'BEEN' }[n]; }
