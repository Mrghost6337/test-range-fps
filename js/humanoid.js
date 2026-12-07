// humanoid.js — gedetailleerd (procedureel) menselijk model voor de speler (full-body) en tegenstanders.
// Opbouw: 11 starre segmenten (zelfde verdeling als de ragdoll-poppen, zodat ragdoll-physics en hitboxes 1-op-1 passen):
//   pelvis, torso, head, uArmL/R, lArmL/R, thighL/R, shinL/R.
// Elk segment is een groep met detail (uniform met camo, plate carrier met magazijntassen, helm, handschoenen, laarzen).
// Animatie is volledig procedureel:
//   - benen: looppatroon met geplante voeten + 2-bone IK (knieën buigen vanzelf bij hurken en lopen),
//   - armen: 2-bone IK naar de greep- en support-sockets van het wapen (handen blijven altijd op het wapen),
//   - romp/hoofd volgen de richtrichting; flinch-veer bij treffers; bij overlijden → ragdoll (cannon-es).
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { G, clamp, lerp } from './core.js';
import { pbr, rbox, camoTex, texSet, mergeChildren } from './geo.js';
import { buildModel } from './viewmodel.js';
import { WEAPONS } from './weapondata.js';

export const SIZES = {
  pelvis: [0.32, 0.18, 0.18], torso: [0.38, 0.5, 0.22], head: [0.11],
  uArmL: [0.09, 0.3, 0.09], lArmL: [0.08, 0.28, 0.08], uArmR: [0.09, 0.3, 0.09], lArmR: [0.08, 0.28, 0.08],
  thighL: [0.13, 0.42, 0.13], shinL: [0.11, 0.44, 0.11], thighR: [0.13, 0.42, 0.13], shinR: [0.11, 0.44, 0.11],
};
const MASS = { pelvis: 10, torso: 22, head: 5, uArmL: 2.5, lArmL: 1.8, uArmR: 2.5, lArmR: 1.8, thighL: 7, shinL: 4, thighR: 7, shinR: 4 };
const L_UA = 0.29, L_LA = 0.27, L_TH = 0.44, L_SH = 0.47;

const TEAMS = {
  player: { camo: ['#5a6146', '#3f4632', '#6f6a4c', '#2c2f25'], vest: 0x5b5a44, gear: 0x3d3e30, helmet: 0x4f5540, face: 'helmet' },
  enemy: { camo: ['#9b8a66', '#7a6a4c', '#b8a682', '#5e5240'], vest: 0x6b5f45, gear: 0x4a4233, helmet: 0x6f6550, face: 'balaclava' },
};
const matCache = {};
function mats(team) {
  if (matCache[team]) return matCache[team];
  const T = TEAMS[team], f = texSet('fabric');
  const camo = new THREE.MeshStandardMaterial({ map: camoTex(team, T.camo), normalMap: f.n, roughnessMap: f.r, roughness: 0.95 });
  const M = {
    camo, vest: pbr({ color: T.vest, roughness: 0.92, set: 'fabric', nScale: 1.2 }), gear: pbr({ color: T.gear, roughness: 0.9, set: 'fabric', nScale: 1.2 }),
    dark: pbr({ color: 0x1a1a1a, roughness: 0.6, metalness: 0.3, set: 'fine', nScale: 0.4 }), skin: new THREE.MeshStandardMaterial({ color: 0xc69477, roughness: 0.6 }),
    glove: pbr({ color: 0x24231f, roughness: 0.85, set: 'fabric', nScale: 0.8 }), boot: pbr({ color: 0x3a2f24, roughness: 0.75, set: 'rubber', nScale: 0.7 }),
    sole: pbr({ color: 0x151412, roughness: 0.95, set: 'rubber', nScale: 1 }), helmet: pbr({ color: T.helmet, roughness: 0.85, set: 'stipple', nScale: 0.4 }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0x1a2a20, roughness: 0.05, metalness: 0.5, clearcoat: 1 }), mag: pbr({ color: 0x1f1f1f, roughness: 0.6, set: 'fine', nScale: 0.3 }),
    bala: pbr({ color: 0x1e1f1c, roughness: 0.95, set: 'fabric', nScale: 1 }),
  };
  return (matCache[team] = M);
}
const box = (g, m, w, h, d, x, y, z, r = null, rot = null) => { const o = new THREE.Mesh(rbox(w, h, d, r), m); o.position.set(x, y, z); if (rot) o.rotation.set(...rot); g.add(o); return o; };
const cap = (g, m, r, len, x, y, z, rot = null) => { const o = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 12), m); o.position.set(x, y, z); if (rot) o.rotation.set(...rot); g.add(o); return o; };

