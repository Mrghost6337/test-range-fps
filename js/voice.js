// voice.js — tegenstanders die roepen en schreeuwen.
//   Callouts: Nederlandse zinnen via de spraaksynthese van de browser (Web Speech API). Kwaliteit en stem hangen
//   af van wat het besturingssysteem/de browser aan stemmen heeft; zonder Nederlandse stem kiezen we de beste
//   beschikbare. Spraaksynthese kan niet ruimtelijk gepand worden: alleen volume + ondertitel volgen de afstand.
//   Pijngeluiden: live formant-synthese (glottale zaagtand + ruis door drie formantfilters, toonhoogtecurve,
//   jitter en vervorming) — kreunen, grommen, schreeuwen, reutelen — wél ruimtelijk via de audio-bus.
import { G, clamp, rand, settings } from './core.js';

const LINES = {
  alert: ['Wat was dat?', 'Hé! Ik hoorde iets!', 'Daar beweegt wat!', 'Stil... hoor je dat?'],
  contact: ['Contact!', 'Daar is hij!', 'Vijand gespot!', 'Contact, vuur, vuur!', 'Ik zie hem!'],
  cover: ['Dekking!', 'Ik zoek dekking!', 'Dek me!', 'Terug, terug!'],
  reload: ['Herladen!', 'Magazijn leeg! Dek me!', 'Ik herlaad!'],
  hit: ['Ik ben geraakt!', 'Aah! Geraakt!', 'Verdomme, ik ben geraakt!'],
  hitLeg: ['Mijn been! Mijn been!', 'Aah, mijn been!'],
  hitArm: ['Mijn arm!', 'Ik kan mijn arm niet bewegen!'],
  dying: ['Help me... ik bloed...', 'Hospik! Hospik!', 'Ik bloed dood... help...', 'Mama...'],
  mandown: ['Man neer!', 'Ze hebben hem!', 'We zijn er een kwijt!', 'Nee! Man neer!'],
  search: ['Waar is hij gebleven?', 'Uitwaaieren! Zoek hem!', 'Hij is hier ergens.'],
  lost: ['Kwijt. Blijf alert.', 'Ik zie hem niet meer.'],
  friendly: ['Au! Wat doe je?!', 'Niet schieten! Ik hoor bij jullie!', 'Hé! Kijk uit waar je schiet!', 'Staakt het vuren! Eigen volk!', 'Ben je gek geworden?!'],
};
// vocaal-formanten (Hz) en bandbreedtes
const VOWEL = { a: [800, 1250, 2650], o: [520, 900, 2450], u: [380, 780, 2300], e: [560, 1750, 2550], ah: [700, 1150, 2600] };

export class Voice {
  constructor() {
    this.busy = 0; this.queue = null; this.last = {}; this.voices = []; this.enabled = true;
    const synth = window.speechSynthesis;
    if (synth) { const load = () => { this.voices = synth.getVoices(); }; load(); synth.addEventListener?.('voiceschanged', load); }
    this.sub = document.getElementById('subs');
    G.voice = this;
  }
  /** Beste stem: Nederlands (mannelijk indien herkenbaar), anders Vlaams, anders standaard. */
  pickVoice(seed) {
    const v = this.voices, nl = v.filter((x) => /^nl/i.test(x.lang));
    const male = nl.filter((x) => /male|man|frank|maarten|xander|willem|daan|arnaud|colette?/i.test(x.name) && !/female/i.test(x.name));
    const pool = male.length ? male : nl.length ? nl : v;
    return pool.length ? pool[seed % pool.length] : null;
  }
  /** Laat vijand e een regel roepen. kind = sleutel uit LINES. prio: hogere prio onderbreekt. */
  say(e, kind, prio = 1) {
    if (!this.enabled || !e || !LINES[kind]) return;
    const now = G.time, cam = G.camera.position, d = e.pos.distanceTo(cam);
    if (d > 70 || now - (e.lastSay || -9) < 2.5) return;
    if (now - (this.last[kind] || -9) < (kind === 'contact' ? 4 : 2.5)) return; // niet iedereen tegelijk hetzelfde
    if (now < this.busy && prio <= this.prio) return;
    const L = LINES[kind]; let txt = L[(Math.random() * L.length) | 0];
    if (txt === e.lastLine) txt = L[(L.indexOf(txt) + 1) % L.length];
    e.lastSay = now; e.lastLine = txt; this.last[kind] = now; this.prio = prio;
    const vol = clamp(1.15 - d / 55, 0.08, 1);
    this.subtitle(txt, d, kind);
    const synth = window.speechSynthesis;
    if (synth && typeof SpeechSynthesisUtterance !== 'undefined' && G.audio?.ready) {
      try {
        if (prio > 1 || synth.speaking) synth.cancel();
        const u = new SpeechSynthesisUtterance(txt), vo = this.pickVoice(e.id || 0);
        if (vo) { u.voice = vo; u.lang = vo.lang; } else u.lang = 'nl-NL';
        e.vp ??= rand(0.55, 0.95); // persoonlijke toonhoogte
        const shout = kind === 'contact' || kind === 'cover' || kind === 'reload' || kind === 'mandown' || kind === 'hitLeg';
        u.pitch = kind === 'dying' ? e.vp * 0.8 : e.vp * (shout ? 1.15 : 1);
        u.rate = kind === 'dying' ? 0.75 : shout ? rand(1.25, 1.45) : rand(1.05, 1.2);
        u.volume = clamp(vol * (settings.volume ?? 0.8) * 1.2, 0, 1);
        synth.speak(u);
      } catch { /* spraak niet beschikbaar */ }
    }
    this.busy = now + 0.35 + txt.length * 0.06;
  }
  subtitle(txt, d, kind) {
    const el = this.sub; if (!el) return;
    const row = document.createElement('div');
    row.textContent = `${kind === 'dying' ? '(zwak) ' : ''}Vijand${d > 35 ? ' (ver)' : ''}: “${txt}”`;
    row.style.opacity = clamp(1.2 - d / 70, 0.45, 1);
    el.appendChild(row); while (el.children.length > 3) el.firstChild.remove();
    setTimeout(() => row.remove(), 3200);
  }

