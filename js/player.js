// player.js — eigen character controller: lopen, (tactical) sprint, bukken, liggen, sliden, springen (coyote/buffer), mantling,
// leunen, valschade, voetstappen per ondergrond, camera-effecten, objecten duwen/oppakken/gooien, full-body model, bullet-cam.
import * as THREE from 'three';
import { Humanoid } from './humanoid.js';
import * as CANNON from 'cannon-es';
import { G, Input, settings, clamp, lerp, damp, rand, MATS, Spring } from './core.js';

const R = 0.32;                       // capsule-straal
const H = { stand: 1.8, crouch: 1.2, prone: 0.55 };
const EYE = { stand: 1.66, crouch: 1.08, prone: 0.42 };
const SPEED = { walk: 4.3, sprint: 6.6, tactical: 7.8, crouch: 2.3, prone: 0.95 };
const STEP = 0.45;                    // max traphoogte

export class Player {
  constructor() {
    this.pos = new THREE.Vector3(0, 0, 25); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.stance = 'stand'; this.height = H.stand; this.eye = EYE.stand;
    this.onGround = true; this.lastGround = 0; this.jumpBuffered = -1; this.groundMat = 'concrete';
    this.sprinting = false; this.tactical = false; this.tacStamina = 1; this.lastShiftTap = -1;
    this.sliding = false; this.slideT = 0; this.slideDir = new THREE.Vector3();
    this.mantle = null; this.lean = 0; this.leanTarget = 0;
    this.hp = 100; this.lastDamage = -10; this.landSlow = 0;
    this.bobPhase = 0; this.bobAmt = 0; this.stepDist = 0; this.lastStepSide = 0;
    this.camSpring = new Spring(160, 16, 3); // 0: landing-dip, 1: pitch-kick, 2: roll
    this.trauma = 0; this.recoilPending = { p: 0, y: 0 }; this.recoilAccum = 0; this.lastShot = -1;
    this.fov = settings.fov; this.tilt = 0; this.indoor = 0;
    this.held = null; this.crouchToggled = false;
    this.bulletCam = null; this.accel = new THREE.Vector3(); this.prevVel = new THREE.Vector3();
    this.buildBody();
  }
  eyePos() { return new THREE.Vector3(this.pos.x, this.pos.y + this.eye, this.pos.z); }
  forward() { return new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)); }

  /** Full-body model (zelfde humanoid als de tegenstanders): zichtbaar als je naar beneden kijkt en in je schaduw.
   *  Hoofd en armen zijn verborgen (de armen tekent de viewmodel-laag). */
  buildBody() {
    this.body = new Humanoid('player', { hide: ['head', 'uArmL', 'uArmR', 'lArmL', 'lArmR'] });
  }

  // ---------------------------------------------------------------- collision helpers
  boxesNear(minY, maxY, x, z, r) {
    const out = [];
    for (const b of G.statics) if (b.max.y > minY && b.min.y < maxY && x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z) out.push(b);
    return out;
  }
  circleOverlap(b, x, z, r) {
    const cx = clamp(x, b.min.x, b.max.x), cz = clamp(z, b.min.z, b.max.z);
    return (x - cx) ** 2 + (z - cz) ** 2 < r * r;
  }
  /** Hoogste vloer onder de voeten (AABB's, hellingen, slapende props). */
  groundHeight(x, z, feet, maxUp = STEP) {
    let best = -Infinity, mat = 'concrete';
    for (const b of G.statics) {
      if (b.max.y > feet + maxUp || b.max.y < feet - 3) continue;
      if (this.circleOverlap(b, x, z, R * 0.7) && b.max.y > best) { best = b.max.y; mat = b.mat; }
    }
    for (const r of G.ramps) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) {
      const h = r.h * (z - r.z0) / (r.z1 - r.z0); if (h <= feet + maxUp && h > best) { best = h; mat = r.mat; }
    }
    for (const p of G.physics.props) {
      const b = p.body; if (b.mass > 200 || b.mass < 3 || p.kind === 'target') continue;
      b.updateAABB?.(); const a = b.aabb; if (!a) continue;
      if (x > a.lowerBound.x - 0.05 && x < a.upperBound.x + 0.05 && z > a.lowerBound.z - 0.05 && z < a.upperBound.z + 0.05) {
        const top = a.upperBound.y; if (top <= feet + maxUp && top > best && top > feet - 0.6) { best = top; mat = p.mat; this.standingOn = p; }
      }
    }
    return { y: best, mat };
  }
  ceilingAbove(x, z, feet, h) {
    let c = Infinity; for (const b of this.boxesNear(feet + 0.1, feet + h + 2, x, z, R)) if (b.min.y > feet + 0.1 && this.circleOverlap(b, x, z, R)) c = Math.min(c, b.min.y);
    return c;
  }
  canStand(h) { return this.ceilingAbove(this.pos.x, this.pos.z, this.pos.y, h) - this.pos.y >= h; }

  /** Duw horizontaal uit statische AABB's (cilinder vs box); kleine treden worden opgestapt. */
  resolve() {
    for (let iter = 0; iter < 3; iter++) {
      for (const b of this.boxesNear(this.pos.y + 0.01, this.pos.y + this.height, this.pos.x, this.pos.z, R)) {
        if (b.max.y - this.pos.y <= STEP && (this.onGround || this.vel.y <= 0.5) && this.canStandAt(b.max.y)) continue; // trede / vloer waarop je landt
        const cx = clamp(this.pos.x, b.min.x, b.max.x), cz = clamp(this.pos.z, b.min.z, b.max.z);
        let dx = this.pos.x - cx, dz = this.pos.z - cz; const d2 = dx * dx + dz * dz;
        if (d2 >= R * R) continue;
        if (d2 < 1e-8) { // midden in de box: kortste uitweg
          const opts = [[b.min.x - R - this.pos.x, 0], [b.max.x + R - this.pos.x, 0], [0, b.min.z - R - this.pos.z], [0, b.max.z + R - this.pos.z]];
          opts.sort((a, c) => Math.abs(a[0] + a[1]) - Math.abs(c[0] + c[1])); if (Math.abs(opts[0][0] + opts[0][1]) > 1.5) continue; // nooit meters wegschieten
          this.pos.x += opts[0][0]; this.pos.z += opts[0][1]; continue;
        }
        const d = Math.sqrt(d2), push = R - d; dx /= d; dz /= d;
        this.pos.x += dx * push; this.pos.z += dz * push;
        const vn = this.vel.x * dx + this.vel.z * dz; if (vn < 0) { this.vel.x -= vn * dx; this.vel.z -= vn * dz; }
      }
    }
  }
  canStandAt(y) { return this.ceilingAbove(this.pos.x, this.pos.z, y, this.height) - y >= this.height - 0.05; }

  /** Mantling/vaulting: zoek een richel vóór de speler tussen 0,35 en 1,9 m. */
  tryMantle() {
    if (this.stance === 'prone' || this.held) return false;
    const f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const feet = this.pos.y;
    for (const dist of [0.45, 0.6, 0.75]) {
      const px = this.pos.x + f.x * dist, pz = this.pos.z + f.z * dist;
      let top = -Infinity, box = null;
      for (const b of G.statics) if (px > b.min.x - 0.05 && px < b.max.x + 0.05 && pz > b.min.z - 0.05 && pz < b.max.z + 0.05 && b.max.y > feet + 0.35 && b.max.y < feet + 1.95 && b.max.y > top) { top = b.max.y; box = b; }
      if (!box) continue;
      // ruimte boven de richel?
      const head = this.ceilingAbove(px, pz, top, 1.0);
      if (head - top < H.crouch) continue;
      // ligt er nog iets hogers direct vóór ons tot borsthoogte (muur)? dan niet
      const h = top - feet;
      // dikte langs de kijkrichting → vault (dun & laag) of climb
      const tx = f.x > 0 ? box.max.x - px : px - box.min.x, tz = f.z > 0 ? box.max.z - pz : pz - box.min.z;
      const thick = Math.abs(f.x) > Math.abs(f.z) ? tx / Math.abs(f.x) : tz / Math.abs(f.z);
      const start = this.pos.clone();
      let end, vault = false;
      if (h < 1.15 && thick < 1.0) {
        const land = new THREE.Vector3(px + f.x * (thick + 0.55), 0, pz + f.z * (thick + 0.55));
        const g = this.groundHeight(land.x, land.z, top, 0.05);
        const blocked = this.boxesNear(g.y + 0.1, g.y + 1.7, land.x, land.z, R).length > 0;
        if (!blocked && g.y > -Infinity) { end = land.setY(g.y); vault = true; }
      }
      if (!end) end = new THREE.Vector3(px + f.x * 0.25, top, pz + f.z * 0.25);
      const dur = vault ? 0.55 + h * 0.15 : 0.55 + h * 0.3;
      this.mantle = { start, end, top, t: 0, dur, vault, h };
      this.vel.set(0, 0, 0); this.sliding = false;
      if (head - top < H.stand) this.stance = 'crouch';
      G.audio.mech('cloth', 2); G.audio.step(MATS[box.mat]?.step || 'concrete', 1.2);
      G.weapons?.onMantle(dur);
      return true;
    }
    return false;
  }
  updateMantle(dt) {
    const m = this.mantle; m.t += dt; const u = clamp(m.t / m.dur, 0, 1);
    // pad: eerst omhoog (handen op de richel), dan vooruit eroverheen
    const up = clamp(u / 0.55, 0, 1), fw = clamp((u - 0.25) / 0.75, 0, 1);
    const e = (x) => x * x * (3 - 2 * x);
    const peak = m.top + (m.vault ? 0.12 : 0.02);
    const x = lerp(m.start.x, m.end.x, e(fw)), z = lerp(m.start.z, m.end.z, e(fw));
    let y = lerp(m.start.y, peak, e(up));
    if (m.vault && fw > 0.5) y = lerp(peak, m.end.y, e((fw - 0.5) / 0.5));
    this.pos.set(x, y, z);
    this.camSpring.t[2] = Math.sin(u * Math.PI) * (m.vault ? 0.06 : 0.03); // lichte roll
    this.camSpring.t[1] = Math.sin(u * Math.PI) * -0.05;
    if (u >= 1) { this.mantle = null; this.camSpring.t[2] = 0; this.camSpring.t[1] = 0; this.onGround = true; this.camSpring.impulse(0, -0.8); G.audio.step(this.groundMat, 1); }
  }

  shake(amount) { this.trauma = Math.min(1.5, this.trauma + amount); }
  damage(n, src, from = null) {
    if (n <= 0 || this.dead) return;
    // op de compound (en op de range met vijanden) kun je echt sneuvelen; anders minimaal 1 HP
    const lethal = G.combatAt ? G.combatAt(this.pos) : false;
    this.hp = lethal ? this.hp - n : Math.max(1, this.hp - n); this.lastDamage = G.time; G.ui.damageFlash(n);
    if (from) G.ui.damageFrom?.(from);
    if (this.hp <= 0) this.die(src);
  }
  die(src) {
    this.hp = 0; this.dead = { t: 0, src }; this.vel.set(0, 0, 0); G.ai && G.ai.deaths++;
    G.ui.toast(`Uitgeschakeld (${src}) — respawn over 4 s`); G.audio.tinnitus?.(1);
  }
  /** Verplaats de speler: 'range' (vreedzaam), 'rangehot' (range met vijanden) of 'map'. keep = bezetting laten staan (respawn). */
  teleport(where, keep = false) {
    const s = where === 'map' && G.map ? G.map.spawn : { x: 0, z: 25, yaw: 0 };
    this.pos.set(s.x, 0.02, s.z); this.vel.set(0, 0, 0); this.yaw = s.yaw; this.pitch = 0; this.hp = 100; this.dead = null; this.bleed = 0;
    this.mantle = null; this.sliding = false; this.stance = 'stand'; this.height = H.stand; this.eye = EYE.stand;
    const A = G.areas, ai = G.ai; if (!ai || !A || keep) return;
    const alive = ai.enemies.some((e) => e.hp > 0);
    if (where === 'map' && (ai.area !== A[0] || !alive)) ai.populate(ai.target, A[0]);
    else if (where !== 'map' && (ai.area !== A[1] || !alive)) ai.populate(4, A[1]); // range: vriendelijke figuranten
  }
  addRecoil(p, y) { this.recoilPending.p += p; this.recoilPending.y += y; this.lastShot = G.time; }

  startBulletCam(b) { if (!G.debug.bulletCam) return; this.bulletCam = { b, end: null, t: 0 }; }
  endBulletCam(p) { if (this.bulletCam && !this.bulletCam.end) this.bulletCam.end = { p: p.clone(), t: 0 }; }

  update(dt, rdt) {
    const W = G.weapons;
    if (this.dead) { // neergaan: camera zakt en kantelt, daarna respawn bij de poort
      const d = this.dead; d.t += rdt;
      this.camSpring.t[2] = Math.min(1, d.t) * 0.9; this.vel.set(0, 0, 0);
      if (d.t > 4) { this.teleport(G.map && G.map.inside(this.pos) ? 'map' : 'range', true); this.camSpring.t[2] = 0; G.ui.toast('Respawn'); }
      this.updateCamera(dt, rdt); return;
    }
    // ---- muis (ADS-gevoeligheid apart)
    if (!G.ui.wheelOpen && !this.bulletCam) {
      const ads = W?.adsT || 0, zoom = W?.zoomFactor?.() || 1;
      const sens = lerp(settings.sensHip, settings.sensAds / zoom, ads) * 0.0022;
      this.yaw -= Input.mouse.dx * sens; this.pitch -= Input.mouse.dy * sens;
      // speler die recoil tegenwerkt verkleint wat er later "herstelt"
      if (Input.mouse.dy > 0 && this.recoilAccum > 0) this.recoilAccum = Math.max(0, this.recoilAccum - Input.mouse.dy * sens);
    }
    // recoil wordt in ~50 ms toegepast; daarna herstelt een deel automatisch
    const rp = this.recoilPending.p * Math.min(1, dt * 22), ry = this.recoilPending.y * Math.min(1, dt * 22);
    this.pitch += rp; this.yaw += ry; this.recoilPending.p -= rp; this.recoilPending.y -= ry; this.recoilAccum += rp;
    if (G.time - this.lastShot > 0.14 && this.recoilAccum > 0) { const rec = this.recoilAccum * Math.min(1, dt * 6) * 0.55; this.pitch -= rec; this.recoilAccum -= rec / 0.55; if (this.recoilAccum < 1e-4) this.recoilAccum = 0; }
    this.pitch = clamp(this.pitch, -1.53, 1.53);

    if (this.mantle) { this.updateMantle(dt); this.updateCamera(dt, rdt); return; }

    // ---- houding
    const wantCrouch = settings.crouchToggle ? (Input.hit('crouch') ? (this.crouchToggled = !this.crouchToggled) : this.crouchToggled) : Input.down('crouch');
    if (Input.hit('prone')) { if (this.stance === 'prone') { if (this.canStand(H.crouch)) this.stance = 'crouch'; } else if (this.onGround) { this.stance = 'prone'; this.sliding = false; G.audio.mech('cloth', 2); } }
    const speedH = Math.hypot(this.vel.x, this.vel.z);
    // slide: sprint + bukken
    if (Input.hit('crouch') && this.sprinting && this.onGround && speedH > 5 && !this.sliding) {
      this.sliding = true; this.slideT = 0; this.slideDir.set(this.vel.x, 0, this.vel.z).normalize();
      const boost = Math.min(speedH + 1.6, 9.5); this.vel.x = this.slideDir.x * boost; this.vel.z = this.slideDir.z * boost;
      this.stance = 'crouch'; this.crouchToggled = true; G.audio.step(this.groundMat, 1.4); G.audio.mech('cloth', 3);
    }
    if (this.stance !== 'prone') {
      if (wantCrouch || this.sliding) this.stance = 'crouch';
      else if (this.stance === 'crouch' && this.canStand(H.stand)) this.stance = 'stand';
    }
    // ---- sprint / tactical sprint (dubbel tikken)
    const fwdIn = (Input.down('forward') ? 1 : 0) - (Input.down('back') ? 1 : 0);
    const leanMod = Input.down('leanMod');
    const sideIn = leanMod ? 0 : (Input.down('right') ? 1 : 0) - (Input.down('left') ? 1 : 0);
    if (Input.hit('sprint')) { if (G.time - this.lastShiftTap < 0.3 && this.tacStamina > 0.3) this.tactical = true; this.lastShiftTap = G.time; }
    const canSprint = fwdIn > 0 && this.stance === 'stand' && !(W?.blockSprint()) && !this.landSlow && !this.held;
    const scopedBreath = W?.adsT > 0.5 && W?.cur?.d.scope;
    this.sprinting = Input.down('sprint') && canSprint && !scopedBreath;
    if (!this.sprinting) this.tactical = false;
    if (this.tactical) { this.tacStamina -= dt / 3.2; if (this.tacStamina <= 0) { this.tactical = false; this.tacStamina = 0; } }
    else this.tacStamina = Math.min(1, this.tacStamina + dt / 6);
    // ---- leunen
    this.leanTarget = leanMod ? (Input.down('left') ? -1 : 0) + (Input.down('right') ? 1 : 0) : 0;
    if (this.sprinting || this.sliding) this.leanTarget = 0;
    this.lean = damp(this.lean, this.leanTarget, 9, dt);

    // ---- doelsnelheid
    let max = this.stance === 'prone' ? SPEED.prone : this.stance === 'crouch' ? SPEED.crouch : this.sprinting ? (this.tactical ? SPEED.tactical : SPEED.sprint) : SPEED.walk;
    const weight = W?.cur?.d.weight || 1;
    max *= clamp(1.06 - weight * 0.025, 0.82, 1.04);           // zwaardere wapens → langzamer
    max *= lerp(1, 0.55, W?.adsT || 0);
    if (this.landSlow > 0) { max *= 0.45; this.landSlow = Math.max(0, this.landSlow - dt); }
    if (fwdIn < 0) max *= 0.8;
    const wish = new THREE.Vector3(sideIn, 0, -fwdIn); if (wish.lengthSq() > 0) wish.normalize();
    wish.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).multiplyScalar(max);

    if (this.sliding) {
      this.slideT += dt;
      const sp = Math.hypot(this.vel.x, this.vel.z), dec = 5.5 * dt; const ns = Math.max(0, sp - dec);
      // lichte stuurbaarheid
      this.slideDir.lerp(wish.lengthSq() ? wish.clone().normalize() : this.slideDir, dt * 1.2).normalize();
      this.vel.x = this.slideDir.x * ns; this.vel.z = this.slideDir.z * ns;
      if (ns < 2.6 || this.slideT > 1.2 || !this.onGround) { this.sliding = false; if (!Input.down('crouch')) this.crouchToggled = false; }
    } else if (this.onGround) {
      // gewicht: acceleratie & wrijving exponentieel
      const a = wish.lengthSq() > 0 ? 11 : 13;
      this.vel.x = damp(this.vel.x, wish.x, a, dt); this.vel.z = damp(this.vel.z, wish.z, a, dt);
    } else {
      this.vel.x += (wish.x - this.vel.x) * Math.min(1, dt * 1.5); this.vel.z += (wish.z - this.vel.z) * Math.min(1, dt * 1.5);
    }

    // ---- springen: coyote time en jump buffering
    if (Input.hit('jump')) {
      this.jumpBuffered = G.time;
      if (this.stance === 'prone') { if (this.canStand(H.crouch)) this.stance = 'crouch'; this.jumpBuffered = -1; }
    }
    const coyote = G.time - this.lastGround < 0.1;
    if (this.jumpBuffered > 0 && G.time - this.jumpBuffered < 0.14) {
      if (this.tryMantle()) { this.jumpBuffered = -1; this.updateCamera(dt, rdt); return; }
      if ((this.onGround || coyote) && this.stance !== 'prone') {
        if (this.stance === 'crouch' && !this.sliding && this.canStand(H.stand)) this.stance = 'stand';
        this.vel.y = 4.1; this.onGround = false; this.lastGround = -1; this.jumpBuffered = -1; this.sliding = false;
        G.audio.step(this.groundMat, 0.8); G.weapons?.onJump();
      }
    }
    // automatisch mantlen als je in de lucht tegen een richel aan drukt
    if (!this.onGround && Input.down('jump') && fwdIn > 0 && this.vel.y < 1.5 && this.tryMantle()) { this.updateCamera(dt, rdt); return; }

    // ---- integratie
    this.vel.y -= 9.81 * dt;
    const preVy = this.vel.y;
    this.pos.addScaledVector(this.vel, dt);
    this.height = damp(this.height, H[this.stance], 12, dt);
    this.resolve();
    this.standingOn = null;
    const g = this.groundHeight(this.pos.x, this.pos.z, this.pos.y - Math.min(0, this.vel.y * dt), this.onGround ? STEP : 0.05);
    const wasGround = this.onGround;
    if (g.y > -Infinity && this.pos.y <= g.y + (wasGround ? 0.08 : 0.001) && this.vel.y <= 0.01) {
      // stap op/af kleine hoogtes, landen
      this.pos.y = g.y; this.groundMat = g.mat;
      if (!wasGround) this.land(preVy);
      this.vel.y = 0; this.onGround = true; this.lastGround = G.time;
    } else this.onGround = false;
    // plafond
    const ceil = this.ceilingAbove(this.pos.x, this.pos.z, this.pos.y, this.height);
    if (this.pos.y + this.height > ceil) { if (this.vel.y > 0) this.vel.y = 0; this.pos.y = Math.min(this.pos.y, ceil - this.height); if (this.stance === 'stand') this.stance = 'crouch'; }
    if (this.pos.y < -10) { this.pos.set(0, 0, 25); this.vel.set(0, 0, 0); }

    this.pushProps(dt);
    this.updateHeld(dt);
    // acceleratie (voor wapen-inertie)
    this.accel.copy(this.vel).sub(this.prevVel).divideScalar(Math.max(dt, 1e-4)); this.prevVel.copy(this.vel);

    // ---- voetstappen synchroon met bob-fase
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && !this.sliding && sp > 0.4) {
      const stride = this.stance === 'prone' ? 0.6 : this.sprinting ? 1.05 : this.stance === 'crouch' ? 0.65 : 0.8;
      this.bobPhase += (sp * dt / stride) * Math.PI;
      const side = Math.floor(this.bobPhase / Math.PI);
      if (side !== this.lastStepSide) {
        this.lastStepSide = side;
        G.audio.step(MATS[this.groundMat]?.step || 'concrete', clamp(sp / 5, 0.25, 1.3) * (this.stance === 'crouch' ? 0.5 : 1));
      }
    }
    this.bobAmt = damp(this.bobAmt, this.onGround && !this.sliding ? clamp(sp / SPEED.walk, 0, 1.7) : 0, 10, dt);
    // bloedverlies na zware treffers: hp loopt langzaam weg, geen regeneratie, druppels op de grond
    if (this.bleed > 0) {
      this.hp -= this.bleed * dt; this.lastDamage = G.time; this.bleed = Math.max(0, this.bleed - dt * 0.18);
      this.dripT = (this.dripT || 0) - dt; if (this.dripT <= 0 && G.gore) { this.dripT = 0.9 / Math.max(0.3, this.bleed); G.gore.drop(this.pos.clone().add(new THREE.Vector3(rand(-0.2, 0.2), 1.0, rand(-0.2, 0.2))), new THREE.Vector3(0, -0.5, 0)); }
      if (this.hp <= 0) { if (G.combatAt?.(this.pos)) this.die('bloedverlies'); else this.hp = 1; }
    }
    // regeneratie
    if (G.time - this.lastDamage > 4) this.hp = Math.min(100, this.hp + dt * 20);
    // binnen/buiten voor de geluidstail
    const roof = this.ceilingAbove(this.pos.x, this.pos.z, this.pos.y + this.height, 6) < Infinity ? 1 : 0;
    this.indoor = damp(this.indoor, roof, 4, dt); G.audio.updateEnv(this.indoor);
    this.updateCamera(dt, rdt);
  }
  land(vy) {
    const impact = -vy;
    this.camSpring.impulse(0, -Math.min(impact * 0.55, 6));
    G.weapons?.onLand(impact);
    G.audio.step(MATS[this.groundMat]?.step || 'concrete', clamp(impact / 4, 0.4, 1.8));
    if (impact > 6.5) { this.landSlow = clamp((impact - 6.5) * 0.18, 0.15, 0.9); this.shake(impact * 0.04); }
    if (impact > 9) this.damage((impact - 9) * 11, 'val');
  }
  /** Tegen losse objecten aanlopen duwt ze weg; zware objecten remmen de speler af. */
  pushProps(dt) {
    const px = this.pos.x, pz = this.pos.z;
    for (const p of G.physics.props) {
      const b = p.body; if (b.mass === 0 || p === this.held || p === this.standingOn || p.kind === 'target') continue;
      const dx = b.position.x - px, dz = b.position.z - pz, d2 = dx * dx + dz * dz;
      const a = b.aabb; if (!a || a.upperBound.y < this.pos.y + 0.1 || a.lowerBound.y > this.pos.y + this.height) continue;
      const ext = Math.max(a.upperBound.x - a.lowerBound.x, a.upperBound.z - a.lowerBound.z) * 0.5;
      const minD = R + ext * 0.8; if (d2 > minD * minD || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, pen = minD - d;
      const vIn = this.vel.x * nx + this.vel.z * nz;
      const ratio = 85 / (85 + b.mass);
      b.wakeUp();
      b.velocity.x += nx * (Math.max(0, vIn) * ratio * 1.2 + pen * 4) ; b.velocity.z += nz * (Math.max(0, vIn) * ratio * 1.2 + pen * 4);
      const back = pen * (1 - ratio); this.pos.x -= nx * back; this.pos.z -= nz * back;
      if (vIn > 0) { this.vel.x -= nx * vIn * (1 - ratio); this.vel.z -= nz * vIn * (1 - ratio); }
    }
  }
  /** F: klein object oppakken, vasthouden, gooien (LMB) of loslaten (F). */
  interact() {
    if (this.held) { this.drop(false); return; }
    const ray = new THREE.Raycaster(this.eyePos(), this.forward(), 0, 2.6);
    const hit = ray.intersectObjects(G.hitMeshes, false).find((h) => h.object.userData.prop || h.object.userData.prop === undefined);
    const prop = hit?.object.userData.prop || hit?.object.parent?.userData?.prop;
    if (prop && prop.body.mass > 0 && prop.body.mass <= 30 && prop.kind !== 'target' && !prop.extra.constraint) {
      this.held = prop; prop.body.angularDamping = 0.9; prop.body.wakeUp(); G.audio.mech('cloth', 1.5); G.weapons?.setLowered(true);
    }
  }
  drop(throwIt) {
    const p = this.held; if (!p) return; this.held = null; p.body.angularDamping = 0.08; G.weapons?.setLowered(false);
    if (throwIt) { const f = this.forward(); const s = clamp(15 / Math.sqrt(p.body.mass), 3, 16); p.body.velocity.set(f.x * s + this.vel.x, f.y * s + 1.2 + this.vel.y, f.z * s + this.vel.z); p.body.angularVelocity.set(rand(-3, 3), rand(-3, 3), rand(-3, 3)); G.audio.mech('swish', 1); }
  }
  updateHeld(dt) {
    const p = this.held; if (!p) return;
    if (p.removed) { this.held = null; G.weapons?.setLowered(false); return; }
    const target = this.eyePos().addScaledVector(this.forward(), 1.3 + Math.cbrt(p.body.mass) * 0.15);
    const b = p.body; const k = 14 / (1 + p.body.mass * 0.04);
    b.velocity.set((target.x - b.position.x) * k, (target.y - b.position.y) * k, (target.z - b.position.z) * k);
    if (b.position.distanceTo(new CANNON.Vec3(target.x, target.y, target.z)) > 2.5) this.drop(false);
  }

  // ---------------------------------------------------------------- camera
  updateCamera(dt, rdt) {
    const cam = G.camera, W = G.weapons, ads = W?.adsT || 0, m = settings.motionScale;
    this.eye = this.dead ? damp(this.eye, 0.3, 3, rdt) : damp(this.eye, EYE[this.stance] + (this.sliding ? -0.1 : 0), 10, dt);
    this.camSpring.update(dt); this.camSpring.t[0] = 0;
    const bobOn = settings.headBob ? 1 : 0;
    const bobS = this.bobAmt * bobOn * m * lerp(1, 0.25, ads);
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.035 * bobS - 0.017 * bobS;
    const bobX = Math.cos(this.bobPhase) * 0.02 * bobS;
    // strafe-tilt
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const side = this.vel.dot(right);
    this.tilt = damp(this.tilt, (-side / 6) * 0.03 * m + (this.sliding ? 0.06 * m : 0), 8, dt);
    // leunen: zijwaartse verschuiving, ingekort tegen muren
    let leanOff = this.lean * 0.38;
    const ep = this.eyePos();
    if (Math.abs(leanOff) > 0.01) {
      const tx = ep.x + right.x * leanOff, tz = ep.z + right.z * leanOff;
      if (this.boxesNear(ep.y - 0.1, ep.y + 0.1, tx, tz, 0.12).length) leanOff *= 0.2;
    }
    this.leanOff = damp(this.leanOff || 0, leanOff, 14, dt);
    // shake (trauma)
    this.trauma = Math.max(0, this.trauma - rdt * 1.2);
    const tr = this.trauma * this.trauma * m, t = performance.now() / 1000;
    const sx = (Math.sin(t * 37.1) + Math.sin(t * 53.7)) * 0.5 * tr * 0.04, sy = (Math.sin(t * 41.3) + Math.sin(t * 61.1)) * 0.5 * tr * 0.04;
    const swayPitch = W?.scopeSway?.() || 0;

    cam.position.set(ep.x + right.x * this.leanOff + bobX * right.x, ep.y + bobY + this.camSpring.x[0] * 0.03 - Math.abs(this.lean) * 0.06, ep.z + right.z * this.leanOff + bobX * right.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.set(this.pitch + this.camSpring.x[1] + sy + swayPitch, this.yaw + sx, -this.lean * 0.2 + this.tilt + this.camSpring.x[2] * m + Math.sin(this.bobPhase) * 0.004 * bobS);
    // FOV: sprint verbreedt, ADS vernauwt (per wapen)
    let fov = settings.fov * (this.sprinting ? 1 + 0.08 * m * (this.tactical ? 1.4 : 1) : 1);
    fov = lerp(fov, settings.fov * (W?.cur?.d.adsFov || 0.85), ads);
    this.fov = damp(this.fov, fov, 10, rdt);
    cam.fov = this.fov; cam.updateProjectionMatrix();

    // bullet-cam overschrijft de camera
    if (this.bulletCam) this.updateBulletCam(rdt);

    // full-body model (iets achter de camera, zodat de romp het zicht niet blokkeert)
    const show = this.stance !== 'prone' && !this.bulletCam;
    this.body.setVisible(show);
    if (show) {
      const back = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(0.16);
      this.body.pose({ pos: this.pos.clone().add(back), yaw: this.yaw, pitch: 0, crouch: this.stance === 'crouch' ? 1 : 0, vel: this.vel, dt: rdt, air: !this.onGround, slide: this.sliding });
    }
  }
  updateBulletCam(rdt) {
    const bc = this.bulletCam, cam = G.camera; bc.t += rdt;
    if (bc.end) {
      bc.end.t += rdt; const p = bc.end.p;
      const off = new THREE.Vector3(Math.sin(bc.end.t * 0.6) * 1.6, 0.4, Math.cos(bc.end.t * 0.6) * 1.6);
      cam.position.copy(p).add(off); cam.lookAt(p);
      if (bc.end.t > 1.6) this.bulletCam = null;
    } else {
      const b = bc.b; if (b.dead && !bc.end) { this.endBulletCam(b.pos); return; }
      const d = b.vel.clone().normalize();
      cam.position.copy(b.pos).addScaledVector(d, -0.9).add(new THREE.Vector3(0, 0.12, 0)).add(new THREE.Vector3(d.z, 0, -d.x).multiplyScalar(0.25));
      cam.lookAt(b.pos.clone().addScaledVector(d, 3));
      if (bc.t > 6) this.bulletCam = null;
    }
    cam.fov = 55; cam.updateProjectionMatrix();
  }
}
