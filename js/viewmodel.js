// viewmodel.js — first-person rig: blockout-modelbouwer (losse bewegende onderdelen + sockets), armen met 2-bone IK,
// gelede vingers, en een datagedreven clip-speler (keyframes + animation events).
import * as THREE from 'three';
import { G, sampleCurve, clamp, smooth, lerp } from './core.js';
import { rbox, extrude, lathe, rail, pbr, camoTex, texSet, mergeChildren } from './geo.js';

// ---------------------------------------------------------------- materialen
const M = {};
/** Materialen: PBR met procedurele normal/roughness-maps (geborsteld staal, gestippelde grepen, houtnerf, stof). */
export function vmMat(k) {
  if (M[k]) return M[k];
  const S = (o) => new THREE.MeshStandardMaterial(o);
  const table = {
    poly: pbr({ color: 0x24262a, roughness: 0.62, metalness: 0.05, set: 'fine', nScale: 0.35 }),
    polyGrip: pbr({ color: 0x222326, roughness: 0.85, metalness: 0.02, set: 'stipple', nScale: 0.9 }),
    polyTan: pbr({ color: 0x8d7d5f, roughness: 0.7, set: 'fine', nScale: 0.4 }),
    tanGrip: pbr({ color: 0x86765a, roughness: 0.85, set: 'stipple', nScale: 0.9 }),
    steel: pbr({ color: 0x8a9098, roughness: 0.3, metalness: 1, set: 'brushed', nScale: 0.25 }),
    blued: pbr({ color: 0x2c3036, roughness: 0.34, metalness: 0.85, set: 'brushed', nScale: 0.2, physical: true, clearcoat: 0.35, clearcoatRoughness: 0.4 }),
    dark: pbr({ color: 0x151618, roughness: 0.48, metalness: 0.65, set: 'fine', nScale: 0.3 }),
    parkerized: pbr({ color: 0x2b2d2c, roughness: 0.7, metalness: 0.55, set: 'fine', nScale: 0.6 }),
    wood: pbr({ color: 0xffffff, roughness: 0.55, set: 'wood', nScale: 0.5, physical: true, clearcoat: 0.25, clearcoatRoughness: 0.5 }),
    brass: S({ color: 0xd4ad45, roughness: 0.22, metalness: 1 }), copper: S({ color: 0xb06a3a, roughness: 0.3, metalness: 1 }),
    rubber: pbr({ color: 0x141414, roughness: 0.95, set: 'rubber', nScale: 0.8 }),
    olive: pbr({ color: 0x4e5638, roughness: 0.75, set: 'fine', nScale: 0.4 }),
    orange: S({ color: 0xff7a1a, emissive: 0x552200, roughness: 0.5 }), dot: S({ color: 0xe8ff9a, emissive: 0x9cff3a, emissiveIntensity: 1.2 }),
    red: S({ color: 0xb02020, roughness: 0.6 }), shell: S({ color: 0xa82020, roughness: 0.5 }), green: pbr({ color: 0x3a4a30, roughness: 0.7, set: 'fine', nScale: 0.4 }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0x0a1a2a, roughness: 0.05, metalness: 0.3, clearcoat: 1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x8fb8c8, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.25, clearcoat: 1 }),
    glove: pbr({ color: 0x2c2b28, roughness: 0.9, set: 'fabric', nScale: 0.6 }), gloveLeather: pbr({ color: 0x3b3229, roughness: 0.65, set: 'rubber', nScale: 0.5 }),
    sleeve: new THREE.MeshStandardMaterial({ map: camoTex('player', ['#5a6146', '#3f4632', '#6f6a4c', '#2c2f25']), normalMap: texSet('fabric').n, roughness: 0.95 }), cuff: pbr({ color: 0x3a3d33, roughness: 0.9, set: 'fabric', nScale: 1 }),
    watch: S({ color: 0x111111, roughness: 0.4, metalness: 0.5 }),
    reddot: S({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 3 }),
    knife: pbr({ color: 0xa8aeb4, roughness: 0.2, metalness: 1, set: 'brushed', nScale: 0.3 }), c4: pbr({ color: 0xd8cfb4, roughness: 0.9, set: 'fabric', nScale: 0.4 }), white: S({ color: 0xdddddd, roughness: 0.6 }),
  };
  return (M[k] = table[k] || table.poly);
}