/** Bouw het detail per segment (lokaal: centrum van het segment, +Y naar het proximale gewricht, -Z = voorkant). */
function buildPart(name, M, T) {
  const g = new THREE.Group(); g.name = name;
  const side = name.endsWith('L') ? -1 : 1;
  switch (name) {
    case 'pelvis':
      box(g, M.camo, 0.32, 0.2, 0.2, 0, -0.01, 0, 0.06);
      box(g, M.gear, 0.345, 0.055, 0.215, 0, 0.065, 0, 0.02); // riem
      box(g, M.dark, 0.05, 0.035, 0.012, 0, 0.065, -0.11, 0.004); // gesp
      box(g, M.gear, 0.07, 0.09, 0.05, -0.15, 0.02, 0.06, 0.012); box(g, M.gear, 0.07, 0.09, 0.05, 0.15, 0.02, 0.06, 0.012); // heuptassen
      break;
    case 'torso':
      box(g, M.camo, 0.36, 0.48, 0.2, 0, 0, 0, 0.07);
      box(g, M.vest, 0.33, 0.32, 0.05, 0, 0.03, -0.112, 0.015); // voorplaat
      box(g, M.vest, 0.33, 0.34, 0.05, 0, 0.03, 0.112, 0.015);  // achterplaat
      box(g, M.vest, 0.385, 0.13, 0.25, 0, -0.13, 0, 0.03);       // cummerbund
      for (const sx of [-1, 1]) box(g, M.vest, 0.07, 0.04, 0.24, sx * 0.12, 0.215, 0, 0.012); // schouderbanden
      for (let i = 0; i < 3; i++) { // magazijntassen met magazijnen erin
        box(g, M.gear, 0.075, 0.1, 0.045, -0.085 + i * 0.085, -0.07, -0.152, 0.01);
        box(g, M.mag, 0.025, 0.03, 0.06, -0.085 + i * 0.085, -0.008, -0.152, 0.004);
      }
      box(g, M.gear, 0.08, 0.12, 0.05, -0.1, 0.07, -0.152, 0.012); // radio-tas
      box(g, M.dark, 0.012, 0.12, 0.012, -0.12, 0.17, -0.152, 0.004); // antenne-aanzet
      box(g, M.gear, 0.22, 0.2, 0.07, 0, 0.0, 0.16, 0.02); // rugpaneel
      box(g, M.camo, 0.14, 0.05, 0.14, 0, 0.255, 0, 0.02); // kraag
      break;
    case 'head': {
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 12), M.skin); neck.position.y = -0.11; g.add(neck);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), T.face === 'balaclava' ? M.bala : M.skin); head.scale.set(0.92, 1.1, 1.0); g.add(head);
      // gezicht: neus/kaak-aanzet
      box(g, T.face === 'balaclava' ? M.bala : M.skin, 0.03, 0.04, 0.03, 0, -0.01, -0.095, 0.012);
      // helm met rand, NVG-mount en oorkappen
      const hel = new THREE.Mesh(new THREE.SphereGeometry(0.122, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), M.helmet); hel.position.y = 0.02; hel.scale.set(0.98, 1, 1.05); g.add(hel);
      box(g, M.dark, 0.06, 0.04, 0.025, 0, 0.07, -0.118, 0.008); // NVG-shroud
      for (const sx of [-1, 1]) { box(g, M.dark, 0.012, 0.02, 0.15, sx * 0.118, 0.03, 0, 0.004); const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 16), M.gear); ear.rotation.z = Math.PI / 2; ear.position.set(sx * 0.1, -0.01, 0.0); g.add(ear); }
      // stofbril
      box(g, M.gear, 0.19, 0.03, 0.02, 0, 0.02, -0.098, 0.008); box(g, M.lens, 0.15, 0.04, 0.012, 0, 0.02, -0.108, 0.01);
      break;
    }
    case 'uArmL': case 'uArmR':
      cap(g, M.camo, 0.05, 0.2, 0, 0, 0);
      box(g, M.camo, 0.03, 0.08, 0.07, side * 0.045, 0.06, 0, 0.012); // schouder-zak
      break;
    case 'lArmL': case 'lArmR':
      cap(g, M.camo, 0.044, 0.15, 0, 0.03, 0);
      box(g, M.glove, 0.07, 0.1, 0.04, 0, -0.16, 0, 0.015); // handpalm
      box(g, M.glove, 0.065, 0.055, 0.03, 0, -0.225, -0.015, 0.012, [0.5, 0, 0]); // vingers (gekruld)
      box(g, M.glove, 0.025, 0.05, 0.025, side * -0.035, -0.17, -0.025, 0.01, [0, 0, side * 0.5]); // duim
      box(g, M.dark, 0.06, 0.03, 0.045, 0, -0.105, 0, 0.01); // knokkel-/polsbescherming
      break;
    case 'thighL': case 'thighR':
      cap(g, M.camo, 0.07, 0.28, 0, 0, 0);
      box(g, M.camo, 0.03, 0.12, 0.1, side * 0.07, -0.02, 0, 0.015); // beenzak
      box(g, M.dark, 0.09, 0.11, 0.04, 0, -0.19, -0.065, 0.02); // kniebeschermer
      if (side > 0) box(g, M.gear, 0.05, 0.16, 0.09, 0.09, 0.05, 0.01, 0.015); // dij-holster
      break;
    case 'shinL': case 'shinR':
      cap(g, M.camo, 0.058, 0.24, 0, 0.06, 0);
      box(g, M.boot, 0.105, 0.15, 0.13, 0, -0.15, 0.0, 0.03);      // schacht
      box(g, M.boot, 0.1, 0.07, 0.17, 0, -0.195, -0.04, 0.03);    // voet
      box(g, M.sole, 0.11, 0.025, 0.28, 0, -0.225, -0.035, 0.01); // zool
      break;
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/** Zet een segment tussen twee gewrichten: -Y wijst van proximaal (a) naar distaal (b); fwd bepaalt de draaiing. */
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3(), _m = new THREE.Matrix4();
function placeSeg(g, a, b, fwd) {
  _Y.subVectors(a, b).normalize();
  _Z.copy(fwd).negate().addScaledVector(_Y, -_Y.dot(fwd.clone().negate())); if (_Z.lengthSq() < 1e-6) _Z.set(0, 0, 1); _Z.normalize();
  _X.crossVectors(_Y, _Z).normalize(); _Z.crossVectors(_X, _Y);
  g.quaternion.setFromRotationMatrix(_m.makeBasis(_X, _Y, _Z)); g.position.addVectors(a, b).multiplyScalar(0.5);
}
/** 2-bone IK: schouder/heup a → doel t, lengtes L1/L2, pole-richting. Geeft [knie/elleboog, eindpunt]. */
function ik2(a, t, L1, L2, pole) {
  const d = new THREE.Vector3().subVectors(t, a), dist = clamp(d.length(), 0.02, L1 + L2 - 0.001); d.normalize();
  const x = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, L1 * L1 - x * x));
  const pd = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return [a.clone().addScaledVector(d, x).addScaledVector(pd, h), a.clone().addScaledVector(d, dist)];
}

