'use strict';
/* Nut Tower: the full-size nut-sorting puzzle. A turntable of tall bolts,
   no timer, no move limit, unlimited undo, progress saved.
   Engine (pure, testable in Node) + UI (browser only). */
(function (root) {

// ================================================================ ENGINE ====
const COLORS = ['#e23b3b', '#f28a1c', '#f2c21a', '#2fa84a', '#17b6c9', '#2f6fe0', '#9a4be0', '#ee5fb0', '#8a5a2b', '#eef0f4', '#2b3350'];
const HIDDEN = '#8b909b';
// full: bolts that end up filled; empty: extra bolts the shuffle may use; spare: one it never touches.
const SIZES = {
  big: { label: 'Big', full: 9, colors: 9, empty: 2, spare: 1, cap: 8 },
  huge: { label: 'Huge', full: 14, colors: 7, empty: 2, spare: 1, cap: 12 },
  absurd: { label: 'Absurd', full: 22, colors: 11, empty: 2, spare: 1, cap: 18 },
};
const HIDE = 0.55, CHUNK = 5;

function rngFrom(seed) {
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// A bolt is an array of nuts, bottom first: { id, c, hidden }.
const top = b => b[b.length - 1];
const complete = (b, cap) => b.length === cap && b.every(n => n.c === b[0].c && !n.hidden);
function runLen(b) {
  if (!b.length) return 0;
  let n = 1;
  while (n < b.length && !b[b.length - 1 - n].hidden && b[b.length - 1 - n].c === top(b).c) n++;
  return n;
}
const movable = (lv, i) => lv.bolts[i].length > 0 && !complete(lv.bolts[i], lv.cap);
function canMove(lv, i, j) {
  if (i === j || !movable(lv, i)) return false;
  const d = lv.bolts[j];
  return d.length < lv.cap && (!d.length || top(d).c === top(lv.bolts[i]).c);
}
// Moves as much of the top run as fits, then uncovers the run beneath.
function move(lv, i, j) {
  if (!canMove(lv, i, j)) return null;
  const s = lv.bolts[i], d = lv.bolts[j];
  const n = Math.min(runLen(s), lv.cap - d.length);
  d.push(...s.splice(s.length - n, n));
  let k = 0;
  if (s.length && top(s).hidden) {
    const c = top(s).c;
    while (k < s.length && s[s.length - 1 - k].hidden && s[s.length - 1 - k].c === c) { s[s.length - 1 - k].hidden = false; k++; }
  }
  const rec = [i, j, n, k];
  lv.hist.push(rec);
  if (lv.hist.length > 3000) lv.hist.shift();
  lv.moves++;
  return { rec, completed: complete(d, lv.cap) };
}
function undo(lv) {
  const rec = lv.hist.pop();
  if (!rec) return null;
  const [i, j, n, k] = rec, s = lv.bolts[i], d = lv.bolts[j];
  for (let q = 0; q < k; q++) s[s.length - 1 - q].hidden = true;
  s.push(...d.splice(d.length - n, n));
  lv.moves--;
  return rec;
}
const won = lv => lv.bolts.every(b => !b.length || complete(b, lv.cap));
const doneCount = lv => lv.bolts.filter(b => complete(b, lv.cap)).length;
function anyMove(lv) {
  for (let i = 0; i < lv.bolts.length; i++) {
    if (!movable(lv, i)) continue;
    const s = lv.bolts[i];
    for (let j = 0; j < lv.bolts.length; j++) {
      if (canMove(lv, i, j) && (lv.bolts[j].length || runLen(s) < s.length)) return true;
    }
  }
  return false;
}

const enc = bolts => bolts.map(b => b.map(n => String.fromCharCode((n.hidden ? 65 : 97) + n.c)).join(''));
function dec(strs) {
  let id = 0;
  return strs.map(s => [...s].map(ch => { const u = ch < 'a'; return { id: id++, c: ch.charCodeAt(0) - (u ? 65 : 97), hidden: u }; }));
}

/* Start from the solved tower and play legal moves backwards, so the shuffle
   is always solvable: every step is the exact reverse of a move the player can make. */
function generate(sizeKey, seed) {
  const Z = SIZES[sizeKey], rnd = rngFrom(seed);
  const pick = n => Math.floor(rnd() * n);
  const pal = COLORS.map((_, i) => i);
  for (let i = pal.length - 1; i > 0; i--) { const j = pick(i + 1); [pal[i], pal[j]] = [pal[j], pal[i]]; }
  const B = [];
  for (let b = 0; b < Z.full; b++) B.push(new Array(Z.cap).fill(pal[b % Z.colors]));
  for (let b = 0; b < Z.empty; b++) B.push([]);
  const usable = B.length;
  /* Dig each one-colour bolt down to a small base, a chunk at a time, burying the
     chunks on bolts that are already done. Nothing buried is ever dug up again. */
  const solution = [];
  const base = B.map((_, i) => i < Z.full ? (rnd() < 0.12 ? 0 : 1 + pick(4)) : 0);
  const covered = B.map((_, i) => i >= Z.full);
  let lastS = -1, lastD = -1, active = [];
  for (let guard = 0; guard < Z.full * Z.cap * 4; guard++) {
    // Only a couple of bolts are dug at once, so there is always room to finish them.
    active = active.filter(i => !covered[i] && B[i].length > base[i]);
    while (active.length < Z.empty) {
      const open = [];
      for (let i = 0; i < usable; i++) if (!covered[i] && B[i].length > base[i] && !active.includes(i)) open.push(i);
      if (!open.length) break;
      const fresh = open.filter(i => !active.some(a => B[a][0] === B[i][0]));
      const from = fresh.length ? fresh : open;
      active.push(from[pick(from.length)]);
    }
    if (!active.length) break;
    let D, d, c, len, m, cands = [];
    const find = (mm, early) => {
      const out = [];
      for (let S = 0; S < usable; S++) {
        if (S === D || (S === lastD && D === lastS)) continue;
        const sb = B[S];
        if (sb.length + mm > Z.cap || (sb.length && sb[sb.length - 1] === c)) continue;
        if (early ? !covered[S] && !active.includes(S) : (covered[S] || sb.length <= base[S])) out.push(S);
      }
      return out;
    };
    const tryDonor = (i, early) => {
      D = i; d = B[D]; c = d[0]; len = d.length;
      if (base[D] === 0 && len <= CHUNK) { m = len; cands = find(m, early); if (cands.length) return true; }
      if (len < 2) return false;
      for (m = Math.max(1, Math.min(1 + pick(CHUNK), len - base[D], len - 1)); m >= 1; m--) {
        cands = find(m, early);
        if (cands.length) return true;
      }
      return false;
    };
    const first = pick(active.length);
    let ok = false;
    for (let q = 0; q < active.length && !ok; q++) ok = tryDonor(active[(first + q) % active.length], false);
    for (let q = 0; q < active.length && !ok; q++) ok = tryDonor(active[(first + q) % active.length], true);
    if (!ok) { base[active[first]] = B[active[first]].length; continue; }   // this bolt stays as it is
    // Prefer roomy bolts, so heights stay ragged rather than everything filling evenly.
    let tot = 0;
    const w = cands.map(S => { const v = 0.3 + (Z.cap - B[S].length) / Z.cap; tot += v; return v; });
    let x = rnd() * tot, si = 0;
    while (si < cands.length - 1 && x >= w[si]) { x -= w[si]; si++; }
    const S = cands[si];
    B[S].push(...d.splice(len - m, m));
    covered[S] = true;
    if (!d.length) covered[D] = true;
    solution.push([S, D]);
    lastS = S; lastD = D;
  }
  solution.reverse();
  for (let b = 0; b < Z.spare; b++) B.push([]);
  // Lay the bolts out in a random order so the spare isn't always in the same spot.
  const order = B.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = pick(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  const where = []; order.forEach((from, to) => { where[from] = to; });
  let id = 0;
  const bolts = order.map(from => {
    const cols = B[from], out = [];
    let s = 0;
    while (s < cols.length) {
      let e = s; while (e < cols.length && cols[e] === cols[s]) e++;
      const hide = e < cols.length && rnd() < HIDE;      // never the top run
      for (let q = s; q < e; q++) out.push({ id: id++, c: cols[q], hidden: hide });
      s = e;
    }
    return out;
  });
  return { size: sizeKey, cap: Z.cap, bolts, moves: 0, hist: [], start: enc(bolts), seed,
    solution: solution.map(([a, b]) => [where[a], where[b]]) };
}

const Engine = { SIZES, COLORS, generate, canMove, move, undo, won, doneCount, anyMove, movable, runLen, complete, enc, dec };
if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
if (typeof document === 'undefined') return;

// ==================================================================== UI ====
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};
const TILT = 0.32, HID = COLORS.length;
const RGB = [...COLORS, HIDDEN].map(h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; });
function shade(ci, f) {
  const ch = v => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f);
  return `rgb(${ch(RGB[ci][0])},${ch(RGB[ci][1])},${ch(RGB[ci][2])})`;
}
const TOPC = RGB.map((_, i) => shade(i, 0.3)), EDGE = RGB.map((_, i) => shade(i, -0.55));

function open({ onClose } = {}) {
  if (document.querySelector('.nt')) return;
  const ov = document.createElement('div');
  ov.className = 'nt';
  ov.innerHTML = `
    <div class="nt-bar">
      <div class="nt-head"><b>Nut Tower</b><span class="nt-stat"></span></div>
      <button data-a="undo">Undo</button>
      <button data-a="restart">Restart</button>
      <button data-a="new">New</button>
      <button data-a="close" aria-label="Close">✕</button>
    </div>
    <div class="nt-stage"><canvas></canvas></div>
    <div class="nt-tip"></div>
    <div class="nt-panel" hidden></div>`;
  document.body.appendChild(ov);
  document.body.classList.add('pp-open');
  const $ = s => ov.querySelector(s);
  const cv = $('canvas'), ctx = cv.getContext('2d'), stage = $('.nt-stage'), panel = $('.nt-panel');
  let lv = null, G = null, pts = [], dpr = 1, phi = 0, vel = 0, sel = -1, lift = 0, fly = [], fx = [], raf = 0,
    dirty = true, closed = false, last = performance.now(), stuck = false, doneT = [], turned = store.get('nt.turned', false);

  // -------- state --------
  function save() {
    store.set('nt.save', { size: lv.size, cap: lv.cap, bolts: enc(lv.bolts), moves: lv.moves, hist: lv.hist.slice(-1500), start: lv.start });
  }
  function restore() {
    const s = store.get('nt.save', null);
    if (!s || !SIZES[s.size] || !Array.isArray(s.bolts)) return false;
    lv = { size: s.size, cap: s.cap, bolts: dec(s.bolts), moves: s.moves || 0, hist: s.hist || [], start: s.start };
    return true;
  }
  function begin(spin) {
    sel = -1; lift = 0; fly = []; fx = []; stuck = !won(lv) && !anyMove(lv);
    doneT = lv.bolts.map(b => (complete(b, lv.cap) ? 9 : 0));
    if (spin) { phi = -1.4; vel = 3.2; }
    layout(); status(); hidePanel();
  }
  function newGame(size) { lv = generate(size, (Math.random() * 2 ** 31) | 0); save(); begin(true); }
  function restart() { lv = { ...lv, bolts: dec(lv.start), moves: 0, hist: [] }; save(); begin(false); }
  function status() {
    const Z = SIZES[lv.size];
    $('.nt-stat').textContent = `${doneCount(lv)}/${Z.full} bolts · ${lv.moves} moves`;
    $('.nt-tip').textContent = stuck ? 'No moves left. Undo a few, or restart.'
      : !lv.moves && !turned ? 'Tap a bolt to lift its top nuts, then tap where they go. Drag sideways to turn the table.'
      : !turned ? 'Drag sideways to turn the table.' : '';
    $('[data-a=undo]').disabled = !lv.hist.length;
  }

  // -------- panels --------
  function hidePanel() { panel.hidden = true; panel.innerHTML = ''; }
  function showSizes() {
    panel.innerHTML = `<h3>Nut Tower</h3>
      <p>Sort the nuts until every bolt is one colour. No timer, no move limit, nothing to install. Every tower can be solved, and your progress is saved.</p>
      ${Object.entries(SIZES).map(([k, Z]) => `<button class="nt-size" data-size="${k}"><b>${Z.label}</b>
        <small>${Z.full + Z.empty + Z.spare} bolts · ${Z.full * Z.cap} nuts</small></button>`).join('')}
      ${lv ? '<button class="nt-ghost" data-p="cancel">Keep playing this one</button>' : '<button class="nt-ghost" data-p="close">Not now</button>'}`;
    panel.hidden = false;
  }
  function showConfirm() {
    panel.innerHTML = `<h3>Start over?</h3><p>This puts every nut back where it began.</p>
      <button class="nt-size" data-p="restart"><b>Restart this tower</b></button>
      <button class="nt-ghost" data-p="cancel">Keep going</button>`;
    panel.hidden = false;
  }
  function showWin() {
    const Z = SIZES[lv.size], moves = lv.moves;
    store.set('nt.save', null);
    panel.innerHTML = `<h3>Sorted! 🔩</h3><p>${Z.label} tower finished in ${moves} moves.</p>
      <button class="nt-size" data-p="sizes"><b>Another tower</b></button>
      <button class="nt-ghost" data-p="close">Close</button>`;
    panel.hidden = false;
  }
  panel.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.size) newGame(b.dataset.size);
    else if (b.dataset.p === 'cancel') hidePanel();
    else if (b.dataset.p === 'restart') restart();
    else if (b.dataset.p === 'sizes') { lv = null; showSizes(); }
    else if (b.dataset.p === 'close') close();
  });
  ov.querySelector('.nt-bar').addEventListener('click', e => {
    const a = e.target.closest('button')?.dataset.a;
    if (a === 'close') close();
    else if (!lv) return;
    else if (a === 'undo') doUndo();
    else if (a === 'restart') { if (lv.moves) showConfirm(); }
    else if (a === 'new') showSizes();
  });

  // -------- geometry --------
  function layout() {
    if (!lv) return;
    const N = lv.bolts.length;
    pts = [];
    for (let i = 0; i < N; i++) pts.push({ rad: Math.sqrt((i + 0.5) / N), th: i * 2.399963 });
    let minU = 9;
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      const a = pts[i], b = pts[j];
      minU = Math.min(minU, Math.hypot(a.rad * Math.cos(a.th) - b.rad * Math.cos(b.th), a.rad * Math.sin(a.th) - b.rad * Math.sin(b.th)));
    }
    const r = stage.getBoundingClientRect(), W = Math.max(200, r.width), H = Math.max(200, r.height), k = 1.1 / minU;
    const d = Math.max(12, Math.min(80, (W - 8) / (2 * k + 1.5), (H - 24) / ((lv.cap + 2.6) * 0.42 + (2 * k + 1.5) * TILT + 0.3)));
    // Nuts get taller when there is height to spare, so the tower fills the screen.
    const h = Math.max(d * 0.42, Math.min(d * 0.62, (H - 24 - ((2 * k + 1.5) * TILT + 0.3) * d) / (lv.cap + 2.6)));
    G = { W, H, d, h, Rb: k * d, Rt: k * d + d * 0.75, cx: W / 2 };
    G.cy = H - 8 - d * 0.3 - G.Rt * TILT;
    dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    dirty = true;
  }
  function proj(i) {
    const a = pts[i].th + phi, rr = G.Rb * pts[i].rad, z = rr * Math.cos(a);
    return { x: G.cx + rr * Math.sin(a), z, y: G.cy + z * TILT };
  }
  // A finished bolt shows its cap for a moment, then fades away to clear the view.
  const vis = i => Math.max(0, Math.min(1, 1 - (doneT[i] - 0.8) / 0.45));
  const liftOf = (i, s) => (i === sel && s >= lv.bolts[i].length - runLen(lv.bolts[i]) ? lift * G.h * 1.3 : 0);

  // -------- drawing --------
  let V = [], faces = [], FC = [], front = null;
  function facets() {
    const R = G.d / 2;
    V = []; faces = [];
    for (let k = 0; k < 6; k++) { const a = phi + k * Math.PI / 3; V.push({ x: R * Math.sin(a), y: R * Math.cos(a) * TILT }); }
    for (let k = 0; k < 6; k++) {
      const n = phi + k * Math.PI / 3 + Math.PI / 6, cn = Math.cos(n);
      if (cn <= 0.02) continue;
      const light = (Math.cos(n + 0.65) + 1) / 2;
      faces.push({ a: V[k], b: V[(k + 1) % 6], cn, sh: -0.45 + 0.6 * light, mx: (V[k].x + V[(k + 1) % 6].x) / 2, my: (V[k].y + V[(k + 1) % 6].y) / 2 });
    }
    faces.forEach(f => { if (f.a.x > f.b.x) [f.a, f.b] = [f.b, f.a]; });
    faces.sort((p, q) => p.mx - q.mx);
    front = faces.reduce((p, q) => (q.cn > p.cn ? q : p));
    FC = RGB.map((_, ci) => faces.map(f => shade(ci, f.sh)));
  }
  function drawNut(x, yb, nut) {
    const h = G.h, ci = nut.hidden ? HID : nut.c, cols = FC[ci];
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      ctx.fillStyle = cols[i];
      ctx.beginPath();
      ctx.moveTo(x + f.a.x, yb - h + f.a.y); ctx.lineTo(x + f.b.x, yb - h + f.b.y);
      ctx.lineTo(x + f.b.x, yb + f.b.y + 0.5); ctx.lineTo(x + f.a.x, yb + f.a.y + 0.5);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = EDGE[ci]; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + faces[0].a.x, yb + faces[0].a.y);
    faces.forEach(f => ctx.lineTo(x + f.b.x, yb + f.b.y));
    ctx.stroke();
    if (nut.hidden && h >= 8) {
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.fillText('?', x + front.mx, yb - h * 0.46 + front.my);
    }
  }
  function drawTop(x, yt, nut) {
    const ci = nut.hidden ? HID : nut.c;
    ctx.fillStyle = TOPC[ci];
    ctx.beginPath();
    V.forEach((v, k) => (k ? ctx.lineTo(x + v.x, yt + v.y) : ctx.moveTo(x + v.x, yt + v.y)));
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = EDGE[ci]; ctx.lineWidth = 1; ctx.stroke();
  }
  function drawRod(x, y0, y1, threads) {
    const rw = G.d * 0.26;
    if (y1 - y0 < 1) return;
    ctx.fillStyle = '#8891a1'; ctx.fillRect(x - rw / 2, y0, rw, y1 - y0);
    ctx.fillStyle = '#eef1f6'; ctx.fillRect(x - rw * 0.2, y0, rw * 0.36, y1 - y0);
    if (threads) {
      ctx.strokeStyle = 'rgba(60,70,90,.5)'; ctx.lineWidth = 1;
      ctx.beginPath();
      const step = Math.max(3, G.h * 0.3);
      for (let y = y0 + step; y < y1; y += step) { ctx.moveTo(x - rw / 2, y + 1); ctx.lineTo(x + rw / 2, y - 1); }
      ctx.stroke();
    }
    ctx.fillStyle = '#f7f9fc';
    ctx.beginPath(); ctx.ellipse(x, y0, rw / 2, rw / 2 * TILT, 0, 0, Math.PI * 2); ctx.fill();
  }

  function draw() {
    const { W, H, d, h } = G;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // turntable
    const rim = d * 0.3;
    ctx.fillStyle = 'rgba(70,45,20,.22)';
    ctx.beginPath(); ctx.ellipse(G.cx, G.cy + rim + 5, G.Rt * 1.03, G.Rt * TILT * 1.05, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7d4f27';
    ctx.beginPath(); ctx.ellipse(G.cx, G.cy + rim, G.Rt, G.Rt * TILT, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(G.cx - G.Rt, G.cy, G.Rt * 2, rim);
    const wood = ctx.createLinearGradient(G.cx - G.Rt, 0, G.cx + G.Rt, 0);
    wood.addColorStop(0, '#b97a43'); wood.addColorStop(0.5, '#d39a5f'); wood.addColorStop(1, '#a96b38');
    ctx.fillStyle = wood;
    ctx.beginPath(); ctx.ellipse(G.cx, G.cy, G.Rt, G.Rt * TILT, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(90,50,15,.25)'; ctx.lineWidth = 1.5;
    [0.93, 0.6, 0.3].forEach(q => { ctx.beginPath(); ctx.ellipse(G.cx, G.cy, G.Rt * q, G.Rt * TILT * q, 0, 0, Math.PI * 2); ctx.stroke(); });
    // a notch on the rim so turning the table is visible
    for (let q = 0; q < 8; q++) {
      const a = phi + q * Math.PI / 4;
      if (Math.cos(a) < 0.1) continue;
      ctx.fillStyle = 'rgba(60,35,10,.35)';
      ctx.fillRect(G.cx + G.Rt * Math.sin(a) * 0.985 - 1.5, G.cy + G.Rt * Math.cos(a) * TILT + rim * 0.25, 3, rim * 0.5);
    }

    facets();
    ctx.font = `700 ${Math.round(h * 0.78)}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const P = lv.bolts.map((_, i) => proj(i));
    const order = P.map((_, i) => i).sort((a, b) => P[a].z - P[b].z);
    const flying = new Map(fly.map(f => [f.id, f]));
    const selRun = sel >= 0 ? runLen(lv.bolts[sel]) : 0;
    for (const i of order) {
      const p = P[i], bolt = lv.bolts[i], target = sel >= 0 && canMove(lv, sel, i);
      const alpha = vis(i);
      if (alpha <= 0) continue;
      ctx.globalAlpha = alpha;
      p.y -= (1 - alpha) * h * 1.5;
      const rodTop = p.y - (lv.cap + 0.8) * h;
      ctx.fillStyle = 'rgba(40,25,10,.25)';
      ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 2, d * 0.66, d * 0.66 * TILT, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = target ? '#ffd84a' : '#2b3040';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, d * 0.6, d * 0.6 * TILT, 0, 0, Math.PI * 2); ctx.fill();
      drawRod(p.x, rodTop, p.y, false);
      let n = bolt.length;
      while (n > 0 && flying.has(bolt[n - 1].id)) n--;
      if (i === sel) n = Math.min(n, bolt.length - selRun);
      for (let s = 0; s < n; s++) drawNut(p.x, p.y - s * h, bolt[s]);
      const yt = p.y - n * h;
      if (n) drawTop(p.x, yt, bolt[n - 1]);
      drawRod(p.x, rodTop, yt, true);
      if (n === bolt.length && complete(bolt, lv.cap)) {
        ctx.fillStyle = '#c9d0db';
        ctx.beginPath(); ctx.ellipse(p.x, rodTop + h * 0.1, d * 0.3, d * 0.3 * TILT + h * 0.1, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(p.x, rodTop + h * 0.1, d * 0.3, h * 0.5, 0, Math.PI, 0); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.ellipse(p.x - d * 0.08, rodTop - h * 0.15, d * 0.1, h * 0.12, -0.4, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    // on top of everything: where the lifted nuts can go, the lifted nuts, nuts in flight
    if (sel >= 0) {
      for (const i of order) {
        if (!canMove(lv, sel, i)) continue;
        const p = P[i], y = p.y - (lv.cap + 1.15) * h, s = Math.max(5, d * 0.16);
        ctx.fillStyle = '#ffd84a'; ctx.strokeStyle = '#7a5a00'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(p.x - s, y - s * 1.3); ctx.lineTo(p.x + s, y - s * 1.3); ctx.lineTo(p.x, y); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      const p = P[sel], bolt = lv.bolts[sel], up = lift * h * 1.3;
      for (let s = bolt.length - selRun; s < bolt.length; s++) drawNut(p.x, p.y - s * h - up, bolt[s]);
      drawTop(p.x, p.y - bolt.length * h - up, bolt[bolt.length - 1]);
      drawRod(p.x, p.y - (lv.cap + 0.8) * h, p.y - bolt.length * h - up, true);
    }
    fly.forEach(f => {
      if (f.t <= 0 && !f.shown) return;
      const a = P[f.src], b = P[f.dst], t = Math.max(0, Math.min(1, f.t)), e = t * t * (3 - 2 * t);
      const x = a.x + (b.x - a.x) * e;
      const y = (a.y - f.sslot * h - f.up) * (1 - e) + (b.y - f.dslot * h) * e - Math.sin(Math.PI * e) * h * 2.2;
      drawNut(x, y, f.nut); drawTop(x, y - h, f.nut);
    });
    fx.forEach(f => {
      ctx.globalAlpha = Math.max(0, Math.min(1, f.life / f.max * 1.5));
      if (f.text) {
        ctx.font = `${f.size}px "Lilita One", system-ui, sans-serif`;
        ctx.lineWidth = 4; ctx.strokeStyle = '#3d2a08'; ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = '#fff7b0'; ctx.fillText(f.text, f.x, f.y);
      } else { ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.fillStyle = f.color; ctx.fillRect(-4, -2, 8, 4); ctx.restore(); }
    });
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    if (closed) return;
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
    if (lv && G) {
      if (!drag && Math.abs(vel) > 0.02) { phi += vel * dt; vel *= Math.pow(0.03, dt); dirty = true; }
      const want = sel >= 0 ? 1 : 0;
      if (lift !== want) { lift = want > lift ? Math.min(1, lift + dt * 9) : Math.max(0, lift - dt * 9); dirty = true; }
      if (fly.length) {
        fly.forEach(f => { f.t += dt / f.dur; if (f.t > 0) f.shown = true; });
        fly = fly.filter(f => f.t < 1); dirty = true;
      }
      const busy = new Set(fly.map(f => f.dst));
      lv.bolts.forEach((b, i) => {
        if (!complete(b, lv.cap)) { if (doneT[i]) { doneT[i] = 0; dirty = true; } }
        else if (!busy.has(i) && doneT[i] < 2) { doneT[i] += dt; dirty = true; }
      });
      if (fx.length) {
        fx.forEach(f => { f.life -= dt; f.y += (f.vy || 0) * dt; f.x += (f.vx || 0) * dt; if (f.g) f.vy += f.g * dt; if (f.vr) f.rot += f.vr * dt; });
        fx = fx.filter(f => f.life > 0); dirty = true;
      }
      if (dirty) { dirty = false; draw(); }
    }
    raf = requestAnimationFrame(frame);
  }

  // -------- play --------
  function launch(src, dst, n, up) {
    // the n nuts now on top of dst came off the top of src
    const d = lv.bolts[dst], s0 = lv.bolts[src].length;
    for (let q = 0; q < n; q++) {
      fly.push({ id: d[d.length - n + q].id, nut: d[d.length - n + q], src, sslot: s0 + q, dst, dslot: d.length - n + q, up, t: -(n - 1 - q) * 0.035 / 0.26, dur: 0.26 });
    }
  }
  function tapBolt(i) {
    if (!lv || !panel.hidden || won(lv)) return;
    if (i < 0) sel = -1;
    else if (sel < 0) { if (movable(lv, i)) { sel = i; lift = 0; } }
    else if (i === sel) sel = -1;
    else if (canMove(lv, sel, i)) {
      const from = sel, up = lift * G.h * 1.3;
      const res = move(lv, from, i);
      sel = -1; lift = 0;
      launch(from, i, res.rec[2], up);
      if (res.completed) {
        const p = proj(i);
        fx.push({ text: 'TIGHT!', x: p.x, y: p.y - (lv.cap + 1.6) * G.h, vy: -G.h * 1.4, size: Math.max(16, G.h * 1.3), life: 1, max: 1 });
        if (navigator.vibrate) try { navigator.vibrate(30); } catch { /* ignore */ }
      }
      stuck = !won(lv) && !anyMove(lv);
      save();
      if (won(lv)) {
        const cols = [...COLORS, '#ffffff'];
        for (let q = 0; q < 140; q++) fx.push({ x: G.W / 2, y: G.H * 0.55, vx: (Math.random() - .5) * G.W * 1.6, vy: -G.H * (0.5 + Math.random() * 0.8), g: G.H * 1.3, rot: Math.random() * 6, vr: (Math.random() - .5) * 12, color: cols[q % cols.length], life: 2.4, max: 2.4 });
        setTimeout(() => { if (!closed) showWin(); }, 1100);
      }
    }
    else if (movable(lv, i)) { sel = i; lift = 0; }
    else sel = -1;
    status(); dirty = true;
  }
  function doUndo() {
    if (!lv || !panel.hidden) return;
    sel = -1;
    const rec = undo(lv);
    if (!rec) return;
    launch(rec[1], rec[0], rec[2], 0);
    stuck = !anyMove(lv);
    save(); status(); dirty = true;
  }
  function hitAt(x, y) {
    const { d, h } = G;
    const P = lv.bolts.map((_, i) => proj(i));
    const order = P.map((_, i) => i).sort((a, b) => P[b].z - P[a].z);
    for (const i of order) {
      const n = lv.bolts[i].length;
      if (!n || vis(i) < 0.5) continue;
      const topY = P[i].y - n * h - (i === sel ? h * 1.3 : 0) - d * TILT / 2;
      if (Math.abs(x - P[i].x) < d / 2 && y >= topY - 3 && y <= P[i].y + d * TILT / 2) return i;
    }
    for (const i of order) {
      if (vis(i) < 0.5) continue;
      if (Math.abs(x - P[i].x) < d / 2 && y >= P[i].y - (lv.cap + 2.2) * h && y <= P[i].y + d * TILT) return i;
    }
    return -1;
  }

  // -------- input --------
  let drag = null;
  cv.addEventListener('pointerdown', e => {
    if (!lv || !panel.hidden) return;
    drag = { x0: e.clientX, x: e.clientX, t: performance.now(), moved: false, id: e.pointerId };
    vel = 0;
    try { cv.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  cv.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x0) > 8) drag.moved = true;
    if (drag.moved) {
      const now = performance.now(), dphi = (e.clientX - drag.x) / (G.Rb + G.d * 0.5);
      phi += dphi;
      vel = vel * 0.5 + 0.5 * dphi / Math.max(0.004, (now - drag.t) / 1000);
      drag.t = now; dirty = true;
    }
    drag.x = e.clientX;
  });
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (d.moved) {
      if (performance.now() - d.t > 90) vel = 0;
      vel = Math.max(-9, Math.min(9, vel));
      if (!turned) { turned = true; store.set('nt.turned', true); status(); }
      return;
    }
    if (e.type === 'pointercancel') return;
    const r = cv.getBoundingClientRect();
    tapBolt(hitAt(e.clientX - r.left, e.clientY - r.top));
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  const onKey = e => {
    e.stopPropagation();
    const k = e.key.toLowerCase();
    if (k === 'escape') { if (!panel.hidden && lv) hidePanel(); else close(); }
    else if (!lv || !panel.hidden) return;
    else if (k === 'arrowleft') { phi -= 0.26; dirty = true; }
    else if (k === 'arrowright') { phi += 0.26; dirty = true; }
    else if (k === 'z' || k === 'u') { e.preventDefault(); doUndo(); }
  };
  const onResize = () => layout();
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);

  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    ov.remove();
    document.body.classList.remove('pp-open');
    onClose && onClose();
  }

  root.NutTower._debug = () => ({ lv, G, sel, phi, flying: fly.length, tap: tapBolt, hitAt, proj, setPhi: v => { phi = v; vel = 0; dirty = true; } });
  requestAnimationFrame(() => {
    if (restore()) begin(false); else showSizes();
    last = performance.now();
    raf = requestAnimationFrame(frame);
  });
}
root.NutTower = { open, Engine };
})(typeof window !== 'undefined' ? window : globalThis);
