// weapons.js — WeaponController: state machine, schieten (projectielen), recoil, spread, gunfeel-lagen (sway, bob, inertie,
// ademhaling, wall-pushback, landing), animatie-events, magazijnen in de hand, hulzen, scope (picture-in-picture), granaten, mes, C4.
import * as THREE from 'three';
import { G, Input, settings, clamp, lerp, damp, rand, Spring, MATS } from './core.js';
import { WEAPONS, ORDER } from './weapondata.js';
import { buildModel, Rig, ClipPlayer, vmToWorld, vmDirToWorld, vmMat } from './viewmodel.js';
import { zeroAngle } from './ballistics.js';
import { flashTex } from './textures.js';

const v = () => new THREE.Vector3();
const FWD = new THREE.Vector3(0, 0, -1);

// ---------------------------------------------------------------- scope-lens shader (PiP + mil-dot FFP-richtkruis + scope-schaduw)
const LENS_FS = `uniform sampler2D map; uniform float tanHalf; uniform vec2 off; uniform float on; uniform float shadow; varying vec2 vUv;
float line(float d, float w){ return 1.0 - smoothstep(w*0.5, w*0.5 + 0.0025, abs(d)); }
void main(){
  vec2 p = vUv*2.0-1.0; float r = length(p);
  vec3 col = texture2D(map, vUv).rgb * on + vec3(0.02,0.04,0.07) * (1.0-on);
  float mil = 0.001 / tanHalf;                  // 1 milliradiaal in lens-eenheden (eerste brandpuntsvlak)
  float ink = 0.0;
  float thin = 0.0035;
  ink += line(p.y, thin) * step(abs(p.x), 10.0*mil); ink += line(p.x, thin) * step(abs(p.y), 10.0*mil);
  ink += line(p.y, 0.02) * step(10.0*mil, abs(p.x)); ink += line(p.x, 0.02) * step(10.0*mil, abs(p.y)); // dikke posts
  for (int i = 1; i <= 10; i++) { float fi = float(i);                 // mil-dots + hash-marks onder (holdover)
    ink += 1.0 - smoothstep(0.08*mil, 0.08*mil + 0.003, length(p - vec2(fi*mil, 0.0)));
    ink += 1.0 - smoothstep(0.08*mil, 0.08*mil + 0.003, length(p - vec2(-fi*mil, 0.0)));
    ink += 1.0 - smoothstep(0.08*mil, 0.08*mil + 0.003, length(p - vec2(0.0, fi*mil)));
    ink += line(p.y + fi*mil, thin) * step(abs(p.x), (mod(fi,2.0) < 0.5 ? 0.6 : 0.3)*mil);
  }
  col = mix(col, vec3(0.0), clamp(ink, 0.0, 1.0) * on);
  col = mix(col, vec3(1.0,0.12,0.08), (1.0 - smoothstep(0.0015, 0.004, r)) * on); // verlichte middenstip
  float sh = smoothstep(0.55, 1.05, length(p - off) ) * shadow;   // schaduw bij verkeerde oogpositie
  col *= 1.0 - clamp(sh, 0.0, 1.0);
  col *= smoothstep(1.0, 0.93, r);
  gl_FragColor = vec4(col, 1.0);
}`;
const LENS_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

export class Weapons {
  constructor(vmScene) {
    this.rig = new Rig(vmScene);
    this.inst = {}; this.cur = null; this.prevId = null; this.state = 'idle'; this.pending = null;
    this.clip = new ClipPlayer(); this.clip.onEvent = (e, a) => this.onEvent(e, a);
    this.adsT = 0; this.adsHeld = false; this.sprintT = 0; this.tacT = 0; this.lowT = 0; this.lowered = false; this.lowerUntil = 0;
    this.sway = new Spring(70, 11, 4); this.inertia = new Spring(60, 9, 3); this.recoil = new Spring(420, 26, 6); this.fxs = new Spring(140, 13, 3);
    this.bloom = 0; this.shotIdx = 0; this.lastFire = -1; this.heat = 0; this.trigger = 0; this.burst = 0; this.slidePulse = 0; this.hammerPulse = 0;
    this.breath = 1; this.holding = false; this.shakeBreath = 0; this.zoom = 6; this.push = 0;
    this.loadout = { p1: 'sniper', p2: 'ar', sec: 'pistol', nade: 'frag' };
    this.c4s = []; this.fireZones = []; this.nade = null;
    // scope-RT
    this.scopeRT = new THREE.WebGLRenderTarget(512, 512); this.scopeCam = new THREE.PerspectiveCamera(5, 1, 0.05, 2000);
    this.lensMat = new THREE.ShaderMaterial({ uniforms: { map: { value: this.scopeRT.texture }, tanHalf: { value: 0.05 }, off: { value: new THREE.Vector2() }, on: { value: 0 }, shadow: { value: 1 } }, vertexShader: LENS_VS, fragmentShader: LENS_FS });
    this.flashMat = new THREE.MeshBasicMaterial({ map: flashTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.out = new Float32Array(6); this.tmpP = v(); this.tmpQ = new THREE.Quaternion(); this.tmpP2 = v(); this.tmpQ2 = new THREE.Quaternion();
    this.lhBlend = null; this.rhBlend = null; this.aimRot = { x: 0, y: 0 };
    this.lastLH = { p: v(), q: new THREE.Quaternion() }; this.lastRH = { p: v(), q: new THREE.Quaternion() };
    this.equip('pistol', true);
  }

  // ---------------------------------------------------------------- instanties
  getInst(id) {
    if (this.inst[id]) return this.inst[id];
    const d = WEAPONS[id], m = buildModel(d.model);
    m.root.visible = false; this.rig.weaponRoot.add(m.root);
    const inst = { id, d, m, mag: d.mag ?? 0, chambered: d.kind === 'gun' || d.kind === 'bolt' || d.kind === 'pump', reserve: d.reserve ?? 0, mode: 0, drawn: false, slideLocked: false, magState: 'gun', magDropped: false, cyl: 0, handItems: [] };
    // mondingsvuur
    if (m.sockets.muzzle && d.kind !== 'knife' && d.kind !== 'grenade' && d.kind !== 'c4') {
      const fl = new THREE.Group(); const s = d.id === 'pistol' || d.id === 'revolver' ? 0.09 : d.id === 'rocket' ? 0.3 : 0.14;
      for (let i = 0; i < 3; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(s, s * (i ? 2.2 : 1)), this.flashMat); if (i) { p.rotation.set(0, i === 1 ? Math.PI / 2 : 0, 0); p.rotation.x = Math.PI / 2 * (i === 2 ? 1 : 0); p.position.z = -s * 0.9; if (i === 1) p.rotation.set(Math.PI / 2, 0, Math.PI / 2); } fl.add(p); }
      fl.visible = false; m.sockets.muzzle.add(fl); inst.flash = fl;
    }
    // scope-lens
    if (d.scope && m.sockets.lens) {
      const lens = new THREE.Mesh(new THREE.CircleGeometry(d.id === 'sniper' ? 0.0185 : 0.0165, 40), this.lensMat);
      m.sockets.lens.add(lens); inst.lens = lens; this.zoom = d.scope.max >= 8 ? 6 : d.scope.min;
    }
    // magazijn: transform voor "in de hand"
    if (m.groups.mag && m.sockets.magBase) {
      const s = m.sockets.magBase; const mat = new THREE.Matrix4().compose(s.position, s.quaternion, new THREE.Vector3(1, 1, 1)).invert();
      inst.magHandP = v(); inst.magHandQ = new THREE.Quaternion(); mat.decompose(inst.magHandP, inst.magHandQ, v());
      const g = m.groups.mag; inst.magRestP = g.position.clone(); inst.magRestQ = g.quaternion.clone(); inst.magParent = g.parent;
      inst.magDirV = new THREE.Vector3(0, -1, 0).applyQuaternion(g.quaternion);
      // magwellBelow-socket: waar de hand het nieuwe magazijn aanbiedt (60% uitgeschoven)
      const below = new THREE.Object3D(); below.position.copy(g.position).addScaledVector(inst.magDirV, d.model.magTravel * 0.6).add(s.position.clone().applyQuaternion(g.quaternion));
      below.quaternion.copy(g.quaternion).multiply(s.quaternion); below.userData.curl = 0.85; g.parent.add(below); m.sockets.magwellBelow = below;
    }
    // objecten die de linkerhand vasthoudt (patroon, speedloader, 40mm, raket, granaatpin)
    for (const k of ['shellHand', 'loader', 'handRound', 'handRocket']) if (m.groups[k]) { const g = m.groups[k]; g.visible = false; inst.handItems.push(g); }
    if (d.kind === 'grenade') inst.mag = 1;
    this.inst[id] = inst; this.applyAttachments(inst); return inst;
  }

  /** Attachments (opnieuw) op een instantie zetten; ADS-gegevens volgen het gekozen vizier. */
  applyAttachments(inst) {
    if (!G.attach) return;
    G.attach.apply(inst, this.lensMat);
    if (inst.d.scope) this.zoom = clamp(inst.d.scope.max >= 8 ? 6 : inst.d.scope.min, inst.d.scope.min, inst.d.scope.max);
    if (this.cur === inst) G.ui?.weaponChanged(inst);
  }
  /** Wissel van wapen: holster het oude, draw het nieuwe (vloeiend in elkaar). */
  equip(id, instant = false) {
    if (!WEAPONS[id]) return;
    if (this.cur && this.cur.id === id && this.state !== 'holster') return;
    const go = () => {
      if (this.cur) { this.cur.m.root.visible = false; this.detachHandItems(this.cur); if (this.cur.id !== id) this.prevId = this.cur.id; }
      const inst = this.getInst(id); this.cur = inst; inst.m.root.visible = true; this.attachHandItems(inst);
      if (inst.magState !== 'gun' && inst.m.groups.mag) this.magToGun(inst, true);
      if (inst.d.kind === 'grenade') { inst.m.groups.nade.visible = true; inst.m.groups.pin.visible = true; inst.m.groups.spoon.visible = true; this.resetPin(inst); }
      const first = !inst.drawn && inst.d.clips.drawFirst; inst.drawn = true;
      this.state = 'draw'; this.adsT = Math.min(this.adsT, 0.2);
      this.clip.play('draw', first ? inst.d.clips.drawFirst : inst.d.clips.draw, () => { this.state = 'idle'; if (this.pendingAction) { const a = this.pendingAction; this.pendingAction = null; a(); } });
      G.ui?.weaponChanged(inst);
    };
    if (!this.cur || instant) { go(); return; }
    this.cancelReload();
    this.state = 'holster';
    this.clip.play('holster', this.cur.d.clips.holster, go, 1.35);
  }
  attachHandItems(inst) { for (const g of inst.handItems) { this.rig.armL.hand.hold.add(g); g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); if (g.name === 'handRocket') g.rotation.set(0, 0, 0); g.visible = false; } }
  detachHandItems(inst) { for (const g of inst.handItems) { inst.m.root.add(g); g.visible = false; } }

