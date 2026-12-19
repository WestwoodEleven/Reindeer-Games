/* Reindeer Games keepsakes: the "Rudolph's Journey" poster, each family's season card,
   the photo book (PDF), the steal log and "Download everything".
   Loaded only when someone opens a keepsake. It uses the main page's own helpers
   (compute, homeById, hpos, needUrl, openSheet, toast…), so it lives next to index.html. */
(() => {
'use strict';
const K = window.RGK = {};
const RED = '#B3122E', DRED = '#8E0F24', GRN = '#1D5C3A', INK = '#2B1A12', CREAM = '#F7F0E1', GOLD = '#F2C14E', FOIL = '#F2D58A', MUTED = '#4E3C31', LINE = '#DCCCAF';
const F = {
  d: s => `${s}px Bungee, "Arial Black", Impact, sans-serif`,
  b: (s, w = 500) => `${w} ${s}px Karla, system-ui, -apple-system, "Segoe UI", sans-serif`,
  m: (s, w = 600) => `${w} ${s}px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace`,
};
let photoFail = false; // set when photos couldn't be fetched (storage downloads not turned on)

/* ---------- small helpers ---------- */
const pad2 = n => String(n).padStart(2, '0');
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const word = n => WORDS[n] || String(n);
const Cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const famN = id => homeById(id)?.family || 'A family';
const theN = id => mid(famN(id));
const short = id => famN(id).replace(/^The\s+/, '');
const md = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const mdPad = t => { const d = new Date(t); return d.toLocaleDateString('en-US', { month: 'short' }) + ' ' + pad2(d.getDate()); };
const longWhen = t => { const d = new Date(t); return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
const listAnd = a => a.length <= 1 ? (a[0] || '') : a.length === 2 ? `${a[0]} and ${a[1]}` : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
const plural = (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;
const hold = ms => { const m = Math.round(ms / 6e4); if (m < 60) return `${m} min`; const h = Math.floor(m / 60); if (h < 24) return m % 60 ? `${h} hr ${m % 60} min` : `${h} hr`; const d = Math.floor(h / 24); return `${d} day${d > 1 ? 's' : ''}${h % 24 ? ` ${h % 24} hr` : ''}`; };
const clean = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
const snip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const extOf = p => { const m = /\.([a-z0-9]{2,5})$/i.exec(p || ''); return m ? m[1].toLowerCase() : 'jpg'; };
const reacts = o => Object.entries(reactTally(o)).map(([em, v]) => [em, v.n]).sort((a, b) => b[1] - a[1]);
const reactN = o => reacts(o).reduce((s, r) => s + r[1], 0);
const isPhone = /iPhone|iPad|Android/i.test(navigator.userAgent);

/* ---------- the season, in numbers ---------- */
function season() {
  const C = compute(), vs = viewSeason();
  const steals = C.vis.filter(e => e.kind === 'steal');
  const start = C.vis.find(e => e.kind === 'start') || null;
  // Same counting as the leaderboard: an unlogged move counts as a steal for the house he turned up at.
  const T = tally(C), took = new Map(Object.entries(T.took)), lost = new Map(Object.entries(T.lost));
  const rank = [...took].sort((a, b) => b[1] - a[1]);
  // The two big trophies, same as the Trophy Room (fin = Grand Prize).
  const W = wins(C), top = W.top, winners = W.most, fin = W.final, finalSet = W.finalSet, treat = W.treat, creator = W.creator;
  const media = galleryList(C).slice().reverse(); // oldest first
  // Honorable mentions: Tastiest Treats and Content Creator (picked winners) first, then the fun ones if switched on.
  const picks = [[treat, '🍪', 'Tastiest Treats'], [creator, '🎬', 'Content Creator']].filter(([t]) => t && t.id)
    .map(([t, em, title]) => ({ em, title, ids: [t.id], val: HOWTXT[t.how] || '', pick: true }));
  const sup = [...picks, ...(((supCompute(C) || {}).out) || [])], hm = sup.length > 0;
  const times = C.vis.map(e => +new Date(e.at)).filter(Boolean);
  const gs = gameStart() || (times.length ? Math.min(...times) : Date.now());
  const ge = gameEnd() || (times.length ? Math.max(...times) : Date.now());
  const posts = D().posts.filter(p => !postGone(p.id) && String(p.season || yearOf(p.at)) === vs);
  return { C, vs, steals, start, took, lost, rank, top, winners, fin, finalSet, treat, creator, hm, media, sup, gs, ge, posts, homes: D().homes };
}
function datesTxt(S_) {
  const a = new Date(S_.gs), b = new Date(S_.ge), mon = d => d.toLocaleDateString('en-US', { month: 'short' });
  return a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()
    ? `${mon(a)} ${a.getDate()}–${b.getDate()}, ${b.getFullYear()}`
    : `${md(a)} – ${md(b)}, ${b.getFullYear()}`;
}
const days = S_ => Math.max(1, Math.round((S_.ge - S_.gs) / 864e5));
function champsTxt(S_) {
  const w = S_.winners;
  if (!w.length) return '';
  if (w.length === 1) return famN(w[0]);
  if (w.length === 2) return `${famN(w[0])} & ${theN(w[1])}`;
  return `A ${w.length}-way tie`;
}
// The two big trophies, in order: [emoji, LABEL, winner name, short line].
const HOWTXT = { vote: 'By neighborhood vote', committee: 'Rudolph Committee pick', judge: 'Picked by guest judges' };
function trophies(S_) {
  return [
    ['🏁', 'GRAND PRIZE', S_.fin ? famN(S_.fin) : 'TBD', S_.fin ? 'Had Rudolph when time was called' : 'To be announced'],
    ['🏆', 'MOST STEALS', champsTxt(S_) || 'Nobody', S_.top ? `${plural(S_.top, 'steal')}${S_.winners.length > 1 ? ' each' : ''}` : 'No steals were logged'],
  ];
}
// Places after the winners, e.g. "2. The Pruitts" and "3. Seven families tied".
function standLines(S_, max) {
  const out = []; let place = 1;
  for (const c of [...new Set(S_.rank.map(r => r[1]))]) {
    const ids = S_.rank.filter(r => r[1] === c).map(r => r[0]);
    if (c !== S_.top) out.push({ place, ids, c, txt: ids.length === 1 ? `${place}. ${famN(ids[0])}` : `${place}. ${Cap(word(ids.length))} families tied` });
    place += ids.length;
  }
  return max ? out.slice(0, max) : out;
}
const statsLine = S_ => [plural(S_.steals.length, 'steal'), plural(S_.homes.length, 'family', 'families'), plural(days(S_), 'day'), `${S_.media.length} photos & videos`].join(' · ');
const supTxt = x => `${x.em} ${x.title}`;
function stealWho(e) {
  if (e.kind === 'start') return `Game start – ${short(e.to)}`;
  if (e.from && e.to) return `${short(e.to)} from the ${short(e.from)}`;
  if (e.to) return short(e.to);
  return `Someone from the ${short(e.from)}`;
}
function stealTitle(e) {
  if (e.from && e.to) return `${famN(e.to)} take Rudolph from ${theN(e.from)}`;
  if (e.from) return `Someone takes Rudolph from ${theN(e.from)}`;
  return `${famN(e.to)} take Rudolph`;
}

/* ---------- images ---------- */
function loadImg(src) { return new Promise(res => { if (!src) return res(null); const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
// Photo files live in Firebase Storage on another website, so they're downloaded first (this needs
// the storage's download setting, CORS) and then drawn from a local copy.
async function fetchBlob(u) {
  if (!u) return null;
  const url = /^https?:/.test(u) ? u + (u.includes('?') ? '&' : '?') + 'rgk=1' : u;
  try { const r = await fetch(url, { mode: 'cors' }); if (!r.ok) return null; return await r.blob(); }
  catch { if (/^https?:/.test(u)) photoFail = true; return null; }
}
async function pathBlob(p) { if (!p) return null; const u = await needUrl(p, true); return fetchBlob(u); }
async function blobImg(b) { if (!b) return null; const u = URL.createObjectURL(b); const i = await loadImg(u); if (!i) URL.revokeObjectURL(u); return i; }
// The sharpest version that this browser can show (iPhone photos may be HEIC; videos use their thumbnail).
async function mediaImg(m, full = true) {
  const tries = full && m.type !== 'video' ? [m.assetId, m.thumbId] : [m.thumbId, m.type !== 'video' ? m.assetId : null];
  for (const p of tries) { if (!p) continue; const i = await blobImg(await pathBlob(p)); if (i) return i; }
  return null;
}
const drawable = m => m.type !== 'video' || !!m.thumbId;
let mapImg = null;
async function mapImage() { return mapImg || (mapImg = await loadImg(EB.light)); }

/* ---------- canvas helpers ---------- */
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
  r = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function box(ctx, x, y, w, h, r, fill, stroke, lw, shadow) {
  if (shadow) { ctx.fillStyle = INK; rr(ctx, x + shadow, y + shadow, w, h, r); ctx.fill(); }
  rr(ctx, x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
}
function fit(ctx, text, maxW, size, font, min = size * 0.45) {
  let s = size; ctx.font = font(s);
  while (s > min && ctx.measureText(text).width > maxW) { s -= 2; ctx.font = font(s); }
  return s;
}
function wrap(ctx, text, maxW, maxLines = 99) {
  const words = String(text || '').split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { const keep = lines.slice(0, maxLines); let last = keep[maxLines - 1]; while (last && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1); keep[maxLines - 1] = last.trimEnd() + '…'; return keep; }
  return lines;
}
function text(ctx, s, x, y, font, color, align = 'left', base = 'alphabetic') { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base; ctx.fillText(s, x, y); }
// Shrinks the text until it fits maxW, then draws it.
function fitText(ctx, s, x, y, maxW, size, font, color, align = 'left') { const z = fit(ctx, s, maxW, size, font); text(ctx, s, x, y, font(z), color, align); }
function cover(ctx, img, x, y, w, h) {
  const r = Math.max(w / img.width, h / img.height), sw = w / r, sh = h / r;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}
// The whole photo, never cropped. Any leftover space gets a soft, blurred copy of the photo behind it.
function contain(ctx, img, x, y, w, h) {
  const k = Math.min(w / img.width, h / img.height), dw = img.width * k, dh = img.height * k;
  if (w - dw < w * 0.04 && h - dh < h * 0.04) { cover(ctx, img, x, y, w, h); return; } // almost the same shape: just fill
  const t = document.createElement('canvas'), tw = 28, th = Math.max(1, Math.round(28 * h / w)); t.width = tw; t.height = th;
  const tc = t.getContext('2d'), r2 = Math.max(tw / img.width, th / img.height), sw = tw / r2, sh = th / r2;
  tc.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, tw, th);
  ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(t, x, y, w, h);
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(x, y, w, h); ctx.restore();
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}
function photoBox(ctx, img, x, y, w, h, r, border = INK, lw = 8) {
  ctx.save(); rr(ctx, x, y, w, h, r); ctx.clip();
  if (img) contain(ctx, img, x, y, w, h); else art(ctx, x, y, w, h);
  ctx.restore();
  if (border) { rr(ctx, x, y, w, h, r); ctx.lineWidth = lw; ctx.strokeStyle = border; ctx.stroke(); }
}
// Stand-in art when there's no photo: night sky, string lights and a reindeer.
function art(ctx, x, y, w, h) {
  const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#0d1838'); g.addColorStop(1, '#2b3f73');
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  const cols = ['#ff4d5e', '#ffd34d', '#4dd98a', '#5aa9ff'], n = 12;
  for (let i = 0; i < n; i++) { ctx.fillStyle = cols[i % 4]; ctx.beginPath(); ctx.arc(x + w * (i + 0.5) / n, y + h * 0.1 + Math.sin(i / n * Math.PI) * h * 0.04, Math.max(3, w / 90), 0, 7); ctx.fill(); }
  const s = Math.min(w, h) * 0.5; ctx.fillStyle = '#fff'; ctx.font = `${s}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🦌', x + w / 2, y + h * 0.58);
}
function zigzag(ctx, x, y, w, color, size) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x, y);
  for (let i = 0; i < w / size; i++) { ctx.lineTo(x + i * size + size / 2, y + size * 0.7); ctx.lineTo(x + (i + 1) * size, y); }
  ctx.lineTo(x + w, y); ctx.closePath(); ctx.fill();
}
function dots(ctx, w, h, gap, r, color) { ctx.fillStyle = color; for (let y = gap / 2; y < h; y += gap) for (let x = gap / 2; x < w; x += gap) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); } }
const toBlob = (c, type, q) => new Promise(res => c.toBlob(res, type, q));
async function logo(ctx, x, y, s) {
  const img = await loadImg('icons/icon-512.png');
  box(ctx, x, y, s, s, s * 0.22, CREAM);
  if (img) { ctx.save(); rr(ctx, x + s * 0.05, y + s * 0.05, s * 0.9, s * 0.9, s * 0.18); ctx.clip(); ctx.drawImage(img, x + s * 0.05, y + s * 0.05, s * 0.9, s * 0.9); ctx.restore(); }
}
async function fontsReady() {
  try { await Promise.race([Promise.all([F.d(40), F.b(40, 700), F.b(40, 500), F.m(40)].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 2500))]); } catch { /* fallback fonts */ }
}

/* ---------- Rudolph's trail on the Emerald Bay map ---------- */
const pos = id => { const h = homeById(id), p = h && hpos(h); return p ? [p.x * EB.w, p.y * EB.h] : null; };
function legs(C, only) {
  const out = [];
  C.items.forEach(it => {
    if (it.gap) out.push({ gap: true, a: it.from, b: it.to });
    else { const e = it.ev; if (e.kind === 'steal' && e.from && e.to) out.push({ n: C.num.get(e.id), a: e.from, b: e.to, id: e.id }); }
  });
  return only ? out.filter(l => l.id === only) : out;
}
async function drawMap(ctx, bx, { C, only = null, labels = true, allHomes = true, k = 1, start = null, fin = null, r = 0 }) {
  const img = await mapImage(), L = legs(C, only);
  const ids = new Set(); L.forEach(l => { ids.add(l.a); ids.add(l.b); }); if (start) ids.add(start); if (fin) ids.add(fin);
  const others = allHomes && !only ? D().homes.map(h => h.id).filter(id => !ids.has(id)) : [];
  const pts = [...ids, ...others].map(pos).filter(Boolean);
  let x0 = 0, y0 = 0, x1 = EB.w, y1 = EB.h;
  if (pts.length) { x0 = Math.min(...pts.map(p => p[0])); x1 = Math.max(...pts.map(p => p[0])); y0 = Math.min(...pts.map(p => p[1])); y1 = Math.max(...pts.map(p => p[1])); }
  const pad = Math.max(x1 - x0, y1 - y0, only ? 520 : 900) * 0.13; x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  let cw = x1 - x0, ch = y1 - y0; const want = bx.w / bx.h;
  if (cw / ch < want) { const nw = ch * want; x0 -= (nw - cw) / 2; cw = nw; } else { const nh = cw / want; y0 -= (nh - ch) / 2; ch = nh; }
  const mx = x0 + cw / 2, my = y0 + ch / 2; // keep the trail centered if the view has to shrink to fit the map
  if (cw > EB.w) { ch *= EB.w / cw; cw = EB.w; }
  if (ch > EB.h) { cw *= EB.h / ch; ch = EB.h; }
  x0 = Math.min(Math.max(0, mx - cw / 2), EB.w - cw); y0 = Math.min(Math.max(0, my - ch / 2), EB.h - ch);
  const s = bx.w / cw, u = bx.w / 1000 * k;
  const P = id => { const p = pos(id); return p ? [bx.x + (p[0] - x0) * s, bx.y + (p[1] - y0) * s] : null; };
  ctx.save(); rr(ctx, bx.x, bx.y, bx.w, bx.h, r); ctx.clip();
  ctx.fillStyle = '#fff'; ctx.fillRect(bx.x, bx.y, bx.w, bx.h);
  if (img) ctx.drawImage(img, x0, y0, cw, ch, bx.x, bx.y, bx.w, bx.h);
  ctx.fillStyle = 'rgba(247,240,225,.18)'; ctx.fillRect(bx.x, bx.y, bx.w, bx.h);
  const badges = [];
  ctx.lineCap = 'round';
  L.forEach(l => {
    const A = P(l.a), B = P(l.b); if (!A || !B) return;
    const dx = B[0] - A[0], dy = B[1] - A[1], d = Math.hypot(dx, dy) || 1, bow = 0.16 * d;
    const cx = (A[0] + B[0]) / 2 - dy / d * bow, cy = (A[1] + B[1]) / 2 + dx / d * bow;
    ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.quadraticCurveTo(cx, cy, B[0], B[1]);
    ctx.lineWidth = 6.5 * u; ctx.strokeStyle = l.gap ? INK : RED; ctx.setLineDash(l.gap ? [13 * u, 11 * u] : []); ctx.globalAlpha = 0.92; ctx.stroke();
    ctx.globalAlpha = 1; ctx.setLineDash([]);
    badges.push({ x: 0.25 * A[0] + 0.5 * cx + 0.25 * B[0], y: 0.25 * A[1] + 0.5 * cy + 0.25 * B[1], t: l.gap ? '?' : String(l.n), gap: l.gap });
  });
  const dot = (p, rad, fill) => { ctx.beginPath(); ctx.arc(p[0], p[1], rad, 0, 7); ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 3.2 * u; ctx.strokeStyle = INK; ctx.stroke(); };
  others.forEach(id => { const p = P(id); if (p) dot(p, 6.5 * u, LINE); });
  if (fin && !only) { const p = P(fin); if (p) { ctx.fillStyle = 'rgba(179,18,46,.18)'; ctx.beginPath(); ctx.arc(p[0], p[1], 34 * u, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(179,18,46,.28)'; ctx.beginPath(); ctx.arc(p[0], p[1], 21 * u, 0, 7); ctx.fill(); } }
  ids.forEach(id => { const p = P(id); if (p) dot(p, 9.5 * u, '#fff'); });
  if (labels) {
    ids.forEach(id => {
      const p = P(id); if (!p) return;
      const t = short(id) + (!only && id === fin ? ' 🦌' : ''); ctx.font = F.b(15.5 * u, 700);
      const w = ctx.measureText(t).width + 20 * u, h = 25 * u, right = p[0] + 18 * u + w < bx.x + bx.w - 6 * u;
      const lx = right ? p[0] + 16 * u : p[0] - 16 * u - w, ly = p[1] - h / 2 - 1.5 * u;
      box(ctx, lx, ly, w, h, h / 2, 'rgba(255,255,255,.95)', INK, 2.2 * u);
      text(ctx, t, lx + w / 2, ly + h / 2 + 0.5 * u, F.b(15.5 * u, 700), INK, 'center', 'middle');
    });
  }
  badges.forEach(b => {
    ctx.beginPath(); ctx.arc(b.x, b.y, 14.5 * u, 0, 7); ctx.fillStyle = b.gap ? '#fff' : RED; ctx.fill(); ctx.lineWidth = 3 * u; ctx.strokeStyle = INK; ctx.stroke();
    text(ctx, b.t, b.x, b.y + 1 * u, F.d((b.t.length > 1 ? 13 : 15) * u), b.gap ? INK : '#fff', 'center', 'middle');
  });
  if (start && !only) { const p = P(start); if (p) { ctx.beginPath(); ctx.arc(p[0], p[1], 16 * u, 0, 7); ctx.fillStyle = GRN; ctx.fill(); ctx.lineWidth = 3 * u; ctx.strokeStyle = INK; ctx.stroke(); text(ctx, '★', p[0], p[1] + 1 * u, F.b(19 * u, 700), '#fff', 'center', 'middle'); } }
  ctx.restore();
}

/* ---------- choosing photos ---------- */
function stealOf(m) { return m.stealId ? D().events.find(e => e.id === m.stealId) : null; }
function postOf(m) { return m.postId ? D().posts.find(p => p.id === m.postId) : null; }
function caption(S_, m) {
  const e = stealOf(m), p = postOf(m);
  if (e) return e.kind === 'start' ? 'Game start' : `Steal ${S_.C.num.get(e.id) || ''} · ${md(e.at)}`;
  return `${(m.rudolph ? 'Rudolph' : short(p?.byHome || m.byHome))} · ${md(m.at)}`;
}
// The season's best: photos from the most-loved steals first, then the most-loved posts.
function bestMedia(S_) {
  const score = m => { const e = stealOf(m), p = postOf(m); return (e ? 1000 + reactN(e) * 10 : 0) + (p ? reactN(p) * 10 : 0); };
  const seen = new Set();
  return S_.media.filter(drawable).sort((a, b) => score(b) - score(a)).filter(m => { const k = m.stealId || m.postId || m.id; if (seen.has(k)) return false; seen.add(k); return true; });
}
async function loadSome(list, n, full = true, maxTries = n * 3) {
  const out = [];
  for (const m of list.slice(0, maxTries)) { if (out.length >= n) break; const img = await mediaImg(m, full); if (img) out.push({ m, img }); }
  return out;
}

/* ---------- 1. the poster ---------- */
async function poster() {
  await fontsReady();
  const S_ = season(), W = 2400, H = 3600, R = 1.25; // drawn at 3000 × 4500 for sharp prints
  const [c, ctx] = canvas(W * R, H * R); ctx.scale(R, R);
  ctx.fillStyle = INK; ctx.fillRect(0, 0, W, H); ctx.fillStyle = CREAM; ctx.fillRect(32, 32, W - 64, H - 64);
  ctx.fillStyle = RED; ctx.fillRect(32, 32, W - 64, 380); zigzag(ctx, 32, 411, W - 64, RED, 30);
  await logo(ctx, 108, 104, 236);
  fitText(ctx, 'REINDEER GAMES', 392, 250, W - 108 - 400, 168, F.d, '#fff');
  text(ctx, `EMERALD BAY · ${datesTxt(S_).toUpperCase()}`, 396, 336, F.m(54, 500), 'rgba(255,255,255,.95)');
  text(ctx, 'RUDOLPH’S JOURNEY', W / 2, 560, F.d(112), RED, 'center');
  fitText(ctx, statsLine(S_), W / 2, 642, W - 260, 52, s => F.b(s, 500), MUTED, 'center');
  const mb = { x: 108, y: 700, w: 2184, h: 1980 };
  box(ctx, mb.x, mb.y, mb.w, mb.h, 44, '#fff', null, 0, 16);
  await drawMap(ctx, mb, { C: S_.C, start: S_.start?.to, fin: S_.fin, r: 44 });
  rr(ctx, mb.x, mb.y, mb.w, mb.h, 44); ctx.lineWidth = 12; ctx.strokeStyle = INK; ctx.stroke();
  // the two big wins
  const cy = 2760, cw = 1140, chh = 640;
  box(ctx, 108, cy, cw, chh, 40, GRN, INK, 10, 12);
  text(ctx, `🏆 ${S_.vs} WINNERS`, 160, cy + 84, F.m(44), 'rgba(255,255,255,.92)');
  trophies(S_).forEach(([em, lab, name, sub], i) => {
    const y = cy + 124 + i * 190;
    if (i) { ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(160, y - 14, cw - 104, 3); }
    fitText(ctx, `${em} ${lab} · ${sub}`, 160, y + 40, cw - 104, 34, s => F.m(s), '#CFE7D6');
    fitText(ctx, name.toUpperCase(), 160, y + 128, cw - 104, 84, F.d, '#fff');
  });
  const pk = S_.sup.filter(x => x.pick);
  if (pk.length) {
    ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(160, cy + 494, cw - 104, 3);
    text(ctx, 'HONORABLE MENTIONS', 160, cy + 540, F.m(28), '#CFE7D6');
    fitText(ctx, pk.map(x => `${x.em} ${x.title}: ${famN(x.ids[0])}`).join('  ·  '), 160, cy + 594, cw - 104, 40, s => F.b(s, 700), '#fff');
  }
  // four highlight photos (or the numbers, when there aren't enough)
  const gx = 1300, gw = 992, cell = { w: (gw - 20) / 2, h: (chh - 20) / 2 };
  const shots = await loadSome(bestMedia(S_), 4);
  const tiles = [[S_.steals.length, 'steals'], [S_.homes.length, 'families'], [days(S_), 'days'], [S_.media.length, 'photos & videos']];
  for (let i = 0; i < 4; i++) {
    const x = gx + (i % 2) * (cell.w + 20), y = cy + Math.floor(i / 2) * (cell.h + 20), sh = shots[i];
    if (sh) {
      ctx.save(); rr(ctx, x, y, cell.w, cell.h, 26); ctx.clip(); ctx.fillStyle = '#fff'; ctx.fillRect(x, y, cell.w, cell.h); contain(ctx, sh.img, x, y, cell.w, cell.h - 64); ctx.restore();
      rr(ctx, x, y, cell.w, cell.h, 26); ctx.lineWidth = 8; ctx.strokeStyle = INK; ctx.stroke();
      fitText(ctx, caption(S_, sh.m), x + 22, y + cell.h - 20, cell.w - 44, 32, s => F.b(s, 700), INK);
    } else {
      const [n, l] = tiles[i];
      box(ctx, x, y, cell.w, cell.h, 26, i % 2 ? RED : '#fff', INK, 8);
      text(ctx, String(n), x + cell.w / 2, y + cell.h / 2 + 18, F.d(110), i % 2 ? '#fff' : RED, 'center');
      text(ctx, l, x + cell.w / 2, y + cell.h / 2 + 84, F.b(40, 700), i % 2 ? '#fff' : INK, 'center');
    }
  }
  text(ctx, `The ${S_.vs} Reindeer Games · Emerald Bay, Laguna Beach`, 108, 3508, F.b(46, 500), MUTED);
  text(ctx, 'findrudolph.com', W - 108, 3508, F.m(46, 500), INK, 'right');
  return { blob: await toBlob(c, 'image/jpeg', 0.92), name: `Rudolph’s Journey ${S_.vs}.jpg` };
}

/* ---------- 2. season cards ---------- */
function cardStats(S_, id) {
  const mine = S_.steals.filter(e => e.to === id), robbed = S_.steals.filter(e => e.from === id);
  const n = mine.length, nums = mine.map(e => S_.C.num.get(e.id));
  const fromFams = [...new Set(mine.map(e => e.from).filter(Boolean))], byFams = [...new Set(robbed.map(e => e.to).filter(Boolean))];
  // Longest stretch Rudolph sat at this house (only stretches with a known start and end).
  const ev = S_.C.vis, endAt = Math.min(Date.now(), S_.ge || Date.now()); let best = 0;
  ev.forEach((e, i) => {
    if (e.to !== id) return;
    const nx = ev[i + 1], t0 = Math.max(+new Date(e.at), e.kind === 'start' ? (gameStart() || 0) : 0);
    const t1 = nx ? (nx.from === id ? +new Date(nx.at) : null) : endAt;
    if (t1 && t1 > t0) best = Math.max(best, t1 - t0);
  });
  const place = 1 + S_.rank.filter(r => r[1] > n).length, tied = S_.rank.filter(r => r[1] === n && r[0] !== id).length;
  return {
    n, nums, fromFams, byFams, robbed: robbed.length, best, place, tied,
    most: S_.top > 0 && S_.winners.includes(id), final: !!S_.fin && S_.fin === id,
    treat: S_.treat.id === id, creator: S_.creator.id === id,
    get champ() { return this.most || this.final; },
    started: S_.start?.to === id, finished: S_.fin === id,
    sup: S_.sup.find(x => (x.ids || []).includes(id)) || null,
    shared: S_.media.filter(m => m.byHome === id).length,
  };
}
function cardPhotos(S_, id) {
  const mineS = new Set(S_.steals.filter(e => e.to === id).map(e => e.id)), lostS = new Set(S_.steals.filter(e => e.from === id).map(e => e.id));
  const rank = m => mineS.has(m.stealId) ? 0 : (postOf(m)?.byHome === id ? 1 : lostS.has(m.stealId) ? 2 : m.byHome === id ? 3 : 9);
  return S_.media.filter(drawable).filter(m => rank(m) < 9).sort((a, b) => rank(a) - rank(b));
}
async function seasonCard(id) {
  await fontsReady();
  const S_ = season(), st = cardStats(S_, id), W = 1080, H = 1920;
  const [c, ctx] = canvas(W, H);
  const pal = st.champ ? ['#2f8a58', GRN, '#123d26'] : ['#d8344b', RED, '#7E0C20'];
  const g = ctx.createRadialGradient(W * 0.8, 0, 0, W * 0.8, 0, H * 1.05); g.addColorStop(0, pal[0]); g.addColorStop(0.45, pal[1]); g.addColorStop(1, pal[2]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); dots(ctx, W, H, 44, 2.6, 'rgba(255,255,255,.07)');
  await logo(ctx, 64, 64, 76);
  text(ctx, `YOUR ${S_.vs} REINDEER GAMES`, 164, 114, F.m(30), 'rgba(255,255,255,.95)');
  const won = [st.final && ['🏁', 'Grand Prize'], st.most && ['🏆', 'Most steals']].filter(Boolean);
  const kick = won.length > 1 ? `${won.map(w => w[0]).join('')} ${S_.vs} ${'double'} winner!` : won.length ? `${won[0][0]} ${S_.vs} winner: ${won[0][1]}` : 'Your season, by the numbers';
  text(ctx, kick, 64, 238, F.b(40, 700), 'rgba(255,255,255,.92)');
  fitText(ctx, famN(id).toUpperCase(), 64, 372, W - 128, 124, F.d, '#fff');
  const pill = st.final ? 'Rudolph was at your house when time was called' : st.most ? (S_.winners.length > 1 ? `Tied for the most steals (${S_.winners.length}-way tie)` : 'Most steals in Emerald Bay')
    : st.started ? '★ Rudolph started at your house' : st.finished ? '🦌 Rudolph finished at your house' : '';
  let y0 = 440;
  if (pill) { ctx.font = F.b(34, 700); const pw = Math.min(W - 128, ctx.measureText(pill).width + 56); box(ctx, 64, 410, pw, 70, 35, CREAM); fitText(ctx, pill, 92, 457, pw - 56, 34, s => F.b(s, 700), INK); y0 = 520; }
  const nums = st.nums.map(n => '#' + n);
  const s1 = st.n === 0 ? 'steals. There’s always next year!' : st.n === 1 ? `steal: ${nums[0]}${st.fromFams[0] ? `, from ${theN(st.fromFams[0])}` : ''}` : st.n <= 4 ? `steals: ${listAnd(nums)}` : `steals, from ${plural(st.fromFams.length, 'family', 'families')}`;
  const s2 = st.robbed === 0 ? 'times robbed. Untouchable 😎' : st.byFams.length === 1 ? `robbed, by ${theN(st.byFams[0])}${st.robbed > 1 ? ' 😤' : ''}` : st.byFams.length === 2 ? `robbed, by ${theN(st.byFams[0])} & ${theN(st.byFams[1])}` : `robbed, by ${plural(st.byFams.length, 'family', 'families')}`;
  const stats = [
    [String(st.n), s1],
    [st.robbed ? st.robbed + '×' : '0', s2],
    st.best ? [hold(st.best), 'longest you held him'] : ['—', 'never held him (this year!)'],
    st.n ? [`#${st.place}`, st.tied ? `tied with ${word(st.tied)} ${st.tied === 1 ? 'family' : 'families'}` : `of ${plural(S_.homes.length, 'family', 'families')}`]
      : st.shared ? [String(st.shared), 'photos & videos you shared'] : [String(S_.homes.length), 'families played this year'],
  ];
  const bw = (W - 128 - 22) / 2, bh = 200;
  stats.forEach(([big, lab], i) => {
    const x = 64 + (i % 2) * (bw + 22), y = y0 + Math.floor(i / 2) * (bh + 22);
    box(ctx, x, y, bw, bh, 30, 'rgba(0,0,0,.22)', 'rgba(255,255,255,.25)', 4);
    fitText(ctx, big, x + 26, y + 98, bw - 52, 80, F.d, '#fff');
    ctx.font = F.b(30, 700); wrap(ctx, lab, bw - 52, 2).forEach((ln, j) => text(ctx, ln, x + 26, y + 144 + j * 36, F.b(30, 700), 'rgba(255,255,255,.93)'));
  });
  const sy = y0 + 2 * (bh + 22) + 6;
  const supT = st.sup ? supTxt(st.sup) : st.n === 0 && st.robbed === 0 ? '🎄 Full of holiday spirit' : '🦌 True Rudolph believer';
  box(ctx, 64, sy, W - 128, 150, 28, GOLD, INK, 6, 7);
  text(ctx, 'YOUR HONORABLE MENTION', W / 2, sy + 48, F.m(24, 700), INK, 'center');
  fitText(ctx, supT, W / 2, sy + 116, W - 200, 50, F.d, INK, 'center');
  const py = sy + 186, ph = H - 150 - py;
  const pick = (await loadSome(cardPhotos(S_, id), 1))[0];
  box(ctx, 58, py - 6, W - 116, ph + 12, 36, CREAM);
  photoBox(ctx, pick?.img || null, 64, py, W - 128, ph, 30, null);
  if (pick) { const cap = caption(S_, pick.m); ctx.font = F.b(28, 700); const w = ctx.measureText(cap).width + 36; box(ctx, 84, py + ph - 70, w, 50, 25, 'rgba(0,0,0,.55)'); text(ctx, cap, 84 + w / 2, py + ph - 45, F.b(28, 700), '#fff', 'center', 'middle'); }
  text(ctx, `Emerald Bay · ${datesTxt(S_).replace(/, \d{4}$/, '')}`, 64, H - 66, F.b(30, 700), 'rgba(255,255,255,.9)');
  text(ctx, 'findrudolph.com', W - 64, H - 66, F.m(30, 500), 'rgba(255,255,255,.9)', 'right');
  return { blob: await toBlob(c, 'image/png'), name: `${famN(id)} ${S_.vs} season card.png` };
}

/* ---------- 3. the photo book (a PDF, one square page per steal) ---------- */
const PG = 2400, M = 150;
async function bookCover(ctx, S_) {
  ctx.fillStyle = DRED; ctx.fillRect(0, 0, PG, PG);
  for (let y = 0; y < PG; y += 6) { ctx.fillStyle = y % 12 ? 'rgba(255,255,255,.025)' : 'rgba(0,0,0,.05)'; ctx.fillRect(0, y, PG, 3); }
  text(ctx, 'REINDEER GAMES', PG / 2, 430, F.d(170), FOIL, 'center');
  text(ctx, S_.vs, PG / 2, 720, F.d(280), FOIL, 'center');
  text(ctx, 'EMERALD BAY · LAGUNA BEACH', PG / 2, 850, F.m(56, 500), FOIL, 'center');
  const bx = { x: 420, y: 960, w: 1560, h: 1120 };
  box(ctx, bx.x - 18, bx.y - 18, bx.w + 36, bx.h + 36, 50, FOIL);
  await drawMap(ctx, bx, { C: S_.C, start: S_.start?.to, fin: S_.fin, labels: false, allHomes: false, k: 1.25, r: 36 });
  text(ctx, `${plural(S_.steals.length, 'STEAL', 'STEALS')} · ${plural(S_.homes.length, 'FAMILY', 'FAMILIES')}`, PG / 2, 2260, F.m(56, 500), FOIL, 'center');
}
function bookSeason(ctx, S_) {
  ctx.fillStyle = '#FBF6EC'; ctx.fillRect(0, 0, PG, PG);
  text(ctx, `THE ${S_.vs} SEASON`, PG / 2, 300, F.d(120), RED, 'center');
  text(ctx, `EMERALD BAY · ${datesTxt(S_).toUpperCase()}`, PG / 2, 390, F.m(50, 500), MUTED, 'center');
  box(ctx, M, 470, PG - 2 * M, 400, 50, GRN, INK, 10, 12);
  const half = (PG - 2 * M) / 2;
  trophies(S_).forEach(([em, lab, name, sub], i) => {
    const cx = M + half * (i % 2) + half / 2, y = 570;
    text(ctx, `${em} ${lab}`, cx, y + 62, F.m(36), 'rgba(255,255,255,.92)', 'center');
    fitText(ctx, name.toUpperCase(), cx, y + 132, half - 100, 64, F.d, '#fff', 'center');
    fitText(ctx, sub, cx, y + 178, half - 100, 34, s => F.b(s, 700), '#fff', 'center');
  });
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(PG / 2 - 2, 510, 4, 320);
  // standings (left) and superlatives (right)
  text(ctx, 'STANDINGS', M, 1020, F.d(70), INK);
  let y = 1120; let place = 1; let col = 0;
  for (const c of [...new Set(S_.rank.map(r => r[1]))]) {
    const ids = S_.rank.filter(r => r[1] === c).map(r => r[0]);
    for (const id of ids) { if (y > 1960) { if (S_.hm || col) break; col = 1; y = 1120; } const x0 = col ? 1290 : M; fitText(ctx, `${place}. ${famN(id)}`, x0, y, 820, 54, s => F.b(s, 500), INK); text(ctx, String(c), x0 + 960, y, F.d(54), RED, 'right'); y += 84; }
    place += ids.length;
  }
  if (!S_.rank.length) text(ctx, 'No steals were logged.', M, y, F.b(54), MUTED);
  if (S_.hm) {
  text(ctx, 'HONORABLE MENTIONS', 1290, 1020, F.d(70), INK);
  y = 1120;
  for (const x of S_.sup.slice(0, 6)) {
    const who = x.label || (x.ids || []).map(famN).join(' & ');
    ctx.font = F.b(46, 700); const lines = wrap(ctx, `${x.em} ${x.title}`, 960, 2);
    lines.forEach((ln, j) => text(ctx, ln, 1290, y + j * 58, F.b(46, 700), INK));
    y += lines.length * 58; text(ctx, who, 1290, y, F.b(44, 500), MUTED); y += 96;
    if (y > 1980) break;
  }
  if (!S_.sup.length) text(ctx, 'Honorable mentions need at least two steals.', 1290, 1120, F.b(44), MUTED);
  }
  if (S_.start?.to) text(ctx, `★ Rudolph started at ${theN(S_.start.to)}’`, PG / 2, 2170, F.b(60, 700), INK, 'center');
  text(ctx, statsLine(S_), PG / 2, 2270, F.b(48, 500), MUTED, 'center');
}
async function bookSteal(ctx, S_, e, gapBefore, pageNo) {
  ctx.fillStyle = '#FBF6EC'; ctx.fillRect(0, 0, PG, PG);
  const num = S_.C.num.get(e.id);
  text(ctx, `STEAL ${num}`, M, 230, F.m(56), RED);
  text(ctx, longWhen(e.at), PG - M, 230, F.b(50, 700), MUTED, 'right');
  ctx.font = F.d(104); const tl = wrap(ctx, stealTitle(e), PG - 2 * M, 2);
  tl.forEach((ln, i) => text(ctx, ln, M, 380 + i * 122, F.d(104), INK));
  let y = 380 + (tl.length - 1) * 122 + 40;
  if (gapBefore) { fitText(ctx, `Before this, Rudolph slipped from ${theN(gapBefore.from)} to ${theN(gapBefore.to)} without a log.`, M, y + 30, PG - 2 * M, 44, s => F.b(s, 500), MUTED); y += 60; }
  const top = y + 50, bottom = 1560, ah = bottom - top, aw = PG - 2 * M;
  const ms = S_.media.filter(m => m.stealId === e.id && drawable(m));
  const shots = await loadSome(ms, 3);
  const showMini = shots.length > 0;
  if (!shots.length) { await drawMap(ctx, { x: M, y: top, w: aw, h: ah }, { C: S_.C, only: e.id, k: 2.2, r: 40 }); rr(ctx, M, top, aw, ah, 40); ctx.lineWidth = 8; ctx.strokeStyle = INK; ctx.stroke(); }
  else if (shots.length === 1) photoBox(ctx, shots[0].img, M, top, aw, ah, 40);
  else if (shots.length === 2) { const w = (aw - 30) / 2; photoBox(ctx, shots[0].img, M, top, w, ah, 40); photoBox(ctx, shots[1].img, M + w + 30, top, w, ah, 40); }
  else { const w1 = Math.round(aw * 0.64), w2 = aw - w1 - 30, h2 = (ah - 30) / 2; photoBox(ctx, shots[0].img, M, top, w1, ah, 40); photoBox(ctx, shots[1].img, M + w1 + 30, top, w2, h2, 34); photoBox(ctx, shots[2].img, M + w1 + 30, top + h2 + 30, w2, h2, 34); }
  // words: the steal note and the best reply
  const colW = showMini ? 1300 : PG - 2 * M; let ty = 1690;
  if (e.note) {
    ctx.font = F.b(58, 500); const ql = wrap(ctx, `“${e.note}”`, colW, 4);
    ql.forEach((ln, i) => text(ctx, ln, M, ty + i * 76, F.b(58, 500), INK)); ty += ql.length * 76 + 6;
    text(ctx, `— ${theN(e.byHome || e.to)}`, M, ty + 20, F.b(44, 700), MUTED); ty += 100;
  }
  const reps = D().replies.filter(r => r.postId === e.id && r.text).sort((a, b) => reactN(b) - reactN(a) || String(a.at).localeCompare(String(b.at)));
  if (reps[0] && ty < 2120) {
    ctx.font = F.b(48, 500); const rl = wrap(ctx, `“${reps[0].text}”`, colW, Math.max(1, Math.min(3, Math.floor((2160 - ty) / 64))));
    rl.forEach((ln, i) => text(ctx, ln, M, ty + i * 64, F.b(48, 500), INK)); ty += rl.length * 64 + 6;
    text(ctx, `— ${theN(reps[0].byHome)}, in the replies`, M, ty + 16, F.b(40, 700), MUTED);
  }
  const rx = reacts(e).slice(0, 4);
  let cx = M; rx.forEach(([em, n]) => { const t = `${em} ${n}`; ctx.font = F.b(42, 700); const w = ctx.measureText(t).width + 50; box(ctx, cx, 2200, w, 74, 37, '#fff', LINE, 4); text(ctx, t, cx + w / 2, 2238, F.b(42, 700), INK, 'center', 'middle'); cx += w + 18; });
  if (showMini) {
    const bx = { x: 1550, y: 1640, w: 700, h: 520 };
    await drawMap(ctx, bx, { C: S_.C, only: e.id, k: 3, r: 30 });
    rr(ctx, bx.x, bx.y, bx.w, bx.h, 30); ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.stroke();
    const a = homeById(e.from)?.number, b = homeById(e.to)?.number;
    if (a && b) text(ctx, `From ${a} to ${b} Emerald Bay`, bx.x, bx.y + bx.h + 60, F.b(40, 700), MUTED);
  }
  text(ctx, String(pageNo), PG / 2, PG - 70, F.m(36, 500), '#8a7a6a', 'center');
}
async function bookFeed(ctx, S_, list, pageNo) {
  ctx.fillStyle = '#FBF6EC'; ctx.fillRect(0, 0, PG, PG);
  text(ctx, 'FROM THE FEED', M, 270, F.d(110), RED);
  const cw = (PG - 2 * M - 50) / 2, chh = 560;
  for (let i = 0; i < list.length; i++) {
    const { m, img } = list[i], p = postOf(m), x = M + (i % 2) * (cw + 50), y = 380 + Math.floor(i / 2) * (chh + 50);
    photoBox(ctx, img, x, y, cw, chh - 130, 32);
    fitText(ctx, `${(m.rudolph ? 'Rudolph' : short(p?.byHome || m.byHome))} · ${md(m.at)}`, x, y + chh - 70, cw, 42, s => F.b(s, 700), INK);
    if (p?.text) { ctx.font = F.b(38, 500); text(ctx, wrap(ctx, p.text, cw, 1)[0], x, y + chh - 18, F.b(38, 500), MUTED); }
  }
  text(ctx, String(pageNo), PG / 2, PG - 70, F.m(36, 500), '#8a7a6a', 'center');
}
function bookEnd(ctx, S_) {
  const g = ctx.createRadialGradient(PG / 2, PG * 0.3, 0, PG / 2, PG * 0.3, PG * 0.9); g.addColorStop(0, '#d8344b'); g.addColorStop(0.5, RED); g.addColorStop(1, '#7E0C20');
  ctx.fillStyle = g; ctx.fillRect(0, 0, PG, PG); dots(ctx, PG, PG, 80, 5, 'rgba(255,255,255,.06)');
  ctx.fillStyle = '#fff'; ctx.font = '420px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🦌', PG / 2, 800);
  const f = S_.fin ? `RUDOLPH FINISHED AT ${theN(S_.fin).toUpperCase()}’` : `THAT’S A WRAP`;
  fitText(ctx, f, PG / 2, 1320, PG - 2 * M, 110, F.d, CREAM, 'center');
  text(ctx, 'Merry Christmas from Emerald Bay 🎄', PG / 2, 1480, F.b(70, 700), '#fff', 'center');
  text(ctx, 'See you next December!', PG / 2, 1590, F.b(60, 500), 'rgba(255,255,255,.9)', 'center');
  text(ctx, 'findrudolph.com', PG / 2, PG - 160, F.m(54, 500), CREAM, 'center');
}
async function jpegPage(c) { const b = await toBlob(c, 'image/jpeg', 0.88); return { bytes: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height }; }
async function photoBook(progress) {
  await fontsReady();
  const S_ = season(), [c, ctx] = canvas(PG, PG), pages = [];
  const items = S_.C.items.filter(it => it.gap || (it.ev && it.ev.kind === 'steal'));
  const feedPick = S_.media.filter(m => m.postId && drawable(m) && postOf(m)).sort((a, b) => reactN(postOf(b)) - reactN(postOf(a)));
  const stealCount = items.filter(it => !it.gap).length, total = 2 + stealCount + (feedPick.length ? Math.min(2, Math.ceil(feedPick.length / 6)) : 0) + 1;
  const step = async () => { pages.push(await jpegPage(c)); progress && progress(pages.length, total); };
  ctx.save(); await bookCover(ctx, S_); ctx.restore(); await step();
  ctx.save(); bookSeason(ctx, S_); ctx.restore(); await step();
  let gap = null;
  for (const it of items) { if (it.gap) { gap = it; continue; } ctx.save(); await bookSteal(ctx, S_, it.ev, gap, pages.length + 1); ctx.restore(); gap = null; await step(); }
  if (feedPick.length) {
    const got = await loadSome(feedPick, 12, true, 20);
    for (let i = 0; i < got.length; i += 6) { ctx.save(); await bookFeed(ctx, S_, got.slice(i, i + 6), pages.length + 1); ctx.restore(); await step(); }
  }
  ctx.save(); bookEnd(ctx, S_); ctx.restore(); await step();
  return { blob: pdf(pages, 576, 576), name: `Reindeer Games ${S_.vs} photo book.pdf`, pages: pages.length };
}
// A PDF where every page is one full-page JPEG (8 × 8 in).
function pdf(pages, wPt, hPt) {
  const enc = new TextEncoder(), parts = [], xref = []; let off = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); off += b.length; };
  const obj = (n, body) => { xref[n] = off; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
  put('%PDF-1.4\n%âãÏÓ\n');
  const N = pages.length;
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Count ${N} /Kids [${pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] >>`));
  pages.forEach((p, i) => {
    const pg = 3 + 3 * i, cs = `q ${wPt} 0 0 ${hPt} 0 0 cm /Im0 Do Q`;
    obj(pg, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 ${pg + 2} 0 R >> >> /Contents ${pg + 1} 0 R >>`));
    obj(pg + 1, () => put(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(pg + 2, () => { put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`); put(p.bytes); put('\nendstream'); });
  });
  const start = off, n = 3 + 3 * N;
  put(`xref\n0 ${n}\n0000000000 65535 f \n` + xref.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  put(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

/* ---------- 4. the steal log (a web page you can open and print) ---------- */
function stealLog() {
  const S_ = season(), e8 = s => esc(String(s ?? ''));
  const rows = S_.C.items.map(it => {
    if (it.gap) return `<tr class="gap"><td>?</td><td></td><td colspan="2">Unlogged move: Rudolph went from ${e8(theN(it.from))} to ${e8(theN(it.to))}.</td></tr>`;
    const e = it.ev, when = new Date(e.at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const what = e.kind === 'start' ? `Rudolph starts at ${e8(theN(e.to))}` : e8(stealTitle(e).replace(/ take /, ' took ').replace(/ takes /, ' took '));
    return `<tr><td>${e8(S_.C.num.get(e.id))}</td><td>${e8(when)}</td><td>${what}</td><td>${e8(e.note || '')}</td></tr>`;
  }).join('');
  const stand = S_.homes.map(h => [h, S_.took.get(h.id) || 0, S_.lost.get(h.id) || 0]).sort((a, b) => b[1] - a[1] || String(a[0].family).localeCompare(b[0].family))
    .map(([h, t, l]) => `<tr><td>${e8(h.family)}</td><td>${e8(h.number)}</td><td>${t}</td><td>${l}</td></tr>`).join('');
  const sup = S_.sup.map(x => `<li>${e8(x.em)} <b>${e8(x.title)}</b>: ${e8(x.label || (x.ids || []).map(famN).join(' & '))}${x.val ? ` (${e8(x.val)})` : ''}</li>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Reindeer Games ${e8(S_.vs)} steal log</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;color:#2B1A12;max-width:900px;margin:32px auto;padding:0 20px}h1{color:#B3122E;margin:0}h2{margin:28px 0 8px}
.sub{color:#4E3C31;margin:4px 0 18px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #DCCCAF;padding:6px 8px;text-align:left;vertical-align:top}th{font-size:13px;color:#4E3C31}
tr.gap td{color:#4E3C31;font-style:italic}.champ{background:#1D5C3A;color:#fff;border-radius:12px;padding:14px 18px}@media print{body{margin:0}}</style></head><body>
<h1>Reindeer Games ${e8(S_.vs)}</h1><p class="sub">Emerald Bay · ${e8(datesTxt(S_))} · ${e8(statsLine(S_))}</p>
<div class="champ">${trophies(S_).map(([em, lab, name, sub]) => `<b>${em} ${e8(lab.charAt(0) + lab.slice(1).toLowerCase())}: ${e8(name)}</b> · ${e8(sub)}`).join('<br>')}</div>
<h2>Standings</h2><table><tr><th>Family</th><th>House</th><th>Steals</th><th>Times robbed</th></tr>${stand}</table>
${sup && S_.hm ? `<h2>Honorable mentions</h2><ul>${sup}</ul>` : ''}
<h2>Every steal</h2><table><tr><th>#</th><th>When</th><th>What happened</th><th>Note</th></tr>${rows}</table>
<p class="sub" style="margin-top:28px">Made by findrudolph.com</p></body></html>`;
  return { blob: new Blob([html], { type: 'text/html' }), name: `Reindeer Games ${S_.vs} steal log.html` };
}

/* ---------- 5. download everything ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function dosTime(d) { return [(d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()]; }
// A plain (uncompressed) zip: photos and videos are already compressed.
class Zip {
  constructor() { this.parts = []; this.dir = []; this.off = 0; }
  async add(name, blob, date) {
    const data = new Uint8Array(await blob.arrayBuffer()), crc = crc32(data), nm = new TextEncoder().encode(name), [t, d] = dosTime(date || new Date());
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, t, true); h.setUint16(12, d, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    this.dir.push({ nm, crc, size: data.length, off: this.off, t, d });
    this.parts.push(h.buffer, nm, blob); this.off += 30 + nm.length + data.length;
  }
  blob() {
    const cd = []; let size = 0;
    for (const f of this.dir) {
      const h = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x02014b50, true); h.setUint16(4, 20, true); h.setUint16(6, 20, true); h.setUint16(8, 0x0800, true); h.setUint16(10, 0, true); h.setUint16(12, f.t, true); h.setUint16(14, f.d, true);
      h.setUint32(16, f.crc, true); h.setUint32(20, f.size, true); h.setUint32(24, f.size, true); h.setUint16(28, f.nm.length, true); h.setUint16(30, 0, true); h.setUint16(32, 0, true);
      h.setUint16(34, 0, true); h.setUint16(36, 0, true); h.setUint32(38, 0, true); h.setUint32(42, f.off, true);
      cd.push(h.buffer, f.nm); size += 46 + f.nm.length;
    }
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, this.dir.length, true); e.setUint16(10, this.dir.length, true); e.setUint32(12, size, true); e.setUint32(16, this.off, true);
    return new Blob([...this.parts, ...cd, e.buffer], { type: 'application/zip' });
  }
}
// Photos and videos, named in steal order: Steals/…, Feed/…, Gallery/… (and Family photos for the organizer).
function fileList(S_, { family = false } = {}) {
  const out = [], used = new Set();
  const uniq = (dir, base, ext) => { let n = 1, nm = `${base}.${ext}`; while (used.has(dir + '/' + nm)) nm = `${base} (${++n}).${ext}`; used.add(dir + '/' + nm); return nm; };
  const list = S_.media.map(m => ({ m, e: stealOf(m), p: postOf(m) }))
    .sort((a, b) => String((a.e || a.m).at).localeCompare(String((b.e || b.m).at)) || String(a.m.at).localeCompare(String(b.m.at)));
  for (const { m, e, p } of list) {
    if (e) {
      const n = S_.C.num.get(e.id), base = clean(e.kind === 'start' ? `00 ${stealWho(e)} – ${md(e.at)}` : `Steal ${pad2(n)} – ${stealWho(e)} – ${md(e.at)}`);
      out.push({ dir: 'Steals', name: uniq('Steals', base, extOf(m.assetId)), path: m.assetId, at: m.at });
    } else if (p) {
      const base = clean(`${mdPad(m.at)} – ${(m.rudolph ? 'Rudolph' : short(p.byHome || m.byHome))}${p.text ? ' – ' + snip(p.text, 40) : ''}`);
      out.push({ dir: 'Feed', name: uniq('Feed', base, extOf(m.assetId)), path: m.assetId, at: m.at });
    } else {
      const base = clean(`${mdPad(m.at)} – ${m.rudolph ? 'Rudolph' : short(m.byHome)}`);
      out.push({ dir: 'Gallery', name: uniq('Gallery', base, extOf(m.assetId)), path: m.assetId, at: m.at });
    }
  }
  if (family) D().homes.filter(h => h.photo).forEach(h => out.push({ dir: 'Family photos', name: uniq('Family photos', clean(h.family), extOf(h.photoPath)), url: h.photo, at: null }));
  return out;
}
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', mov: 'video/quicktime', mp4: 'video/mp4', m4v: 'video/x-m4v', webm: 'video/webm' };
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Saves files into a folder you pick (Chrome or Edge on a computer), to Photos (iPhone), or as zip files.
async function saveFiles({ root, files, extras = [], dirHandle, ui }) {
  const total = files.length + extras.length; let done = 0, failed = 0, tries = 0, fails = 0, stop = false;
  const getBlob = async f => {
    const b = f.url ? await fetchBlob(f.url) : await pathBlob(f.path);
    if (!f.url) { tries++; if (!b) fails++; }
    if (tries >= 4 && fails === tries) { stop = true; throw new Error('cors'); }
    return b;
  };
  ui.prog(0, total);
  if (dirHandle) {
    const top = await dirHandle.getDirectoryHandle(root, { create: true }), subs = {};
    const write = async (dir, name, blob) => { const d = dir ? (subs[dir] || (subs[dir] = await top.getDirectoryHandle(dir, { create: true }))) : top; const fh = await d.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(blob); await w.close(); };
    for (const x of extras) { await write('', x.name, x.blob); ui.prog(++done, total); }
    let i = 0;
    const worker = async () => { while (i < files.length && !stop) { const f = files[i++], b = await getBlob(f); if (b) await write(f.dir, f.name, b); else failed++; ui.prog(++done, total); } };
    await Promise.all([worker(), worker(), worker()]);
    return { done: done - failed, failed, where: `the “${root}” folder` };
  }
  if (isIOS && canShareFiles()) {
    // iPhone: hand them to the share sheet in batches, where "Save" puts them in Photos.
    // Each batch needs its own tap, because a share can only start from a tap.
    let i = 0, saved = 0;
    while (i < files.length) {
      const batch = []; let size = 0; const from = i + 1;
      while (i < files.length && batch.length < 40 && size < 250 * 1048576) {
        const f = files[i++], b = await getBlob(f); ui.prog(++done, total);
        if (!b) { failed++; continue; }
        batch.push(new File([b], f.name, { type: b.type || TYPES[extOf(f.name)] || 'application/octet-stream' })); size += b.size;
      }
      if (!batch.length) continue;
      for (;;) {
        const how = await ui.tap(`Save ${batch.length} to Photos`, `${from === 1 && i >= files.length ? 'All ready.' : `Ready: ${from}–${i} of ${files.length}.`} In the menu that opens, tap <b>Save</b> (Save Images or Save Items).`, () => navigator.share({ files: batch }));
        if (how === 'ok') { saved += batch.length; break; }
        if (how === 'stop') return { done: saved, failed, where: 'your Photos', stopped: true };
        if (how === 'fail') { failed += batch.length; break; }
      }
    }
    return { done: saved, failed, where: 'your Photos', photos: true };
  }
  // Anywhere else: zip files, split into parts so no single download is huge.
  const LIMIT = (isPhone ? 200 : 450) * 1024 * 1024; let zip = new Zip(), part = 1, parts = 0;
  const flush = async (last) => { if (!zip.dir.length) return; const nm = last && part === 1 ? `${root}.zip` : `${root} (part ${part}).zip`; await deliver(zip.blob(), nm, true); parts++; part++; zip = new Zip(); };
  for (const x of extras) { await zip.add(`${root}/${x.name}`, x.blob); ui.prog(++done, total); }
  for (const f of files) {
    const b = await getBlob(f);
    if (!b) { failed++; ui.prog(++done, total); continue; }
    if (zip.off + b.size > LIMIT && zip.dir.length) await flush(false);
    await zip.add(`${root}/${f.dir}/${f.name}`, b, f.at ? new Date(f.at) : new Date());
    ui.prog(++done, total);
  }
  await flush(true);
  return { done: done - failed, failed, where: parts > 1 ? `${parts} zip files in your Downloads` : 'a zip file in your Downloads' };
}
// Organizer: everything, plus the poster and the steal log.
async function saveAll(dirHandle, ui) {
  const S_ = season(), extras = [];
  try { extras.push(stealLog()); } catch { /* skip */ }
  ui.msg('Making the poster…');
  try { extras.push(await poster()); } catch { /* skip */ }
  return saveFiles({ root: `Reindeer Games ${S_.vs}`, files: fileList(S_, { family: true }), extras, dirHandle, ui });
}
// Gallery: every photo and video this person can see (the newest steal stays sealed until it's stolen again).
async function saveGallery(dirHandle, ui) {
  const S_ = season();
  return saveFiles({ root: `Reindeer Games ${S_.vs} photos and videos`, files: fileList(S_), dirHandle, ui });
}

/* ---------- saving and sharing ---------- */
async function deliver(blob, name, downloadOnly) {
  const file = new File([blob], name, { type: blob.type });
  if (!downloadOnly && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
  return 'downloaded';
}
const canShareFiles = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.png', { type: 'image/png' })] })); } catch { return false; } };

/* ---------- sheets ---------- */
const mb = b => b.size > 1048576 ? `${(b.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b.size / 1024))} KB`;
function busy(title, sub, msg) {
  openSheet(`${shTop(title, sub)}<div class="kbusy"><div class="kspin" aria-hidden="true"></div><p id="kMsg">${esc(msg)}</p><div class="kprog" id="kProg" hidden><i></i></div></div>`);
  return {
    msg: t => { const el = document.getElementById('kMsg'); if (el) el.textContent = t; },
    prog: (n, total) => { const w = document.getElementById('kProg'); if (!w) return; w.hidden = false; w.firstChild.style.width = Math.round(n / Math.max(1, total) * 100) + '%'; const el = document.getElementById('kMsg'); if (el) el.textContent = `${n} of ${total}…`; },
    open: () => !!document.getElementById('kMsg'),
    // Shows a button and waits for a tap; act() runs inside the tap (needed for the share sheet).
    tap: (label, note, act) => new Promise(res => {
      const box = document.querySelector('#sheet .kbusy'); if (!box) return res('stop');
      const w = document.createElement('div'); w.className = 'ktap';
      w.innerHTML = `<p class="small">${note}</p><button class="btn red block" type="button">${esc(label)}</button><button class="linkbtn" type="button">Stop</button>`;
      box.appendChild(w);
      const [go, stop] = w.querySelectorAll('button'), spin = box.querySelector('.kspin');
      if (spin) spin.hidden = true; // waiting on you, not working
      const done = v => { w.remove(); if (spin) spin.hidden = false; res(v); };
      go.addEventListener('click', () => { let pr; try { pr = act(); } catch (e) { pr = Promise.reject(e); } Promise.resolve(pr).then(() => done('ok'), e => done(e && e.name === 'AbortError' ? 'again' : 'fail')); go.disabled = true; });
      stop.addEventListener('click', () => done('stop'));
    }),
  };
}
const photoNote = () => photoFail && isOrg() ? `<p class="small muted">Photos couldn’t be added yet: photo storage downloads (CORS) aren’t turned on.</p>` : '';
function ready(title, sub, r, { img, info, btn }) {
  const url = img ? URL.createObjectURL(r.blob) : '';
  const sh = openSheet(`${shTop(title, sub)}${img ? `<img class="kprev" src="${url}" alt="${esc(title)}">` : ''}${info ? `<p class="kinfo">${info}</p>` : ''}
    <div class="kbtns"><button class="btn red" id="kSave">${esc(btn)}</button></div>${photoNote()}`);
  sh.querySelector('#kSave').addEventListener('click', async () => { const how = await deliver(r.blob, r.name); if (how === 'downloaded') toast('Saved to your Downloads'); });
  return sh;
}
const keepTitle = () => `${viewSeason()} keepsakes`;
async function run(title, sub, msg, make, after) {
  const ui = busy(title, sub, msg);
  try { const r = await make(ui); if (ui.open()) after(r); }
  catch (e) { console.error(e); if (ui.open()) ui.msg('Something went wrong making that. Try again, ideally on a computer.'); }
}
K.open = async (kind, arg) => {
  photoFail = false;
  if (kind === 'menu') {
    const mine = myHome(), shared = !!seasonCfg().bookShared;
    openSheet(`${shTop(`Your ${viewSeason()} keepsakes`, 'Reindeer Games')}<div class="kmenu">
      <button class="btn block" data-keep="poster">🗺️ Rudolph’s Journey poster</button>
      ${mine ? `<button class="btn block" data-keep="card">✨ Your season card</button>` : ''}
      ${shared || isOrg() ? `<button class="btn block" data-keep="book">📖 Photo book (PDF)</button>` : ''}</div>`);
    return;
  }
  if (kind === 'poster') return run('Rudolph’s Journey', keepTitle(), 'Drawing Rudolph’s trail…', () => poster(),
    r => ready('Rudolph’s Journey', keepTitle(), r, { img: true, btn: canShareFiles() ? 'Save or print the poster' : 'Download the poster', info: `Print-ready poster (2:3), ${mb(r.blob)}. Prints well at 12 × 18, 20 × 30 or 24 × 36 in.` }));
  if (kind === 'card') {
    const id = arg || myHome()?.id;
    if (!id) { toast('Join a family to get a season card.'); return; }
    return run('Your season card', `${famN(id)} · ${viewSeason()}`, 'Adding up your season…', () => seasonCard(id),
      r => ready('Your season card', `${famN(id)} · ${viewSeason()}`, r, { img: true, btn: canShareFiles() ? 'Share ↗' : 'Download the card', info: 'Every family gets their own card. Find it again in the Trophy Room.' }));
  }
  if (kind === 'book') return run('Photo book', keepTitle(), 'Making the cover…', ui => photoBook((n, t) => ui.msg(`Making page ${n} of ${t}…`)),
    r => ready('Photo book', keepTitle(), r, { btn: 'Save the photo book (PDF)', info: `${r.pages} pages, 8 × 8 in., ${mb(r.blob)}. Print-on-demand sites like Blurb or Lulu take PDF uploads, or print it at home.` }));
  if (kind === 'log') { const r = stealLog(); const how = await deliver(r.blob, r.name, true); if (how === 'downloaded') toast('Saved the steal log to your Downloads'); return; }
  if (kind === 'all' || kind === 'gallery') {
    const t = kind === 'all' ? 'Download everything' : 'Download all', sub = kind === 'all' ? keepTitle() : `${viewSeason()} photos and videos`;
    const ui = busy(t, sub, 'Getting the list ready…');
    try {
      const r = await (kind === 'all' ? saveAll : saveGallery)(arg || null, ui);
      if (!ui.open()) return;
      const fail = r.failed ? ` ${plural(r.failed, 'file')} couldn’t be downloaded.` : '';
      const body = r.photos ? `<b>All done!</b> If you tapped Save, they’re in your Photos app.${fail}`
        : r.stopped ? `Stopped after ${plural(r.done, 'file')}.${fail}`
        : `<b>Done!</b> Saved ${plural(r.done, 'file')} to ${esc(r.where)}.${fail}`;
      openSheet(`${shTop(t, sub)}<p class="kinfo">${body}</p><button class="btn block" data-close>Close</button>`);
    } catch (e) {
      console.error(e);
      if (ui.open()) ui.msg(e && e.message === 'cors' ? (isOrg() ? 'The photos couldn’t be downloaded. Photo storage downloads (a one-time Google Cloud setting called CORS) need to be turned on first.' : 'The photos couldn’t be downloaded right now. Let the organizer know.') : e && e.name === 'AbortError' ? 'Stopped.' : 'Something went wrong. Try again in a minute.');
    }
  }
};
// Exposed for testing.
K._ = { season, cardStats, fileList, stealLog, poster, seasonCard, photoBook, pdf, Zip, crc32, saveFiles };
})();