/**
 * Bouw een blockout-model uit primitieven.
 * spec.groups: { naam: { parent, pivot:[x,y,z] } } — bewegende onderdelen (slide, bolt, mag, trigger, ...)
 * spec.parts: [groep, vorm, maten, pos, rot, materiaal]  (pos relatief aan het pivot van de groep)
 *   vormen: b=afgeronde doos[w,h,d]  rb=doos met eigen straal[w,h,d,r]  cz=cilinder langs z [r,len,r2?]  cy=langs y [r,h]  cx=langs x [r,len]
 *           s=bol[r]  t=torus[R,r,arc] (xy-vlak)  ex=zijprofiel {pts,w,bev,holes}  la=rotatieprofiel [[r,z],...]  rail=[lengte, breedte]
 * spec.sockets: { naam: [groep, x,y,z, rx,ry,rz] } — handposities, monding, ejection port, enz.
 */
export function buildModel(spec) {
  const root = new THREE.Group(), groups = { root };
  const order = Object.entries(spec.groups || {});
  // ouders eerst
  let guard = 0;
  while (order.length && guard++ < 50) {
    const [name, g] = order.shift();
    const parent = groups[g.parent || 'root'];
    if (!parent) { order.push([name, g]); continue; }
    const o = new THREE.Group(); o.name = name; o.position.set(...(g.pivot || [0, 0, 0])); if (g.rot) o.rotation.set(...g.rot); parent.add(o); groups[name] = o;
    o.userData.rest = { p: o.position.clone(), r: o.rotation.clone() };
  }
  for (const [gname, shape, d, p = [0, 0, 0], r = [0, 0, 0], mat = 'poly'] of spec.parts) {
    let geo;
    switch (shape) {
      case 'b': geo = rbox(d[0], d[1], d[2]); break;
      case 'rb': geo = rbox(d[0], d[1], d[2], d[3]); break;
      case 'cz': geo = new THREE.CylinderGeometry(d[2] ?? d[0], d[0], d[1], d[3] || 22); geo.rotateX(Math.PI / 2); break;
      case 'cy': geo = new THREE.CylinderGeometry(d[2] ?? d[0], d[0], d[1], d[3] || 22); break;
      case 'cx': geo = new THREE.CylinderGeometry(d[0], d[0], d[1], d[3] || 22); geo.rotateZ(Math.PI / 2); break;
      case 's': geo = new THREE.SphereGeometry(d[0], 18, 12); break;
      case 't': geo = new THREE.TorusGeometry(d[0], d[1], 8, 20, d[2] || Math.PI * 2); break;
      case 'ex': geo = extrude(d); break;
      case 'la': geo = lathe(d); break;
      case 'rail': geo = rail(d[0], d[1]); break;
    }
    const m = new THREE.Mesh(geo, vmMat(mat)); m.position.set(...p); m.rotation.set(...r);
    m.castShadow = false; groups[gname].add(m);
  }
  const sockets = {};
  for (const [name, so] of Object.entries(spec.sockets || {})) {
    const s = new THREE.Object3D(); s.position.set(...so.p);
    if (so.b) { // basis: X-as en Y-as → rotatie
      const X = new THREE.Vector3(...so.b[0]).normalize(), Y = new THREE.Vector3(...so.b[1]).normalize(), Z = new THREE.Vector3().crossVectors(X, Y);
      s.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    } else if (so.r) s.rotation.set(...so.r);
    s.userData.curl = so.curl ?? 1; groups[so.g].add(s); sockets[name] = s;
  }
  for (const g of Object.values(groups)) mergeChildren(g);
  return { root, groups, sockets };
}

// ---------------------------------------------------------------- handen
/**
 * Hand-frame: de greep-as is lokaal Y, de palm ligt aan de +X kant, vingers wikkelen rond de voorkant (-Z) naar links.
 * Poses: curl per vinger (0 = gestrekt, 1 = vuist), aparte wijsvinger (trekker) en duim.
 */