  // ---------------------------------------------------------------- hulpjes
  get busy() { return this.state !== 'idle'; }
  canAds() { return ['idle', 'cycle', 'draw'].includes(this.state) && !G.player.sprinting && !this.lowered && G.player.mantle == null && this.cur.d.kind !== 'knife' && this.cur.d.kind !== 'grenade' && this.cur.d.kind !== 'c4'; }
  blockSprint() { return this.adsHeld || G.time - this.lastFire < 0.3 || (this.nade && this.nade.cooking) || this.state === 'melee' || this.state === 'knife'; }
  zoomFactor() { const d = this.cur?.d; if (!d) return 1; if (d.scope) return lerp(1, this.zoom * 1.1, this.adsT); return lerp(1, 1 / (d.adsFov || 0.85), this.adsT); }
  scopeSway() { return 0; }
  onMantle(dur) { this.lowerUntil = G.time + dur; this.cancelReload(); }
  setLowered(b) { this.lowered = b; }
  onJump() { this.fxs.impulse(0, 0.25); this.fxs.impulse(1, -1.2); }
  onLand(impact) { this.fxs.impulse(0, -Math.min(impact * 0.12, 1.4)); this.fxs.impulse(1, Math.min(impact * 0.5, 4)); this.fxs.impulse(2, rand(-1, 1) * impact * 0.2); }
  ammoText() { const i = this.cur; if (!i) return ''; return i; }

  play(name, cb, speed = 1) {
    const c = this.cur.d.clips[name]; if (!c) { cb?.(); return false; }
    this.clip.play(name, c, cb, speed); return true;
  }

  // ---------------------------------------------------------------- input + state machine
  update(dt) {
    const inst = this.cur, d = inst.d, P = G.player, M = Input.mouse;
    const wheelOpen = G.ui.wheelOpen;
    // ---- ADS
    if (!wheelOpen) {
      if (settings.adsToggle) { if (M.rightPressed) this.adsHeld = !this.adsHeld; } else this.adsHeld = M.right;
    }
    if (d.kind === 'knife' || d.kind === 'c4' || d.kind === 'grenade') this.adsHeld = false;
    if (P.sprinting && M.rightPressed) P.sprinting = false;
    const adsTarget = this.adsHeld && this.canAds() ? 1 : 0;
    this.adsT = clamp(this.adsT + (adsTarget ? 1 : -1.3) * dt / (d.adsTime || 0.25), 0, 1);
    // sprint / tactical sprint-poses (sprint-to-fire)
    this.sprintT = clamp(this.sprintT + (P.sprinting && !P.tactical ? 1 : -1) * dt / Math.max(0.08, d.sprintToFire || 0.15), 0, 1);
    this.tacT = clamp(this.tacT + (P.tactical ? 1 : -1) * dt / 0.18, 0, 1);
    const low = this.lowered || G.time < this.lowerUntil || P.held ? 1 : 0;
    this.lowT = damp(this.lowT, low, 10, dt);

    if (!wheelOpen && !P.bulletCam) this.handleInput(dt);
    this.clip.update(dt);
    if (this.state === 'cycleWait' && G.time >= this.cycleAt && !(inst.d.kind === 'bolt' && M.left)) this.startCycle();
    // hold breath (Shift tijdens scoped ADS)
    const scoped = d.scope && this.adsT > 0.6;
    this.holding = scoped && Input.down('sprint') && this.breath > 0 && this.shakeBreath <= 0;
    if (this.holding) { this.breath -= dt / 4.5; if (this.breath <= 0) { this.shakeBreath = 2.2; this.breath = 0; } }
    else { this.breath = Math.min(1, this.breath + dt / 5); this.shakeBreath = Math.max(0, this.shakeBreath - dt); }
    // vuur-pulsen en hitte
    this.slidePulse = Math.max(0, this.slidePulse - dt / 0.065); this.hammerPulse = Math.max(0, this.hammerPulse - dt / 0.09);
    this.bloom = Math.max(0, this.bloom - dt * (d.spread?.bloom ? 0.08 : 1));
    if (G.time - this.lastFire > 0.28) this.shotIdx = 0;
    this.heat = Math.max(0, this.heat - dt * 0.12);
    this.updateFireZones(dt);
    this.pose(dt);
  }

