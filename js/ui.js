// ui.js — HUD, dynamisch richtkruis, hitmarkers, schadegetallen, wapenwiel (E), debugmenu (F1), instellingen + toetsen.
import * as THREE from 'three';
import { G, Input, settings, saveSettings, resetBinds, BIND_LABELS, clamp } from './core.js';
import { WEAPONS, ORDER } from './weapondata.js';

const $ = (s) => document.querySelector(s);

export class UI {
  constructor() {
    this.wheelOpen = false; this.wheelVec = { x: 0, y: 0 }; this.wheelSel = null; this.eDown = 0;
    this.menuOpen = true; this.flashAmt = 0; this.dmgAmt = 0; this.fps = 0; this.frames = 0; this.fpsT = 0;
    this.buildWheel(); this.buildMenu();
    $('#play').addEventListener('click', () => this.resume());
    this.dirs = [];
    document.querySelectorAll('[data-loc]').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('[data-loc]').forEach((x) => x.classList.toggle('on', x === b));
      G.player.teleport(b.dataset.loc); this.resume();
    }));
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && !this.menuOpen && !this.wheelOpen && !G.bench?.open) this.openMenu('settings'); });
  }
  resume() {
    G.audio.init(); G.audio.setVolume(settings.volume);
    const c = G.renderer.domElement;
    try { const r = c.requestPointerLock({ unadjustedMovement: true }); if (r && r.catch) r.catch(() => c.requestPointerLock()); } catch (e) { c.requestPointerLock(); }
    $('#menu').hidden = true; this.menuOpen = false;
  }
  openMenu(tab) { this.menuOpen = true; $('#menu').hidden = false; this.tab(tab || 'settings'); if (document.pointerLockElement) document.exitPointerLock(); }
  tab(name) { document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name)); document.querySelectorAll('.pane').forEach((p) => (p.hidden = p.id !== 'pane-' + name)); }

  // ---------------------------------------------------------------- menu
  buildMenu() {
    document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => this.tab(b.dataset.tab)));
    // instellingen
    const s = $('#pane-settings');
    const rows = [
      ['fov', 'Field of view', 70, 110, 1, '°'], ['vmFov', 'Wapen-FOV (viewmodel)', 50, 80, 1, '°'], ['sensHip', 'Gevoeligheid (heup)', 0.1, 3, 0.05, '×'],
      ['sensAds', 'Gevoeligheid (ADS)', 0.1, 3, 0.05, '×'], ['motionScale', 'Camera-beweging (bob, tilt, shake)', 0, 1.5, 0.05, '×'], ['volume', 'Volume', 0, 1, 0.01, ''],
    ];
    s.innerHTML = rows.map(([k, l, a, b, st, u]) => `<label class="row"><span>${l}</span><input type="range" id="s-${k}" min="${a}" max="${b}" step="${st}" value="${settings[k]}"><output id="o-${k}">${settings[k]}${u}</output></label>`).join('') +
      [['headBob', 'Head bob aan'], ['crouchToggle', 'Bukken: toggle (uit = ingedrukt houden)'], ['adsToggle', 'Richten: toggle (uit = ingedrukt houden)']].map(([k, l]) => `<label class="row chk"><input type="checkbox" id="s-${k}" ${settings[k] ? 'checked' : ''}><span>${l}</span></label>`).join('');
    rows.forEach(([k, , , , , u]) => $('#s-' + k).addEventListener('input', (e) => { settings[k] = +e.target.value; $('#o-' + k).textContent = settings[k] + u; if (k === 'volume') G.audio.setVolume(settings.volume); if (k === 'vmFov') { G.vmCamera.fov = settings.vmFov; G.vmCamera.updateProjectionMatrix(); } saveSettings(); }));
    s.insertAdjacentHTML('beforeend', `<label class="row"><span>Bloed &amp; verwondingen (gore)</span><select id="s-gore"><option value="0">Uit</option><option value="1">Gematigd</option><option value="2">Realistisch</option></select></label>`);
    s.insertAdjacentHTML('beforeend', `<label class="row"><span>Grafische kwaliteit</span><select id="s-quality"><option value="0">Laag (snelst)</option><option value="1">Middel</option><option value="2">Hoog</option></select></label>`);
    $('#s-quality').value = String(settings.quality ?? 1); $('#s-quality').addEventListener('change', (e) => { settings.quality = +e.target.value; saveSettings(); G.applyQuality?.(); });
    $('#s-gore').value = String(settings.gore ?? 2); $('#s-gore').addEventListener('change', (e) => { settings.gore = +e.target.value; saveSettings(); if (settings.gore === 0) G.gore?.clear(); });
    ['headBob', 'crouchToggle', 'adsToggle'].forEach((k) => $('#s-' + k).addEventListener('change', (e) => { settings[k] = e.target.checked; saveSettings(); }));
    // toetsen
    this.renderBinds();
    // debug
    const dbg = $('#pane-debug');
    dbg.innerHTML = `<label class="row"><span>Tijd (slow motion)</span><input type="range" id="d-slow" min="0.1" max="1" step="0.05" value="1"><output id="o-slow">1.00×</output></label>
      ${[['infiniteAmmo', 'Onbeperkte munitie'], ['showPaths', 'Kogelbanen tonen'], ['showHitboxes', 'Hitboxen tonen'], ['physicsDebug', 'Physics-debug (draadmodellen)'], ['fps', 'FPS-teller'], ['bulletCam', 'Bullet-cam (sniper)']].map(([k, l]) => `<label class="row chk"><input type="checkbox" id="d-${k}" ${G.debug[k] ? 'checked' : ''}><span>${l}</span></label>`).join('')}
      <h4>Tegenstanders (Compound)</h4>
      <label class="row"><span>Aantal tegelijk</span><input type="range" id="d-enemies" min="0" max="12" step="1" value="6"><output id="o-enemies">6</output></label>
      <label class="row chk"><input type="checkbox" id="d-passive"><span>Vijanden schieten niet (passief)</span></label>
      <label class="row chk"><input type="checkbox" id="d-aioff"><span>AI bevriezen</span></label>
      <div class="btns"><button id="d-respawn">Vijanden opnieuw plaatsen</button><button id="d-tpmap">Naar de compound</button><button id="d-tprange">Naar de test range</button></div>
      <div class="btns"><button id="d-reset">Objecten resetten</button><button id="d-clear">Kogelbanen/gaten wissen</button></div>
      <h4>Spawnen (3 m voor je)</h4><div class="btns">${['crate', 'barrel', 'explosive', 'box', 'bottle', 'ball', 'cone', 'plank', 'dummy'].map((k) => `<button data-spawn="${k}">${{ crate: 'Krat', barrel: 'Vat', explosive: 'Explosief vat', box: 'Doos', bottle: 'Fles', ball: 'Bal', cone: 'Kegel', plank: 'Plank', dummy: 'Pop' }[k]}</button>`).join('')}</div>`;
    $('#d-slow').addEventListener('input', (e) => { G.debug.slowmo = +e.target.value; $('#o-slow').textContent = G.debug.slowmo.toFixed(2) + '×'; });
    ['infiniteAmmo', 'showPaths', 'showHitboxes', 'physicsDebug', 'fps', 'bulletCam'].forEach((k) => $('#d-' + k).addEventListener('change', (e) => { G.debug[k] = e.target.checked; if (k === 'showHitboxes') G.physics.dummies.forEach((d) => Object.values(d.parts).forEach((p) => (p.hitbox.visible = G.debug.showHitboxes))); }));
    $('#d-reset').addEventListener('click', () => G.physics.resetAll());
    $('#d-enemies').addEventListener('input', (e) => { G.ai.target = +e.target.value; $('#o-enemies').textContent = e.target.value; });
    $('#d-passive').addEventListener('change', (e) => { G.ai.passive = e.target.checked; });
    $('#d-aioff').addEventListener('change', (e) => { G.ai.enabled = !e.target.checked; });
    $('#d-respawn').addEventListener('click', () => G.ai.populate());
    $('#d-tpmap').addEventListener('click', () => { G.player.teleport('map'); this.resume(); });
    $('#d-tprange').addEventListener('click', () => { G.player.teleport('range'); this.resume(); });
    $('#d-clear').addEventListener('click', () => { G.fx.clearDecals(); G.gore?.clear(); });
    dbg.querySelectorAll('[data-spawn]').forEach((b) => b.addEventListener('click', () => {
      const P = G.player, f = P.forward(); f.y = 0; f.normalize();
      const p = P.pos.clone().addScaledVector(f, 3); p.y = Math.max(P.pos.y, 0) + 0.5;
      const o = G.physics.spawn(b.dataset.spawn, p); if (b.dataset.spawn === 'dummy' && G.debug.showHitboxes) Object.values(o.parts).forEach((x) => (x.hitbox.visible = true));
    }));
  }
  renderBinds() {
    const k = $('#pane-keys');
    k.innerHTML = `<p class="hint">Klik op een toets en druk de nieuwe toets in. Muis: links = vuren, rechts = richten, wiel = wapen wisselen / zoom.</p>` +
      Object.entries(BIND_LABELS).map(([a, l]) => `<div class="row"><span>${l}</span><button class="key" data-bind="${a}">${settings.binds[a].replace('Key', '').replace('Digit', '')}</button></div>`).join('') + `<div class="btns"><button id="k-reset">Standaard herstellen</button></div>`;
    k.querySelectorAll('[data-bind]').forEach((b) => b.addEventListener('click', () => {
      b.textContent = '…'; Input.rebindCallback = (code) => { settings.binds[b.dataset.bind] = code; saveSettings(); this.renderBinds(); };
    }));
    $('#k-reset').addEventListener('click', () => { resetBinds(); this.renderBinds(); });
  }

  // ---------------------------------------------------------------- wapenwiel
  buildWheel() {
    const w = $('#wheel'), N = ORDER.length, R = 210, r0 = 110;
    let svg = `<svg viewBox="-260 -260 520 520">`;
    ORDER.forEach((id, i) => {
      const a0 = (i / N) * Math.PI * 2 - Math.PI / 2 - Math.PI / N, a1 = a0 + Math.PI * 2 / N;
      const p = (a, r) => `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
      svg += `<path data-i="${i}" d="M${p(a0, r0)} L${p(a0, R)} A${R},${R} 0 0 1 ${p(a1, R)} L${p(a1, r0)} A${r0},${r0} 0 0 0 ${p(a0, r0)}Z"/>`;
      const am = (a0 + a1) / 2; svg += `<text x="${(Math.cos(am) * 162).toFixed(1)}" y="${(Math.sin(am) * 162 + 6).toFixed(1)}">${WEAPONS[id].icon}</text>`;
    });
    svg += `</svg><div class="wheel-info" id="wheel-info"></div>`;
    w.innerHTML = svg;
  }
  updateWheel(dt) {
    const W = G.weapons, eKey = settings.binds.inventory;
    if (Input.pressed.has(eKey)) this.eDown = performance.now();
    const held = Input.keys.has(eKey) && this.eDown && performance.now() - this.eDown > 180;
    if (held && !this.wheelOpen && !this.menuOpen) { this.wheelOpen = true; this.wheelVec = { x: 0, y: 0 }; this.wheelSel = null; $('#wheel').hidden = false; }
    if (Input.released.has(eKey)) {
      if (this.wheelOpen) { this.wheelOpen = false; $('#wheel').hidden = true; if (this.wheelSel !== null) W.equip(ORDER[this.wheelSel]); }
      else if (this.eDown && performance.now() - this.eDown < 250 && W.prevId) W.equip(W.prevId); // korte tik = vorig wapen
      this.eDown = 0;
    }
    if (!this.wheelOpen) return;
    this.wheelVec.x += Input.mouse.dx; this.wheelVec.y += Input.mouse.dy;
    const len = Math.hypot(this.wheelVec.x, this.wheelVec.y);
    if (len > 140) { this.wheelVec.x *= 140 / len; this.wheelVec.y *= 140 / len; }
    if (len > 30) {
      const a = Math.atan2(this.wheelVec.y, this.wheelVec.x) + Math.PI / 2;
      this.wheelSel = ((Math.round(a / (Math.PI * 2) * ORDER.length) % ORDER.length) + ORDER.length) % ORDER.length;
    }
    // loadout toewijzen met 1-4 terwijl het wiel open is
    const id = this.wheelSel !== null ? ORDER[this.wheelSel] : null;
    if (id) for (const [k, slot] of [['Digit1', 'p1'], ['Digit2', 'p2'], ['Digit3', 'sec'], ['Digit4', 'nade']]) if (Input.pressed.has(k)) { W.loadout[slot] = id; this.toast(`${WEAPONS[id].name} → slot ${k.slice(-1)}`); }
    document.querySelectorAll('#wheel path').forEach((p) => p.classList.toggle('sel', +p.dataset.i === this.wheelSel));
    const info = $('#wheel-info');
    if (id) {
      const d = WEAPONS[id], inst = W.inst[id];
      const ammo = d.kind === 'knife' ? '—' : inst ? `${inst.mag} / ${inst.reserve}` : `${d.mag ?? 0} / ${d.reserve ?? 0}`;
      const bars = ['Schade', 'Vuursnelheid', 'Bereik', 'Wendbaarheid'].map((l, i) => `<div class="bar"><span>${l}</span><i style="width:${d.stats[i]}%"></i></div>`).join('');
      const lo = Object.entries(W.loadout).filter(([, v]) => v === id).map(([k]) => ({ p1: '1', p2: '2', sec: '3', nade: '4' }[k])).join(',');
      info.innerHTML = `<b>${d.name}</b><small>${d.cls}</small><div class="ammo">${ammo}</div>${bars}<small class="lo">${lo ? 'Loadout-slot ' + lo : 'Druk 1–4 om aan loadout toe te wijzen'}</small>`;
    } else info.innerHTML = `<b>Wapenwiel</b><small>Beweeg de muis, laat E los</small>`;
  }

  // ---------------------------------------------------------------- feedback
  hit(head, kill, dmg, point, steel) {
    const h = $('#hitmarker'); h.className = 'show' + (head ? ' head' : '') + (kill ? ' kill' : '') + (steel ? ' steel' : '');
    clearTimeout(this.hmT); this.hmT = setTimeout(() => (h.className = ''), 140);
    if (point && dmg > 0) {
      const el = document.createElement('div'); el.className = 'dmgnum' + (head ? ' head' : ''); el.textContent = Math.round(dmg);
      el.dataset.x = point.x; el.dataset.y = point.y; el.dataset.z = point.z; el.dataset.t = performance.now();
      $('#nums').appendChild(el);
    }
    if (steel) G.audio.hitmarker(false);
  }
  lastHit(o) {
    $('#lasthit').hidden = false;
    $('#lasthit').innerHTML = `<b>Treffer op ${o.nominal} m-doel</b><span>afstand ${o.dist.toFixed(1)} m</span><span>vliegtijd ${o.tof.toFixed(3)} s</span><span>snelheid ${o.v.toFixed(0)} m/s</span><span>energie ${o.e.toFixed(0)} J</span><span>drop t.o.v. richtlijn ${(o.drop * 100).toFixed(1)} cm</span>`;
    clearTimeout(this.lhT); this.lhT = setTimeout(() => ($('#lasthit').hidden = true), 7000);
  }
  toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(this.toT); this.toT = setTimeout(() => el.classList.remove('show'), 1400); }
  flash(a) { this.flashAmt = Math.max(this.flashAmt, a * 3.5); }
  /** Rode richtingsindicator naar de bron van de schade. */
  damageFrom(pos) {
    const el = document.createElement('i'); $('#dirs').appendChild(el);
    this.dirs.push({ el, pos: pos.clone(), t: performance.now() });
    if (this.dirs.length > 6) this.dirs.shift().el.remove();
  }
  kill(head, dist, expl, bled) {
    const el = document.createElement('div'); el.className = head ? 'hs' : '';
    el.textContent = `Vijand uitgeschakeld${head ? ' · HEADSHOT' : ''}${expl ? ' · explosie' : ''}${bled ? ' · verbloed' : ''} · ${Math.round(dist)} m`;
    $('#feed').prepend(el); setTimeout(() => (el.style.opacity = 0), 3500); setTimeout(() => el.remove(), 4000);
  }
  damageFlash(n) { this.dmgAmt = Math.min(1, this.dmgAmt + n / 60); }
  weaponChanged(inst) { this.toast(inst.d.name); }

  update(dt) {
    this.updateWheel(dt);
    const W = G.weapons, P = G.player, i = W.cur, d = i.d;
    // FPS
    this.frames++; this.fpsT += dt; if (this.fpsT > 0.5) { this.fps = this.frames / this.fpsT; this.frames = 0; this.fpsT = 0; $('#fps').textContent = `${this.fps.toFixed(0)} FPS`; }
    $('#fps').hidden = !G.debug.fps;
    // munitie
    const k = d.kind;
    let ammo = '';
    if (k === 'knife') ammo = '∞';
    else if (k === 'grenade') ammo = `${i.reserve}`;
    else if (k === 'c4') ammo = `${W.c4s.length} geplaatst · ${G.debug.infiniteAmmo ? '∞' : i.reserve}`;
    else ammo = `${i.mag}${i.chambered && (k === 'gun' || k === 'bolt' || k === 'pump') ? '+1' : ''} <small>/ ${G.debug.infiniteAmmo ? '∞' : i.reserve}</small>`;
    const extra = [];
    if (d.modes && d.modes.length) extra.push(d.modes[i.mode].toUpperCase());
    if (d.zeros || d.zero) extra.push(`zero ${i.zero ?? d.zero} m`);
    if (d.scope && d.scope.max !== d.scope.min) extra.push(`${W.zoom}×`); else if (d.scope) extra.push(`${d.scope.min}×`);
    if (W.nade?.cooking) extra.push(`<b class="warn">KOKEN ${(d.fuse - (G.time - W.nade.cookStart)).toFixed(1)} s</b>`);
    const st = W.state !== 'idle' ? { reload: 'HERLADEN', sgReload: 'HERLADEN', cycle: 'DOORLADEN', cycleWait: 'DOORLADEN', inspect: 'INSPECTEREN', draw: '', holster: '' }[W.state] || '' : '';
    $('#ammo').innerHTML = `<div class="wname">${d.name}</div><div class="count">${ammo}</div><div class="meta">${extra.join(' · ')}${st ? ' · ' + st : ''}</div>`;
    $('#hp i').style.width = P.hp + '%'; $('#stam i').style.width = (P.tacStamina * 100) + '%';
    $('#breath').hidden = !(d.scope && W.adsT > 0.6); $('#breath i').style.width = (W.breath * 100) + '%';
    // richtkruis: grootte volgt de werkelijke spread
    const sp = d.spread ? Math.max(0.002, (d.spread.hip * (1 + Math.hypot(P.vel.x, P.vel.z) / 4.3 * (d.spread.move - 1)) * (P.onGround ? 1 : d.spread.jump) + W.bloom)) : 0.02;
    const px = Math.tan(sp) / Math.tan(THREE.MathUtils.degToRad(G.camera.fov / 2)) * innerHeight / 2;
    const ch = $('#cross'); ch.style.setProperty('--g', clamp(px, 4, 200) + 'px'); ch.style.opacity = W.adsT > 0.4 || P.sprinting || W.lowT > 0.5 || P.bulletCam ? 0 : 1 - W.adsT;
    // prompt
    let prompt = '';
    if (P.held) prompt = 'LMB gooien · F loslaten';
    else {
      const ray = new THREE.Raycaster(P.eyePos(), P.forward(), 0, 2.6); const h = ray.intersectObjects(G.hitMeshes, false)[0];
      const pr = h?.object.userData.prop; if (pr && pr.body.mass <= 30 && pr.kind !== 'target' && !pr.extra.constraint) prompt = 'F oppakken';
    }
    $('#prompt').textContent = prompt;
    // schadegetallen
    for (const el of [...document.querySelectorAll('.dmgnum')]) {
      const age = (performance.now() - el.dataset.t) / 1000; if (age > 0.9) { el.remove(); continue; }
      const p = new THREE.Vector3(+el.dataset.x, +el.dataset.y + age * 0.5, +el.dataset.z).project(G.camera);
      if (p.z > 1) { el.style.display = 'none'; continue; }
      el.style.display = ''; el.style.transform = `translate(${(p.x * 0.5 + 0.5) * innerWidth}px, ${(-p.y * 0.5 + 0.5) * innerHeight}px)`; el.style.opacity = 1 - age / 0.9;
    }
    // overlays
    this.flashAmt = Math.max(0, this.flashAmt - dt * 0.9); $('#flash').style.opacity = clamp(this.flashAmt, 0, 1);
    this.dmgAmt = Math.max(0, this.dmgAmt - dt * 0.8); $('#dmg').style.opacity = this.dmgAmt;
    const now = performance.now(), PL = G.player;
    this.dirs = this.dirs.filter((d) => { const age = (now - d.t) / 1000; if (age > 2.2) { d.el.remove(); return false; }
      const a = Math.atan2(d.pos.x - PL.pos.x, d.pos.z - PL.pos.z) - Math.atan2(-Math.sin(PL.yaw), -Math.cos(PL.yaw));
      d.el.style.transform = `rotate(${-a}rad)`; d.el.style.opacity = Math.min(1, 2.2 - age); return true; });
    $('#bleedtag').hidden = !(PL.bleed > 0.05 && PL.hp > 0);
    const sc = $('#score'), onMap = !!G.combatAt?.(PL.pos);
    sc.hidden = !onMap;
    if (onMap && G.ai) { const alive = G.ai.enemies.filter((e) => e.hp > 0), alert = alive.filter((e) => e.state !== 'patrol').length; sc.textContent = `Vijanden actief: ${alive.length}${alert ? ` (${alert} gealarmeerd)` : ''} · Kills ${G.ai.kills} · Gesneuveld ${G.ai.deaths}`; }
    $('#bcam').hidden = !P.bulletCam;
    $('#slow').hidden = G.timeScale > 0.98; $('#slow').textContent = `${G.timeScale.toFixed(2)}×`;
  }
}
