// bench.js — wapentafel op de test range: wapen in een bok, alle attachments uitgestald op een rubberen mat.
//   F bij de tafel: de camera schuift naar de tafel, je kiest wapen + attachments (menu of klikken op de mat),
//   en elk onderdeel wordt met een animatie gemonteerd: vizier zakt op de rail en klikt vast (QD-hendel),
//   demper komt van voren aan en wordt op de loop geschroefd, laser en lamp schuiven vanaf de zijkant op de rail.
//   Afnemen gaat omgekeerd (onderdeel gaat terug naar zijn plek op de mat). Slepen = draaien, scroll = zoom.
import * as THREE from 'three';
import { G, settings, clamp, lerp } from './core.js';
import { addStatic } from './world.js';
import { buildModel, vmMat } from './viewmodel.js';
import { WEAPONS } from './weapondata.js';
import { ATT, SUPPORT, buildOptic, buildSuppressor, buildLaser, buildLight } from './attachments.js';
import { rbox, mergeChildren, pbr } from './geo.js';

const T = new THREE.Vector3(5.4, 0, 24); // midden van de tafel (lange zijde langs z, gebruiker staat aan de -x kant)
const TOP = 0.94, PI = Math.PI;
const GUNS = [['pistol', 'Vektor P9'], ['ar', 'KR-5 Talon'], ['br', 'Ostra BR-8'], ['smg', 'Wasp 9'], ['lmg', 'Anvil L-50'], ['dmr', 'Lancet DMR'], ['sniper', 'Halden R7']];
const TRAY = [['optic', 'dot'], ['optic', 'holo'], ['optic', 'x4'], ['optic', 'scope'], ['muzzle', 'supp'], ['laser', 'on'], ['light', 'on']];
const ease = (u) => u * u * (3 - 2 * u);

function label(text, w = 0.16, h = 0.05) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 80; const x = c.getContext('2d');
  x.fillStyle = '#f2ecdc'; x.fillRect(0, 0, 256, 80); x.fillStyle = '#c0392b'; x.fillRect(0, 0, 8, 80);
  x.fillStyle = '#1b1b1b'; x.font = 'bold 30px sans-serif'; x.textBaseline = 'middle'; x.fillText(text, 18, 40);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 })); m.rotation.x = -PI / 2; return m;
}