export class Humanoid {
  /** team: 'player' | 'enemy'; opts: {weapon, hide:[part...], hitData, shadow} */
  constructor(team, opts = {}) {
    this.team = team; this.M = mats(team); const T = TEAMS[team];
    this.parts = {}; this.hide = new Set(opts.hide || []);
    for (const name of Object.keys(SIZES)) {
      const g = mergeChildren(buildPart(name, this.M, T)); G.scene.add(g); if (this.hide.has(name)) g.visible = false;
      const sz = SIZES[name];
      const hit = new THREE.Mesh(name === 'head' ? new THREE.SphereGeometry(sz[0] * 1.05, 10, 8) : new THREE.BoxGeometry(...sz), new THREE.MeshBasicMaterial({ color: name === 'head' ? 0xff3030 : name === 'torso' || name === 'pelvis' ? 0xffd030 : 0x30ff60, wireframe: true, depthTest: false }));
      hit.visible = false; hit.renderOrder = 10; g.add(hit);
      if (opts.hitData) { hit.userData = { mat: 'flesh', ...opts.hitData, part: name }; G.hitMeshes.push(hit); }
      this.parts[name] = { g, hit, prev: new THREE.Vector3() };
    }
    if (opts.weapon) {
      const m = buildModel(WEAPONS[opts.weapon].model); this.weapon = m; m.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      G.scene.add(m.root);
    }
    this.phase = Math.random() * 6; this.flinch = new THREE.Vector3(); this.flinchV = new THREE.Vector3();
    this.joints = {}; this.dead = false;
  }
  showHitboxes(v) { for (const p of Object.values(this.parts)) p.hit.visible = v; }
  /** Treffer-schok (lokale richting). */
  hitReact(dirLocalX, dirLocalZ, k = 1) { this.flinchV.x += clamp(-dirLocalZ, -3, 3) * k; this.flinchV.z += clamp(dirLocalX, -3, 3) * k; }
  /**
   * Pose. s = {pos (voeten op grond), yaw, pitch (richten), crouch 0..1, vel (wereld), aiming 0..1 (0 = low-ready), dt, air, slide}
   */
  pose(s) {
    if (this.dead) return;
    const dt = s.dt || 0.016, J = this.joints;
    // flinch-veer
    this.flinchV.addScaledVector(this.flinch, -90 * dt); this.flinchV.multiplyScalar(Math.exp(-9 * dt)); this.flinch.addScaledVector(this.flinchV, dt);
    const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(qy), right = new THREE.Vector3(1, 0, 0).applyQuaternion(qy), UP = new THREE.Vector3(0, 1, 0);
    // looppatroon
    const v = s.vel || new THREE.Vector3(), sp = Math.hypot(v.x, v.z), amt = clamp(sp / 2.2, 0, 1.4);
    const stride = lerp(1.1, 1.6, clamp(sp / 6, 0, 1));
    this.phase += (sp / stride) * Math.PI * dt;
    const c = s.crouch || 0, slide = s.slide ? 1 : 0;
    const bob = -Math.abs(Math.cos(this.phase)) * 0.035 * Math.min(1, amt);
    const P = new THREE.Vector3().copy(s.pos).addScaledVector(UP, 0.98 - c * 0.36 - slide * 0.45 + bob).addScaledVector(fwd, c * 0.04);
    const qp = qy.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-c * 0.15 - slide * 0.5, 0, Math.sin(this.phase) * 0.04 * amt)));
    // romp en hoofd
    const pitch = s.pitch || 0, aim = s.aiming ?? 1;
    const spine = P.clone().add(new THREE.Vector3(0, 0.09, 0).applyQuaternion(qp));
    const qt = qy.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(clamp(pitch * 0.45, -0.5, 0.5) - c * 0.12 + this.flinch.x * 0.6 - amt * 0.08, Math.sin(this.phase) * -0.05 * amt, this.flinch.z * 0.6)));
    const torsoC = spine.clone().add(new THREE.Vector3(0, 0.26, 0).applyQuaternion(qt));
    const neck = spine.clone().add(new THREE.Vector3(0, 0.52, 0).applyQuaternion(qt));
    const qh = qy.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(clamp(pitch, -1, 1) * 0.7 + this.flinch.x, 0, this.flinch.z)));
    const headC = neck.clone().add(new THREE.Vector3(0, 0.12, 0).applyQuaternion(qh));
    this.setPart('pelvis', P, qp); this.setPart('torso', torsoC, qt); this.setPart('head', headC, qh);
    J.neck = neck; J.spine = spine; J.headC = headC;
    // benen: voetdoelen uit het looppatroon, IK, knie naar voren
    const mv = sp > 0.15 ? new THREE.Vector3(v.x, 0, v.z).normalize() : fwd;
    for (const k of [-1, 1]) {
      const side = k < 0 ? 'L' : 'R', ph = this.phase + (k > 0 ? Math.PI : 0);
      const hip = P.clone().add(new THREE.Vector3(k * 0.1, -0.09, 0).applyQuaternion(qp));
      const f = Math.sin(ph) * stride * 0.32 * Math.min(1, amt), lift = s.air ? 0.25 : Math.max(0, Math.cos(ph)) * 0.13 * Math.min(1, amt);
      const foot = new THREE.Vector3().copy(s.pos).addScaledVector(right, k * (0.12 + c * 0.04)).addScaledVector(mv, f).addScaledVector(UP, lift);
      if (slide) foot.addScaledVector(fwd, k > 0 ? 0.55 : 0.15).y = s.pos.y + 0.06 + (k > 0 ? 0 : 0.1);
      if (c > 0.5 && sp < 0.3 && k < 0) foot.addScaledVector(fwd, 0.2); // knielende houding: één voet naar voren
      const pole = fwd.clone().multiplyScalar(1).addScaledVector(right, k * 0.15);
      const [knee, end] = ik2(hip, foot, L_TH, L_SH, pole);
      this.placeLimb('thigh' + side, hip, knee, fwd); this.placeLimb('shin' + side, knee, end, fwd);
    }
    // wapen + armen
    if (this.weapon) {
      const qa = qy.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(lerp(-0.75, pitch, aim) + this.flinch.x * 0.8, lerp(0.5, 0, aim), lerp(0.25, 0, aim) + this.flinch.z)));
      const shR = spine.clone().add(new THREE.Vector3(0.19, 0.47, 0).applyQuaternion(qt));
      const pocket = shR.clone().add(new THREE.Vector3(-0.06, 0.02, -0.05).applyQuaternion(qa));
      const wr = this.weapon.root; wr.quaternion.copy(qa);
      wr.position.copy(pocket).sub(new THREE.Vector3(0, 0.035, 0.31).applyQuaternion(qa)); // kolf in de schouder
      wr.updateMatrixWorld(true);
      J.muzzle = this.weapon.sockets.muzzle.getWorldPosition(new THREE.Vector3());
      for (const [k, sock] of [[1, 'grip'], [-1, 'support']]) {
        const side = k < 0 ? 'L' : 'R', sh = spine.clone().add(new THREE.Vector3(k * 0.19, 0.47, 0).applyQuaternion(qt));
        const so = this.weapon.sockets[sock] || this.weapon.sockets.grip;
        const hand = so.getWorldPosition(new THREE.Vector3());
        const pole = new THREE.Vector3(0, -1, 0).addScaledVector(right, k * 0.9).addScaledVector(fwd, -0.2);
        const [elb, end] = ik2(sh, hand, L_UA, L_LA, pole);
        this.placeLimb('uArm' + side, sh, elb, fwd); this.placeLimb('lArm' + side, elb, end, fwd);
      }
    } else {
      for (const k of [-1, 1]) {
        const side = k < 0 ? 'L' : 'R', sh = spine.clone().add(new THREE.Vector3(k * 0.19, 0.47, 0).applyQuaternion(qt));
        const swing = Math.sin(this.phase + (k > 0 ? 0 : Math.PI)) * 0.25 * amt;
        const hand = sh.clone().add(new THREE.Vector3(k * 0.06, -0.5, -swing).applyQuaternion(qt));
        const [elb, end] = ik2(sh, hand, L_UA, L_LA, fwd.clone().negate().addScaledVector(UP, -0.3));
        this.placeLimb('uArm' + side, sh, elb, fwd); this.placeLimb('lArm' + side, elb, end, fwd);
      }
    }
  }
  setPart(name, p, q) { const g = this.parts[name].g; this.parts[name].prev.copy(g.position); g.position.copy(p); g.quaternion.copy(q); }
  placeLimb(name, a, b, fwd) { const pr = this.parts[name]; pr.prev.copy(pr.g.position); placeSeg(pr.g, a, b, fwd); }
  setVisible(v) { for (const [n, p] of Object.entries(this.parts)) p.g.visible = v && !this.hide.has(n); if (this.weapon) this.weapon.root.visible = v && !this.hide.has('weapon'); }

  /** Overgang naar ragdoll: cannon-bodies op de huidige segment-transforms, gewrichten op de huidige gewrichtsposities. */
  toRagdoll(hitPart, impulse, point, dt = 0.016) {
    if (this.dead) return; this.dead = true;
    const PH = G.physics, world = G.world; this.bodies = {}; this.constraints = [];
    for (const [name, pr] of Object.entries(this.parts)) {
      const sz = SIZES[name], g = pr.g;
      const body = new CANNON.Body({ mass: MASS[name], material: PH.cmat('flesh'), collisionFilterGroup: 4, collisionFilterMask: 1 | 2 | 8, linearDamping: 0.1, angularDamping: 0.4 });
      body.addShape(name === 'head' ? new CANNON.Sphere(sz[0]) : new CANNON.Box(new CANNON.Vec3(sz[0] / 2, sz[1] / 2, sz[2] / 2)));
      body.position.set(g.position.x, g.position.y, g.position.z); body.quaternion.set(g.quaternion.x, g.quaternion.y, g.quaternion.z, g.quaternion.w);
      const vel = g.position.clone().sub(pr.prev).divideScalar(Math.max(dt, 0.008)); if (vel.length() > 8) vel.setLength(8);
      body.velocity.set(vel.x, vel.y, vel.z);
      world.addBody(body); this.bodies[name] = body; pr.hit.userData.body = body;
    }
    const joint = (a, b, wp, angle, twist) => {
      const A = this.bodies[a], B = this.bodies[b];
      const la = A.pointToLocalFrame(new CANNON.Vec3(wp.x, wp.y, wp.z)), lb = B.pointToLocalFrame(new CANNON.Vec3(wp.x, wp.y, wp.z));
      const c = new CANNON.ConeTwistConstraint(A, B, { pivotA: la, pivotB: lb, axisA: CANNON.Vec3.UNIT_Y, axisB: CANNON.Vec3.UNIT_Y, angle, twistAngle: twist });
      c.collideConnected = false; world.addConstraint(c); this.constraints.push(c);
    };
    const end = (name, sign) => { const g = this.parts[name].g; return g.position.clone().add(new THREE.Vector3(0, sign * SIZES[name][1] / 2, 0).applyQuaternion(g.quaternion)); };
    joint('pelvis', 'torso', this.joints.spine, 0.4, 0.3); joint('torso', 'head', this.joints.neck, 0.5, 0.6);
    for (const s of ['L', 'R']) {
      joint('torso', 'uArm' + s, end('uArm' + s, 1), 1.4, 0.5); joint('uArm' + s, 'lArm' + s, end('uArm' + s, -1), 1.0, 0.2);
      joint('pelvis', 'thigh' + s, end('thigh' + s, 1), 0.9, 0.3); joint('thigh' + s, 'shin' + s, end('thigh' + s, -1), 0.9, 0.1);
    }
    if (hitPart && impulse) { const b = this.bodies[hitPart]; b.applyImpulse(new CANNON.Vec3(impulse.x, impulse.y, impulse.z), new CANNON.Vec3(point.x - b.position.x, point.y - b.position.y, point.z - b.position.z)); }
    // wapen valt los als physics-object
    if (this.weapon) {
      const wr = this.weapon.root, bb = new THREE.Box3().setFromObject(wr), sz = bb.getSize(new THREE.Vector3());
      const wb = new CANNON.Body({ mass: 3.5, material: PH.cmat('steel'), collisionFilterGroup: 8, collisionFilterMask: 1 | 2 });
      wb.addShape(new CANNON.Box(new CANNON.Vec3(0.025, 0.05, 0.4))); wb.position.set(wr.position.x, wr.position.y, wr.position.z); wb.quaternion.set(wr.quaternion.x, wr.quaternion.y, wr.quaternion.z, wr.quaternion.w);
      wb.velocity.copy(this.bodies.torso.velocity); world.addBody(wb); this.weaponBody = wb; void sz;
    }
  }
  /** Ragdoll: kopieer de body-transforms naar de segmenten. */
  syncRagdoll() {
    if (!this.dead) return;
    for (const [name, b] of Object.entries(this.bodies)) { const g = this.parts[name].g; g.position.copy(b.interpolatedPosition || b.position); g.quaternion.copy(b.interpolatedQuaternion || b.quaternion); }
    if (this.weaponBody) { const wr = this.weapon.root, b = this.weaponBody; wr.position.copy(b.interpolatedPosition || b.position); wr.quaternion.copy(b.interpolatedQuaternion || b.quaternion); }
  }
  /** Verwijder alles (bodies, meshes, hitboxes). */
  dispose() {
    for (const pr of Object.values(this.parts)) { G.scene.remove(pr.g); const i = G.hitMeshes.indexOf(pr.hit); if (i >= 0) G.hitMeshes.splice(i, 1); }
    if (this.weapon) G.scene.remove(this.weapon.root);
    for (const c of this.constraints || []) G.world.removeConstraint(c);
    for (const b of Object.values(this.bodies || {})) G.world.removeBody(b);
    if (this.weaponBody) G.world.removeBody(this.weaponBody);
  }
}