class Hand {
  constructor(left) {
    this.g = new THREE.Group(); this.left = left;
    if (left) this.g.scale.x = -1; // gespiegeld
    const gl = vmMat('glove'), lea = vmMat('gloveLeather'), r = 0.021;
    // handpalm + handrug: afgeronde volumes i.p.v. blokken
    const palm = new THREE.Mesh(rbox(0.027, 0.088, 0.078, 0.011, 3), gl); palm.position.set(r + 0.012, 0, 0.004); this.g.add(palm);
    const back = new THREE.Mesh(rbox(0.031, 0.07, 0.054, 0.013, 3), gl); back.position.set(r + 0.015, -0.006, 0.05); this.g.add(back); // pols-aanzet
    const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.019, 12, 10), gl); thenar.scale.set(0.8, 1.25, 1); thenar.position.set(r + 0.006, 0.03, 0.03); this.g.add(thenar); // duimmuis
    // knokkelbescherming + handrug-pad (leer) en klittenband-manchet
    const kn = new THREE.Mesh(rbox(0.008, 0.078, 0.022, 0.0035, 2), lea); kn.position.set(r + 0.027, 0, -0.021); this.g.add(kn);
    const pad = new THREE.Mesh(rbox(0.006, 0.05, 0.034, 0.003, 2), lea); pad.position.set(r + 0.027, -0.004, 0.014); this.g.add(pad);
    const strap = new THREE.Mesh(rbox(0.034, 0.016, 0.026, 0.004, 2), lea); strap.position.set(r + 0.03, -0.008, 0.083); this.g.add(strap);
    this.fingers = [];
    const ys = [0.031, 0.01, -0.011, -0.031], lens = [[0.042, 0.026, 0.02], [0.046, 0.029, 0.021], [0.043, 0.027, 0.02], [0.034, 0.021, 0.017]];
    const cap = (L, rr) => { const g = new THREE.CapsuleGeometry(rr, Math.max(0.001, L - rr * 1.2), 4, 10); g.rotateZ(Math.PI / 2); g.scale(1, 1, 1.08); return g; };
    for (let i = 0; i < 4; i++) {
      const base = new THREE.Group(); base.position.set(r + 0.006, ys[i], -r - 0.004); this.g.add(base);
      let parent = base; const segs = [];
      for (let k = 0; k < 3; k++) {
        const j = new THREE.Group(); parent.add(j);
        const L = lens[i][k], rr = (i === 3 ? 0.0078 : 0.0089) - k * 0.0008, seg = new THREE.Mesh(cap(L, rr), gl);
        seg.position.x = -L / 2; j.add(seg); segs.push(j);
        if (k === 2) { const tip = new THREE.Mesh(new THREE.SphereGeometry(rr * 0.98, 10, 8), lea); tip.scale.set(0.7, 1, 1); tip.position.x = -L + rr * 0.6; j.add(tip); } // grip-vingertop
        const next = new THREE.Group(); next.position.x = -L; j.add(next); parent = next;
      }
      this.fingers.push({ base, segs });
    }
    // duim
    const tb = new THREE.Group(); tb.position.set(r + 0.004, 0.045, -0.004); this.g.add(tb);
    const t1 = new THREE.Group(); tb.add(t1); const tm1 = new THREE.Mesh(cap(0.036, 0.0105), gl); tm1.position.x = -0.018; t1.add(tm1);
    const t2 = new THREE.Group(); t2.position.x = -0.036; t1.add(t2); const tm2 = new THREE.Mesh(cap(0.028, 0.0095), gl); tm2.position.x = -0.014; t2.add(tm2);
    const ttip = new THREE.Mesh(new THREE.SphereGeometry(0.0093, 10, 8), lea); ttip.scale.set(0.7, 1, 1); ttip.position.x = -0.024; t2.add(ttip);
    this.thumb = { tb, t1, t2 };
    this.hold = new THREE.Object3D(); if (left) this.hold.scale.x = -1; this.g.add(this.hold); // waar een vastgehouden object zit
    this.wrist = new THREE.Object3D(); this.wrist.position.set(r + 0.016, -0.01, 0.075); this.g.add(this.wrist);
    this.pose = { curl: [1, 1, 1, 1], trigger: 0, thumb: 0.5, spread: 0 };
    this.cur = { curl: [1, 1, 1, 1], trigger: 0, thumb: 0.5 };
  }
  /** Pas pose toe met vloeiende overgang. trigger: -1 = wijsvinger langs frame, 0..1 = op trekker. */
  update(dt) {
    const k = 1 - Math.exp(-dt * 18), c = this.cur, p = this.pose;
    for (let i = 0; i < 4; i++) c.curl[i] += (p.curl[i] - c.curl[i]) * k;
    c.trigger += (p.trigger - c.trigger) * k; c.thumb += (p.thumb - c.thumb) * k;
    this.fingers.forEach((f, i) => {
      let curl = c.curl[i];
      if (i === 0 && p.useTrigger) {
        // wijsvinger: recht naar voren langs het frame, of gekromd om de trekker
        f.base.rotation.set(0, -Math.PI / 2 + 0.25, -0.12);
        const t = clamp(c.trigger, 0, 1);
        f.segs[0].rotation.y = 0.05 + t * 0.25; f.segs[1].rotation.y = 0.15 + t * 0.85; f.segs[2].rotation.y = 0.1 + t * 0.6;
        return;
      }
      f.base.rotation.set(0, 0, (i - 1.5) * 0.02);
      f.segs[0].rotation.y = curl * 0.35; f.segs[1].rotation.y = curl * 1.45; f.segs[2].rotation.y = curl * 1.1;
    });
    this.thumb.tb.rotation.set(0.2, -0.9 + c.thumb * 0.5, 0.5 - c.thumb * 0.6);
    this.thumb.t2.rotation.y = 0.3 + c.thumb * 0.5;
  }
  set(curl, opts = {}) { this.pose.curl = Array.isArray(curl) ? curl : [curl, curl, curl, curl]; this.pose.thumb = opts.thumb ?? 0.5; this.pose.useTrigger = !!opts.trigger; if (opts.t !== undefined) this.pose.trigger = opts.t; }
}

