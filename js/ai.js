import * as CANNON from 'cannon-es';
// ai.js — tegenstanders op Compound Kestrel.
//   Toestanden: patrol → (horen/zien) alert → engage ⇄ cover → search → patrol; dead = ragdoll.
//   Waarneming: zicht (120° FOV, 70 m, zichtlijn via AABB-slabtest, glas is doorzichtig) met een
//   detectiemeter die sneller vult bij korte afstand, beweging en staan; gehoor (schoten, inslagen).
//   Navigatie: A* over het 0,5 m-grid van map.js + padverkorting. Vuren via de echte ballistiek.
import * as THREE from 'three';
import { G, clamp, rand, lerp, damp } from './core.js';
import { Humanoid } from './humanoid.js';
import { MAP, RANGE, AREAS, areaAt, navCell, navFree } from './map.js';
import { WEAPONS } from './weapondata.js';

const UP = new THREE.Vector3(0, 1, 0), tv = new THREE.Vector3(), tv2 = new THREE.Vector3();
const PART_MULT = { head: 4, torso: 1, pelvis: 0.9, uArmL: 0.6, lArmL: 0.5, uArmR: 0.6, lArmR: 0.5, thighL: 0.7, thighR: 0.7, shinL: 0.55, shinR: 0.55 };
const SPEED = { walk: 1.5, run: 4.2, crouch: 1.1 };
/** Bloedverlies per treffer (hp/s) per lichaamsdeel; dij kan een slagader raken. */
/** Kans dat een treffer een slagader raakt (dijbeen-, arm-, hals-/rompslagaders). */
const ARTERY = { head: 0, torso: 0.18, pelvis: 0.3, uArmL: 0.3, lArmL: 0.15, uArmR: 0.3, lArmR: 0.15, thighL: 0.4, thighR: 0.4, shinL: 0.12, shinR: 0.12 };
const BLEED = { head: 0, torso: 1.6, pelvis: 1.5, uArmL: 0.9, lArmL: 0.7, uArmR: 0.9, lArmR: 0.7, thighL: 1.3, thighR: 1.3, shinL: 0.6, shinR: 0.6 };

// ---------------------------------------------------------------- zichtlijn (segment vs. statische AABB's)
let occl = null;
function buildOccluders() {
  occl = G.statics.filter((b) => b.mat !== 'glass' && b.max.y > 0.3 && AREAS.some((A) => A.inside({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 })) && (b.max.x - b.min.x) < 160);
}
/** true als het segment a→b vrij is van statische blokken. */
export function losClear(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  for (const o of occl) {
    let t0 = 0, t1 = 1;
    for (const [p, d, mn, mx] of [[a.x, dx, o.min.x, o.max.x], [a.y, dy, o.min.y, o.max.y], [a.z, dz, o.min.z, o.max.z]]) {
      if (Math.abs(d) < 1e-9) { if (p < mn || p > mx) { t0 = 2; break; } continue; }
      let u0 = (mn - p) / d, u1 = (mx - p) / d; if (u0 > u1) [u0, u1] = [u1, u0];
      if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1; if (t0 > t1) break;
    }
    if (t0 <= t1 && t1 > 0.001 && t0 < 0.999) return false;
  }
  return true;
}