export class Bench {
  constructor() {
    this.open = false; this.t = 0; this.id = 'ar'; this.anims = []; this.queue = []; this.yaw = PI + 0.3; this.zoom = 1; this.drag = null;
    G.bench = this; this.build(); this.ui();
  }
  // ---------------------------------------------------------------- tafel + mat + bok + uitgestalde attachments
  build() {
    const wood = pbr({ color: 0x7a5636, roughness: 0.6, set: 'wood', nScale: 0.5 }), steel = vmMat('parkerized'), mat = pbr({ color: 0x1d2b24, roughness: 0.95, set: 'rubber', nScale: 0.6 });
    const g = new THREE.Group(); g.position.copy(T);
    const B = (w, h, d, x, y, z, m, r = 0.004) => { const o = new THREE.Mesh(rbox(w, h, d, r), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
    B(0.95, 0.05, 2.6, 0, TOP - 0.025, 0, wood, 0.01); // blad
    for (const [x, z] of [[-0.42, -1.22], [0.42, -1.22], [-0.42, 1.22], [0.42, 1.22]]) B(0.05, TOP - 0.05, 0.05, x, (TOP - 0.05) / 2, z, steel);
    B(0.9, 0.03, 2.5, 0, 0.18, 0, wood); // onderplank
    B(0.03, 0.06, 2.5, -0.42, TOP - 0.08, 0, steel); B(0.03, 0.06, 2.5, 0.42, TOP - 0.08, 0, steel);
    B(0.8, 0.006, 2.3, -0.02, TOP + 0.003, 0, mat, 0.002); // rubberen mat
    // gereedschapswand achter de tafel
    const peg = pbr({ color: 0xb59a6e, roughness: 0.85, set: 'fine', nScale: 0.3 });
    B(0.04, 1.1, 2.6, 0.5, TOP + 0.55, 0, peg, 0.006);
    const tool = vmMat('dark'), red = vmMat('red');
    for (let i = 0; i < 9; i++) { const z = -1.1 + i * 0.27; B(0.02, 0.2 + (i % 3) * 0.05, 0.03, 0.47, TOP + 0.5, z, i % 4 === 0 ? red : tool, 0.006); B(0.02, 0.05, 0.07, 0.47, TOP + 0.62 + (i % 3) * 0.025, z, tool, 0.006); }
    B(0.06, 0.12, 0.5, 0.42, TOP + 0.95, 0, steel); // lamparmatuur
    const lampM = new THREE.MeshBasicMaterial({ color: 0xfff6e0, toneMapped: false }); const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.46), lampM); lamp.rotation.set(0, -PI / 2, 0); lamp.rotation.x = PI / 2; lamp.position.set(0.39, TOP + 0.885, 0); g.add(lamp);
    // bok (wapenhouder) met twee beklede V-blokken
    const pad = vmMat('rubber'), red2 = pbr({ color: 0x8c1c18, roughness: 0.6, set: 'fine', nScale: 0.3 });
    B(0.2, 0.025, 0.7, 0.04, TOP + 0.016, 0.15, red2); for (const z of [-0.12, 0.42]) { B(0.12, 0.09, 0.05, 0.04, TOP + 0.07, z, red2); B(0.07, 0.025, 0.055, 0.04, TOP + 0.12, z, pad); }
    mergeChildren(g); G.scene.add(g);
    addStatic(0.95, TOP, 2.6, T.x, TOP / 2, T.z, 'wood', null, { noBullet: false }).visible = false;
    addStatic(0.05, 1.1, 2.6, T.x + 0.5, TOP + 0.55, T.z, 'wood', null, {}).visible = false;
    // titelbord
    const sc = document.createElement('canvas'); sc.width = 512; sc.height = 96; const sx = sc.getContext('2d'); sx.fillStyle = '#1b1d1f'; sx.fillRect(0, 0, 512, 96);
    sx.fillStyle = '#ffb83d'; sx.font = 'bold 44px sans-serif'; sx.textBaseline = 'middle'; sx.fillText('WAPENTAFEL', 20, 36); sx.fillStyle = '#cfcfcf'; sx.font = '24px sans-serif'; sx.fillText('F — attachments monteren', 20, 74);
    const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.19), new THREE.MeshBasicMaterial({ map: st })); sign.position.set(T.x + 0.475, TOP + 1.18, T.z); sign.rotation.y = -PI / 2; G.scene.add(sign);
    // het wapen in de bok
    this.cradle = new THREE.Group(); this.cradle.position.set(T.x + 0.04, TOP + 0.2, T.z + 0.15); G.scene.add(this.cradle);
    // uitgestalde attachments op de mat (vooraan, aan de kant van de gebruiker)
    this.tray = [];
    TRAY.forEach(([slot, val], i) => {
      const z = T.z - 1.0 + i * 0.3, x = T.x - 0.25;
      const it = new THREE.Group(); it.position.set(x, TOP + 0.007, z);
      const mdl = slot === 'optic' ? buildOptic(val) : slot === 'muzzle' ? buildSuppressor(0.019, 0.17) : slot === 'laser' ? buildLaser() : buildLight();
      if (slot === 'muzzle') { mdl.rotation.y = PI / 2; mdl.position.set(0.085, 0.02, 0); } else mdl.rotation.y = PI / 2; // liggend, loop naar +z
      it.add(mdl); mdl.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.tray = { slot, val }; } });
      const lb = label(slot === 'optic' ? ATT.optic[val].short : slot === 'muzzle' ? 'Demper' : slot === 'laser' ? 'Laser' : 'Lamp'); lb.position.set(-0.12, 0.001, 0); lb.rotation.z = -PI / 2; it.add(lb);
      G.scene.add(it); this.tray.push({ slot, val, g: it, mdl, home: { p: mdl.position.clone(), q: mdl.quaternion.clone() } });
    });
    this.prompt = document.createElement('div'); this.prompt.className = 'hud'; this.prompt.id = 'benchprompt'; this.prompt.textContent = 'F — wapentafel'; this.prompt.hidden = true; document.body.appendChild(this.prompt);
  }
  // ---------------------------------------------------------------- menu
  ui() {
    const el = this.el = document.createElement('div'); el.id = 'bench'; el.hidden = true; document.body.appendChild(el);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.gun) this.select(b.dataset.gun);
      else if (b.dataset.slot) this.change(b.dataset.slot, b.dataset.val);
      else if (b.dataset.close != null) this.close();
    });
    const c = G.renderer.domElement;
    c.addEventListener('pointerdown', (e) => { if (!this.open) return; this.drag = { x: e.clientX, y: e.clientY, moved: 0 }; });
    addEventListener('pointermove', (e) => { if (!this.open || !this.drag) return; const dx = e.clientX - this.drag.x; this.drag.moved += Math.abs(dx) + Math.abs(e.clientY - this.drag.y); this.drag.x = e.clientX; this.drag.y = e.clientY; this.yaw += dx * 0.008; });
    addEventListener('pointerup', (e) => { if (!this.open || !this.drag) return; const d = this.drag; this.drag = null; if (d.moved < 6) this.click(e); });
    addEventListener('wheel', (e) => { if (this.open) this.zoom = clamp(this.zoom + Math.sign(e.deltaY) * 0.1, 0.55, 1.4); }, { passive: true });
    addEventListener('keydown', (e) => { if (this.open && (e.code === 'Escape' || e.code === settings.binds.interact)) { e.preventDefault(); this.close(); } });
  }
  render() {
    const id = this.id, S = SUPPORT[id], cfg = G.attach.get(id), busy = this.anims.length > 0;
    const opt = (slot, val, name, ok = true) => `<button data-slot="${slot}" data-val="${val}" class="${cfg[slot] === val ? 'on' : ''}" ${ok && !busy ? '' : 'disabled'}>${name}</button>`;
    this.el.innerHTML = `<h2>Wapentafel</h2><p class="sub">Kies een wapen en monteer attachments. Sleep = draaien · scroll = zoom · klik op de mat = monteren · F/Esc = klaar</p>
      <div class="grp"><span>Wapen</span>${GUNS.map(([g, n]) => `<button data-gun="${g}" class="${g === id ? 'on' : ''}" ${busy ? 'disabled' : ''}>${n}</button>`).join('')}</div>
      <div class="grp"><span>Vizier</span>${Object.entries(ATT.optic).map(([k, a]) => opt('optic', k, a.short || 'Standaard', S.optic.includes(k))).join('')}</div>
      <div class="grp"><span>Monding</span>${opt('muzzle', 'none', 'Geen', S.muzzle)}${opt('muzzle', 'supp', 'Hush demper', S.muzzle)}</div>
      <div class="grp"><span>Laser</span>${opt('laser', 'none', 'Geen', S.laser)}${opt('laser', 'on', 'Viper LX (groen)', S.laser)}</div>
      <div class="grp"><span>Lamp</span>${opt('light', 'none', 'Geen', S.light)}${opt('light', 'on', 'Lumen 800', S.light)}</div>
      ${S.under ? '<p class="sub">Pistool: laser óf lamp op de onderrail.</p>' : ''}
      <p class="sub">${this.desc(cfg)}</p>
      <button data-close class="done">Klaar — terug naar de range</button>`;
  }
  desc(c) {
    const o = ATT.optic[c.optic]; const out = [];
    if (o.scope) out.push(`${o.name}: ${o.scope.min === o.scope.max ? o.scope.min + '×' : o.scope.min + '–' + o.scope.max + '× (scroll)'}`); else if (c.optic !== 'stock') out.push(`${o.name}: 1×, snel richten`);
    if (c.muzzle === 'supp') out.push('demper: veel stiller, klein mondingsvuur, vijanden horen je minder ver');
    if (c.laser === 'on' || c.light === 'on') out.push('T = laser/lamp aan-uit');
    return out.join(' · ') || 'Geen attachments.';
  }
  // ---------------------------------------------------------------- open / sluiten
  near() { const p = G.player.pos; return Math.abs(p.x - T.x) < 1.6 && Math.abs(p.z - T.z) < 1.7; }
  tryOpen() { if (this.open || !this.near() || G.player.dead) return false; this.openBench(); return true; }
  openBench() {
    this.open = true; this.t = 0; this.camFrom = { p: G.camera.position.clone(), q: G.camera.quaternion.clone(), fov: G.camera.fov };
    const cur = G.weapons.cur?.id; if (SUPPORT[cur]) this.id = cur;
    this.showGun(); this.render(); this.el.hidden = false; document.body.classList.add('benchmode');
    if (document.pointerLockElement) document.exitPointerLock();
    G.audio?.mech('cloth', 1.2);
  }
  close() {
    if (!this.open) return;
    // overgebleven animaties direct afronden
    for (const a of this.anims) a.done?.(); this.anims = [];
    this.open = false; this.el.hidden = true; document.body.classList.remove('benchmode');
    const W = G.weapons;
    for (const inst of Object.values(W.inst)) if (SUPPORT[inst.id]) W.applyAttachments(inst);
    if (W.cur?.id !== this.id) W.equip(this.id);
    G.ui.resume();
  }
  showGun() {
    if (this.gun) { this.cradle.remove(this.gun.m.root); }
    const m = buildModel(WEAPONS[this.id].model);
    m.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    for (const k of ['shellHand', 'loader', 'handRound', 'handRocket']) if (m.groups[k]) m.groups[k].visible = false;
    this.gun = { id: this.id, m, spec: WEAPONS[this.id].model, world: true };
    G.attach.apply(this.gun);
    this.cradle.add(m.root);
    const len = { pistol: 0.2, smg: 0.55, ar: 0.85, br: 0.95, lmg: 1.0, dmr: 1.0, sniper: 1.15 }[this.id] || 0.8;
    m.root.position.set(0, this.id === 'pistol' ? -0.06 : -0.08, len * 0.18);
    this.syncTray();
  }
  select(id) { if (this.anims.length) return; this.id = id; this.showGun(); this.render(); G.audio?.mech('magOut', 0.4); }
  syncTray() { const c = G.attach.get(this.id); for (const t of this.tray) t.g.visible = !(c[t.slot] === t.val && this.gun?.att[t.slot]); }
  click(e) {
    const r = G.renderer.domElement.getBoundingClientRect(), ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, G.camera);
    const h = rc.intersectObjects(this.tray.filter((t) => t.g.visible).map((t) => t.g), true)[0];
    if (h?.object.userData.tray) { const { slot, val } = h.object.userData.tray; this.change(slot, val); return; }
    // klik op een gemonteerd onderdeel = afnemen
    const g = this.gun; if (!g) return;
    const parts = Object.entries(g.att).filter(([, o]) => o.isGroup);
    for (const [slot, o] of parts) if (rc.intersectObject(o, true).length) { this.change(slot, slot === 'optic' ? 'stock' : 'none'); return; }
  }
  // ---------------------------------------------------------------- (de)monteren met animatie
  change(slot, val) {
    if (this.anims.length) return;
    const S = SUPPORT[this.id]; if (!S || (slot === 'optic' ? !S.optic.includes(val) : !S[slot])) { G.ui.toast('Past niet op dit wapen'); return; }
    const before = G.attach.get(this.id); if (before[slot] === val) val = slot === 'optic' ? 'stock' : 'none'; // nogmaals = afnemen
    const g = this.gun, root = g.m.root; root.updateWorldMatrix(true, true);
    // oude onderdelen die verdwijnen (ook de pistool-onderrail-wissel) terug naar de mat
    const after = G.attach.set(this.id, slot, val);
    const leaving = Object.keys(g.att).filter((s) => g.att[s]?.isGroup && before[s] !== after[s]);
    for (const s of leaving) {
      const o = g.att[s]; g.attObjs.splice(g.attObjs.indexOf(o), 1); G.scene.attach(o);
      const tr = this.tray.find((t) => t.slot === s && t.val === before[s]);
      if (tr) this.flyBack(o, tr); else G.scene.remove(o);
    }
    G.attach.apply(g);
    const arriving = Object.keys(g.att).filter((s) => g.att[s]?.isGroup && before[s] !== after[s]);
    for (const s of arriving) { const tr = this.tray.find((t) => t.slot === s && t.val === after[s]); if (tr) this.flyOn(g.att[s], s, tr); }
    this.syncTray(); for (const s of arriving) { const tr = this.tray.find((t) => t.slot === s && t.val === after[s]); if (tr) tr.g.visible = false; }
    this.render();
    if (!leaving.length && !arriving.length) G.audio?.mech('selector', 0.5);
  }
  /** Onderdeel van de mat naar het wapen: optillen, boven de rail zetten, laten zakken/schuiven en vastklikken (demper: opschroeven). */
  flyOn(o, slot, tr) {
    const root = this.gun.m.root, rest = { p: o.position.clone(), q: o.quaternion.clone() };
    tr.mdl.updateWorldMatrix(true, false);
    const wp = new THREE.Vector3(), wq = new THREE.Quaternion(); tr.mdl.matrixWorld.decompose(wp, wq, new THREE.Vector3());
    const start = { p: root.worldToLocal(wp.clone()), q: root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wq) };
    const out = new THREE.Vector3(0, 1, 0).applyQuaternion(rest.q); // van de rail af
    const supp = slot === 'muzzle';
    const pre = supp ? rest.p.clone().add(new THREE.Vector3(0, 0, -0.07)) : rest.p.clone().addScaledVector(out, 0.012).add(new THREE.Vector3(0, 0, slot === 'optic' ? -0.03 : -0.035));
    const appr = supp ? pre.clone().add(new THREE.Vector3(0, 0, -0.18)) : pre.clone().addScaledVector(out, 0.12);
    const dur = supp ? 2.0 : 1.35; let clicked = 0;
    const a = {
      t: 0, dur,
      step: (u) => {
        if (u < 0.42) { const k = ease(u / 0.42); o.position.lerpVectors(start.p, appr, k); o.position.y += Math.sin(k * PI) * 0.1; o.quaternion.slerpQuaternions(start.q, rest.q, k); }
        else if (u < 0.7) { const k = ease((u - 0.42) / 0.28); o.position.lerpVectors(appr, pre, k); o.quaternion.copy(rest.q); }
        else {
          const k = ease((u - 0.7) / 0.3); o.position.lerpVectors(pre, rest.p, k); o.quaternion.copy(rest.q);
          if (supp) { o.rotateZ(-(1 - k) * PI * 6); const c = Math.floor(k * 9); if (c > clicked) { clicked = c; G.audio?.mech('turret', 0.35); } }
        }
        if (!supp && u > 0.97 && !clicked) { clicked = 1; G.audio?.mech('magIn', 0.45); setTimeout(() => G.audio?.mech('selector', 0.7), 140); }
      },
      done: () => { o.position.copy(rest.p); o.quaternion.copy(rest.q); if (supp) G.audio?.mech('charge', 0.35); },
    };
    a.step(0); this.anims.push(a);
  }
  /** Afgenomen onderdeel terug naar zijn plek op de mat. */
  flyBack(o, tr) {
    const from = { p: o.position.clone(), q: o.quaternion.clone() };
    tr.mdl.updateWorldMatrix(true, false);
    const wp = new THREE.Vector3(), wq = new THREE.Quaternion(); tr.mdl.matrixWorld.decompose(wp, wq, new THREE.Vector3());
    const lift = from.p.clone().add(new THREE.Vector3(0, 0.12, 0));
    G.audio?.mech('selector', 0.6);
    const a = {
      t: 0, dur: 1.0,
      step: (u) => {
        if (u < 0.3) { o.position.lerpVectors(from.p, lift, ease(u / 0.3)); }
        else { const k = ease((u - 0.3) / 0.7); o.position.lerpVectors(lift, wp, k); o.position.y += Math.sin(k * PI) * 0.08; o.quaternion.slerpQuaternions(from.q, wq, k); }
      },
      done: () => { G.scene.remove(o); tr.g.visible = true; G.audio?.mech('cloth', 0.6); },
    };
    this.anims.push(a);
  }
  // ---------------------------------------------------------------- per frame
  update(rdt) {
    if (!this.open) { this.prompt.hidden = !this.near() || G.ui.menuOpen; return; }
    this.prompt.hidden = true;
    this.t = Math.min(1, this.t + rdt / 0.7);
    // animaties (één tegelijk per onderdeel, allemaal parallel)
    for (const a of this.anims) { a.t += rdt; a.step(Math.min(1, a.t / a.dur)); }
    const fin = this.anims.filter((a) => a.t >= a.dur); if (fin.length) { fin.forEach((a) => a.done()); this.anims = this.anims.filter((a) => a.t < a.dur); if (!this.anims.length) this.render(); }
    // draaitafel
    this.cradle.rotation.y = lerp(this.cradle.rotation.y, this.yaw, 1 - Math.exp(-10 * rdt));
    // camera: van de speler naar een vaste blik over de tafel
    const target = new THREE.Vector3(T.x + 0.02, TOP + 0.16, T.z + 0.0);
    const camP = new THREE.Vector3(T.x - 0.95 * this.zoom, TOP + 0.55 * this.zoom, T.z - 0.05);
    const look = new THREE.Matrix4().lookAt(camP, target, new THREE.Vector3(0, 1, 0)), q = new THREE.Quaternion().setFromRotationMatrix(look);
    const k = ease(this.t), cam = G.camera;
    cam.position.lerpVectors(this.camFrom.p, camP, k); cam.quaternion.slerpQuaternions(this.camFrom.q, q, k);
    cam.fov = lerp(this.camFrom.fov, 50, k); cam.updateProjectionMatrix();
  }
}