// ---------------------------------------------------------------- armen met 2-bone IK
class Arm {
  constructor(left, scene) {
    this.left = left; this.shoulder0 = new THREE.Vector3(left ? -0.2 : 0.2, -0.28, 0.06); this.shoulder = this.shoulder0.clone();
    this.L1 = 0.31; this.L2 = 0.29;
    // spierprofiel (lathe): bovenarm met biceps-bolling, onderarm breed bij de elleboog en smal naar de pols
    const prof = (L, rs) => new THREE.LatheGeometry(rs.slice().reverse().map(([r, t]) => new THREE.Vector2(r, -t * L)), 20); // van onder naar boven → normalen naar buiten
    this.upper = new THREE.Mesh(prof(this.L1, [[0.001, -0.02], [0.044, 0], [0.048, 0.25], [0.047, 0.55], [0.042, 0.85], [0.04, 1.02], [0.001, 1.05]]), vmMat('sleeve'));
    this.fore = new THREE.Mesh(prof(this.L2, [[0.001, -0.03], [0.04, 0], [0.042, 0.18], [0.038, 0.5], [0.032, 0.8], [0.029, 1.0], [0.001, 1.02]]), vmMat('sleeve'));
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.032, 0.05, 16).translate(0, -this.L2 + 0.03, 0), vmMat('cuff')); this.fore.add(cuff);
    for (let i = 0; i < 3; i++) { const fold = new THREE.Mesh(new THREE.TorusGeometry(0.039 - i * 0.002, 0.0035, 6, 20), vmMat('sleeve')); fold.rotation.x = Math.PI / 2; fold.position.y = -0.05 - i * 0.045; fold.scale.set(1, 1, 0.6); this.fore.add(fold); } // stofplooien
    const patch = new THREE.Mesh(rbox(0.05, 0.06, 0.01, 0.004), vmMat('cuff')); patch.position.set(left ? -0.042 : 0.042, -0.12, 0); patch.rotation.y = left ? -Math.PI / 2 : Math.PI / 2; this.upper.add(patch); // mouw-patch
    const watch = left ? new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.035).translate(0.03, -this.L2 + 0.07, 0), vmMat('dark')) : null; if (watch) this.fore.add(watch);
    this.hand = new Hand(left);
    scene.add(this.upper, this.fore, this.hand.g);
    this.pole = new THREE.Vector3(left ? -0.8 : 0.8, -1, 0.35).normalize();
  }
  /** target: wereldpositie (vm-ruimte) en rotatie van de hand. */
  solve(handPos, handQuat) {
    this.hand.g.position.copy(handPos); this.hand.g.quaternion.copy(handQuat);
    this.hand.g.updateMatrixWorld(true);
    const wrist = new THREE.Vector3().setFromMatrixPosition(this.hand.wrist.matrixWorld);
    const S = this.shoulder.copy(this.shoulder0);
    let toT = wrist.clone().sub(S), d = toT.length();
    const reach = (this.L1 + this.L2) * 0.995;
    if (d > reach) { S.addScaledVector(toT.normalize(), d - reach); toT = wrist.clone().sub(S); d = reach; } // schouder schuift mee (protractie)
    const dir = toT.clone().normalize();
    // elleboog via cosinusregel, in het vlak van de pole-vector
    const a = clamp((this.L1 * this.L1 + d * d - this.L2 * this.L2) / (2 * this.L1 * d), -1, 1);
    const ang = Math.acos(a);
    const poleDir = this.pole.clone().sub(dir.clone().multiplyScalar(this.pole.dot(dir))).normalize();
    const elbow = S.clone().addScaledVector(dir, Math.cos(ang) * this.L1).addScaledVector(poleDir, Math.sin(ang) * this.L1);
    orient(this.upper, S, elbow); orient(this.fore, elbow, wrist);
  }
}
const UP = new THREE.Vector3(0, -1, 0);
function orient(mesh, a, b) {
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
}