// ---------------------------------------------------------------- A* op het nav-grid
class Heap {
  constructor() { this.a = []; this.f = []; }
  push(i, f) { const a = this.a, F = this.f; a.push(i); F.push(f); let k = a.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (F[p] <= F[k]) break; [a[p], a[k]] = [a[k], a[p]]; [F[p], F[k]] = [F[k], F[p]]; k = p; } }
  pop() { const a = this.a, F = this.f, top = a[0], la = a.pop(), lf = F.pop(); if (a.length) { a[0] = la; F[0] = lf; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < a.length && F[l] < F[m]) m = l; if (r < a.length && F[r] < F[m]) m = r; if (m === k) break; [a[m], a[k]] = [a[k], a[m]]; [F[m], F[k]] = [F[k], F[m]]; k = m; } } return top; }
  get size() { return this.a.length; }
}
let gScore, came, closed, stamp = 0;
function nearestFree(n, i, j) {
  for (let r = 0; r < 8; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
    const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < n.nx && b < n.nz && !n.block[b * n.nx + a]) return [a, b];
  }
  return null;
}
function cellWorld(n, i, j) { return new THREE.Vector3(n.x0 + (i + 0.5) * n.cell, 0, n.z0 + (j + 0.5) * n.cell); }
/** Vrije rechte lijn over het grid (voor padverkorting). */
function gridLine(A, a, b) {
  const n = A.nav, d = a.distanceTo(b), steps = Math.ceil(d / (n.cell * 0.4));
  for (let s = 1; s < steps; s++) { tv.lerpVectors(a, b, s / steps); const [i, j] = navCell(tv, A); if (i < 0 || j < 0 || i >= n.nx || j >= n.nz || n.block[j * n.nx + i]) return false; }
  return true;
}
export function findPath(from, to) {
  const A = areaAt(from), n = A.nav, N = n.nx * n.nz;
  if (!n.buf) n.buf = { g: new Float32Array(N), c: new Int32Array(N), cl: new Uint32Array(N), st: 0 };
  ({ g: gScore, c: came, cl: closed } = n.buf); stamp = n.buf.st;
  let [si, sj] = navCell(from, A), [ti, tj] = navCell(to, A);
  const s = nearestFree(n, si, sj), t = nearestFree(n, ti, tj); if (!s || !t) return null;
  [si, sj] = s; [ti, tj] = t;
  stamp++; n.buf.st = stamp; const start = sj * n.nx + si, goal = tj * n.nx + ti;
  const open = new Heap(); gScore[start] = 0; came[start] = -1; closed[start] = stamp * 2; open.push(start, 0);
  const H = (i, j) => { const dx = Math.abs(i - ti), dy = Math.abs(j - tj); return (dx + dy) + (1.4142 - 2) * Math.min(dx, dy); };
  let it = 0, found = false;
  while (open.size && it++ < 40000) {
    const cur = open.pop(); if (cur === goal) { found = true; break; }
    if (closed[cur] === stamp * 2 + 1) continue; closed[cur] = stamp * 2 + 1;
    const ci = cur % n.nx, cj = (cur / n.nx) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const a = ci + di, b = cj + dj; if (a < 0 || b < 0 || a >= n.nx || b >= n.nz) continue;
      const k = b * n.nx + a; if (n.block[k] || closed[k] === stamp * 2 + 1) continue;
      if (di && dj && (n.block[cj * n.nx + a] || n.block[b * n.nx + ci])) continue; // geen hoeken afsnijden
      const g = gScore[cur] + (di && dj ? 1.4142 : 1);
      if (closed[k] !== stamp * 2 || g < gScore[k]) { closed[k] = stamp * 2; gScore[k] = g; came[k] = cur; open.push(k, g + H(a, b)); }
    }
  }
  if (!found) return null;
  const cells = []; for (let k = goal; k !== -1; k = came[k]) cells.push(k); cells.reverse();
  const pts = cells.map((k) => cellWorld(n, k % n.nx, (k / n.nx) | 0));
  if (pts.length) pts[pts.length - 1] = to.clone().setY(0);
  // string pulling
  const out = [from.clone().setY(0)]; let anchor = 0;
  for (let i = 2; i < pts.length; i++) if (!gridLine(A, out[out.length - 1], pts[i])) { out.push(pts[i - 1]); anchor = i - 1; }
  void anchor; out.push(pts[pts.length - 1]); out.shift();
  return out;
}

// ---------------------------------------------------------------- vijand
let nextId = 1;
class Enemy {
  constructor(pos) {
    this.id = nextId++;
    this.h = new Humanoid('enemy', { weapon: 'ar', hitData: { enemy: this } });
    this.pos = pos.clone().setY(0); this.vel = new THREE.Vector3(); this.yaw = rand(0, 6.28); this.pitch = 0;
    this.hp = 100; this.state = 'patrol'; this.path = null; this.pathT = 0; this.wait = rand(0, 3);
    this.detect = 0; this.seen = false; this.lastSeen = -99; this.lastKnown = null; this.reaction = 0;
    this.mag = 30; this.reloadT = 0; this.burst = 0; this.nextShot = 0; this.burstPause = 0; this.aimErr = 1;
    this.crouch = 0; this.wantCrouch = 0; this.aiming = 0; this.coverT = 0; this.cover = null; this.peek = 0;
    this.thinkT = rand(0, 0.2); this.losT = 0; this.canSee = false; this.speed = SPEED.walk; this.strafe = 0; this.hitT = -9;
    this.d = WEAPONS.ar; this.alertT = 0; this.searchT = 0; this.callout = 0;
    this.h.showHitboxes(G.debug.showHitboxes);
  }
  get eye() { return tv2.set(this.pos.x, this.pos.y + lerp(1.62, 1.08, this.crouch), this.pos.z); }
}

