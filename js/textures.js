// textures.js — procedurele prototype-/grid-texturen (1 tegel = 1 meter) en materiaaltexturen.
import * as THREE from 'three';

const cache = {};
function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function finish(c, repeat = true) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function noise(ctx, w, h, amt, alpha = 0.08) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
}

/** Dev-texture: basiskleur, 1 m rand, 0,25 m sub-lijnen en een kleine maatlabel. */
export function gridTex(base, line, label = true) {
  const key = 'g' + base + line + label; if (cache[key]) return cache[key];
  const s = 256, c = canvas(s), x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, s, s);
  x.strokeStyle = line; x.globalAlpha = 0.35; x.lineWidth = 2;
  for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(i * s / 4, 0); x.lineTo(i * s / 4, s); x.moveTo(0, i * s / 4); x.lineTo(s, i * s / 4); x.stroke(); }
  x.globalAlpha = 0.9; x.lineWidth = 6; x.strokeRect(0, 0, s, s);
  if (label) { x.globalAlpha = 0.55; x.fillStyle = line; x.font = 'bold 22px monospace'; x.fillText('1m', 10, 30); }
  noise(x, s, s, 10);
  return (cache[key] = finish(c));
}
export function woodTex() {
  if (cache.wood) return cache.wood;
  const s = 256, c = canvas(s), x = c.getContext('2d');
  for (let i = 0; i < 4; i++) {
    x.fillStyle = `hsl(${28 + Math.random() * 6},${45 + Math.random() * 10}%,${36 + Math.random() * 10}%)`; x.fillRect(0, i * 64, s, 64);
    x.strokeStyle = 'rgba(40,20,5,0.35)'; x.lineWidth = 1;
    for (let k = 0; k < 14; k++) { x.beginPath(); const y = i * 64 + Math.random() * 64; x.moveTo(0, y); x.bezierCurveTo(80, y + Math.random() * 6 - 3, 170, y + Math.random() * 6 - 3, s, y); x.stroke(); }
    x.fillStyle = 'rgba(20,10,0,0.6)'; x.fillRect(0, i * 64, s, 2);
  }
  noise(x, s, s, 18); return (cache.wood = finish(c));
}
export function concreteTex() {
  if (cache.concrete) return cache.concrete;
  const s = 256, c = canvas(s), x = c.getContext('2d'); x.fillStyle = '#8f8e89'; x.fillRect(0, 0, s, s);
  for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '40,40,40' : '200,200,195'},${Math.random() * 0.12})`; x.beginPath(); x.arc(Math.random() * s, Math.random() * s, Math.random() * 6, 0, 7); x.fill(); }
  noise(x, s, s, 30); return (cache.concrete = finish(c));
}
export function steelTex() {
  if (cache.steel) return cache.steel;
  const s = 256, c = canvas(s), x = c.getContext('2d'); x.fillStyle = '#6a7077'; x.fillRect(0, 0, s, s);
  for (let i = 0; i < 400; i++) { x.strokeStyle = `rgba(255,255,255,${Math.random() * 0.06})`; const y = Math.random() * s; x.beginPath(); x.moveTo(0, y); x.lineTo(s, y + Math.random() * 2); x.stroke(); }
  x.strokeStyle = 'rgba(0,0,0,0.4)'; x.lineWidth = 3; x.strokeRect(0, 0, s, s);
  noise(x, s, s, 12); return (cache.steel = finish(c));
}
export function sandbagTex() {
  if (cache.sand) return cache.sand;
  const s = 256, c = canvas(s), x = c.getContext('2d'); x.fillStyle = '#a89064'; x.fillRect(0, 0, s, s);
  for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) {
    const ox = (k + (r % 2) * 0.5) * 100 - 30, oy = r * 64;
    const g = x.createRadialGradient(ox + 50, oy + 32, 5, ox + 50, oy + 32, 60); g.addColorStop(0, '#c4ab7c'); g.addColorStop(1, '#7e6a45');
    x.fillStyle = g; x.beginPath(); x.ellipse(ox + 50, oy + 32, 50, 30, 0, 0, 7); x.fill();
  }
  noise(x, s, s, 25); return (cache.sand = finish(c));
}
export function drywallTex() {
  if (cache.dry) return cache.dry;
  const s = 128, c = canvas(s), x = c.getContext('2d'); x.fillStyle = '#e4e1d8'; x.fillRect(0, 0, s, s); noise(x, s, s, 10);
  return (cache.dry = finish(c));
}
export function crateTex() {
  if (cache.crate) return cache.crate;
  const s = 256, c = canvas(s), x = c.getContext('2d'); x.drawImage(woodTex().image, 0, 0);
  x.strokeStyle = '#4a3018'; x.lineWidth = 22; x.strokeRect(11, 11, s - 22, s - 22);
  x.beginPath(); x.moveTo(20, 20); x.lineTo(s - 20, s - 20); x.stroke();
  return (cache.crate = finish(c, false));
}
export function barrelTex(color, stripe) {
  const key = 'b' + color + stripe; if (cache[key]) return cache[key];
  const s = 256, c = canvas(s), x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, s, s);
  x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(0, 60, s, 8); x.fillRect(0, 188, s, 8);
  if (stripe) { x.fillStyle = stripe; x.fillRect(0, 110, s, 36); x.fillStyle = '#111'; x.font = 'bold 26px sans-serif'; x.fillText('⚠ EXPLOSIEF', 20, 138); }
  noise(x, s, s, 20); return (cache[key] = finish(c, false));
}
/** Afstandsbord. */
export function signTex(text, sub = '') {
  const c = canvas(256, 128), x = c.getContext('2d');
  x.fillStyle = '#f2c230'; x.fillRect(0, 0, 256, 128); x.fillStyle = '#111'; x.fillRect(6, 6, 244, 116); x.fillStyle = '#f2c230'; x.fillRect(12, 12, 232, 104);
  x.fillStyle = '#111'; x.textAlign = 'center'; x.font = 'bold 64px monospace'; x.fillText(text, 128, sub ? 74 : 88);
  if (sub) { x.font = 'bold 22px monospace'; x.fillText(sub, 128, 104); }
  return finish(c, false);
}
export function labelTex(text, bg = '#222', fg = '#fff') {
  const c = canvas(512, 96), x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, 512, 96);
  x.fillStyle = fg; x.textAlign = 'center'; x.font = 'bold 44px sans-serif'; x.fillText(text, 256, 64); return finish(c, false);
}
/** Kogelgat-decal (alpha) per materiaaltype. */
export function holeTex(kind) {
  const key = 'h' + kind; if (cache[key]) return cache[key];
  const s = 64, c = canvas(s), x = c.getContext('2d'); x.translate(32, 32);
  if (kind === 'glass') {
    x.strokeStyle = 'rgba(255,255,255,0.8)'; x.lineWidth = 1;
    for (let i = 0; i < 14; i++) { const a = Math.random() * 7; x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.cos(a) * 30, Math.sin(a) * 30); x.stroke(); }
    for (let r = 8; r < 30; r += 8) { x.beginPath(); x.arc(0, 0, r + Math.random() * 3, 0, 7); x.stroke(); }
    x.fillStyle = 'rgba(20,20,20,0.9)'; x.beginPath(); x.arc(0, 0, 3, 0, 7); x.fill();
  } else {
    const ring = { steel: 'rgba(200,190,170,0.9)', wood: 'rgba(200,160,100,0.7)', drywall: 'rgba(250,250,245,0.8)', concrete: 'rgba(170,170,165,0.8)' }[kind] || 'rgba(60,50,40,0.6)';
    const g = x.createRadialGradient(0, 0, 2, 0, 0, 22); g.addColorStop(0, ring); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, 22, 0, 7); x.fill();
    x.fillStyle = 'rgba(8,8,8,0.95)'; x.beginPath();
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, r = (kind === 'steel' ? 5 : 6) + Math.random() * 3; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return (cache[key] = t);
}
export function softDot() {
  if (cache.dot) return cache.dot;
  const s = 64, c = canvas(s), x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, s, s); const t = new THREE.CanvasTexture(c); return (cache.dot = t);
}
export function flashTex() {
  if (cache.flash) return cache.flash;
  const s = 128, c = canvas(s), x = c.getContext('2d'); x.translate(64, 64);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 60); g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(0.25, 'rgba(255,190,90,0.9)'); g.addColorStop(1, 'rgba(255,100,20,0)');
  x.fillStyle = g;
  for (let i = 0; i < 6; i++) { x.rotate(Math.PI / 3); x.beginPath(); x.moveTo(-8, 0); x.lineTo(0, -62); x.lineTo(8, 0); x.fill(); }
  x.beginPath(); x.arc(0, 0, 26, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); return (cache.flash = t);
}

/** BoxGeometry met UV's in meters, zodat 1 tegel altijd 1 meter is (schaal direct leesbaar). */
export function meterBox(w, h, d, scale = 1) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const su = ax > 0.5 ? d : w, sv = ay > 0.5 ? d : h;
    uv.setXY(i, uv.getX(i) * su * scale, uv.getY(i) * sv * scale);
  }
  return g;
}

/** Rookwolk-textuur: veel kleine, overlappende zachte bolletjes met ruis → pluizige, onregelmatige rand (geen "bol"). */
export function smokeTex() {
  if (cache.smoke) return cache.smoke;
  const s = 128, c = canvas(s), x = c.getContext('2d');
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * 6.283, r = Math.pow(Math.random(), 0.7) * 34, px = 64 + Math.cos(a) * r, py = 64 + Math.sin(a) * r, rr = 10 + Math.random() * 22;
    const g = x.createRadialGradient(px, py, 0, px, py, rr); const al = 0.10 + Math.random() * 0.12;
    g.addColorStop(0, `rgba(255,255,255,${al})`); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, s, s);
  }
  // fijne ruis + zachte randafval zodat de sprite nooit een harde rand heeft
  const id = x.getImageData(0, 0, s, s), d = id.data;
  for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) {
    const k = (yy * s + xx) * 4, dist = Math.hypot(xx - 64, yy - 64) / 64, edge = Math.max(0, 1 - dist * dist);
    d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = Math.min(255, d[k + 3] * edge * (0.8 + Math.random() * 0.4) * 1.6);
  }
  x.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c); return (cache.smoke = t);
}
/** Vuur/vuurbal-textuur: heet wit centrum, oranje turbulente rand. */
export function fireTex() {
  if (cache.fire) return cache.fire;
  const s = 128, c = canvas(s), x = c.getContext('2d');
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * 6.283, r = Math.random() * 26, px = 64 + Math.cos(a) * r, py = 64 + Math.sin(a) * r, rr = 12 + Math.random() * 26;
    const g = x.createRadialGradient(px, py, 0, px, py, rr);
    g.addColorStop(0, 'rgba(255,240,200,0.35)'); g.addColorStop(0.5, 'rgba(255,140,40,0.18)'); g.addColorStop(1, 'rgba(255,60,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, s, s);
  }
  const t = new THREE.CanvasTexture(c); return (cache.fire = t);
}