// ---------------------------------------------------------------- rig
export class Rig {
  constructor(scene) {
    this.scene = scene;
    this.armR = new Arm(false, scene); this.armL = new Arm(true, scene);
    this.weaponRoot = new THREE.Group(); scene.add(this.weaponRoot); // procedurele + clip-transform
    this.free = new THREE.Object3D(); scene.add(this.free); // helper voor vrije doelen
  }
  /** Resolveer een clip-doel naar positie + rotatie in vm-ruimte. */
  resolveTarget(model, t, outP, outQ) {
    if (typeof t === 'string') {
      const s = model.sockets[t] || model.sockets.grip;
      s.updateWorldMatrix(true, false); s.matrixWorld.decompose(outP, outQ, tmpS);
      return;
    }
    // [x,y,z, rx,ry,rz] in vm-ruimte (camera-ruimte)
    outP.set(t[0], t[1], t[2]); outQ.setFromEuler(new THREE.Euler(t[3] || 0, t[4] || 0, t[5] || 0));
  }
}
const tmpS = new THREE.Vector3();

// ---------------------------------------------------------------- clip-speler
/**
 * Clip-formaat:
 * { dur, w: [[t, px,py,pz, rx,ry,rz], ...]   — additieve wapen-offset (Catmull-Rom)
 *   lh / rh: [[t, doel], ...]                — handdoelen (socket-naam of [x,y,z,rx,ry,rz]), smoothstep tussen sleutels
 *   ch: { kanaal: [[t, v], ...] }            — bewegende onderdelen (slide, bolt, mag, ...)
 *   ev: [[t, 'event', arg], ...] }           — animation events (geluid, effecten, munitie, magazijn-wissels)
 */
export class ClipPlayer {
  constructor() { this.clip = null; this.t = 0; this.speed = 1; this.firedEv = 0; this.onEvent = null; this.onEnd = null; this.name = ''; }
  play(name, clip, onEnd, speed = 1) { this.name = name; this.clip = clip; this.t = 0; this.firedEv = 0; this.onEnd = onEnd; this.speed = speed; }
  stop() { this.clip = null; this.name = ''; }
  get active() { return !!this.clip; }
  update(dt) {
    const c = this.clip; if (!c) return;
    this.t += dt * this.speed;
    const ev = c.ev || [];
    while (this.firedEv < ev.length && ev[this.firedEv][0] <= this.t) { const e = ev[this.firedEv++]; this.onEvent?.(e[1], e[2]); if (this.clip !== c) return; }
    if (this.t >= c.dur) { const cb = this.onEnd; this.clip = null; this.name = ''; cb?.(); }
  }
  sampleW(out) {
    const c = this.clip; if (!c || !c.w) { out.fill(0); return out; }
    return sampleCurve(c.w, this.t, out);
  }
  ch(name, def = 0) {
    const c = this.clip; if (!c || !c.ch || !c.ch[name]) return def;
    const keys = c.ch[name], t = this.t;
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 0; i < keys.length - 1; i++) if (t < keys[i + 1][0]) { const u = (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]); return lerp(keys[i][1], keys[i + 1][1], keys[i][2] === 'lin' ? u : smooth(u)); }
    return keys[keys.length - 1][1];
  }
  /** Geeft [doelA, doelB, mix] voor een handtrack, of null. */
  hand(track) {
    const c = this.clip; if (!c || !c[track]) return null;
    const keys = c[track], t = this.t;
    if (t <= keys[0][0]) return [keys[0][1], keys[0][1], 0];
    for (let i = 0; i < keys.length - 1; i++) if (t < keys[i + 1][0]) {
      const u = (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]);
      // minimum-jerk profiel (zoals een echte reikbeweging: snel op gang, zacht landen) + duur voor de boog
      return [keys[i][1], keys[i + 1][1], u * u * u * (10 - 15 * u + 6 * u * u), u, keys[i + 1][0] - keys[i][0]];
    }
    const l = keys[keys.length - 1][1]; return [l, l, 0, 1, 0];
  }
}

/** Zet een punt in vm-ruimte om naar de wereld zodat het op hetzelfde schermpunt ligt (verschillende FOV's). */
export function vmToWorld(p, out = new THREE.Vector3()) {
  const vm = G.vmCamera, cam = G.camera;
  const depth = -p.z;
  const ndc = p.clone().project(vm);
  const dir = new THREE.Vector3(ndc.x, ndc.y, 0.5).unproject(cam).sub(cam.position).normalize();
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  return out.copy(cam.position).addScaledVector(dir, depth / Math.max(0.2, dir.dot(fwd)));
}
export function vmDirToWorld(d, out = new THREE.Vector3()) { return out.copy(d).applyQuaternion(G.camera.quaternion); }