  handleInput(dt) {
    const inst = this.cur, d = inst.d, P = G.player, M = Input.mouse;
    // wapenwissel via cijfers / scroll (scroll zoomt bij scoped ADS)
    const slots = [this.loadout.p1, this.loadout.p2, this.loadout.sec, this.loadout.nade, 'knife', 'c4', 'rocket', 'gl', 'shotgun'];
    for (let i = 0; i < 9; i++) if (Input.key('Digit' + (i + 1)) && Input.pressed.has('Digit' + (i + 1))) this.equip(slots[i]);
    if (M.wheel) {
      if (d.scope && this.adsT > 0.5 && d.scope.step) { this.zoom = clamp(this.zoom - M.wheel * d.scope.step, d.scope.min, d.scope.max); G.audio.mech('turret', 0.6); }
      else if (this.state === 'idle' || this.state === 'draw') { const i = ORDER.indexOf(inst.id); this.equip(ORDER[(i + (M.wheel > 0 ? 1 : -1) + ORDER.length) % ORDER.length]); }
    }
    // zeroing
    if (d.zeros && (Input.hit('zeroUp') || Input.hit('zeroDown'))) {
      const zi = d.zeros.indexOf(inst.zero ?? d.zero); const ni = clamp(zi + (Input.hit('zeroUp') ? 1 : -1), 0, d.zeros.length - 1);
      inst.zero = d.zeros[ni]; G.audio.mech('turret'); G.ui.toast(`Zeroing: ${inst.zero} m`);
    }
    if (Input.hit('grenade') && d.kind !== 'grenade' && this.state === 'idle') { this.quickNade = true; this.equip(this.loadout.nade, true); this.startPull(); return; }
    if (P.held) { if (M.leftPressed) P.drop(true); return; }
    switch (d.kind) {
      case 'grenade': return this.grenadeInput(dt);
      case 'knife': return this.knifeInput();
      case 'c4': return this.c4Input();
    }
    // reload annuleren door sprint of door schieten (als er nog munitie in zit)
    if (this.state === 'reload' || this.state === 'sgReload') {
      if (P.sprinting && this.clip.t > 0.05) this.cancelReload();
      else if (M.leftPressed && this.canShoot(true)) { if (this.state === 'sgReload') this.sgInterrupt = true; else this.cancelReload(); }
    }
    if (Input.hit('reload') && (this.state === 'idle' || this.state === 'inspect')) this.reload();
    if (Input.hit('inspect') && this.state === 'idle') { this.state = 'inspect'; this.play('inspect', () => (this.state = 'idle')); }
    if (Input.hit('melee') && (this.state === 'idle' || this.state === 'inspect') && d.clips.melee) { this.state = 'melee'; this.play('melee', () => (this.state = 'idle')); }
    if (Input.hit('firemode') && this.state === 'idle' && d.modes && d.modes.length > 1) {
      if (d.clips.selector) { this.state = 'selector'; this.play('selector', () => (this.state = 'idle')); } else this.toggleMode();
    }
    // vuren
    if (this.state === 'inspect' && M.leftPressed) { this.clip.stop(); this.state = 'idle'; }
    const mode = d.modes ? d.modes[inst.mode] : 'semi';
    if (this.state === 'idle' && this.sprintT < 0.2 && this.tacT < 0.2 && this.lowT < 0.3 && this.push < 0.6) {
      const interval = 60 / (d.rpm || 60);
      const ready = G.time - this.lastFire >= interval;
      if (mode === 'auto' && M.left && ready) this.tryFire();
      else if (mode === 'burst') { if (M.leftPressed && this.burst === 0) this.burst = 3; if (this.burst > 0 && ready) { this.burst--; this.tryFire(); } }
      else if (M.leftPressed && ready) this.tryFire();
      else if (M.leftPressed && !ready) this.queuedShot = G.time;
      else if (this.queuedShot && G.time - this.queuedShot < 0.12 && ready && mode === 'semi') { this.queuedShot = 0; this.tryFire(); }
    } else if (M.leftPressed && (P.sprinting || this.sprintT > 0)) { P.sprinting = false; this.queuedShot = G.time; }
    this.trigger = damp(this.trigger, M.left && this.state === 'idle' ? 1 : this.adsT > 0.3 ? 0.35 : 0, 30, dt);
  }
  toggleMode() { const i = this.cur; i.mode = (i.mode + 1) % i.d.modes.length; G.ui.toast(`Vuurmodus: ${i.d.modes[i.mode].toUpperCase()}`); }
  canShoot(forCancel = false) {
    const i = this.cur, k = i.d.kind;
    if (k === 'gun' || k === 'bolt' || k === 'pump') return i.chambered;
    return i.mag > 0;
  }
  tryFire() {
    const i = this.cur;
    if (!this.canShoot()) {
      if (Input.mouse.leftPressed) { G.audio.mech('dry'); this.hammerPulse = 1; if (i.mag === 0 && i.reserve > 0 && !i.chambered) this.reload(); }
      return;
    }
    this.fire();
  }

