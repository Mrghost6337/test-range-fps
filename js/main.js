// main.js — opstarten en hoofdlus: input → speler → wapens → ballistiek → physics → fx → UI → render (wereld, scope-PiP, viewmodel-laag).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { G, Input, settings, loadSettings, clamp } from './core.js';
import { Audio } from './audio.js';
import { Physics } from './physics.js';
import { batchStatics, buildWorld } from './world.js';
import { FX } from './fx.js';
import { Ballistics } from './ballistics.js';
import { Player } from './player.js';
import { Weapons } from './weapons.js';
import { UI } from './ui.js';
import { buildMap, updateMap } from './map.js';
import { AI } from './ai.js';
import { Gore } from './gore.js';
import { Voice } from './voice.js';
import { RangeScreens } from './rangescreens.js';
import { Attachments } from './attachments.js';
import { Bench } from './bench.js';

const status = (t) => { const el = document.getElementById('loadstate'); if (el) el.textContent = t; };
try {
  loadSettings();
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25)); renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  /** Kwaliteit: 0 = laag (75% resolutie, geen schaduwen), 1 = middel (100%, 1024 schaduw, om de frame bijgewerkt), 2 = hoog. */
  G.applyQuality = () => {
    const q = settings.quality ?? 1;
    renderer.setPixelRatio(q === 0 ? 0.75 : q === 1 ? 1 : Math.min(devicePixelRatio, 1.25)); renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = q > 0;
    if (G.sun) { const s = q === 2 ? 2048 : 1024; if (G.sun.shadow.mapSize.x !== s) { G.sun.shadow.mapSize.set(s, s); G.sun.shadow.map?.dispose(); G.sun.shadow.map = null; } G.sun.castShadow = q > 0; }
    G.scene?.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; });
    G.shadowEvery = q === 2 ? 1 : 2; G.fx?.setScale(innerHeight);
  };
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9; renderer.autoClear = false;
  document.getElementById('app').appendChild(renderer.domElement);
  G.renderer = renderer;

  G.scene = new THREE.Scene();
  G.camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.03, 2500);
  // aparte render-laag voor armen + wapen: eigen FOV, wordt over de wereld getekend (clipt nooit door muren)
  G.vmScene = new THREE.Scene();
  G.vmCamera = new THREE.PerspectiveCamera(settings.vmFov, innerWidth / innerHeight, 0.005, 5);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  G.vmScene.environment = env; G.scene.environment = env; G.scene.environmentIntensity = 0.2;
  const vmHemi = new THREE.HemisphereLight(0xdbeeff, 0x5a4a38, 0.8); G.vmScene.add(vmHemi);
  const vmSun = new THREE.DirectionalLight(0xfff1d8, 2.0); G.vmScene.add(vmSun, vmSun.target);
  const vmFlash = new THREE.PointLight(0xffb060, 0, 1.5, 2); G.vmScene.add(vmFlash);

  status('physics…');
  new Physics();
  G.audio = new Audio();
  G.fx = new FX();
  status('test range bouwen…');
  buildWorld();
  status('compound bouwen…');
  buildMap();
  { const r = batchStatics(new Set([G.map?.flag].filter(Boolean))); console.info('batch', r); }
  G.physics.spawnInitial();
  G.physics.spawnDummies();
  new RangeScreens().build();
  G.ballistics = new Ballistics();
  G.player = new Player();
  new AI();
  new Gore(); new Voice();
  G.ai.populate(4, G.areas[1]); // vriendelijke figuranten op de range
  G.ui = { toast() {}, weaponChanged() {}, hit() {}, lastHit() {}, damageFlash() {}, flash() {}, wheelOpen: false };
  status('wapens…');
  new Attachments();
  G.weapons = new Weapons(G.vmScene);
  G.ui = new UI();
  new Bench();
  Input.init(renderer.domElement); G.applyQuality();
  G.fx.setScale(innerHeight);
  document.getElementById('loading').remove();
  document.getElementById('play').disabled = false;

  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    G.camera.aspect = G.vmCamera.aspect = innerWidth / innerHeight; G.camera.updateProjectionMatrix(); G.vmCamera.updateProjectionMatrix(); G.fx.setScale(innerHeight);
  });

  let last = performance.now();
  const sunDir = new THREE.Vector3();
  function frame(now) {
    requestAnimationFrame(frame);
    const rdt = clamp((now - last) / 1000, 0.0001, 0.05); last = now;
    const P = G.player, bc = P.bulletCam;
    G.timeScale = G.debug.slowmo * (G.ui.wheelOpen ? 0.25 : 1) * (bc ? (bc.end ? 0.3 : 0.05) : 1);
    const dt = rdt * G.timeScale;
    if (!G.ui.menuOpen) {
      G.time += dt;
      if (G.bench.open) G.bench.update(rdt);
      else {
        P.update(dt, rdt);
        if (Input.hit('interact') && !G.bench.tryOpen()) P.interact();
        if (!P.dead) G.weapons.update(dt);
        G.bench.update(rdt);
      }
      G.attach.update(dt);
      G.ai.update(dt);
      updateMap(G.time);
      G.ballistics.update(dt);
      G.physics.update(dt);
      G.fx.update(dt);
      G.gore.update(dt);
    } else { P.updateCamera(0, rdt); G.weapons.pose(0.0001); }
    if (Input.hit('debug') || Input.key('Backquote') && Input.pressed.has('Backquote')) G.ui.menuOpen ? G.ui.resume() : G.ui.openMenu('debug');
    G.ui.update(rdt);
    Input.endFrame();
    // schaduwcamera volgt de speler
    G.sun.position.set(P.pos.x + 40, 80, P.pos.z + 25); G.sun.target.position.set(P.pos.x, 0, P.pos.z);
    // viewmodel-licht in camera-ruimte gelijk aan de zon
    sunDir.copy(G.sun.position).sub(G.sun.target.position).normalize().applyQuaternion(G.camera.quaternion.clone().invert());
    vmSun.position.copy(sunDir); vmSun.target.position.set(0, 0, 0);
    const fl = G.weapons.cur?.flash; vmFlash.intensity = fl && fl.visible ? 3 : 0; if (fl && fl.visible) fl.getWorldPosition(vmFlash.position);
    G.vmCamera.fov = settings.vmFov * (1 - G.weapons.adsT * 0.12); G.vmCamera.updateProjectionMatrix();
    // render
    G.frameN = (G.frameN || 0) + 1; renderer.shadowMap.needsUpdate = G.frameN % (G.shadowEvery || 1) === 0;
    G.weapons.renderScope(renderer);
    renderer.clear();
    renderer.render(G.scene, G.camera);
    if (!P.bulletCam && !G.bench.open) { renderer.clearDepth(); renderer.render(G.vmScene, G.vmCamera); }
  }
  requestAnimationFrame(frame);
  window.__G = G; window.__I = Input; // voor debugging in de console
} catch (e) {
  console.error(e); status('Fout bij laden: ' + e.message);
}
