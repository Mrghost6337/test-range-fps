// audio.js — audio-engine (Web Audio).
//
// Opbouw van een schot (zoals in AAA-shooters, in lagen):
//   1. "close"-laag: ECHTE opname (pistool/geweer, zie audio/CREDITS.md), per wapen bewerkt (pitch, EQ, gain).
//      Binnen wordt gecrossfade naar opnames in een kleine/middelgrote ruimte.
//   2. "tail"-laag: de echte veraf-opname, gedempt en vertraagd = natuurlijke buitenstaart.
//   3. sub-laag: lage drukgolf (voelbare "punch").
//   4. mechaniek-laag: slede/grendelgroep/veer van het wapen zelf.
//   5. echo's: 16 stralen vanaf de speler zoeken echte muren in de wereld; elke reflectie krijgt
//      vertraging = 2·afstand/343 m/s, demping en filtering per afstand en materiaal, en panning
//      naar de richting van de muur. De backstop op 436 m geeft een echo na ±2,5 s.
//   6. diffuse galm: gegenereerde impulsresponsen (buiten: lange, donker wordende "rollende" staart;
//      binnen: kort en dicht).
// Alle andere geluiden (mechaniek, voetstappen, inslagen, hulzen, ricochets, puin) worden bij het laden
// gesynthetiseerd met modale synthese (som van uitdempende resonanties, zoals echt metaal/hout trilt)
// en granulaire synthese (gruis, splinters, scherven), in meerdere varianten zodat niets twee keer
// exact hetzelfde klinkt. Wereldgeluiden krijgen stereo-panning, luchtdemping en geluidsvertraging.
import * as THREE from 'three';
import { G, settings, rand, clamp } from './core.js';

const SAMPLE_FILES = ['pistol_close', 'pistol_far', 'pistol_distant', 'pistol_room_s', 'pistol_room_m', 'rifle_close', 'rifle_far', 'rifle_distant', 'rifle_room_s', 'rifle_room_m', 'rl_release_a', 'rl_magout_a', 'rl_magin_a'];
/** Herlaad-opnames (geknipt uit Fesliyan 'rifle reload'): pitch per wapen (klein magazijn = hoger). */
const RL_RATE = { pistol: 1.3, smg: 1.14, ar: 1, br: 0.97, dmr: 0.95, lmg: 0.84, sniper: 1.12 };

/** Klankprofiel per wapen: welke opname, pitch (rate), EQ (dB), gain, sub-punch, mechaniek-laag, staartlengte. */
const GUN = {
  pistol: { s: 'pistol', rate: 1.0, low: 2, high: 0, gain: 1.25, sub: 0.5, act: 'act_pistol', tail: 0.8 },
  revolver: { s: 'pistol', rate: 0.86, low: 5, high: -1, gain: 1.25, sub: 0.85, act: null, tail: 1.1 },
  smg: { s: 'pistol', rate: 1.08, low: 1, high: 2, gain: 0.9, sub: 0.4, act: 'act_smg', tail: 0.8 },
  ar: { s: 'rifle', rate: 1.0, low: 2, high: 0, gain: 1.0, sub: 0.6, act: 'act_rifle', tail: 1.0 },
  br: { s: 'rifle', rate: 0.92, low: 4, high: -1, gain: 1.1, sub: 0.8, act: 'act_rifle', tail: 1.2 },
  lmg: { s: 'rifle', rate: 0.96, low: 3, high: 0, gain: 1.05, sub: 0.7, act: 'act_lmg', tail: 1.1 },
  dmr: { s: 'rifle', rate: 0.9, low: 4, high: -1, gain: 1.15, sub: 0.9, act: 'act_rifle', tail: 1.3 },
  sniper: { s: 'rifle', rate: 0.8, low: 7, high: -2, gain: 1.35, sub: 1.3, act: null, tail: 1.8 },
  shotgun: { s: 'rifle', rate: 0.74, low: 8, high: -4, gain: 1.35, sub: 1.4, act: null, tail: 1.5 },
  gl: { s: 'pistol', rate: 0.5, low: 6, high: -12, gain: 0.55, sub: 1.1, act: 'act_gl', tail: 0.6 },
  rocket: { s: 'rifle', rate: 0.45, low: 6, high: -6, gain: 0.9, sub: 1.6, act: 'rocketWhoosh', tail: 2.0 },
};
/** Hoeveel geluid een muur terugkaatst, per materiaal. */
const REFLECT = { concrete: 0.9, steel: 0.95, wood: 0.6, drywall: 0.5, glass: 0.8, sand: 0.3, dirt: 0.4, cardboard: 0.2 };

// ───────────────────────── offline synthese (Float32Array) ─────────────────────────
let SR = 48000;
const TAU = Math.PI * 2;
const jit = (v, j = 0.06) => v * (1 + (Math.random() * 2 - 1) * j);