  // ---------------------------------------------------------------- schieten
  fire() {
    const i = this.cur, d = i.d, P = G.player;
    this.lastFire = G.time;
    // munitie
    if (d.kind === 'gun') { i.chambered = false; if (i.mag > 0) { i.mag--; i.chambered = true; } else if (d.slideLock !== false) i.slideLocked = true; }
    else if (d.kind === 'bolt' || d.kind === 'pump') { i.chambered = false; }
    else { i.mag--; }
    if (d.kind === 'revolver') i.cyl += 1;
    // richting: heup = camerarichting, ADS = vizierlijn (incl. sway/adem)
    const cam = G.camera; const camQ = cam.quaternion;
    const aim = new THREE.Euler(this.aimRot.x, this.aimRot.y, 0, 'YXZ');
    const dir = FWD.clone().applyEuler(aim).applyQuaternion(camQ);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQ);
    const sightH = lerp(0.02, d.sightH || 0.04, this.adsT);
    const origin = cam.position.clone().addScaledVector(up, -sightH);
    const zero = i.zero ?? d.zero;
    if (zero && d.speed) dir.applyAxisAngle(right, zeroAngle(d.speed, d.drag, zero, d.sightH || 0.04));
    // spread
    const sp = d.spread || { hip: 0, ads: 0, move: 1, jump: 1 };
    const speed = Math.hypot(P.vel.x, P.vel.z);
    let spread = lerp(sp.hip, sp.ads, this.adsT) * (1 + (speed / 4.3) * (sp.move - 1) * lerp(1, 0.4, this.adsT)) * (P.onGround ? 1 : sp.jump) * (P.stance === 'crouch' ? 0.8 : P.stance === 'prone' ? 0.6 : 1) + this.bloom;
    this.bloom += sp.bloom || 0;
    this.lastSpread = spread;
    const lowAmmo = d.mag > 2 && i.mag <= Math.max(2, d.mag * 0.25) ? 1 - i.mag / Math.max(2, d.mag * 0.25) : 0;
    const muzzleW = this.muzzleWorld();
    if (d.kind === 'rocket') this.fireRocket(origin, dir, muzzleW);
    else if (d.kind === 'break') this.fireGL(muzzleW, dir);
    else {
      const n = d.pellets || 1;
      for (let k = 0; k < n; k++) {
        const s = spread + (d.pelletSpread || 0);
        const r = Math.sqrt(Math.random()) * s, a = Math.random() * Math.PI * 2;
        const bd = dir.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
        G.ballistics.fire({ pos: origin, dir: bd, aimDir: dir, speed: d.speed * rand(0.985, 1.015), mass: d.bulletMass, drag: d.drag, damage: d.damage, pen: d.pen, impulse: d.impulse, weapon: d.id, pellet: n > 1, tracer: n === 1 || k < 3, cam: G.debug.bulletCam && d.id === 'sniper' });
      }
    }
    // geluid, licht, rook
    G.audio.gunshot(d.sound, 0, lowAmmo, this.cur.id, null, i.supp);
    G.ai?.noise(G.player.pos, (d.id === 'pistol' ? 110 : 170) * (i.supp ? 0.3 : 1), false, G.player.pos);
    G.fx.muzzle(muzzleW, dir, (d.id === 'rocket' ? 2.5 : d.pellets ? 1.5 : 1) * (i.supp ? 0.25 : 1));
    if (i.flash) { i.flash.visible = true; i.flash.rotation.z = rand(0, 6.28); i.flash.scale.setScalar(rand(0.8, 1.25) * (i.supp ? 0.22 : 1)); this.flashUntil = performance.now() + 28; }
    this.heat += d.id === 'lmg' || d.id === 'smg' || d.id === 'ar' ? 0.06 : 0.1;
    // recoil: camera (patroon + random) en visueel (springs)
    const R = d.recoil, pat = R.pattern[Math.min(this.shotIdx, R.pattern.length - 1)];
    const st = P.stance === 'prone' ? 0.5 : P.stance === 'crouch' ? 0.8 : 1;
    const adsRec = lerp(1.15, 1, this.adsT);
    P.addRecoil((pat[0] + rand(-R.rand, R.rand) * 0.4) * st * adsRec, (pat[1] + rand(-R.rand, R.rand)) * st * adsRec);
    this.shotIdx++;
    const vr = lerp(1, 0.55, this.adsT) * st;
    this.recoil.impulse(0, R.kick * 22 * vr); this.recoil.impulse(1, R.rot * 22 * vr); this.recoil.impulse(2, rand(-1, 1) * R.side * 40 * vr);
    this.recoil.impulse(3, rand(-1, 1) * R.roll * 20 * vr); this.recoil.impulse(4, R.kick * 4 * vr);
    this.slidePulse = 1; this.hammerPulse = 1;
    // mechaniek na het schot
    if (d.kind === 'gun') this.ejectCasing(d.casing);
    if (d.kind === 'bolt') { this.state = 'cycleWait'; this.cycleAt = G.time + 0.18; }
    if (d.kind === 'pump') { this.state = 'cycleWait'; this.cycleAt = G.time + 0.15; }
    if (d.kind === 'rocket') this.cur.m.groups.rocket.visible = false;
    if (d.kind === 'break') this.cur.m.groups.round.visible = false;
    if (G.debug.infiniteAmmo && d.kind !== 'gun' && d.kind !== 'bolt' && d.kind !== 'pump') { /* reload nog steeds nodig */ }
  }
  startCycle() {
    const i = this.cur; this.state = 'cycle';
    this.play(i.d.kind === 'pump' ? 'pump' : 'cycle', () => { if (this.state === 'cycle') this.state = 'idle'; });
  }
  muzzleWorld() { const s = this.cur.m.sockets.muzzle || this.cur.m.sockets.sight; s.updateWorldMatrix(true, false); return vmToWorld(v().setFromMatrixPosition(s.matrixWorld)); }
  ejectCasing(kind) {
    const s = this.cur.m.sockets.eject; if (!s) return;
    s.updateWorldMatrix(true, false);
    const p = vmToWorld(v().setFromMatrixPosition(s.matrixWorld));
    const vel = vmDirToWorld(new THREE.Vector3(rand(2.2, 3.4), rand(1.4, 2.4), rand(0.2, 0.9))).add(G.player.vel);
    G.physics.spawnCasing(p, vel, kind || 'small');
  }
  fireRocket(origin, dir, muzzle) {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 10).rotateX(Math.PI / 2), vmMat('olive')); mesh.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.18, 10).rotateX(Math.PI / 2), vmMat('dark')); nose.position.z = 0.38; mesh.add(nose);
    G.ballistics.fireRocket(muzzle.clone().addScaledVector(dir, 0.4), dir, mesh);
    // backblast: rook + duw objecten achter de speler weg
    const back = dir.clone().negate(), bp = G.player.eyePos().addScaledVector(back, 0.8);
    for (let k = 0; k < 40; k++) G.fx.smoke.add({ grow: 2.5, pos: bp, vel: back.clone().multiplyScalar(rand(4, 14)).add(new THREE.Vector3(rand(-2, 2), rand(-1, 2), rand(-2, 2))), life: rand(1, 2.5), size0: 0.3, size1: 2.5, color: [0.8, 0.78, 0.75], alpha: 0.5, drag: 2.5 });
    for (let k = 0; k < 20; k++) G.fx.fireP.add({ pos: bp, vel: back.clone().multiplyScalar(rand(3, 9)), life: 0.15, size0: 0.6, size1: 0.1, color: [1, 0.7, 0.3], drag: 3 });
    for (const p of G.physics.props) { const to = p.mesh.position.clone().sub(bp); const dd = to.length(); if (dd < 6 && to.normalize().dot(back) > 0.6) { p.body.wakeUp(); const f = (1 - dd / 6) * 60; p.body.applyImpulse({ x: back.x * f, y: 15 * (1 - dd / 6), z: back.z * f }); } }
    G.player.shake(0.35);
  }
  fireGL(muzzle, dir) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 10).rotateX(Math.PI / 2), vmMat('olive'));
    const timed = this.cur.d.modes[this.cur.mode] === 'timed';
    const vel = dir.clone().multiplyScalar(76).add(G.player.vel);
    G.physics.spawnThrowable(mesh, muzzle.clone().addScaledVector(dir, 0.2), vel, { radius: 0.02, mass: 0.23, contact: !timed, armTime: 0.12, fuse: timed, fuseAt: G.time + 2.5, onDetonate: (p) => G.physics.explode(p, 1.1, 7) });
  }

  // ---------------------------------------------------------------- herladen
  reload() {
    const i = this.cur, d = i.d;
    if (d.kind === 'knife' || d.kind === 'grenade' || d.kind === 'c4') return;
    if (i.reserve <= 0 && !G.debug.infiniteAmmo) { G.ui.toast('Geen reservemunitie'); return; }
    if (d.kind === 'pump') {
      if (i.mag >= d.mag) return;
      this.state = 'sgReload'; this.sgInterrupt = false;
      this.play('reloadStart', () => this.sgNext());
      return;
    }
    const full = d.kind === 'gun' || d.kind === 'bolt' ? i.mag >= d.mag : i.mag >= d.mag;
    if (full) return;
    const tac = (d.kind === 'gun' || d.kind === 'bolt') && i.chambered && d.clips.reloadTac;
    this.state = 'reload'; this.adsHeld = settings.adsToggle ? false : this.adsHeld;
    this.play(tac ? 'reloadTac' : 'reloadEmpty', () => { if (this.state === 'reload') this.state = 'idle'; });
  }
  sgNext() {
    const i = this.cur, d = i.d;
    if (this.sgInterrupt || i.mag >= d.mag || (i.reserve <= 0 && !G.debug.infiniteAmmo) || this.state !== 'sgReload') {
      const pumpNeeded = !i.chambered && i.mag > 0;
      this.play(pumpNeeded ? 'reloadEndPump' : 'reloadEnd', () => { this.state = 'idle'; if (this.sgInterrupt && i.chambered) { this.sgInterrupt = false; } });
      return;
    }
    this.play('insert', () => this.sgNext());
  }
  cancelReload() {
    if (this.state !== 'reload' && this.state !== 'sgReload' && this.state !== 'inspect') return;
    const i = this.cur;
    this.clip.stop(); this.state = 'idle';
    if (i.m.groups.mag && i.magState !== 'gun') {
      if (i.magDropped) { i.m.groups.mag.visible = false; this.magToGun(i, true); i.m.groups.mag.visible = false; }
      else this.magToGun(i, false);
    }
    for (const g of i.handItems) g.visible = false;
    this.lhBlend = { p: this.lastLH.p.clone(), q: this.lastLH.q.clone(), t: 0 };
    this.rhBlend = { p: this.lastRH.p.clone(), q: this.lastRH.q.clone(), t: 0 };
  }
  takeAmmo(n) {
    const i = this.cur; if (G.debug.infiniteAmmo) return n;
    const t = Math.min(n, i.reserve); i.reserve -= t; return t;
  }

  // ---------------------------------------------------------------- animation events
  onEvent(e, a) {
    const i = this.cur, d = i.d, m = i.m;
    switch (e) {
      case 'mech': G.audio.mech(a); if (a === 'slideFwd' || a === 'boltFwd' || a === 'charge' || a === 'pumpFwd') { this.recoil.impulse(0, -0.5); this.recoil.impulse(1, 0.5); } else if (a === 'magTap') this.recoil.impulse(1, 0.8); break;
      case 'magHand': this.magToHand(i); this.recoil.impulse(1, -0.7); this.recoil.impulse(4, -0.4); break; // magazijn eruit trekken: wapen zakt mee
      case 'magStow': m.groups.mag.visible = false; break;
      case 'magNew': if (i.magState === 'gun') this.magToHand(i, true); m.groups.mag.visible = true; i.magDropped = false; this.setMagRound(i, true); break;
      case 'magDrop': this.dropMag(i); break;
      case 'magGun': this.magToGun(i); this.recoil.impulse(1, 1.1); this.recoil.impulse(4, 0.5); this.recoil.impulse(3, rand(-0.6, 0.6)); this.fxs.impulse(1, 0.6); break; // inklikken: schok omhoog door het wapen
      case 'ammoIn': {
        if (d.kind === 'gun' || d.kind === 'bolt') { i.reserve += i.mag; if (G.debug.infiniteAmmo) i.reserve -= i.mag; i.mag = 0; i.mag = this.takeAmmo(d.mag); }
        else if (d.kind === 'revolver') { const need = d.mag - i.mag; i.mag += this.takeAmmo(need); }
        else { i.mag += this.takeAmmo(d.mag - i.mag); }
        break;
      }
      case 'slideRelease': G.audio.mech('slideRelease'); i.slideLocked = false; if (i.mag > 0) { i.mag--; i.chambered = true; } this.recoil.impulse(1, 1.2); this.recoil.impulse(0, -0.3); break;
      case 'chamber': i.slideLocked = false; if (!i.chambered && i.mag > 0) { i.mag--; i.chambered = true; } break;
      case 'eject': this.ejectCasing(d.casing); break;
      case 'ejectAll': { const spent = 6; for (let k = 0; k < spent; k++) setTimeout(() => this.ejectCasingDown(), k * 25); i.mag = 0; break; }
      case 'ejectShell': this.ejectCasingDown('rocket'); break;
      case 'shellShow': if (m.groups.shellHand) m.groups.shellHand.visible = true; break;
      case 'shellIn': if (m.groups.shellHand) m.groups.shellHand.visible = false; i.mag += this.takeAmmo(1); break;
      case 'loaderShow': m.groups.loader.visible = true; break;
      case 'loaderDrop': m.groups.loader.visible = false; break;
      case 'handRoundShow': m.groups.handRound.visible = true; break;
      case 'handRoundHide': m.groups.handRound.visible = false; break;
      case 'handRocketShow': m.groups.handRocket.visible = true; break;
      case 'handRocketHide': m.groups.handRocket.visible = false; break;
      case 'roundShow': if (m.groups.round) m.groups.round.visible = true; if (m.groups.rocket) m.groups.rocket.visible = true; break;
      case 'toggleMode': this.toggleMode(); break;
      case 'meleeHit': this.meleeRay(a, 1.6, 1); break;
      case 'knifeHit': this.meleeRay(a, 1.9, a > 80 ? 3 : 1); break;
      case 'pinHand': { const pin = m.groups.pin; this.rig.armL.hand.hold.attach(pin); this.pinInHand = pin; break; }
      case 'pinDrop': this.dropPin(i); break;
      case 'release': this.releaseNade(); break;
      case 'placeC4': this.placeC4(); break;
      case 'c4Show': m.root.children.forEach((c) => (c.visible = true)); break;
      case 'detonate': this.detonateC4(); break;
    }
  }
  setMagRound(i, show) { const g = i.m.groups.mag; if (!g) return; g.children.forEach((c) => { if (c.material === vmMat('brass')) c.visible = show; }); }
  /** Magazijn van het wapen naar de linkerhand (wereldtransform behouden, daarna naar de greeppositie interpoleren). */
  magToHand(i, instant = false) {
    const g = i.m.groups.mag; const hold = this.rig.armL.hand.hold;
    hold.attach(g); i.magState = 'hand';
    i.magLerp = instant ? null : { p: g.position.clone(), q: g.quaternion.clone(), t: 0 };
    if (instant) { g.position.copy(i.magHandP); g.quaternion.copy(i.magHandQ); }
    this.frozenLH = { p: this.lastLH.p.clone(), q: this.lastLH.q.clone() };
  }
  magToGun(i, instant = false) {
    const g = i.m.groups.mag; i.magParent.attach(g); i.magState = 'gun';
    i.magLerp = instant ? null : { p: g.position.clone(), q: g.quaternion.clone(), t: 0, gun: true };
    if (instant) { g.position.copy(i.magRestP); g.quaternion.copy(i.magRestQ); }
    g.visible = !i.magDropped;
  }
  dropMag(i) {
    const g = i.m.groups.mag; g.updateWorldMatrix(true, true);
    const clone = g.clone(true); const p = v(), q = new THREE.Quaternion(), s = v(); g.matrixWorld.decompose(p, q, s);
    const wp = vmToWorld(p); const wq = G.camera.quaternion.clone().multiply(q);
    const vel = vmDirToWorld(new THREE.Vector3(rand(-0.3, 0.1), -1.2, rand(0, 0.4))).add(G.player.vel);
    clone.traverse((o) => { if (o.material === vmMat('brass')) o.visible = false; });
    G.physics.spawnLoose(clone, wp, wq, vel, new THREE.Vector3(rand(-3, 3), rand(-2, 2), rand(-3, 3)), 0.12, 'mag');
    g.visible = false; i.magDropped = true; i.magState = 'hidden';
    if (i.magParent) { i.magParent.attach(g); g.position.copy(i.magRestP); g.quaternion.copy(i.magRestQ); i.magState = 'hidden'; }
  }
  ejectCasingDown(kind = 'small') {
    const s = this.cur.m.sockets.cylinder || this.cur.m.sockets.breech || this.cur.m.sockets.grip; s.updateWorldMatrix(true, false);
    const p = vmToWorld(v().setFromMatrixPosition(s.matrixWorld));
    G.physics.spawnCasing(p, vmDirToWorld(new THREE.Vector3(rand(-0.3, 0.3), -1.5, rand(0, 0.5))).add(G.player.vel), kind);
  }

  // ---------------------------------------------------------------- melee
  meleeRay(dmg, range, rays) {
    const P = G.player, eye = G.camera.position.clone(), f = v().set(0, 0, -1).applyQuaternion(G.camera.quaternion);
    const right = v().set(1, 0, 0).applyQuaternion(G.camera.quaternion);
    const ray = new THREE.Raycaster(); let hitAny = false; const done = new Set();
    for (let k = 0; k < rays; k++) {
      const dir = f.clone().addScaledVector(right, rays > 1 ? (k - (rays - 1) / 2) * 0.35 : 0).normalize();
      ray.set(eye, dir); ray.far = range;
      const h = ray.intersectObjects(G.hitMeshes, false)[0]; if (!h || done.has(h.object)) continue; done.add(h.object); hitAny = true;
      const ud = h.object.userData;
      if (ud.enemy) { G.gore?.bulletHit({ part: ud.enemy.h.parts[ud.part], point: h.point.clone(), dir, energy: dmg * 6, head: ud.part === 'head', exit: false }); const dealt = G.ai.damage(ud.enemy, ud.part, dmg, h.point, dir.clone().multiplyScalar(dmg * 1.2)); G.ui.hit(ud.part === 'head', ud.enemy.hp <= 0, dealt, h.point); if (ud.enemy.hp <= 0) G.ui.kill?.(ud.part === 'head', 1); G.audio.impact('flesh', 1, 1.5); G.audio.hitmarker(ud.part === 'head'); }
      else if (ud.dummy) { const dealt = G.physics.damageDummy(ud.dummy, ud.part, dmg, h.point, dir.clone().multiplyScalar(dmg * 1.2)); G.ui.hit(ud.part === 'head', ud.dummy.hp <= 0, dealt, h.point); G.audio.impact('flesh', 1, 1.5); G.audio.hitmarker(ud.part === 'head'); }
      else {
        if (ud.prop) { ud.prop.body.wakeUp(); ud.prop.body.applyImpulse({ x: dir.x * dmg * 0.8, y: dir.y * dmg * 0.8 + 3, z: dir.z * dmg * 0.8 }); G.physics.damageProp(ud.prop, dmg, h.point, dir); }
        if (ud.pane) G.physics.shatterPane(ud.pane, h.point, dir, 2);
        G.audio.impact(ud.mat || 'concrete', 1, 1.2); G.fx.burst(MATS[ud.mat]?.fx || 'dust', h.point, dir.clone().negate(), 6);
      }
    }
    if (hitAny) { G.player.shake(0.15); this.recoil.impulse(0, 1.5); }
  }
  knifeInput() {
    const M = Input.mouse;
    if (this.state === 'idle') {
      if (M.leftPressed) { this.state = 'knife'; this.play('stab', () => (this.state = 'idle')); }
      else if (M.rightPressed) { this.state = 'knife'; this.play('slash', () => (this.state = 'idle')); }
      else if (Input.hit('inspect')) { this.state = 'inspect'; this.play('inspect', () => (this.state = 'idle')); }
    }
  }

  // ---------------------------------------------------------------- granaten
  resetPin(i) { const m = i.m; m.groups.pin.parent !== m.groups.nade && m.groups.nade.add(m.groups.pin); m.groups.pin.position.set(0, 0.05, -0.012); m.groups.pin.rotation.set(0, 0, 0); m.groups.pin.visible = true; m.groups.spoon.visible = true; }
  grenadeInput() {
    const M = Input.mouse, n = this.nade;
    if (this.state === 'idle' && (M.leftPressed || M.rightPressed)) { this.startPull(); this.under = M.rightPressed; return; }
    if (this.state === 'nadeReady' && n) {
      const held = this.quickNade ? Input.down('grenade') : (this.under ? M.right : M.left);
      // koken: knop ingedrukt houden laat de lepel wegspringen en start de ontsteker
      if (held && !n.cooking && G.time - n.readyAt > 0.45 && this.cur.d.fuse > 0) this.cook();
      if (!held) this.throwNade();
      if (n.cooking && G.time - n.cookStart > this.cur.d.fuse) { // in de hand ontploft
        this.state = 'idle'; this.nade = null; this.clip.stop();
        this.detonateNade(this.cur.d.type, G.camera.position.clone().add(v().set(0, -0.2, 0).applyQuaternion(G.camera.quaternion)));
        this.afterThrow();
      }
    }
  }
  startPull() {
    this.state = 'nadePull'; this.nade = { cooking: false };
    this.play('pull', () => { if (this.state !== 'nadePull') return; this.state = 'nadeReady'; this.nade.readyAt = G.time; this.play('hold'); });
  }
  dropPin(i) {
    const pin = this.pinInHand; if (!pin) return;
    pin.updateWorldMatrix(true, true); const p = v(), q = new THREE.Quaternion(); pin.matrixWorld.decompose(p, q, v());
    const clone = pin.clone(true); G.physics.spawnLoose(clone, vmToWorld(p), G.camera.quaternion.clone().multiply(q), vmDirToWorld(new THREE.Vector3(-0.8, -0.5, 0.2)).add(G.player.vel), new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9)), 0.01, 'pin', new THREE.Vector3(0.02, 0.004, 0.02));
    pin.visible = false; this.pinInHand = null;
  }
  spoonFly() {
    const i = this.cur, sp = i.m.groups.spoon; if (!sp.visible) return;
    sp.updateWorldMatrix(true, true); const p = v(), q = new THREE.Quaternion(); sp.matrixWorld.decompose(p, q, v());
    G.physics.spawnLoose(sp.clone(true), vmToWorld(p), G.camera.quaternion.clone().multiply(q), vmDirToWorld(new THREE.Vector3(1.6, 2.2, 0.6)).add(G.player.vel), new THREE.Vector3(rand(-15, 15), rand(-15, 15), rand(-15, 15)), 0.015, 'spoon', new THREE.Vector3(0.01, 0.06, 0.016));
    sp.visible = false; G.audio.mech('spoon');
  }
  cook() { this.nade.cooking = true; this.nade.cookStart = G.time; this.spoonFly(); G.ui.toast('Koken…'); }
  throwNade() { this.state = 'nadeThrow'; this.play(this.under ? 'underhand' : 'throw', () => this.afterThrow()); }
  releaseNade() {
    const i = this.cur, d = i.d, n = this.nade || { cooking: false };
    if (!n.cooking && d.fuse > 0) { n.cookStart = G.time; this.spoonFly(); }
    const s = i.m.sockets.grip; s.updateWorldMatrix(true, false);
    const pos = vmToWorld(v().setFromMatrixPosition(s.matrixWorld));
    const f = v().set(0, 0, -1).applyQuaternion(G.camera.quaternion);
    const speed = this.under ? 7 : 16, vel = f.clone().multiplyScalar(speed).add(v().set(0, this.under ? 1.5 : 2.5, 0)).add(G.player.vel);
    const mesh = i.m.groups.nade.clone(true); mesh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const children = mesh.children.filter((c) => c.name === 'pin' || c.name === 'spoon'); children.forEach((c) => mesh.remove(c));
    const remaining = d.fuse > 0 ? d.fuse - (G.time - n.cookStart) : 0;
    const type = d.type;
    G.physics.spawnThrowable(mesh, pos.addScaledVector(f, 0.2), vel, {
      radius: 0.035, mass: 0.45, mat: 'steel', fuse: d.fuse > 0, fuseAt: G.time + Math.max(0.05, remaining), contact: type === 'incendiary', armTime: 0.15,
      onDetonate: (p) => this.detonateNade(type, p),
    });
    i.m.groups.nade.visible = false; this.nade = null;
    if (!G.debug.infiniteAmmo) i.reserve = Math.max(0, i.reserve - 1);
  }
  afterThrow() {
    const i = this.cur;
    if (this.quickNade || i.reserve <= 0) { this.quickNade = false; this.equip(this.prevId && this.prevId !== i.id ? this.prevId : 'pistol', true); return; }
    i.m.groups.nade.visible = true; this.resetPin(i); this.state = 'draw'; this.play('draw', () => (this.state = 'idle'));
  }
  detonateNade(type, p) {
    const P = G.player;
    if (type === 'frag') {
      G.physics.explode(p, 1, 8, 'frag');
      for (let k = 0; k < 36; k++) { const d = new THREE.Vector3(rand(-1, 1), rand(-0.2, 1), rand(-1, 1)).normalize(); G.ballistics.fire({ pos: p.clone().addScaledVector(d, 0.1), dir: d, speed: 900, mass: 0.0015, drag: 0.006, damage: 40, pen: 0.5, impulse: 15, tracer: false, pellet: true }); }
    } else if (type === 'smoke') {
      G.fx.smokeCloud(p, 17); G.audio.impact('rubber', P.pos.distanceTo(p), 1.5, p); G.audio.fireLoop(P.pos.distanceTo(p), 3, p);
    } else if (type === 'flash') {
      const dist = P.eyePos().distanceTo(p); G.audio.explosion(dist, 0.6, p); G.fx.flashLight(p, 0xffffff, 120, 40, 0.25);
      for (let k = 0; k < 30; k++) G.fx.add.add({ pos: p, vel: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(6), life: 0.2, size0: 1, size1: 0.1, color: [1, 1, 1] });
      const ray = new THREE.Raycaster(P.eyePos(), p.clone().sub(P.eyePos()).normalize(), 0, dist - 0.2);
      const blocked = ray.intersectObjects(G.hitMeshes.filter((m) => m.userData.static), false).length > 0;
      if (!blocked && dist < 28) {
        const face = v().set(0, 0, -1).applyQuaternion(G.camera.quaternion).dot(p.clone().sub(P.eyePos()).normalize());
        const amt = clamp((1 - dist / 28) * (face > 0 ? lerp(0.5, 1, face) : 0.35) * 1.4, 0, 1);
        G.ui.flash(amt); G.audio.tinnitus(amt);
      }
    } else if (type === 'incendiary') {
      G.audio.impact('glass', P.pos.distanceTo(p), 1.5, p); G.audio.fireLoop(P.pos.distanceTo(p), 8, p);
      this.fireZones.push({ p: new THREE.Vector3(p.x, Math.max(0.05, p.y - 0.05), p.z), until: G.time + 8, r: 3 });
    }
  }
  updateFireZones(dt) {
    for (const z of this.fireZones) {
      for (let k = 0; k < 6; k++) { const a = rand(0, 6.28), r = Math.sqrt(Math.random()) * z.r; G.fx.fire(z.p.clone().add(new THREE.Vector3(Math.cos(a) * r, 0.05, Math.sin(a) * r)), rand(0.6, 1.4)); }
      if (Math.random() < 0.3) G.fx.flashLight(z.p.clone().setY(z.p.y + 0.8), 0xff7a20, 6, 10, 0.2);
      for (const dm of G.physics.dummies) { const p = dm.parts.pelvis.mesh.position; if (Math.hypot(p.x - z.p.x, p.z - z.p.z) < z.r && dm.mode === 'alive') G.physics.damageDummy(dm, 'torso', 25 * dt, p.clone(), v(), true); }
      for (const pr of G.physics.props) if (pr.explosive && !pr.extra.lit && pr.mesh.position.distanceTo(z.p) < z.r) G.physics.ignite(pr, rand(1.5, 3));
      const pp = G.player.pos; if (Math.hypot(pp.x - z.p.x, pp.z - z.p.z) < z.r && Math.abs(pp.y - z.p.y) < 1.5) G.player.damage(30 * dt, 'vuur');
    }
    this.fireZones = this.fireZones.filter((z) => G.time < z.until);
  }

  // ---------------------------------------------------------------- C4
  c4Input() {
    const M = Input.mouse, i = this.cur;
    if (this.state !== 'idle') return;
    if (M.leftPressed && (i.reserve > 0 || G.debug.infiniteAmmo) && this.c4s.length < 6) { this.state = 'c4'; this.play('place', () => (this.state = 'idle')); }
    else if (M.rightPressed && this.c4s.length) { this.state = 'c4'; this.play('detonate', () => (this.state = 'idle')); }
  }
  placeC4() {
    const i = this.cur; const eye = G.camera.position.clone(), f = v().set(0, 0, -1).applyQuaternion(G.camera.quaternion);
    const mesh = new THREE.Group();
    const brick = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.07), vmMat('c4')); mesh.add(brick);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.01, 0.012), new THREE.MeshBasicMaterial({ color: 0xff0000 })); led.position.set(0.04, 0.025, 0); mesh.add(led); mesh.userData.led = led;
    mesh.traverse((o) => (o.castShadow = true));
    const h = new THREE.Raycaster(eye, f, 0, 2.6).intersectObjects(G.hitMeshes, false)[0];
    if (h) {
      const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : v().set(0, 1, 0);
      mesh.position.copy(h.point).addScaledVector(n, 0.02); mesh.quaternion.setFromUnitVectors(v().set(0, 1, 0), n);
      G.scene.add(mesh); if (h.object.userData.prop || h.object.userData.dummy) h.object.attach(mesh);
      this.c4s.push({ mesh }); G.audio.impact('rubber', 1, 0.8);
    } else {
      const t = G.physics.spawnThrowable(mesh, eye.clone().addScaledVector(f, 0.4), f.clone().multiplyScalar(6).add(G.player.vel), { radius: 0.03, mass: 0.6, mat: 'rubber' });
      this.c4s.push({ mesh, throwable: t });
    }
    if (!G.debug.infiniteAmmo) i.reserve--;
    i.m.root.children.forEach((c) => { if (c.name !== 'det') c.visible = false; });
  }
  detonateC4() {
    const list = this.c4s; this.c4s = [];
    list.forEach((c, k) => setTimeout(() => {
      const p = v(); c.mesh.getWorldPosition(p); c.mesh.parent?.remove(c.mesh);
      if (c.throwable) { c.throwable.done = true; G.world.removeBody(c.throwable.body); G.physics.throwables.splice(G.physics.throwables.indexOf(c.throwable), 1); }
      G.physics.explode(p, 1.3, 8, 'c4');
    }, k * 90));
  }

  // ---------------------------------------------------------------- pose: basis + clip + procedurele lagen
  pose(dt) {
    const i = this.cur, d = i.d, m = i.m, P = G.player, M = Input.mouse, ms = settings.motionScale;
    const ads = this.adsT, e = ads * ads * (3 - 2 * ads);
    // ADS-pose: vizier exact op de kijklijn
    const s = m.sockets.sight.position, sg = m.sockets.sight.parent === m.root ? s : m.sockets.sight.getWorldPosition(v()).sub(m.root.position);
    const adsP = [-sg.x, -sg.y, -(d.adsEye || 0.25) - sg.z];
    const hip = d.hip;
    const out = [0, 0, 0, 0, 0, 0];
    for (let k = 0; k < 6; k++) out[k] = lerp(hip[k], k < 3 ? adsP[k] : 0, e);
    const add = (arr, w) => { for (let k = 0; k < 6; k++) out[k] += arr[k] * w; };
    const sprintW = this.sprintT * this.sprintT * (3 - 2 * this.sprintT), tacW = this.tacT;
    add([d.sprint[0] - 0, d.sprint[1], d.sprint[2], d.sprint[3], d.sprint[4], d.sprint[5]], sprintW * (1 - tacW));
    add(d.tac, tacW);
    const crouchW = P.stance !== 'stand' ? (1 - e) : 0;
    add([-0.012, -0.008, 0.01, 0, 0, 0.08], crouchW);
    add([0.02, -0.22, 0.06, -0.9, 0.3, 0.2], this.lowT);
    if (P.sliding) add([-0.02, -0.01, 0.0, 0, 0, 0.25], 1 - e * 0.6);
    // clip-offset
    this.clip.sampleW(this.out);
    const clipW = this.clip.active ? 1 : 0;
    for (let k = 0; k < 6; k++) out[k] += this.out[k] * clipW;

    // ---- procedurele lagen
    const wf = clamp(1.4 - (d.weight || 1) * 0.08, 0.6, 1.3); // zwaarder = trager/meer massa
    // sway (muis): rotatie volgt met vertraging
    const mx = G.ui.wheelOpen ? 0 : M.dx, my = G.ui.wheelOpen ? 0 : M.dy;
    const sa = lerp(1, 0.25, e) * ms;
    this.sway.k = 70 * wf; this.sway.c = 11 * Math.sqrt(wf);
    this.sway.t[0] = clamp(-mx * 0.0009, -0.08, 0.08) * sa; this.sway.t[1] = clamp(my * 0.0009, -0.06, 0.06) * sa;
    this.sway.t[2] = clamp(-mx * 0.00009, -0.012, 0.012) * sa; this.sway.t[3] = clamp(my * 0.00007, -0.01, 0.01) * sa;
    this.sway.update(dt);
    // inertie (versnelling van de speler, lokaal)
    const ac = P.accel.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -P.yaw);
    this.inertia.t[0] = clamp(-ac.x * 0.0012, -0.02, 0.02) * ms * (1 - e * 0.7); this.inertia.t[1] = clamp(ac.z * 0.0012, -0.02, 0.02) * ms * (1 - e * 0.7); this.inertia.t[2] = clamp(-P.vel.y * 0.006, -0.03, 0.03) * ms;
    this.inertia.update(dt);
    // bob (synchroon met voetstappen) + ademhaling
    const bobA = P.bobAmt * (settings.headBob ? 1 : 0.4) * ms * lerp(1, 0.12, e) * (P.sprinting ? 1.6 : 1) / wf ** 0.3;
    const ph = P.bobPhase;
    const bob = [Math.cos(ph) * 0.011 * bobA, -Math.abs(Math.sin(ph)) * 0.014 * bobA + 0.007 * bobA, 0, Math.abs(Math.sin(ph)) * 0.02 * bobA, Math.cos(ph) * 0.012 * bobA, Math.cos(ph) * 0.03 * bobA];
    const t = G.time;
    const breathA = (P.stance === 'prone' ? 0.4 : 1) * lerp(1, 0.35, e);
    const breath = [Math.sin(t * 0.9) * 0.0012 * breathA, Math.sin(t * 1.8) * 0.0018 * breathA, 0, Math.sin(t * 1.8 + 0.6) * 0.004 * breathA, Math.sin(t * 0.9) * 0.002 * breathA, 0];
    // scope-sway (figuur-acht), adem inhouden dempt; uitputting = trillen
    let swX = 0, swY = 0;
    if (d.scope || ads > 0) {
      const hold = this.holding ? 0.12 : 1, shake = this.shakeBreath > 0 ? 2.2 : 1;
      const base = (d.scope ? 0.0045 : 0.0016) * (P.stance === 'prone' ? 0.3 : P.stance === 'crouch' ? 0.65 : 1) * (1 + Math.hypot(P.vel.x, P.vel.z) * 0.6) * (d.weight || 1) ** 0.2;
      swX = (Math.sin(t * 0.8) * 1.0 + Math.sin(t * 1.9) * 0.3) * base * hold * shake * e;
      swY = (Math.sin(t * 1.6) * 0.6 + Math.sin(t * 3.1) * 0.15) * base * hold * shake * e + (this.shakeBreath > 0 ? Math.sin(t * 17) * 0.0008 : 0);
    }
    // wall-pushback: monding zou door de muur gaan
    const mz = m.sockets.muzzle ? -(m.sockets.muzzle.position.z) + Math.abs(out[2]) : 0.5;
    const rc = new THREE.Raycaster(G.camera.position, v().set(0, 0, -1).applyQuaternion(G.camera.quaternion), 0, mz + 0.05);
    const wall = rc.intersectObjects(G.statics.map((x) => x.mesh), false)[0];
    this.push = damp(this.push, wall ? clamp((mz + 0.05 - wall.distance) / mz, 0, 1) : 0, 14, dt);
    // recoil-veren
    this.recoil.update(dt); this.fxs.update(dt);
    const R = this.recoil.x, F = this.fxs.x;

    const pos = [
      out[0] + this.sway.x[0] * 0.25 + this.inertia.x[0] + bob[0] + breath[0] + R[2] * 0.02,
      out[1] + this.sway.x[1] * 0.25 + this.inertia.x[2] + bob[1] + breath[1] + F[0] * 0.03 - this.push * 0.04 + R[4] * 0.004,
      out[2] + this.inertia.x[1] + R[0] * 0.012 * (1 - e * 0.3) + this.push * 0.12,
    ];
    const rot = [
      out[3] + this.sway.x[3] * 3 + bob[3] + breath[3] + R[1] * 0.012 + F[1] * 0.02 + this.push * 0.9 + swY,
      out[4] + this.sway.x[2] * 3 + this.sway.x[0] * 0.6 + bob[4] + breath[4] + R[2] * 0.01 + swX,
      out[5] + this.sway.x[0] * 1.2 + bob[5] + R[3] * 0.02 + F[2] * 0.02 - P.lean * 0.12,
    ];
    // richtrotatie voor kogels (zonder visuele kick): sway + adem + scope-sway, alleen bij ADS
    this.aimRot = { x: (this.sway.x[3] * 3 + breath[3] + swY) * e, y: (this.sway.x[2] * 3 + this.sway.x[0] * 0.6 + breath[4] + swX) * e };
    const W = this.rig.weaponRoot;
    W.position.set(...pos); W.rotation.set(rot[0], rot[1], rot[2], 'YXZ');
    W.updateMatrixWorld(true);

    this.applyChannels(i, dt);
    this.updateHands(i, dt);
    if (i.flash && performance.now() > (this.flashUntil || 0)) i.flash.visible = false;
    // loop-rook na lang vuren
    if (this.heat > 0.35 && G.time - this.lastFire > 0.25 && Math.random() < this.heat * 0.6) G.fx.barrelSmoke(this.muzzleWorld());
    // lens
    if (i.lens) { this.lensMat.uniforms.on.value = clamp((e - 0.25) / 0.5, 0, 1); }
  }
  applyChannels(i, dt) {
    const d = i.d, m = i.m, C = this.clip;
    for (const [name, [g, type, axis, amt]] of Object.entries(d.channels || {})) {
      const grp = m.groups[g]; if (!grp) continue;
      let val = C.ch(name, 0);
      if (name === 'slide') val = Math.max(val, i.slideLocked ? 1 : 0, this.slidePulse > 0 ? Math.sin(this.slidePulse * Math.PI) : 0);
      if (name === 'carrier') val = Math.max(val, this.slidePulse > 0 ? Math.sin(this.slidePulse * Math.PI) : 0, i.slideLocked ? 1 : 0);
      if (name === 'hammer') val = d.kind === 'revolver' ? (this.trigger * 0.9 * (1 - this.hammerPulse)) : 1 - this.hammerPulse * (i.slideLocked ? 0 : 1);
      if (name === 'trigger') val = this.trigger;
      if (name === 'selector') val = d.modes ? i.mode / Math.max(1, d.modes.length - 1) : 0;
      if (name === 'slideStop') val = i.slideLocked ? 1 : 0;
      if (name === 'mag' && i.magState !== 'gun') continue;
      if (name === 'loaderIn') continue;
      const rest = grp.userData.rest; if (!rest) continue;
      if (type === 'p') {
        grp.position.copy(rest.p);
        if (axis === 'magdir') grp.position.addScaledVector(i.magDirV, amt * val);
        else grp.position[axis] += amt * val;
      } else { grp.rotation.copy(rest.r); grp.rotation[axis] += amt * val; }
    }
    // revolver-cilinder draait per schot (en bij inspect)
    if (m.groups.cyl) { i.cylA = damp(i.cylA || 0, i.cyl * Math.PI / 3, 25, dt); m.groups.cyl.rotation.z = i.cylA + C.ch('cylSpin', 0) * Math.PI * 2; }
    // magazijn interpoleren tussen hand en wapen
    if (i.magLerp) {
      const L = i.magLerp, g = m.groups.mag; L.t += dt / 0.14; const k = Math.min(1, L.t);
      const tp = L.gun ? i.magRestP.clone().addScaledVector(i.magDirV, d.model.magTravel * C.ch('mag', 0)) : i.magHandP, tq = L.gun ? i.magRestQ : i.magHandQ;
      g.position.lerpVectors(L.p, tp, k * k * (3 - 2 * k)); g.quaternion.slerpQuaternions(L.q, tq, k * k * (3 - 2 * k));
      if (k >= 1) i.magLerp = null;
    }
    // patroon in de kamer zichtbaar bij press-check
    if (d.id === 'pistol') { const br = m.groups.slide.children.find((c) => c.material === vmMat('brass')); if (br) br.visible = i.chambered; }
    // rondes in magazijn
    if (m.groups.mag && i.magState === 'gun') this.setMagRound(i, i.mag > 0);
    if (m.groups.round && this.state !== 'reload' && i.d.kind === 'break') m.groups.round.visible = i.mag > 0;
    if (m.groups.rocket && this.state !== 'reload') m.groups.rocket.visible = i.mag > 0;
    if (m.groups.pin && this.pinInHand) m.groups.pin.position.x = 0;
  }
  /** Handen: IK naar sockets of vrije doelen uit de clip; vingerposes. */
  updateHands(i, dt) {
    const d = i.d, m = i.m, rig = this.rig, C = this.clip;
    const resolve = (t, outP, outQ, left) => {
      if (t === 'magBase' && left && i.magState === 'hand' && this.frozenLH) { outP.copy(this.frozenLH.p); outQ.copy(this.frozenLH.q); return; }
      rig.resolveTarget(m, t, outP, outQ);
    };
    const handTarget = (track, def, left, outP, outQ) => {
      const h = C.hand(track);
      if (!h) { resolve(def, outP, outQ, left); return def; }
      resolve(h[0], outP, outQ, left);
      if (h[2] > 0 && h[1] !== h[0]) {
        resolve(h[1], this.tmpP2, this.tmpQ2, left);
        const a = outP.clone(), dist = a.distanceTo(this.tmpP2);
        outP.lerp(this.tmpP2, h[2]);
        // boog: de hand zwaait weg van het wapen i.p.v. in een rechte lijn (sin-profiel, sterker bij lange bewegingen)
        if (dist > 0.04) {
          const mid = a.add(this.tmpP2).multiplyScalar(0.5), away = mid.sub(this.rig.weaponRoot.position);
          away.z *= 0.3; away.y -= 0.15; away.normalize();
          outP.addScaledVector(away, Math.sin(Math.PI * h[3]) * Math.min(0.07, dist * 0.28));
        }
        // rotatie loopt iets voor op de positie (pols draait al tijdens het reiken)
        const ru = Math.min(1, h[3] * 1.2); outQ.slerp(this.tmpQ2, ru * ru * ru * (10 - 15 * ru + 6 * ru * ru));
      }
      return h[2] > 0.5 ? h[1] : h[0];
    };
    // rechts
    const rP = v(), rQ = new THREE.Quaternion();
    const rName = handTarget('rh', 'grip', false, rP, rQ);
    if (this.rhBlend) { this.rhBlend.t += dt / 0.15; const k = Math.min(1, this.rhBlend.t); rP.lerpVectors(this.rhBlend.p, rP, k); rQ.slerpQuaternions(this.rhBlend.q, rQ, k); if (k >= 1) this.rhBlend = null; }
    rig.armR.solve(rP, rQ); this.lastRH = { p: rP.clone(), q: rQ.clone() };
    if (rName === 'grip' && d.kind !== 'knife' && d.kind !== 'grenade' && d.kind !== 'c4') rig.armR.hand.set(1, { trigger: true, t: this.trigger, thumb: 0.7 });
    else rig.armR.hand.set(typeof rName === 'string' && m.sockets[rName] ? m.sockets[rName].userData.curl : 0.9, { thumb: 0.6 });
    rig.armR.hand.update(dt);
    // links
    const lP = v(), lQ = new THREE.Quaternion();
    const lName = handTarget('lh', d.lhDefault, true, lP, lQ);
    if (this.lhBlend) { this.lhBlend.t += dt / 0.15; const k = Math.min(1, this.lhBlend.t); lP.lerpVectors(this.lhBlend.p, lP, k); lQ.slerpQuaternions(this.lhBlend.q, lQ, k); if (k >= 1) this.lhBlend = null; }
    rig.armL.solve(lP, lQ); this.lastLH = { p: lP.clone(), q: lQ.clone() };
    const holdsSomething = i.magState === 'hand' || i.handItems.some((g) => g.visible) || this.pinInHand;
    rig.armL.hand.set(holdsSomething ? 0.85 : typeof lName === 'string' && m.sockets[lName] ? m.sockets[lName].userData.curl : 0.45, { thumb: 0.5 });
    rig.armL.hand.update(dt);
  }

  // ---------------------------------------------------------------- scope render (PiP)
  renderScope(renderer) {
    const i = this.cur; if (!i || !i.lens || this.lensMat.uniforms.on.value <= 0) return;
    const d = i.d, lens = i.lens;
    lens.updateWorldMatrix(true, false);
    const c = v().setFromMatrixPosition(lens.matrixWorld);
    const edge = v().set(lens.geometry.parameters.radius, 0, 0).applyMatrix4(lens.matrixWorld);
    const cN = c.clone().project(G.vmCamera), eN = edge.clone().project(G.vmCamera);
    const f = Math.abs(eN.x - cN.x) / 1; // lensstraal in NDC (horizontaal)
    const tanMain = Math.tan(THREE.MathUtils.degToRad(G.camera.fov / 2)) * G.camera.aspect;
    const z = d.scope.max === d.scope.min ? d.scope.min : this.zoom;
    const tanHalf = (f * tanMain) / z;
    this.lensMat.uniforms.tanHalf.value = tanHalf;
    this.lensMat.uniforms.off.value.set(cN.x * 2.2, cN.y * 2.2);
    const sc = this.scopeCam; sc.fov = THREE.MathUtils.radToDeg(Math.atan(tanHalf)) * 2; sc.aspect = 1; sc.updateProjectionMatrix();
    sc.position.copy(G.camera.position);
    // richting = vizierlijn van het wapen in de wereld
    const wq = new THREE.Quaternion(); this.rig.weaponRoot.getWorldQuaternion(wq);
    sc.quaternion.copy(G.camera.quaternion).multiply(wq);
    const pb = G.player.body.visible; G.player.body.visible = false;
    renderer.setRenderTarget(this.scopeRT); renderer.clear(); renderer.render(G.scene, sc); renderer.setRenderTarget(null);
    G.player.body.visible = pb;
  }
}