  // ---------------------------------------------------------------- pijn: formant-synthese
  /** kind: 'grunt' (korte treffer), 'scream' (zware treffer), 'moan' (stervend), 'death' (laatste adem), 'choke' (gorgelen). */
  pain(e, kind = 'grunt', k = 1) {
    const A = G.audio; if (!A?.ready || !e) return;
    const now = G.time; if (kind !== 'death' && now - (e.lastPain || -9) < (kind === 'moan' ? 2.5 : 0.35)) return; e.lastPain = now;
    const pos = e.h?.parts?.head?.g?.position || e.pos, d = pos.distanceTo(G.camera.position); if (d > 80) return;
    const ctx = A.ctx, t0 = ctx.currentTime + d / 343, out = A.bus(d, 0.3, pos, d > 20 ? 0.15 : 0);
    e.vp ??= rand(0.55, 0.95);
    const base = 95 + e.vp * 60; // grondtoon van deze man (Hz)
    const P = {
      grunt: { dur: rand(0.22, 0.38), f: [1.3, 1.5, 0.9], vow: 'u', gain: 0.55, breath: 0.25, rough: 0.35 },
      scream: { dur: rand(0.8, 1.3), f: [2.2, 3.1, 2.4], vow: Math.random() < 0.5 ? 'a' : 'ah', gain: 0.75, breath: 0.2, rough: 0.6 },
      moan: { dur: rand(1.2, 1.9), f: [1.15, 1.25, 0.8], vow: Math.random() < 0.5 ? 'o' : 'u', gain: 0.32, breath: 0.55, rough: 0.2 },
      death: { dur: rand(0.5, 0.8), f: [1.6, 1.2, 0.55], vow: 'ah', gain: 0.5, breath: 0.5, rough: 0.5 },
      choke: { dur: rand(0.6, 0.9), f: [1.0, 0.9, 0.7], vow: 'o', gain: 0.35, breath: 0.7, rough: 0.8 },
    }[kind];
    const dur = P.dur, end = t0 + dur;
    // glottale bron: zaagtand + licht gedetuneerde tweede, toonhoogte volgt een curve met jitter
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(); o1.type = 'sawtooth'; o2.type = 'sawtooth';
    const f0 = base * P.f[0], f1 = base * P.f[1], f2 = base * P.f[2];
    for (const o of [o1, o2]) {
      o.frequency.setValueAtTime(f0, t0); o.frequency.linearRampToValueAtTime(f1, t0 + dur * 0.3); o.frequency.exponentialRampToValueAtTime(Math.max(40, f2), end);
    }
    o2.detune.value = rand(8, 18);
    const vib = ctx.createOscillator(), vibG = ctx.createGain(); vib.frequency.value = rand(5, 9); vibG.gain.value = base * (kind === 'scream' ? 0.08 : 0.04);
    vib.connect(vibG); vibG.connect(o1.frequency); vibG.connect(o2.frequency);
    // ruwheid: wave shaper (stembandspanning)
    const sh = ctx.createWaveShaper(), curve = new Float32Array(1024), dr = 1 + P.rough * 6;
    for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * dr) / Math.tanh(dr); } sh.curve = curve;
    const src = ctx.createGain(); src.gain.value = 0.5; o1.connect(src); o2.connect(src); src.connect(sh);
    // adem/ruis
    const nb = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * (dur + 0.1)), ctx.sampleRate), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * (kind === 'choke' ? (Math.sin(i / ctx.sampleRate * 2 * Math.PI * 22) > 0.2 ? 1 : 0.25) : 1);
    const ns = ctx.createBufferSource(); ns.buffer = nb; const nG = ctx.createGain(); nG.gain.value = P.breath; ns.connect(nG);
    // formantfilters (parallel), klinker schuift licht tijdens het geluid
    const V = VOWEL[P.vow], mix = ctx.createGain(), env = ctx.createGain();
    V.forEach((F, i) => {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = [6, 9, 12][i];
      bp.frequency.setValueAtTime(F * (kind === 'scream' ? 1.12 : 1), t0); bp.frequency.linearRampToValueAtTime(F * (kind === 'death' ? 0.75 : 0.92), end);
      const g = ctx.createGain(); g.gain.value = [1, 0.55, 0.22][i] * (i === 0 ? 1.4 : 1);
      sh.connect(bp); nG.connect(bp); bp.connect(g); g.connect(mix);
    });
    // envelope: snelle aanzet, schreeuw houdt aan, kreun zwelt
    const G0 = P.gain * clamp(k, 0.4, 1.4);
    env.gain.setValueAtTime(0.0001, t0);
    if (kind === 'moan') { env.gain.linearRampToValueAtTime(G0, t0 + dur * 0.35); env.gain.linearRampToValueAtTime(G0 * 0.6, t0 + dur * 0.7); }
    else { env.gain.linearRampToValueAtTime(G0, t0 + 0.025); env.gain.setValueAtTime(G0 * (kind === 'scream' ? 0.95 : 0.7), t0 + dur * (kind === 'scream' ? 0.7 : 0.35)); }
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 90;
    mix.connect(env); env.connect(hp); hp.connect(out);
    for (const n of [o1, o2, vib, ns]) { n.start(t0); n.stop(end + 0.05); }
  }
}