/** Biquad-coëfficiënten (RBJ cookbook). */
function bqCoef(type, f, q, gainDb = 0) {
  const w = TAU * clamp(f, 10, SR * 0.45) / SR, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }
  else { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; } // bandpass
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
/** Filter in-place, optioneel met frequentie-sweep f→f1 (zoals schrapen of een fluitende kogel). */
function filt(x, type, f, q = 0.707, f1 = null) {
  let c = bqCoef(type, f, q), x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    if (f1 !== null && (i & 63) === 0) c = bqCoef(type, f * Math.pow(f1 / f, i / x.length), q);
    const y = c[0] * x[i] + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y;
  }
  return x;
}
/** Resonanties (modi): [frequentie Hz, uitsterftijd s, amplitude]. Basis van metaal-, hout- en plastic-klanken. */
function modes(x, t0, list, amp = 1) {
  const i0 = Math.floor(t0 * SR);
  for (const [f, dec, a] of list) {
    if (f > SR * 0.45) continue;
    const w = TAU * f / SR, k = Math.exp(-1 / (dec * SR)); let e = a * amp; const ph = Math.random() * TAU;
    const n = Math.min(x.length - i0, Math.ceil(dec * SR * 7));
    for (let i = 0; i < n; i++) { x[i0 + i] += Math.sin(ph + w * i) * e * (i < 12 ? i / 12 : 1); e *= k; }
  }
}
/** Ruisstoot met envelope (attack, exponentieel uitsterven) en filter. o: {type,f,q,f1,attack,curve,rough} */
function burst(x, t0, dur, amp, o = {}) {
  const att = (o.attack ?? 0.0008) * SR, tau = dur * SR / (o.curve ?? 3);
  const n = Math.min(x.length - Math.floor(t0 * SR), Math.ceil(att + tau * 7)); if (n <= 0) return; // loopt door tot -60 dB
  const y = new Float32Array(n);
  let r = 1, rt = 1;
  for (let i = 0; i < n; i++) {
    if (o.rough && (i & 127) === 0) rt = 1 - o.rough + Math.random() * o.rough * 2; // wrijving: korrelige amplitude
    r += (rt - r) * 0.02;
    y[i] = (Math.random() * 2 - 1) * (i < att ? i / att : Math.exp(-(i - att) / tau)) * r;
  }
  const fo = Math.min(n, 256); for (let i = 0; i < fo; i++) y[n - 1 - i] *= i / fo; // geen klik als de buffer eindigt
  if (o.type) filt(y, o.type, o.f, o.q ?? 0.8, o.f1 ?? null);
  if (o.type2) filt(y, o.type2, o.f2, o.q2 ?? 0.707);
  const i0 = Math.floor(t0 * SR); for (let i = 0; i < n; i++) x[i0 + i] += y[i] * amp;
}
/** Korrels: veel minuscule tikjes (gruis, splinters, glas, vallende stukjes). */
function grains(x, t0, dur, count, f0, f1, amp, decay = 0.004, falloff = 1.5) {
  for (let i = 0; i < count; i++) {
    const u = Math.pow(Math.random(), falloff), t = t0 + u * dur;
    modes(x, t, [[rand(f0, f1), decay * rand(0.5, 1.6), 1]], amp * rand(0.3, 1) * (1 - u * 0.7));
  }
}
/** Mechanische klik: korte transient + een paar inharmonische metaalmodi. */
function click(x, t, f0, amp, dec = 0.03, bright = 1) {
  burst(x, t, 0.004, amp * 0.9 * bright, { type: 'hp', f: f0 * 1.2, q: 0.7 });
  modes(x, t, [[jit(f0), dec, 1], [jit(f0 * 1.73), dec * 0.7, 0.6], [jit(f0 * 2.61), dec * 0.5, 0.4 * bright], [jit(f0 * 3.93), dec * 0.35, 0.25 * bright]], amp * 0.5);
}
/** Zware klak: klik + lage body-resonantie van het wapen (frame/receiver). */
function clack(x, t, f0, amp, body = 320) {
  click(x, t, f0, amp, 0.045); modes(x, t, [[jit(body), 0.03, 1], [jit(body * 1.6), 0.02, 0.5]], amp * 0.55);
  burst(x, t, 0.012, amp * 0.5, { type: 'bp', f: f0 * 0.6, q: 0.8 });
}
/** Metaal over metaal schuiven. */
function scrape(x, t, dur, f, amp, f1 = null) { burst(x, t, dur, amp, { type: 'bp', f, q: 2.2, f1: f1 ?? f * 1.25, attack: dur * 0.35, curve: 1.3, rough: 0.6 }); }
/** Veer-twang (AR-buffer-veer). */
function spring(x, t, f, amp, dur = 0.12) {
  const i0 = Math.floor(t * SR), n = Math.min(x.length - i0, Math.ceil(dur * SR));
  for (let i = 0; i < n; i++) { const tt = i / SR; x[i0 + i] += Math.sin(TAU * f * tt * (1 + 0.05 * Math.sin(TAU * 31 * tt))) * Math.exp(-tt / (dur * 0.3)) * amp * (1 + 0.6 * Math.sin(TAU * f * 2.97 * tt)); }
}
function sine(x, t, f0, f1, dur, amp) { // toon met exponentiële pitch-sweep
  const i0 = Math.floor(t * SR), n = Math.min(x.length - i0, Math.ceil(dur * SR)); let ph = 0;
  for (let i = 0; i < n; i++) { const u = i / n; ph += TAU * f0 * Math.pow(f1 / f0, u) / SR; x[i0 + i] += Math.sin(ph) * amp * (i < 48 ? i / 48 : 1) * Math.pow(1 - u, 2); }
}