export class AI {
  constructor() {
    this.enemies = []; this.enabled = true; this.target = 6; this.passive = false; this.respawnAt = []; this.active = false;
    this.kills = 0; this.deaths = 0; this.hb = G.debug.showHitboxes; this.area = MAP;
    G.ai = this;
    /** Kan de speler hier sterven? Op de compound altijd; op de range alleen als daar vijanden actief zijn. */
    G.combatAt = (p) => MAP.inside(p);
  }
  /** Start (of herstart) de bezetting van de compound. */
  populate(n = this.target, area = this.area) {
    if (!occl) buildOccluders();
    for (const e of this.enemies) { G.gore?.stopBleeding(e); e.h.dispose(); } this.enemies = []; this.respawnAt = []; this.area = area; this.friendly = area === RANGE;
    if (!n) return;
    const sp = [...area.spawns].sort(() => Math.random() - 0.5);
    for (let i = 0; i < n; i++) this.spawn(sp[i % sp.length]);
  }
  spawn(p) {
    if (!p) { // ver van de speler en buiten zicht
      const A = this.area, P = G.player.pos, cand = A.spawns.filter((s) => s.distanceTo(P) > (A === RANGE ? 18 : 30)).sort(() => Math.random() - 0.5);
      p = cand.find((s) => !losClear(tv.set(s.x, 1.6, s.z), G.player.eyePos())) || cand[0] || A.spawns[0];
    }
    const e = new Enemy(p.clone().add(new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)))); if (!navFree(e.pos)) e.pos.copy(p);
    this.enemies.push(e); this.animate(e, 0.016, G.player.eyePos()); return e;
  }
  /** Geluid van de speler (schot, inslag, explosie). */
  noise(pos, radius, sure = false, src = null) {
    if (!this.active || this.friendly) return;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue; const d = e.pos.distanceTo(pos); if (d > radius) continue;
      const err = sure ? 1 : d * 0.08 + (src ? 4 : 0);
      e.lastKnown = (src || pos).clone().add(new THREE.Vector3(rand(-err, err), 0, rand(-err, err))).setY(0);
      if (e.state === 'patrol' || e.state === 'search') { this.setState(e, 'alert'); e.reaction = rand(0.3, 0.9); }
      e.detect = Math.max(e.detect, 0.5);
    }
  }
  setState(e, s) {
    if (e.state === s) return; e.state = s; e.path = null; e.pathT = 0;
    if (s === 'alert') { e.alertT = 0; G.voice?.say(e, 'alert'); if (G.time - e.callout > 6) { e.callout = G.time; this.callout(e); } }
    if (s === 'engage' && !e.dying) G.voice?.say(e, e.canSee || e.seen ? 'contact' : 'alert', 2);
    if (s === 'search') { e.searchT = 0; G.voice?.say(e, Math.random() < 0.7 ? 'search' : 'lost'); }
  }
  /** Teamgenoten in de buurt worden meegealarmeerd (radio). */
  callout(e) { for (const o of this.enemies) if (o !== e && o.hp > 0 && o.pos.distanceTo(e.pos) < 30 && (o.state === 'patrol' || o.state === 'search')) { o.lastKnown = (e.lastKnown || e.pos).clone(); this.setState(o, 'alert'); o.detect = Math.max(o.detect, 0.4); } }

  // ---------------------------------------------------------------- schade
  damage(e, part, dmg, point, impulse, explosion = false) {
    if (e.hp <= 0) { const b = e.h.bodies?.[part]; if (b && impulse) b.applyImpulse(new CANNON.Vec3(impulse.x, impulse.y, impulse.z), new CANNON.Vec3(point.x - b.position.x, point.y - b.position.y, point.z - b.position.z)); return 0; }
    const total = explosion ? dmg : dmg * (PART_MULT[part] ?? 1);
    e.hp -= total; e.hitT = G.time;
    // verwonding: bloeden (langzaam verbloeden), mank lopen bij beentreffers, slechter richten bij armtreffers
    if (e.hp > 0) {
      let b = (BLEED[part] ?? 1) * rand(0.7, 1.3) * (explosion ? 2 : 1);
      const artery = Math.random() < (explosion ? 0.4 : ARTERY[part] ?? 0.1); // slagader geraakt → pulserende straal
      if (artery) b *= part.startsWith('thigh') ? 3.2 : 2.2;
      e.bleedHp = (e.bleedHp || 0) + b;
      if (part.startsWith('thigh') || part.startsWith('shin')) { e.limp = Math.min(1, (e.limp || 0) + 0.5); if (total > 12) e.stumble = rand(0.7, 1.3); }
      if (part.includes('Arm')) e.armHurt = Math.min(1, (e.armHurt || 0) + 0.5);
      const pr = e.h.parts[explosion ? 'torso' : part], lp = pr.g.worldToLocal(point.clone());
      G.gore?.bleed(e, () => pr.g.localToWorld(lp.clone()), b * 1.8);
      this.woundFx(e, pr, part, lp, impulse, artery, b, explosion);
    } else if (!explosion && part !== 'head' && G.gore) { // dodelijke treffer: het hart pompt nog enkele slagen na
      const pr = e.h.parts[part], lp = pr.g.worldToLocal(point.clone());
      this.woundFx(e, pr, part, lp, impulse, Math.random() < 0.55, 2, false);
    }
    const loc = impulse.clone().applyAxisAngle(UP, -e.yaw).multiplyScalar(0.02);
    e.h.hitReact(loc.x, loc.z, part === 'head' ? 2 : 1);
    if (e.hp > 0) { // pijn: grom of schreeuw, soms een zin
      G.voice?.pain(e, total > 30 || explosion ? 'scream' : 'grunt', total / 25);
      if (Math.random() < (this.friendly ? 0.8 : 0.45)) setTimeout(() => { if (e.hp > 0 && !e.dying) G.voice?.say(e, this.friendly && Math.random() < 0.6 ? 'friendly' : part.startsWith('thigh') || part.startsWith('shin') ? 'hitLeg' : part.includes('Arm') ? 'hitArm' : 'hit', 2); }, 500);
    } else if (part !== 'head') G.voice?.pain(e, Math.random() < 0.5 ? 'death' : 'choke', 1);
    e.aimErr = Math.min(2, e.aimErr + 0.6); // geraakt → slechter richten
    e.lastKnown = G.player.pos.clone().setY(0); e.detect = 1;
    if (this.friendly) { // figurant op de range: schrikt, rent weg (van de speler af), vecht nooit terug
      e.fleeT = G.time + rand(5, 8); const P = G.player.pos;
      const far = [...this.area.patrol].sort((a, b) => b.distanceTo(P) - a.distanceTo(P))[Math.floor(Math.random() * 4)];
      if (far) { e.path = findPath(e.pos, far) || []; e.wait = rand(2, 4); }
    } else {
      if (e.state !== 'engage' && e.state !== 'cover') { this.setState(e, 'engage'); e.reaction = rand(0.15, 0.4); }
      if (e.hp < 55 && Math.random() < 0.6 && e.state !== 'cover') this.seekCover(e);
    }
    if (e.hp <= 0) this.kill(e, part, impulse, point);
    return total;
  }
  /** Wondeffecten: slagaderstraal (richting = buitenkant van het ledemaat, deels terug naar de schutter) + doorweekte kleding. */
  woundFx(e, pr, part, lp, impulse, artery, b, explosion) {
    const ln = part === 'head' ? lp.clone() : lp.clone().setY(0); if (ln.lengthSq() < 1e-6) ln.set(0, 0, -1); ln.normalize();
    if (impulse && impulse.lengthSq() > 1e-6) ln.lerp(impulse.clone().normalize().negate().applyQuaternion(pr.g.getWorldQuaternion(new THREE.Quaternion()).invert()), 0.45).normalize();
    if (artery) G.gore.artery(e, pr, lp, ln, explosion ? 1.2 : rand(0.8, 1.25));
    G.gore.soak(e.h, pr, lp, 0.03, clamp(0.07 + b * 0.025, 0.07, 0.24));
  }
  kill(e, part, impulse, point) {
    e.hp = 0; e.state = 'dead'; e.deadAt = G.time; this.kills++;
    e.h.toRagdoll(part, impulse ? impulse.clone().multiplyScalar(0.9) : null, point);
    // plas onder het lichaam die langzaam uitloopt
    if (G.gore) { const t = e.h.parts.torso.g; setTimeout(() => { if (e.h.parts.torso.g.parent) G.gore.pool(t.position, rand(0.55, 1.05) + Math.min(0.5, (e.bleedHp || 0) * 0.1), 22); }, 1400); G.gore.bleed(e, () => t.position.clone(), 2); }
    const buddy = this.enemies.find((o) => o !== e && o.hp > 0 && o.pos.distanceTo(e.pos) < 30);
    if (buddy) setTimeout(() => { if (buddy.hp > 0) G.voice?.say(buddy, 'mandown', 2); }, rand(400, 1100));
    for (const o of this.enemies) if (o !== e && o.hp > 0 && o.pos.distanceTo(e.pos) < 25) { o.lastKnown = G.player.pos.clone().setY(0); if (o.state === 'patrol' || o.state === 'search') this.setState(o, 'alert'); }
    this.respawnAt.push(G.time + rand(14, 22));
  }

  // ---------------------------------------------------------------- hoofdlus
  update(dt) {
    const P = G.player;
    this.active = this.enabled && this.enemies.length > 0 && Math.hypot(P.pos.x - this.area.cx, P.pos.z - this.area.cz) < this.area.half + 80;
    if (G.debug.showHitboxes !== this.hb) { this.hb = G.debug.showHitboxes; for (const e of this.enemies) e.h.showHitboxes(this.hb); }
    for (const e of this.enemies) if (e.hp <= 0) e.h.syncRagdoll();
    // opruimen + respawn
    for (const e of this.enemies.filter((e) => e.hp <= 0 && G.time - e.deadAt > 45)) { G.gore?.stopBleeding(e); e.h.dispose(); this.enemies.splice(this.enemies.indexOf(e), 1); }
    this.respawnAt = this.respawnAt.filter((t) => { if (G.time > t && this.enemies.filter((e) => e.hp > 0).length < (this.friendly ? 4 : this.target) && this.enabled) { this.spawn(); return false; } return true; });
    if (!this.active) return;
    const peye = P.eyePos();
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      if (this.bleedOut(e, dt)) continue;
      if (this.friendly) { if (e.state !== 'patrol') this.setState(e, 'patrol'); e.detect = 0; e.canSee = false; } // figuranten: nooit waarnemen/vuren
      else this.perceive(e, dt, peye);
      this.think(e, dt, peye);
      this.move(e, dt);
      this.animate(e, dt, peye);
    }
  }
  /** Verbloeden: hp loopt weg; onder ~25 hp zakt hij door de knieën, stopt met vechten en valt uiteindelijk neer. */
  bleedOut(e, dt) {
    if (e.bleedHp > 0) {
      e.hp -= e.bleedHp * dt; e.bleedHp *= Math.exp(-0.012 * dt); // stolling remt kleine bloedingen een beetje
      if (e.hp <= 6) { const d = e.pos.distanceTo(G.player.pos); const fwd = new THREE.Vector3(-Math.sin(e.yaw), -0.2, -Math.cos(e.yaw)).multiplyScalar(18); this.kill(e, 'torso', fwd, e.h.parts.torso.g.position.clone()); G.ui.kill?.(false, d, false, true); return true; }
    }
    if (e.stumble > 0) e.stumble -= dt;
    if (!(e.hp < 25 && e.bleedHp > 0.4)) return false;
    // stervend: op de knieën, wapen omlaag, wankelen, kreunen en om hulp roepen
    if (!e.dying) G.voice?.say(e, 'dying', 3);
    else if (Math.random() < dt * 0.45) { if (Math.random() < 0.7) G.voice?.pain(e, 'moan', 0.8); else G.voice?.say(e, 'dying', 1); }
    e.dying = true; e.state = e.state === 'dead' ? 'dead' : 'dying'; e.path = null; e.wantCrouch = 1; e.aiming = 0.1; e.strafe = 0;
    e.vel.multiplyScalar(Math.exp(-4 * dt)); e.crouch = Math.min(1, e.crouch + dt * 0.8);
    if (Math.random() < dt * 1.5) e.h.flinchV.add(new THREE.Vector3(rand(-1.2, 1.2), 0, rand(-1.5, 1.5)));
    e.yaw += Math.sin(G.time * 1.3 + e.id) * dt * 0.4;
    e.pitch = Math.max(-0.9, e.pitch - dt * 0.15); e.aimS = Math.max(0.05, (e.aimS ?? 0) - dt);
    e.h.pose({ pos: e.pos, yaw: e.yaw, pitch: e.pitch, crouch: e.crouch, vel: e.vel, aiming: e.aimS, dt });
    return true;
  }
  perceive(e, dt, peye) {
    e.losT -= dt;
    const d = e.pos.distanceTo(tv.set(peye.x, 0, peye.z));
    if (e.losT <= 0) {
      e.losT = rand(0.12, 0.22);
      const toP = tv.set(peye.x - e.pos.x, 0, peye.z - e.pos.z).normalize(), fwd = new THREE.Vector3(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
      const inFov = toP.dot(fwd) > Math.cos(THREE.MathUtils.degToRad(e.state === 'patrol' ? 60 : 85)) || d < 3;
      const P = G.player, chest = new THREE.Vector3(P.pos.x, P.pos.y + P.height * 0.6, P.pos.z);
      e.canSee = d < 75 && inFov && G.player.hp > 0 && (losClear(e.eye.clone(), peye) || losClear(e.eye.clone(), chest));
    }
    if (e.canSee) {
      const P = G.player, sp = Math.hypot(P.vel.x, P.vel.z);
      const stance = P.stance === 'prone' ? 0.3 : P.stance === 'crouch' ? 0.6 : 1;
      const rate = (e.state === 'patrol' ? 0.9 : 2.2) * stance * (0.5 + clamp(sp / 4, 0, 1)) * clamp(1.6 - d / 45, 0.12, 1.6) * (d < 8 ? 4 : 1);
      e.detect = Math.min(1, e.detect + rate * dt);
      if (e.detect >= 1) { e.lastKnown = P.pos.clone().setY(0); e.lastSeen = G.time; }
      else if (e.detect > 0.35 && e.state === 'patrol') { e.lastKnown = P.pos.clone().setY(0); this.setState(e, 'alert'); }
    } else e.detect = Math.max(0, e.detect - dt * (e.state === 'patrol' ? 0.25 : 0.05));
  }
  think(e, dt, peye) {
    e.thinkT -= dt; const P = G.player;
    const seen = e.canSee && e.detect >= 1;
    if (seen && e.state !== 'engage' && e.state !== 'cover') { this.setState(e, 'engage'); e.reaction = Math.max(e.reaction, rand(0.35, 0.75)); }
    switch (e.state) {
      case 'patrol': {
        e.speed = e.fleeT > G.time ? SPEED.run * (1 - 0.4 * (e.limp || 0)) : SPEED.walk; e.aiming = 0; e.wantCrouch = 0;
        if (!e.path || !e.path.length) {
          e.wait -= dt;
          if (e.wait <= 0) { const pl = this.area.patrol, t = pl[Math.floor(Math.random() * pl.length)]; e.path = findPath(e.pos, t) || []; e.wait = rand(2, 6); e.baseYaw = undefined; }
          else { e.baseYaw ??= e.yaw; e.lookYaw = e.baseYaw + Math.sin(G.time * 0.6 + e.id) * 0.7; } // rondkijken
        }
        break;
      }
      case 'alert': { // onderzoek de laatst bekende positie
        e.speed = this.area === RANGE ? SPEED.run * 0.75 : SPEED.walk * 1.4; e.aiming = 0.7; e.alertT += dt; e.reaction -= dt;
        if (e.reaction > 0) { e.path = null; e.lookAt = e.lastKnown; break; }
        if (!e.path && e.lastKnown) e.path = findPath(e.pos, e.lastKnown) || [];
        if (e.path && !e.path.length) this.setState(e, 'search');
        if (e.alertT > 25) this.setState(e, 'search');
        break;
      }
      case 'search': {
        e.speed = SPEED.walk; e.aiming = 0.6; e.searchT += dt;
        if (!e.path || !e.path.length) {
          e.wait -= dt;
          if (e.wait <= 0) { const base = e.lastKnown || e.pos, t = base.clone().add(new THREE.Vector3(rand(-10, 10), 0, rand(-10, 10))); e.path = navFree(t) ? findPath(e.pos, t) || [] : []; e.wait = rand(1.5, 3.5); e.baseYaw = undefined; }
          else { e.baseYaw ??= e.yaw; e.lookYaw = e.baseYaw + Math.sin(G.time * 1.2 + e.id) * 1.3; }
        }
        if (e.searchT > 22) { e.detect = 0; this.setState(e, 'patrol'); }
        break;
      }
      case 'engage': case 'cover': {
        e.aiming = 1; e.reaction -= dt;
        const lostFor = G.time - e.lastSeen;
        if (e.state === 'cover') {
          e.coverT -= dt;
          if (e.path && e.path.length) { e.speed = SPEED.run; e.wantCrouch = 0; }
          else { // in dekking: bukken, herladen, dan even boven/naast de dekking uitkomen
            e.speed = SPEED.crouch; e.peek -= dt;
            if (e.reloadT > 0 || e.peek > 0) e.wantCrouch = 1;
            else { e.wantCrouch = e.cover?.crouchOnly ? 0.35 : 0; if (e.peek < -rand(1.6, 3)) e.peek = rand(1.2, 2.4); }
          }
          if (e.coverT <= 0 && e.reloadT <= 0) this.setState(e, 'engage');
        } else {
          e.wantCrouch = e.hp < 50 ? 0.6 : 0;
          if (seen) { // stoppen of zijwaarts bewegen tijdens het schieten
            e.path = null; e.speed = SPEED.walk;
            if (e.thinkT <= 0) { e.thinkT = rand(0.8, 2.0); e.strafe = Math.random() < 0.55 ? (Math.random() < 0.5 ? -1 : 1) : 0; if (Math.random() < 0.18 && e.pos.distanceTo(P.pos) > 10) this.seekCover(e); }
          } else {
            e.strafe = 0; e.speed = SPEED.run * 0.8;
            if (lostFor > 1.2 && e.lastKnown && (!e.path || (!e.path.length && lostFor < 12))) {
              // flank: soms een punt naast de laatst bekende positie i.p.v. er recht op af
              const t = e.lastKnown.clone(); if (Math.random() < 0.5) t.add(new THREE.Vector3(rand(-8, 8), 0, rand(-8, 8)));
              e.path = navFree(t) ? findPath(e.pos, t) || [] : findPath(e.pos, e.lastKnown) || [];
            }
            if (lostFor > 14) this.setState(e, 'search');
          }
        }
        if (e.mag <= 0 && e.reloadT <= 0) this.reload(e);
        if (seen && e.reaction <= 0 && e.reloadT <= 0 && !(e.state === 'cover' && e.wantCrouch > 0.9)) this.shoot(e, dt, peye);
        else e.aimErr = Math.min(1.6, e.aimErr + dt * 0.15);
        e.lookAt = seen ? P.pos : e.lastKnown;
        break;
      }
    }
    if (e.reloadT > 0) { e.reloadT -= dt; if (e.reloadT <= 0) e.mag = 30; }
  }
  reload(e) {
    e.reloadT = rand(2.3, 3.0); if (Math.random() < 0.6) G.voice?.say(e, 'reload');
    const p = e.pos.clone().setY(1.2); G.audio.worldFoley('magOut', p);
    setTimeout(() => { if (e.hp > 0) G.audio.worldFoley('magIn', e.pos.clone().setY(1.2)); }, 1300); setTimeout(() => { if (e.hp > 0) G.audio.worldFoley('charge', e.pos.clone().setY(1.2)); }, 1900);
    if (e.state === 'engage' && Math.random() < 0.7) this.seekCover(e);
  }
  /** Zoek dichtbij een plek zonder zichtlijn naar de speler (volledige of hurk-dekking). */
  seekCover(e) {
    const peye = G.player.eyePos(); let best = null, bs = Infinity;
    for (let k = 0; k < 40; k++) {
      const r = 2 + (k % 5) * 2.2, a = (k / 40) * Math.PI * 2 * 3 + e.id;
      const p = e.pos.clone().add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      if (!navFree(p)) continue;
      const stand = losClear(tv.set(p.x, 1.5, p.z).clone(), peye), crouch = losClear(tv.set(p.x, 0.95, p.z).clone(), peye);
      if (crouch) continue; // ook gebukt zichtbaar → geen dekking
      const sc = r + (stand ? 3 : 0) + (p.distanceTo(G.player.pos) < 6 ? 30 : 0);
      if (sc < bs) { bs = sc; best = { p, crouchOnly: stand }; }
    }
    if (!best) return false;
    e.cover = best; e.path = findPath(e.pos, best.p) || []; if (e.state !== 'cover' && Math.random() < 0.6) G.voice?.say(e, 'cover'); e.state = 'cover'; e.coverT = rand(4, 8); e.peek = rand(0.8, 1.6);
    return true;
  }
  shoot(e, dt, peye) {
    if (this.passive || G.time < e.nextShot) return;
    if (e.burst <= 0) { if (G.time < e.burstPause) return; e.burst = Math.floor(rand(3, 7)); }
    const muzzle = e.h.joints.muzzle; if (!muzzle) return;
    const P = G.player, d = muzzle.distanceTo(peye);
    // richtfout: groeit met afstand en spelerbeweging, krimpt met de tijd op doel
    e.aimErr = Math.max(0.12, e.aimErr - dt * 1.4 - 0.05);
    const pv = Math.hypot(P.vel.x, P.vel.z), stance = P.stance === 'prone' ? 0.6 : P.stance === 'crouch' ? 0.8 : 1;
    const err = (0.012 + (e.armHurt || 0) * 0.02 + (e.stumble > 0 ? 0.05 : 0) + e.aimErr * 0.03 + pv * 0.006 + (e.crouch < 0.5 && e.vel.lengthSq() > 0.5 ? 0.012 : 0)) * stance;
    const target = new THREE.Vector3(P.pos.x, P.pos.y + P.height * rand(0.45, 0.8), P.pos.z).addScaledVector(P.vel, d / 880 * 0.6);
    const dir = target.sub(muzzle).normalize();
    dir.x += rand(-err, err); dir.y += rand(-err, err) * 0.8; dir.z += rand(-err, err); dir.normalize();
    const D = this.d || WEAPONS.ar;
    G.ballistics.fire({ pos: muzzle.clone(), dir, speed: 860, mass: 0.004, drag: 0.0011, damage: 16, pen: 1.1, impulse: 25, weapon: 'enemy', owner: 'enemy', tracer: Math.random() < 0.6 });
    const dist = muzzle.distanceTo(G.camera.position);
    G.audio.gunshot(null, dist, 0, 'ar', muzzle.clone());
    G.fx.muzzle(muzzle.clone(), dir, 0.8); G.fx.flashLight(muzzle.clone().addScaledVector(dir, 0.1), 0xffb060, 3, 7, 0.04);
    if (dist < 40) G.audio.casing?.(0.5, 'concrete', 1, e.pos);
    e.h.flinchV.x += 0.6; // terugslag
    e.mag--; e.burst--; e.nextShot = G.time + 60 / 650 * rand(0.95, 1.15);
    if (e.burst <= 0) e.burstPause = G.time + rand(0.35, 1.1) * (d > 40 ? 1.5 : 1);
    void D;
  }
  move(e, dt) {
    // padvolgen
    const want = new THREE.Vector3();
    if (e.path && e.path.length) {
      const t = e.path[0], dx = t.x - e.pos.x, dz = t.z - e.pos.z, dd = Math.hypot(dx, dz);
      if (dd < 0.35) e.path.shift(); else want.set(dx / dd, 0, dz / dd);
      e.pathT += dt; if (e.pathT > 30) e.path = null;
    } else if (e.strafe && e.state === 'engage') {
      const f = tv.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw)); want.set(-f.z * e.strafe, 0, f.x * e.strafe);
      if (!navFree(tv.copy(e.pos).addScaledVector(want, 0.8))) e.strafe *= -1, want.negate();
    }
    // scheiding tussen vijanden
    for (const o of this.enemies) { if (o === e || o.hp <= 0) continue; const dx = e.pos.x - o.pos.x, dz = e.pos.z - o.pos.z, d2 = dx * dx + dz * dz; if (d2 < 1.2 && d2 > 1e-4) { const d = Math.sqrt(d2); want.x += dx / d * 0.8; want.z += dz / d * 0.8; } }
    e.crouch = damp(e.crouch, e.wantCrouch, 6, dt);
    const sp = (e.crouch > 0.6 ? Math.min(e.speed, SPEED.crouch) : e.speed) * (1 - 0.45 * (e.limp || 0)) * (e.stumble > 0 ? 0.1 : 1);
    if (e.stumble > 0) e.wantCrouch = Math.max(e.wantCrouch, 0.9); // door een been geschoten: zakt even door
    if (want.lengthSq() > 1) want.normalize();
    e.vel.x = damp(e.vel.x, want.x * sp, 8, dt); e.vel.z = damp(e.vel.z, want.z * sp, 8, dt);
    const nx = e.pos.x + e.vel.x * dt, nz = e.pos.z + e.vel.z * dt;
    if (navFree(tv.set(nx, 0, nz))) { e.pos.x = nx; e.pos.z = nz; }
    else if (navFree(tv.set(nx, 0, e.pos.z))) e.pos.x = nx; else if (navFree(tv.set(e.pos.x, 0, nz))) e.pos.z = nz;
    else { e.vel.set(0, 0, 0); if (e.path) e.path = null; }
    e.pos.y = damp(e.pos.y, this.floorAt(e.pos), 20, dt);
    // voetstappen (hoorbaar tot ~30 m: rennen luider dan sluipen)
    const spd = Math.hypot(e.vel.x, e.vel.z); e.stepD = (e.stepD || 0) + spd * dt;
    if (e.stepD > (spd > 3 ? 1.0 : 0.75)) { e.stepD = 0; G.audio.worldFoley('step', e.pos, spd > 3 ? 1.2 : e.crouch > 0.5 ? 0.35 : 0.7, this.floorAt(e.pos) > 0.01 ? 'concrete' : 'sand'); }
    // kijkrichting
    let ty = e.yaw;
    if (e.lookAt && (e.state === 'engage' || e.state === 'cover' || (e.state === 'alert' && e.reaction > 0))) ty = Math.atan2(-(e.lookAt.x - e.pos.x), -(e.lookAt.z - e.pos.z));
    else if (Math.hypot(e.vel.x, e.vel.z) > 0.3) ty = Math.atan2(-e.vel.x, -e.vel.z);
    else if (e.lookYaw !== undefined) ty = e.lookYaw;
    let dy = ((ty - e.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    e.yaw += clamp(dy, -6 * dt, 6 * dt) * (e.state === 'engage' ? 1.6 : 1);
  }
  floorAt(p) { let y = 0; for (const b of occl) if (b.max.y < 0.12 && p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z) y = Math.max(y, b.max.y); return y; }
  animate(e, dt, peye) {
    const eye = e.eye, tgt = e.lookAt ? (e.state === 'engage' || e.state === 'cover' ? peye : tv.set(e.lookAt.x, 1.4, e.lookAt.z)) : null;
    const tp = tgt ? Math.atan2(tgt.y - eye.y, Math.hypot(tgt.x - eye.x, tgt.z - eye.z)) : -0.1;
    e.pitch = damp(e.pitch, clamp(tp, -1, 1), 8, dt);
    e.aimS = damp(e.aimS ?? 0, e.reloadT > 0 ? 0.2 : e.aiming, 6, dt);
    e.h.pose({ pos: e.pos, yaw: e.yaw, pitch: e.pitch, crouch: e.crouch, vel: e.vel, aiming: e.aimS, dt });
  }
  /** Kogel van een vijand tegen de speler-capsule (wordt vanuit de ballistiek aangeroepen). */
  static hitPlayer(a, b) {
    const P = G.player; if (P.hp <= 0) return null;
    const r = 0.32, y0 = P.pos.y + 0.15, y1 = P.pos.y + P.height - 0.12;
    // dichtstbijzijnde punt tussen segment ab en de verticale as (x,z) op [y0,y1]
    const ax = a.x - P.pos.x, az = a.z - P.pos.z, dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz;
    let t = L2 > 1e-9 ? clamp(-(ax * dx + az * dz) / L2, 0, 1) : 0;
    const px = ax + dx * t, pz = az + dz * t; if (px * px + pz * pz > r * r) return null;
    const y = a.y + (b.y - a.y) * t; if (y < y0 - r * 0.5 || y > y1 + 0.1) return null;
    return { t, head: y > P.pos.y + P.height - 0.3, point: new THREE.Vector3(a.x + dx * t, y, a.z + dz * t) };
  }
}