/** Ontwerp van alle gesynthetiseerde geluiden: naam → [lengte s, generator]. */
const DESIGNS = {
  // ── wapenmechaniek ──
  magOut: [0.25, (x) => { click(x, 0, 2600, 0.5, 0.02); scrape(x, 0.012, 0.09, 1600, 0.25); modes(x, 0.02, [[jit(620), 0.03, 0.3]], 0.4); }],
  magIn: [0.3, (x) => { scrape(x, 0, 0.06, 1400, 0.22); clack(x, 0.06, 1900, 0.9, 520); click(x, 0.071, 3300, 0.5, 0.02); }],
  magRattle: [0.25, (x) => { for (let k = 0; k < 7; k++) { const tt = k * 0.012 + Math.random() * 0.01; click(x, tt, 3000 + Math.random() * 2500, 0.08 + Math.random() * 0.1, 0.012); modes(x, tt, [[jit(2600), 0.02, 0.05], [jit(4100), 0.012, 0.04]], 0.5); } }], // patronen die in het magazijn verschuiven
  impactThunk: [0.25, (x) => { modes(x, 0, [[jit(140), 0.07, 0.6], [jit(260), 0.05, 0.35], [jit(520), 0.03, 0.15]], 0.8); burst(x, 0, 0.02, 0.3, { type: 'lp', f: 600, q: 0.7 }); }], // massa van het wapen bij een harde klik
  magTap: [0.2, (x) => { burst(x, 0, 0.03, 0.6, { type: 'lp', f: 900, q: 0.8 }); modes(x, 0, [[jit(480), 0.04, 0.5], [jit(1150), 0.025, 0.3]], 0.6); }],
  slideBack: [0.25, (x) => { click(x, 0, 2400, 0.35, 0.015); scrape(x, 0.008, 0.07, 2600, 0.35, 3600); click(x, 0.075, 3000, 0.5, 0.025); }],
  slideFwd: [0.3, (x) => { scrape(x, 0, 0.03, 2400, 0.2); clack(x, 0.03, 2300, 1.1, 420); modes(x, 0.03, [[jit(5200), 0.05, 0.12]], 1); }],
  slideRelease: [0.3, (x) => { click(x, 0, 1700, 0.45, 0.015); clack(x, 0.022, 2300, 1.15, 420); }],
  dry: [0.15, (x) => { click(x, 0, 3600, 0.55, 0.012); modes(x, 0, [[jit(900), 0.02, 0.3]], 0.6); }],
  boltUp: [0.2, (x) => { click(x, 0, 1900, 0.6, 0.03); scrape(x, 0.01, 0.05, 1200, 0.15); }],
  boltBack: [0.3, (x) => { scrape(x, 0, 0.12, 1700, 0.4, 2600); clack(x, 0.12, 2400, 0.55, 380); }],
  boltFwd: [0.3, (x) => { scrape(x, 0, 0.09, 2200, 0.3, 1500); burst(x, 0.04, 0.03, 0.25, { type: 'bp', f: 800, q: 1 }); clack(x, 0.09, 2000, 0.8, 360); }],
  boltDown: [0.3, (x) => { clack(x, 0, 1500, 1.0, 260); modes(x, 0, [[jit(2700), 0.08, 0.15]], 1); }],
  charge: [0.4, (x) => { click(x, 0, 2200, 0.4, 0.02); scrape(x, 0.01, 0.09, 2300, 0.4, 3200); click(x, 0.1, 2700, 0.5, 0.02); spring(x, 0.1, 210, 0.08, 0.1); clack(x, 0.19, 2000, 1.0, 380); }],
  selector: [0.12, (x) => { click(x, 0, 3400, 0.5, 0.012); click(x, 0.011, 4100, 0.35, 0.01); }],
  pumpBack: [0.35, (x) => { burst(x, 0, 0.02, 0.4, { type: 'bp', f: 700, q: 1 }); scrape(x, 0.01, 0.1, 1200, 0.6, 1700); clack(x, 0.11, 1500, 0.8, 300); }],
  pumpFwd: [0.35, (x) => { scrape(x, 0, 0.07, 1500, 0.5, 1100); clack(x, 0.07, 1300, 1.1, 260); }],
  shellIn: [0.3, (x) => { burst(x, 0, 0.05, 0.35, { type: 'bp', f: 900, q: 1.2, attack: 0.02 }); click(x, 0.055, 1400, 0.55, 0.02); modes(x, 0.055, [[jit(700), 0.03, 0.4]], 0.6); }],
  cylOpen: [0.35, (x) => { click(x, 0, 2100, 0.6, 0.02); for (let i = 0; i < 4; i++) click(x, 0.03 + i * 0.022, 3800, 0.15, 0.008); scrape(x, 0.02, 0.1, 1500, 0.2); }],
  cylClose: [0.3, (x) => { clack(x, 0, 1500, 1.0, 330); click(x, 0.03, 3900, 0.25, 0.01); }],
  eject: [0.7, (x) => { scrape(x, 0, 0.05, 1800, 0.2); for (let i = 0; i < 6; i++) modes(x, 0.05 + i * 0.018 + rand(0, 0.01), [[rand(3800, 4600), 0.09, 1], [rand(6500, 7800), 0.06, 0.5], [rand(9800, 11500), 0.04, 0.3]], 0.09); grains(x, 0.15, 0.45, 18, 3500, 9000, 0.05, 0.02); }],
  breakOpen: [0.35, (x) => { clack(x, 0, 1200, 0.8, 230); scrape(x, 0.02, 0.12, 900, 0.3, 700); }],
  breakClose: [0.3, (x) => { clack(x, 0, 1000, 1.15, 210); }],
  coverOpen: [0.35, (x) => { click(x, 0, 1500, 0.7, 0.03); spring(x, 0.01, 160, 0.06, 0.15); scrape(x, 0.01, 0.12, 1100, 0.15); }],
  coverClose: [0.3, (x) => { clack(x, 0, 1300, 1.0, 280); }],
  pin: [0.4, (x) => { click(x, 0, 3000, 0.4, 0.02); modes(x, 0.005, [[jit(4600), 0.18, 0.5], [jit(7300), 0.12, 0.3], [jit(10200), 0.08, 0.2]], 0.3); }],
  spoon: [0.5, (x) => { click(x, 0, 2500, 0.5, 0.02); modes(x, 0.003, [[jit(3300), 0.25, 0.5], [jit(4900), 0.18, 0.35], [jit(1250), 0.12, 0.3]], 0.35); spring(x, 0, 340, 0.08, 0.2); }],
  cloth: [0.4, (x) => { for (let i = 0; i < 5; i++) burst(x, rand(0, 0.15), rand(0.08, 0.2), rand(0.08, 0.16), { type: 'bp', f: rand(500, 2400), q: 0.6, attack: 0.03, curve: 1.6, rough: 0.9 }); }],
  swish: [0.35, (x) => { burst(x, 0, 0.22, 0.45, { type: 'bp', f: 700, q: 1.4, f1: 2600, attack: 0.08, curve: 1.6 }); }],
  turret: [0.12, (x) => { click(x, 0, 4300, 0.35, 0.008); click(x, 0.035, 4300, 0.3, 0.008); }],
  rocketIn: [0.5, (x) => { scrape(x, 0, 0.28, 700, 0.4, 500); clack(x, 0.28, 900, 0.9, 180); }],
  // laatste-kogels-indicator: hol, mechanisch tikje dat mee klinkt met het schot
  lowAmmo: [0.15, (x) => { modes(x, 0, [[jit(1850, 0.02), 0.045, 0.6], [jit(2950, 0.02), 0.03, 0.4], [jit(4700, 0.02), 0.02, 0.25]], 0.6); burst(x, 0, 0.004, 0.3, { type: 'hp', f: 2500 }); }],
  // mechaniek die meeklinkt in het schot
  act_pistol: [0.12, (x) => { click(x, 0.004, 2600, 0.45, 0.012); clack(x, 0.03, 2300, 0.55, 420); }],
  act_smg: [0.1, (x) => { clack(x, 0.01, 1800, 0.5, 300); }],
  act_rifle: [0.2, (x) => { click(x, 0.004, 2400, 0.4, 0.014); clack(x, 0.035, 2100, 0.5, 350); spring(x, 0.006, rand(190, 230), 0.07, 0.09); }],
  act_lmg: [0.15, (x) => { clack(x, 0.02, 1600, 0.6, 260); burst(x, 0.01, 0.02, 0.2, { type: 'bp', f: 3000, q: 1 }); }],
  act_gl: [0.4, (x) => { burst(x, 0, 0.09, 1.0, { type: 'lp', f: 260, q: 0.8 }); sine(x, 0, 120, 45, 0.18, 0.7); burst(x, 0.01, 0.2, 0.25, { type: 'bp', f: 900, q: 0.7, f1: 400, attack: 0.02 }); }],
  rocketWhoosh: [1.6, (x) => { burst(x, 0, 1.3, 0.6, { type: 'bp', f: 500, q: 0.6, f1: 1800, attack: 0.05, curve: 1.4, rough: 0.5 }); burst(x, 0, 1.0, 0.5, { type: 'lp', f: 200, q: 0.7, attack: 0.01, curve: 2 }); }],
  sub: [0.3, (x) => { sine(x, 0, 62, 30, 0.22, 1); sine(x, 0, 124, 60, 0.08, 0.25); }],
  // ── voetstappen (hiel + afrol/teen + gruis) ──
  step_concrete: [0.25, (x) => { const h = rand(0, 0.006); burst(x, h, 0.035, 0.55, { type: 'lp', f: 320 }); modes(x, h, [[jit(95), 0.03, 0.4]], 1); burst(x, h + 0.004, 0.05, 0.22, { type: 'bp', f: rand(1800, 3200), q: 0.8, rough: 0.7 }); burst(x, h + rand(0.045, 0.07), 0.03, 0.3, { type: 'bp', f: 1100, q: 0.9 }); grains(x, h, 0.08, 5, 2500, 7000, 0.04); }],
  step_wood: [0.35, (x) => { const h = rand(0, 0.006); burst(x, h, 0.03, 0.45, { type: 'lp', f: 300 }); modes(x, h, [[jit(115), 0.06, 0.5], [jit(195), 0.05, 0.35], [jit(320), 0.04, 0.2]], 1); burst(x, h + rand(0.05, 0.07), 0.025, 0.25, { type: 'bp', f: 900, q: 1 }); if (Math.random() < 0.35) burst(x, 0.04, 0.16, 0.05, { type: 'bp', f: 600, q: 9, f1: 900, attack: 0.05, curve: 1.3 }); }],
  step_metal: [0.5, (x) => { const h = rand(0, 0.006); burst(x, h, 0.03, 0.4, { type: 'lp', f: 250 }); modes(x, h, [[jit(270), 0.16, 0.3], [jit(430), 0.13, 0.25], [jit(700), 0.1, 0.18], [jit(1150), 0.08, 0.1], [jit(1900), 0.05, 0.06]], 1); modes(x, h + rand(0.05, 0.07), [[jit(520), 0.08, 0.2], [jit(980), 0.06, 0.12]], 1); }],
  step_sand: [0.3, (x) => { burst(x, 0, 0.06, 0.25, { type: 'lp', f: 220 }); grains(x, 0, 0.14, 45, 1200, 5500, 0.07, 0.003, 1.2); burst(x, 0.01, 0.12, 0.13, { type: 'bp', f: 3200, q: 0.6, rough: 0.9, attack: 0.02 }); }],
  step_glass: [0.35, (x) => { burst(x, 0, 0.04, 0.35, { type: 'lp', f: 300 }); grains(x, 0, 0.12, 35, 3000, 10000, 0.08, 0.006); grains(x, 0.03, 0.2, 10, 4000, 9000, 0.05, 0.03); }],
  // ── inslagen ──
  imp_concrete: [0.5, (x) => { burst(x, 0, 0.012, 1.0, { type: 'bp', f: rand(2800, 4200), q: 0.7 }); burst(x, 0, 0.045, 0.6, { type: 'lp', f: 450 }); grains(x, 0.03, 0.35, 22, 1500, 6000, 0.06); burst(x, 0.01, 0.18, 0.05, { type: 'hp', f: 5000, attack: 0.01, curve: 2 }); }],
  imp_steel: [1.4, (x) => { const f = rand(520, 660); burst(x, 0, 0.006, 0.9, { type: 'hp', f: 3000 }); modes(x, 0, [[f, 0.9, 0.5], [f * 2.32, 0.6, 0.35], [f * 3.91, 0.4, 0.25], [f * 5.6, 0.25, 0.15], [f * 7.13, 0.18, 0.1]], 0.7); }],
  imp_wood: [0.45, (x) => { burst(x, 0, 0.015, 0.7, { type: 'bp', f: 2000, q: 0.8 }); modes(x, 0, [[jit(185), 0.05, 0.6], [jit(430), 0.04, 0.4], [jit(910), 0.03, 0.3]], 0.9); grains(x, 0.01, 0.15, 10, 1500, 4500, 0.08, 0.005); }],
  imp_sand: [0.45, (x) => { burst(x, 0, 0.06, 0.6, { type: 'lp', f: 260 }); grains(x, 0.005, 0.25, 40, 1000, 6000, 0.07, 0.003, 1.2); burst(x, 0, 0.15, 0.15, { type: 'bp', f: 3500, q: 0.6, rough: 0.8 }); }],
  imp_flesh: [0.3, (x) => { burst(x, 0, 0.07, 1.0, { type: 'lp', f: 190 }); burst(x, 0.002, 0.04, 0.4, { type: 'bp', f: 800, q: 1.5 }); modes(x, 0, [[jit(70), 0.06, 0.5]], 1); }],
  imp_glass: [1.0, (x) => { burst(x, 0, 0.01, 0.8, { type: 'hp', f: 5000 }); grains(x, 0, 0.6, 70, 3000, 11000, 0.09, 0.008, 2); for (let i = 0; i < 6; i++) modes(x, rand(0.02, 0.5), [[rand(4000, 9000), 0.05, 1]], 0.06); }],
  imp_drywall: [0.35, (x) => { burst(x, 0, 0.04, 0.7, { type: 'bp', f: 1200, q: 0.6 }); burst(x, 0, 0.06, 0.4, { type: 'lp', f: 300 }); grains(x, 0.02, 0.2, 8, 600, 2500, 0.05, 0.006); }],
  imp_rubber: [0.25, (x) => { modes(x, 0, [[jit(350), 0.03, 0.5], [jit(820), 0.02, 0.3]], 0.8); burst(x, 0, 0.03, 0.3, { type: 'bp', f: 900, q: 1 }); }],
  // ── hulzen ──
  case_small: [0.25, (x) => { modes(x, 0, [[jit(5200, 0.08), 0.08, 0.5], [jit(8300, 0.08), 0.05, 0.35], [jit(11800, 0.08), 0.035, 0.2]], 1); burst(x, 0, 0.003, 0.3, { type: 'hp', f: 4000 }); }],
  case_large: [0.35, (x) => { modes(x, 0, [[jit(3300, 0.08), 0.12, 0.5], [jit(5600, 0.08), 0.09, 0.35], [jit(8900, 0.08), 0.06, 0.25]], 1); burst(x, 0, 0.003, 0.3, { type: 'hp', f: 3000 }); }],
  case_shell: [0.2, (x) => { modes(x, 0, [[jit(900), 0.02, 0.4], [jit(1700), 0.015, 0.3]], 1); burst(x, 0, 0.03, 0.4, { type: 'bp', f: 1100, q: 1.2 }); }],
  // ── objecten die neerkomen ──
  thud_generic: [0.4, (x) => { burst(x, 0, 0.06, 0.8, { type: 'lp', f: 300 }); modes(x, 0, [[jit(140), 0.05, 0.5], [jit(330), 0.03, 0.3]], 1); burst(x, 0, 0.03, 0.2, { type: 'bp', f: 1500, q: 0.8 }); }],
  thud_wood: [0.45, (x) => { burst(x, 0, 0.04, 0.6, { type: 'lp', f: 400 }); modes(x, 0, [[jit(170), 0.07, 0.5], [jit(390), 0.05, 0.4], [jit(760), 0.03, 0.25]], 1); }],
  thud_metal: [1.0, (x) => { burst(x, 0, 0.04, 0.6, { type: 'lp', f: 400 }); const f = rand(160, 260); modes(x, 0, [[f, 0.5, 0.4], [f * 2.7, 0.35, 0.3], [f * 5.1, 0.2, 0.2], [f * 8.3, 0.12, 0.1]], 1); }],
  thud_glass: [0.4, (x) => { modes(x, 0, [[jit(2600), 0.12, 0.4], [jit(4100), 0.08, 0.3]], 1); burst(x, 0, 0.01, 0.2, { type: 'hp', f: 3000 }); }],
  // ── ballistiek ──
  ricochet: [0.9, (x) => { const f = rand(2500, 4500), d = rand(0.4, 0.7); burst(x, 0, 0.01, 0.7, { type: 'hp', f: 3000 }); const i0 = 0, n = Math.ceil(d * SR); let ph = 0; for (let i = 0; i < n; i++) { const u = i / n, ff = f * Math.pow(0.35, u) * (1 + 0.04 * Math.sin(TAU * 23 * i / SR)); ph += TAU * ff / SR; x[i0 + i] += Math.sin(ph) * 0.35 * Math.sin(Math.PI * Math.min(1, u * 6)) * (1 - u); } burst(x, 0, d * 0.7, 0.15, { type: 'bp', f: f, q: 4, f1: f * 0.4, attack: 0.02, curve: 1.5 }); }],
  flyby: [0.3, (x) => { const i0 = 10; for (let i = 0; i < 60; i++) x[i0 + i] += (i < 30 ? 1 : -1) * 0.8 * (1 - (i % 30) / 30); burst(x, 0.001, 0.02, 0.5, { type: 'bp', f: 3000, q: 0.8 }); burst(x, 0, 0.12, 0.15, { type: 'bp', f: 2000, q: 1.5, f1: 900, attack: 0.04, curve: 1.5 }); }],
  hit_body: [0.12, (x) => { click(x, 0, 2700, 0.6, 0.018); burst(x, 0, 0.02, 0.3, { type: 'lp', f: 600 }); }],
  hit_head: [0.5, (x) => { burst(x, 0, 0.005, 0.5, { type: 'hp', f: 4000 }); modes(x, 0, [[1900, 0.22, 0.5], [3820, 0.14, 0.25], [5650, 0.08, 0.1]], 0.8); }],
  // ── explosie-lagen ──
  debris: [2.2, (x) => { grains(x, 0.05, 1.8, 160, 600, 6000, 0.08, 0.006, 1.6); grains(x, 0.3, 1.6, 30, 150, 600, 0.12, 0.02, 1.3); burst(x, 0.1, 0.9, 0.04, { type: 'hp', f: 2500, attack: 0.2, curve: 2.5, rough: 0.8 }); }],
  boomCrack: [0.4, (x) => { burst(x, 0, 0.05, 1.0, { type: 'bp', f: 1800, q: 0.5 }); burst(x, 0, 0.25, 0.9, { type: 'lp', f: 500, curve: 2.5 }); }],
  beep: [0.12, (x) => { const n = Math.ceil(0.08 * SR); for (let i = 0; i < n; i++) x[i] += (Math.sin(TAU * 2400 * i / SR) > 0 ? 0.15 : -0.15) * (i < n - 200 ? 1 : (n - i) / 200); }],
};
const VARIANTS = 4;

export class Audio {
  constructor() { this.ctx = null; this.ready = false; this.indoor = 0; this.buf = {}; this.bank = {}; this.lastVar = {}; this.loaded = false; this.echoT = 0; this.taps = []; }

  /** Moet vanuit een klik worden gestart (browserbeleid). */
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    SR = ctx.sampleRate;
    this.master = ctx.createGain(); this.master.gain.value = settings.volume;
    // master-keten: lichte bus-compressie (lijmt lagen) → limiter (geen clipping bij salvo's en explosies)
    const glue = ctx.createDynamicsCompressor(); glue.threshold.value = -18; glue.ratio.value = 3; glue.attack.value = 0.003; glue.release.value = 0.25; glue.knee.value = 8;
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -3; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1; lim.knee.value = 0;
    this.master.connect(glue); glue.connect(lim); lim.connect(ctx.destination);
    // diffuse galm
    this.revOut = ctx.createConvolver(); this.revOut.buffer = this.makeIR(3.6, 2.8, 0.06, 6500, 450, 0.1);
    this.revIn = ctx.createConvolver(); this.revIn.buffer = this.makeIR(0.9, 0.55, 0.003, 9000, 1800, 0.012);
    this.revOutG = ctx.createGain(); this.revInG = ctx.createGain();
    this.revOut.connect(this.revOutG); this.revIn.connect(this.revInG); this.revOutG.connect(this.master); this.revInG.connect(this.master);
    this.buildEcho();
    // gesynthetiseerde geluidsbank (meerdere varianten per geluid)
    for (const [name, [len, gen]] of Object.entries(DESIGNS)) {
      this.bank[name] = [];
      for (let v = 0; v < VARIANTS; v++) {
        const x = new Float32Array(Math.ceil(len * SR)); gen(x);
        let pk = 0; for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
        if (pk > 1) for (let i = 0; i < x.length; i++) x[i] /= pk;
        for (let i = 0, f = Math.min(480, x.length); i < f; i++) x[x.length - 1 - i] *= i / f;
        const b = ctx.createBuffer(1, x.length, SR); b.copyToChannel(x, 0); this.bank[name].push(b);
      }
    }
    this.ready = true;
    this.loadSamples();
  }
  /** Laad de echte schotopnames; trim stilte vooraan en normaliseer. Tot ze geladen zijn: synthetische fallback. */
  async loadSamples() {
    await Promise.all(SAMPLE_FILES.map(async (n) => {
      try {
        const r = await fetch(`audio/${n}.mp3`); if (!r.ok) throw new Error(r.status);
        const b = await this.ctx.decodeAudioData(await r.arrayBuffer());
        const d = b.getChannelData(0); let pk = 0; for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
        let on = 0; while (on < d.length && Math.abs(d[on]) < pk * 0.03) on++;
        this.buf[n] = { b, off: Math.max(0, on / b.sampleRate - 0.0015), norm: 0.9 / (pk || 1) };
      } catch (e) { console.warn('audio sample ontbreekt:', n, e.message); }
    }));
    this.loaded = Object.keys(this.buf).length > 0;
  }
  setVolume(v) { if (this.master) this.master.gain.value = v; }

  /** Impulsrespons: ruis met attack (pre), uitsterven (decay), en een lowpass die in de tijd zakt (hoge tonen sterven eerst). */
  makeIR(len, decay, pre, fStart, fEnd, early) {
    const ctx = this.ctx, n = Math.floor(SR * len), b = ctx.createBuffer(2, n, SR);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let y = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SR, env = (t < pre ? t / pre : 1) * Math.exp(-t * 6.9 / decay);
        const f = fStart * Math.pow(fEnd / fStart, t / len), a = 1 - Math.exp(-TAU * f / SR);
        y += a * ((Math.random() * 2 - 1) - y); d[i] = y * env * 2;
      }
      // vroege reflecties
      for (let k = 0; k < 8; k++) { const i = Math.floor(SR * early * (1 + k * rand(0.6, 1.4))); if (i < n) d[i] += rand(0.2, 0.5) * (1 - k / 8) * (c ? 1 : -1) * (Math.random() < 0.5 ? 1 : -1); }
    }
    return b;
  }
  /** Echo-netwerk: 16 vertragingslijnen (één per richting), parameters worden live bijgewerkt vanuit de geometrie. */
  buildEcho() {
    const ctx = this.ctx;
    this.echoIn = ctx.createGain(); this.echoIn.gain.value = 1;
    for (let i = 0; i < 16; i++) {
      const dl = ctx.createDelay(4), lp = ctx.createBiquadFilter(), g = ctx.createGain(), pan = ctx.createStereoPanner();
      lp.type = 'lowpass'; lp.frequency.value = 3000; g.gain.value = 0; dl.delayTime.value = 0.1;
      this.echoIn.connect(dl); dl.connect(lp); lp.connect(g); g.connect(pan); pan.connect(this.master);
      const toRev = ctx.createGain(); toRev.gain.value = 0.25; g.connect(toRev); toRev.connect(this.revOut);
      this.taps.push({ dl, lp, g, pan, ang: (i / 16) * TAU, d: 0 });
    }
  }
  /** Straal (horizontaal, op oorhoogte) tegen de statische AABB's van de wereld. */
  rayStatics(ox, oy, oz, dx, dz, maxD) {
    let best = maxD, mat = null, h = 0, w = 0;
    for (const b of G.statics) {
      if (b.min.y > oy || b.max.y < oy) continue;
      let t0 = 0, t1 = best;
      if (Math.abs(dx) < 1e-6) { if (ox < b.min.x || ox > b.max.x) continue; } else { let a = (b.min.x - ox) / dx, c = (b.max.x - ox) / dx; if (a > c) [a, c] = [c, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, c); }
      if (Math.abs(dz) < 1e-6) { if (oz < b.min.z || oz > b.max.z) continue; } else { let a = (b.min.z - oz) / dz, c = (b.max.z - oz) / dz; if (a > c) [a, c] = [c, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, c); }
      if (t0 <= t1 && t0 > 0.05 && t0 < best) { best = t0; mat = b.mat; h = b.max.y - b.min.y; w = Math.abs(dx) > Math.abs(dz) ? b.max.z - b.min.z : b.max.x - b.min.x; }
    }
    return mat ? { d: best, mat, h, w } : null;
  }
  /** Bereken de reflecties rond de speler opnieuw en werk de echo-lijnen bij. */
  updateEcho() {
    const cam = G.camera, P = cam.position, now = this.ctx.currentTime;
    for (const tp of this.taps) {
      const dx = Math.sin(tp.ang), dz = Math.cos(tp.ang), hit = this.rayStatics(P.x, P.y, P.z, dx, dz, 520);
      if (!hit) { tp.g.gain.setTargetAtTime(0, now, 0.1); tp.d = 0; continue; }
      const d = hit.d, refl = (REFLECT[hit.mat] ?? 0.7) * clamp(hit.h / 2.5, 0.2, 1) * clamp(hit.w / (2 + d * 0.08), 0.08, 1); // kleine/smalle objecten kaatsen weinig terug
      // heel dichtbij = binnenruimte/galm (doet de IR); verder weg = echte, losse echo
      const near = clamp((d - 3) / 9, 0, 1);
      const gain = refl * near * clamp(6 / (d + 6), 0.02, 0.55) * (1 - this.indoor * 0.8) * 0.9;
      tp.dl.delayTime.setTargetAtTime(Math.min(3.9, (2 * d) / 343), now, 0.05);
      tp.lp.frequency.setTargetAtTime(clamp(9000 / (1 + d / 35), 500, 9000), now, 0.05);
      tp.g.gain.setTargetAtTime(gain, now, 0.08); tp.d = d;
    }
  }
  /** Panning (-1..1) en "achter je"-factor voor een wereldpositie, vanuit de camera. */
  spatial(pos) {
    if (!pos) return { pan: 0, back: 0 };
    const v = new THREE.Vector3().copy(pos).sub(G.camera.position); const len = v.length(); if (len < 0.3) return { pan: 0, back: 0 };
    v.applyQuaternion(G.camera.quaternion.clone().invert()).divideScalar(len);
    return { pan: clamp(v.x, -1, 1) * 0.85, back: clamp(v.z, 0, 1) };
  }
  /** Bus voor één geluid: volume per afstand, luchtdemping (lowpass), panning, galm-send. Geeft de ingangs-node terug. */
  bus(dist = 0, wet = 0.3, pos = null, echo = 0) {
    const ctx = this.ctx, g = ctx.createGain(), lp = ctx.createBiquadFilter(), pan = ctx.createStereoPanner();
    const sp = this.spatial(pos);
    lp.type = 'lowpass'; lp.frequency.value = clamp(20000 / (1 + dist * 0.025), 600, 20000) * (1 - sp.back * 0.45);
    g.gain.value = 1 / (1 + dist * 0.05); pan.pan.value = sp.pan;
    g.connect(lp); lp.connect(pan); pan.connect(this.master);
    if (wet > 0) { const send = ctx.createGain(); send.gain.value = wet * (0.6 + Math.min(1, dist / 60)); g.connect(send); send.connect(this.indoor > 0.5 ? this.revIn : this.revOut); }
    if (echo > 0) { const s = ctx.createGain(); s.gain.value = echo; lp.connect(s); s.connect(this.echoIn); }
    return g;
  }
  /** Speel een geluid uit de bank (willekeurige variant, nooit twee keer dezelfde achter elkaar). */
  play(name, out, t, gain = 1, rate = 1) {
    const vs = this.bank[name]; if (!vs) return null;
    let i = Math.floor(Math.random() * vs.length); if (i === this.lastVar[name]) i = (i + 1) % vs.length; this.lastVar[name] = i;
    const s = this.ctx.createBufferSource(); s.buffer = vs[i]; s.playbackRate.value = rate * rand(0.97, 1.03);
    const g = this.ctx.createGain(); g.gain.value = gain; s.connect(g); g.connect(out); s.start(t);
    return s;
  }
  /** Speel een echte opname met EQ. */
  sample(name, out, t, gain, rate = 1, eq = null, delay = 0, skip = 0) {
    const sm = this.buf[name]; if (!sm || gain <= 0.001) return null;
    const ctx = this.ctx, s = ctx.createBufferSource(); s.buffer = sm.b; s.playbackRate.value = rate;
    let node = s;
    if (eq) {
      const lo = ctx.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 160; lo.gain.value = eq.low || 0;
      const hi = ctx.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 4500; hi.gain.value = eq.high || 0;
      node.connect(lo); lo.connect(hi); node = hi;
      if (eq.lp) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = eq.lp; node.connect(lp); node = lp; }
    }
    const g = ctx.createGain(); g.gain.value = gain * sm.norm; node.connect(g); g.connect(out);
    s.start(t + delay, sm.off + skip);
    return s;
  }
  delayFor(dist) { return dist / 343; } // geluidssnelheid

  /** Schot. p = oude parameters (fallback), id = wapen-id voor het klankprofiel. dist/pos voor schoten in de wereld. */
  gunshot(p, dist = 0, lowAmmo = 0, id = null, pos = null, supp = false) {
    if (!this.ready) return;
    const pr0 = GUN[id] || GUN.ar, t = this.ctx.currentTime + this.delayFor(dist) + 0.002;
    // demper: ~25 dB stiller, dof (hoge tonen weg), korte staart; de supersone knal van de kogel zelf blijft
    const pr = supp ? { ...pr0, gain: pr0.gain * 0.3, tail: pr0.tail * 0.25, sub: pr0.sub * 0.35, high: pr0.high - 9, rate: pr0.rate * 1.06 } : pr0, rate = pr.rate * rand(0.975, 1.025);
    const own = dist < 2, ind = this.indoor;
    const dry = this.bus(dist, own ? (supp ? 0.12 : 0.22) : 0.5, pos, own ? (supp ? 0.12 : 0.8) * (1 - ind * 0.7) : 0.4);
    const eq = supp ? { low: pr.low - 2, high: pr.high, lp: 3200 } : { low: pr.low, high: pr.high };
    if (this.loaded) {
      if (own) {
        // dichtbij: droge buitenopname ↔ opnames in kleine/middelgrote ruimte
        this.sample(`${pr.s}_close`, dry, t, pr.gain * 1.25 * (1 - ind), rate, eq);
        this.sample(`${pr.s}_room_s`, dry, t, pr.gain * 1.1 * ind * 0.75, rate, eq);
        this.sample(`${pr.s}_room_m`, dry, t, pr.gain * 1.1 * ind * 0.35, rate, eq);
        // buitenstaart: de echte veraf-opname, gedempt en iets later = natuurlijke uitklink over het terrein
        const tail = this.bus(0, 0.15);
        this.sample(`${pr.s}_far`, tail, t, pr.gain * 0.4 * pr.tail * (1 - ind), rate * 0.97, { low: pr.low * 0.5, high: -6, lp: 3800 }, 0.018);
      } else {
        // veraf: veraf/zeer-veraf-opname afhankelijk van de afstand
        const far = clamp((dist - 60) / 250, 0, 1);
        this.sample(`${pr.s}_far`, dry, t, pr.gain * 1.6 * (1 - far), rate, eq);
        this.sample(`${pr.s}_distant`, dry, t, pr.gain * 1.8 * far, rate, eq);
      }
    } else {
      // fallback zolang de opnames laden: synthetisch
      const near = own ? 1 : clamp(1 - dist / 80, 0, 1);
      this.play('boomCrack', dry, t, 0.9 * near * (p?.body || 1), 1.6 * (p?.crack || 1));
    }
    if (own) {
      this.play('sub', this.bus(0, 0), t, pr.sub * 0.9, rand(0.95, 1.05) / Math.sqrt(pr.rate));
      if (pr.act) this.play(pr.act, this.bus(0, 0.05), t, 0.55);
      if (lowAmmo > 0) this.play('lowAmmo', this.bus(0, 0.05), t + 0.004, 0.25 + 0.55 * lowAmmo);
    }
  }
  /** Mechanische geluiden (gesynthetiseerde bank). */
  mech(type, gain = 1) {
    if (!this.ready) return;
    const name = this.bank[type] ? type : 'selector', t = this.ctx.currentTime, out = this.bus(0, 0.08 + this.indoor * 0.1);
    const W = G.weapons?.cur, id = W?.id, rate = (RL_RATE[id] ?? 1) * rand(0.97, 1.03);
    let synth = 0.8;
    // echte opname-laag voor magazijn-wissels van magazijngevoede wapens; de synthese blijft eronder voor gewicht/variatie
    if ((type === 'magOut' || type === 'magIn') && this.buf.rl_magin_a && W && (W.d.kind === 'gun' || W.d.kind === 'bolt')) {
      const eq = { low: id === 'pistol' ? -5 : id === 'lmg' ? 3 : 1, high: rand(-2.5, 1) };
      if (type === 'magOut') { this.sample('rl_release_a', out, t, 0.5 * gain, rate, eq); this.sample('rl_magout_a', out, t, 0.9 * gain, rate, eq, 0.02); this.play('magRattle', out, t + 0.05, 0.5 * gain); }
      else { this.sample('rl_magin_a', out, t, 1.0 * gain, rate, eq, 0, 0.085); this.play('magRattle', out, t + 0.07, 0.35 * gain, 1.1); }
      synth = 0.32;
    }
    if (type === 'magIn' || type === 'slideFwd' || type === 'boltFwd' || type === 'charge') this.play('impactThunk', out, t + (type === 'charge' ? 0.19 : type === 'magIn' ? 0.06 : 0.03), 0.35 * gain); // laag "gewicht" van het geweer zelf
    this.play(name, out, t, synth * gain, type === 'cloth' ? rand(0.9, 1.1) : 1);
  }
  /** Geluid van een ander personage in de wereld (vijand): voetstap of magazijnwissel, met afstand, richting en vertraging. */
  worldFoley(type, pos, intensity = 1, surface = 'concrete') {
    if (!this.ready) return;
    const d = pos.distanceTo(G.camera.position), max = type === 'step' ? 32 : 40; if (d > max) return;
    const out = this.bus(d, 0.25, pos), t = this.ctx.currentTime + d / 343, g = Math.pow(1 - d / max, 1.5) * intensity;
    if (type === 'step') { const n = 'step_' + (this.bank['step_' + surface] ? surface : 'concrete'); this.play(n, out, t, 0.55 * g, rand(0.85, 1.0)); this.play('cloth', out, t, 0.12 * g, rand(0.9, 1.1)); return; }
    if (this.buf.rl_magin_a && (type === 'magIn' || type === 'magOut')) this.sample(type === 'magIn' ? 'rl_magin_a' : 'rl_magout_a', out, t, 0.9 * g, rand(0.95, 1.05), { high: -3 }, 0, type === 'magIn' ? 0.085 : 0);
    this.play(type, out, t, 0.4 * g);
  }
  /** Voetstap per ondergrond. */
  step(surface, intensity = 1) {
    if (!this.ready) return;
    const name = 'step_' + (this.bank['step_' + surface] ? surface : 'concrete');
    this.play(name, this.bus(0, 0.06), this.ctx.currentTime, 0.45 * intensity, rand(0.92, 1.06) * (intensity > 1.2 ? 0.9 : 1));
  }
  /** Inslaggeluid per materiaal (met afstand, positie, geluidsvertraging). */
  impact(mat, dist, strength = 1, pos = null) {
    if (!this.ready) return;
    const map = { concrete: 'concrete', steel: 'steel', wood: 'wood', glass: 'glass', flesh: 'flesh', sand: 'sand', dirt: 'sand', drywall: 'drywall', cardboard: 'drywall', rubber: 'rubber', plastic: 'rubber' };
    const out = this.bus(dist, mat === 'steel' ? 0.35 : 0.22, pos, mat === 'steel' ? 0.3 : 0.1), t = this.ctx.currentTime + this.delayFor(dist);
    this.play('imp_' + (map[mat] || 'concrete'), out, t, 0.75 * Math.min(1.6, strength), mat === 'steel' ? 1 : rand(0.9, 1.1));
  }
  ricochet(dist, pos = null) { if (!this.ready) return; this.play('ricochet', this.bus(dist, 0.25, pos), this.ctx.currentTime + this.delayFor(dist), 0.5); }
  /** Supersonische kogel vlakbij: scherpe "crack" + zoef. */
  flyby(pos = null) { if (!this.ready) return; this.play('flyby', this.bus(0, 0.1, pos), this.ctx.currentTime, 0.6); }
  hitmarker(head) { if (!this.ready) return; this.play(head ? 'hit_head' : 'hit_body', this.bus(0, 0), this.ctx.currentTime, head ? 0.45 : 0.35); }
  /** Hulzen die stuiteren — messing tinkelt, hagelpatronen ploffen; zachte ondergrond dempt. */
  casing(size, surface, v, pos = null) {
    if (!this.ready) return;
    const soft = surface === 'sand' ? 0.25 : surface === 'wood' ? 0.6 : 1, g = clamp(v / 4, 0.05, 0.3) * soft;
    const out = this.bus(2, 0.04, pos);
    if (soft < 1) { const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = soft < 0.5 ? 1800 : 4500; lp.connect(out); this.play('case_' + (size === 'shell' ? 'shell' : size === 'large' ? 'large' : 'small'), lp, this.ctx.currentTime, g); return; }
    this.play('case_' + (size === 'shell' ? 'shell' : size === 'large' ? 'large' : 'small'), out, this.ctx.currentTime, g);
  }
  /** Objecten die ergens tegenaan komen: zwaarder = lager. */
  thud(mass, v, surface, dist, pos = null) {
    if (!this.ready) return;
    const g = clamp(v * Math.sqrt(mass) / 25, 0.02, 0.7), name = surface === 'steel' ? 'thud_metal' : surface === 'wood' || surface === 'plastic' ? 'thud_wood' : surface === 'glass' ? 'thud_glass' : 'thud_generic';
    this.play(name, this.bus(dist, 0.15, pos), this.ctx.currentTime + this.delayFor(dist), g, clamp(1.6 / Math.pow(mass + 0.3, 0.25), 0.5, 2));
  }
  /** Explosie: echte opname zwaar omlaag gepitcht (dreun) + crack + sub + vallend puin; met echo's en geluidsvertraging. */
  explosion(dist, size = 1, pos = null) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + this.delayFor(dist), near = clamp(1 - dist / 90, 0.12, 1);
    const out = this.bus(dist * 0.5, 0.7, pos, 0.9);
    if (this.loaded) {
      this.sample('rifle_far', out, t, 1.5 * size * (0.4 + near * 0.6), rand(0.38, 0.46), { low: 9, high: -8 });
      this.sample('rifle_distant', out, t + 0.01, 1.0 * size, rand(0.42, 0.5), { low: 6, high: -4 });
      this.sample('rifle_close', out, t, 0.9 * near * near * size, rand(0.55, 0.62), { low: 4, high: -2 });
    } else this.play('boomCrack', out, t, 1.2 * near, 0.6);
    this.play('sub', this.bus(dist * 0.3, 0), t, 1.6 * near * size, 0.55);
    this.play('debris', this.bus(dist, 0.3, pos), t + 0.12, 0.5 * near * size);
  }
  /** Flashbang-oorsuizen (en alles even gedempt). */
  tinnitus(amount) {
    if (!this.ready) return; const ctx = this.ctx, t = ctx.currentTime, out = this.bus(0, 0);
    const o = ctx.createOscillator(); o.frequency.value = 3800 + rand(-200, 200); const g = ctx.createGain();
    g.gain.setValueAtTime(0.1 * amount, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 4 * amount + 0.5);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 5);
    this.master.gain.cancelScheduledValues(t); this.master.gain.setValueAtTime(settings.volume * (1 - 0.8 * amount), t); this.master.gain.linearRampToValueAtTime(settings.volume, t + 3.5 * amount + 0.3);
  }
  /** Brand: knetterend vuur (korrels + laag geruis), loopt dur seconden. */
  fireLoop(dist, dur, pos = null) {
    if (!this.ready) return; const ctx = this.ctx, out = this.bus(dist, 0.1, pos), t = ctx.currentTime;
    const src = ctx.createBufferSource(), n = Math.ceil(SR * 2), b = ctx.createBuffer(1, n, SR), x = b.getChannelData(0);
    burst(x, 0, 2, 0.25, { type: 'lp', f: 500, attack: 0.00001, curve: 0.01, rough: 0.8 }); grains(x, 0, 2, 50, 800, 4000, 0.15, 0.004, 1);
    src.buffer = b; src.loop = true; const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.6, t + 0.3); g.gain.setValueAtTime(0.6, t + dur - 0.8); g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(g); g.connect(out); src.start(t); src.stop(t + dur + 0.1);
  }
  /** Per frame (vanuit de speler): binnen/buiten-mix en elke 0,25 s de echo-geometrie. */
  updateEnv(indoor) {
    if (!this.ready) return; this.indoor = indoor;
    this.revInG.gain.value = 0.75 * indoor; this.revOutG.gain.value = 0.55 * (1 - indoor) + 0.08;
    const now = this.ctx.currentTime;
    if (now - this.echoT > 0.25) { this.echoT = now; this.updateEcho(); }
    // echo-richtingen relatief aan waar je kijkt
    const fw = new THREE.Vector3(); G.camera.getWorldDirection(fw); const yaw = Math.atan2(fw.x, fw.z);
    for (const tp of this.taps) tp.pan.pan.setTargetAtTime(clamp(-Math.sin(tp.ang - yaw), -1, 1) * 0.9, now, 0.05);
  }
}
