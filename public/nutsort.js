'use strict';
/* Nut Sort: move coloured nuts between bolts until every bolt is one colour.
   Engine (pure, testable in Node) + UI (browser only, uses AdShell). */
(function (root) {

// ================================================================ ENGINE ====
const PALETTE = ['#e63946', '#ffc21a', '#2dc653', '#2f8cff', '#a45ee5', '#ff8a1f', '#ff5fa2', '#19c2c2'];

function rngFrom(seed) {
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

function params(level) {
  if (level <= 1) return { k: 3, cap: 3, hide: 0 };
  if (level <= 3) return { k: 4, cap: 4, hide: 0.15 };
  if (level <= 6) return { k: 5, cap: 4, hide: 0.3 };
  return { k: 6, cap: 4, hide: 0.4 };
}

// A bolt is an array of nuts, bottom first: { id, c (colour index), hidden }.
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
// Moves as much of the top run as fits. Returns the nuts moved, top one first.
function move(lv, i, j) {
  if (!canMove(lv, i, j)) return null;
  const s = lv.bolts[i], d = lv.bolts[j];
  const n = Math.min(runLen(s), lv.cap - d.length);
  const moved = [];
  for (let k = 0; k < n; k++) { const nut = s.pop(); d.push(nut); moved.push(nut); }
  let revealed = null;
  if (s.length && top(s).hidden) { top(s).hidden = false; revealed = top(s); }
  lv.left--;
  return { moved, revealed, completed: complete(d, lv.cap) };
}
const won = lv => lv.bolts.every(b => !b.length || complete(b, lv.cap));
// A move that gets somewhere: not just shuffling a one-colour bolt onto an empty one.
function usefulMoves(lv) {
  const out = [];
  for (let i = 0; i < lv.bolts.length; i++) {
    if (!movable(lv, i)) continue;
    const s = lv.bolts[i];
    let usedEmpty = false;
    for (let j = 0; j < lv.bolts.length; j++) {
      if (!canMove(lv, i, j)) continue;
      if (!lv.bolts[j].length) {
        if (usedEmpty || runLen(s) === s.length) continue;
        usedEmpty = true;
      }
      out.push([i, j]);
    }
  }
  return out;
}
const stuck = lv => !won(lv) && usefulMoves(lv).length === 0;

// ---- solver: weighted best-first over string states (upper case = hidden) ----
const enc = lv => lv.bolts.map(b => b.map(n => String.fromCharCode((n.hidden ? 65 : 97) + n.c)).join(''));
function sRun(s) {
  const t = s[s.length - 1];
  let n = 1;
  while (n < s.length && s[s.length - 1 - n] === t) n++;
  return n;
}
const sDone = (s, cap) => s.length === cap && sRun(s) === cap;
function sHeur(st) {
  let h = 0;
  for (const s of st) {
    if (!s.length) continue;
    const b = s[0].toLowerCase();
    let p = 1;
    while (p < s.length && s[p].toLowerCase() === b) p++;
    h += s.length - p;
  }
  return h;
}
function solve(start, cap, maxNodes = 40000) {
  const key = st => st.slice().sort().join('|');
  const isWon = st => st.every(s => !s.length || sDone(s, cap));
  const buckets = [];
  const push = node => { const f = node.g * 2 + node.h * 3; (buckets[f] || (buckets[f] = [])).push(node); };
  const seen = new Map();
  const first = { st: start, g: 0, h: sHeur(start), prev: null, mv: null };
  push(first); seen.set(key(start), 0);
  let nodes = 0;
  for (let f = 0; f < buckets.length; f++) {
    const bk = buckets[f];
    while (bk && bk.length) {
      const cur = bk.pop();
      if (isWon(cur.st)) {
        const path = [];
        for (let n = cur; n.mv; n = n.prev) path.push(n.mv);
        return path.reverse();
      }
      if (++nodes > maxNodes) return null;
      const st = cur.st;
      for (let i = 0; i < st.length; i++) {
        const s = st[i];
        if (!s.length || sDone(s, cap)) continue;
        const t = s[s.length - 1], run = sRun(s);
        let usedEmpty = false;
        for (let j = 0; j < st.length; j++) {
          if (j === i) continue;
          const d = st[j];
          if (d.length >= cap) continue;
          if (d.length) { if (d[d.length - 1] !== t) continue; }
          else { if (usedEmpty || run === s.length) continue; usedEmpty = true; }
          const n = Math.min(run, cap - d.length);
          let rest = s.slice(0, s.length - n);
          if (rest.length) rest = rest.slice(0, -1) + rest[rest.length - 1].toLowerCase();
          const nx = st.slice(); nx[i] = rest; nx[j] = d + t.repeat(n);
          const k = key(nx), g = cur.g + 1;
          if (seen.has(k) && seen.get(k) <= g) continue;
          seen.set(k, g);
          const node = { st: nx, g, h: sHeur(nx), prev: cur, mv: [i, j] };
          push(node);
          if (node.g * 2 + node.h * 3 < f) f = node.g * 2 + node.h * 3 - 1;
        }
      }
    }
  }
  return null;
}

function generate(level, seed) {
  const P = params(level);
  for (let attempt = 0; ; attempt++) {
    const rnd = rngFrom(seed + attempt * 7919);
    const cols = PALETTE.map((_, i) => i);
    for (let i = cols.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cols[i], cols[j]] = [cols[j], cols[i]]; }
    const nuts = [];
    for (let c = 0; c < P.k; c++) for (let n = 0; n < P.cap; n++) nuts.push(cols[c]);
    for (let i = nuts.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [nuts[i], nuts[j]] = [nuts[j], nuts[i]]; }
    const bolts = [];
    let id = 0;
    for (let b = 0; b < P.k; b++) {
      bolts.push(nuts.slice(b * P.cap, (b + 1) * P.cap).map((c, s) => ({ id: id++, c, hidden: s < P.cap - 1 && rnd() < P.hide })));
    }
    bolts.push([], []);
    const lv = { cap: P.cap, bolts, level, left: 0 };
    if (bolts.some(b => b.length && b.every(n => n.c === b[0].c))) continue;
    const sol = solve(enc(lv), P.cap);
    if (!sol || sol.length < P.k * 2) continue;
    lv.solution = sol;
    lv.budget = lv.left = sol.length + (level <= 1 ? 5 : 3);
    return lv;
  }
}

const Engine = { generate, canMove, move, won, stuck, movable, runLen, complete, usefulMoves, solve, enc, params, PALETTE };
if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
if (typeof document === 'undefined') return;

// ==================================================================== UI ====
const BANNERS = ['Only 1% can sort these!', 'Brain training for GENIUSES 🧠', 'IQ 140+ ONLY 🔩', 'So satisfying!! 😍',
  'My plumber couldn\'t do this', 'Tighten up your brain 🔧', 'HARDEST LEVEL EVER', 'Just one more bolt…'];

function open({ onDone, rewards = { win: 15, fail: 8, skip: 5 } }) {
  const store = AdShell.store;
  const shell = AdShell.create({ theme: 'ns', rewards, onDone, onRetry: () => load(true), onClose: () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); } });
  const cv = shell.canvas, ctx = cv.getContext('2d');
  let levelNo = store.get('ns.level', 1);
  let lv = null, seed = 0, raf = 0, dpr = 1, G = null, pos = {}, fx = [], shake = [], sel = -1, ended = 0, resultShown = false, touched = false;

  function load(retry) {
    if (!retry) seed = (Math.random() * 1e9) | 0;
    lv = generate(levelNo, seed);
    pos = {}; fx = []; sel = -1; ended = 0; resultShown = false; touched = false;
    shake = lv.bolts.map(() => 0);
    shell.hideResult();
    shell.setLevel(`Level ${levelNo.toLocaleString()} of 9,999`);
    shell.setBanner(BANNERS[(levelNo - 1) % BANNERS.length]);
    resize(); tip();
    lv.bolts.forEach((b, i) => b.forEach((n, s) => { const h = home(i, s, false); pos[n.id] = { x: h.x, y: h.y, queue: [], delay: 0 }; }));
  }
  function tip() {
    shell.setTip(levelNo === 1 && !touched
      ? 'Tap a bolt to lift its top nuts, then tap where they go.'
      : `Moves left: <b>${lv.left}</b> 🔧`);
  }

  function resize() {
    if (!lv) return;
    const r = shell.stage.getBoundingClientRect();
    const n = lv.bolts.length, rowU = lv.cap + 4.2;
    const fit = rows => Math.min(40, (r.width - 16) / (Math.ceil(n / rows) * 3.15), (r.height - 16) / (rows * rowU));
    const rows = fit(2) > fit(1) * 1.05 ? 2 : 1, per = Math.ceil(n / rows);
    const u = Math.max(12, fit(rows));
    const slot = u * 3.15, w = per * slot + 16, h = rows * rowU * u + 16;
    dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    G = { u, slot, per, rows, rowH: rowU * u, w, h, nutW: u * 2.1 };
  }
  function boltXY(i) {
    const row = Math.floor(i / G.per), inRow = Math.min(G.per, lv.bolts.length - row * G.per);
    const x0 = (G.w - inRow * G.slot) / 2;
    return { x: x0 + (i % G.per + 0.5) * G.slot, base: 8 + (row + 1) * G.rowH - G.u * 0.9 };
  }
  // Resting place of slot s on bolt i; lifted nuts hover above the rod.
  function home(i, s, lifted, fromTop = 0) {
    const b = boltXY(i);
    if (lifted) return { x: b.x, y: b.base - (lv.cap + 1.75 + fromTop) * G.u };
    return { x: b.x, y: b.base - (s + 0.5) * G.u };
  }

  // -------- drawing --------
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function shadeHex(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    const ch = v => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)));
    return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
  }
  function drawNut(nut, x, y) {
    const u = G.u, w = G.nutW, h = u * 0.94, col = nut.hidden ? '#8b909b' : PALETTE[nut.c];
    ctx.save(); ctx.translate(x, y);
    rr(-w / 2, -h / 2, w, h, u * 0.24); ctx.save(); ctx.clip();
    ctx.fillStyle = shadeHex(col, -0.16); ctx.fillRect(-w / 2, -h / 2, w / 4, h);
    const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, shadeHex(col, 0.38)); g.addColorStop(0.3, col); g.addColorStop(1, shadeHex(col, -0.1));
    ctx.fillStyle = g; ctx.fillRect(-w / 4, -h / 2, w / 2, h);
    ctx.fillStyle = shadeHex(col, -0.32); ctx.fillRect(w / 4, -h / 2, w / 4, h);
    ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.fillRect(-w / 2, -h / 2, w, h * 0.13);
    ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.fillRect(-w / 2, h / 2 - h * 0.12, w, h * 0.12);
    ctx.restore();
    ctx.strokeStyle = shadeHex(col, -0.5); ctx.lineWidth = 1.2; ctx.stroke();
    if (nut.hidden) {
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = `700 ${u * 0.62}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', 0, u * 0.03);
    }
    ctx.restore();
  }
  function drawRod(i, canDrop) {
    const u = G.u, b = boltXY(i), x = b.x + Math.sin(performance.now() / 22) * shake[i] * u * 0.25;
    const topY = b.base - (lv.cap + 0.85) * u, rw = u * 0.62;
    // base plate
    ctx.fillStyle = 'rgba(60,35,10,.25)'; ctx.beginPath(); ctx.ellipse(x, b.base + u * 0.42, G.nutW * 0.72, u * 0.26, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = canDrop ? '#ffe45c' : '#2b3040'; rr(x - G.nutW * 0.62, b.base, G.nutW * 1.24, u * 0.42, u * 0.2); ctx.fill();
    ctx.strokeStyle = canDrop ? '#c79a00' : '#161922'; ctx.lineWidth = 1.2; ctx.stroke();
    // threaded rod
    const g = ctx.createLinearGradient(x - rw / 2, 0, x + rw / 2, 0);
    g.addColorStop(0, '#8f98a8'); g.addColorStop(0.4, '#f2f5fa'); g.addColorStop(1, '#7c8596');
    ctx.fillStyle = g; rr(x - rw / 2, topY, rw, b.base - topY + 2, rw * 0.3); ctx.fill();
    ctx.strokeStyle = 'rgba(70,80,100,.55)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let y = topY + u * 0.3; y < b.base; y += u * 0.2) { ctx.moveTo(x - rw / 2, y + u * 0.06); ctx.lineTo(x + rw / 2, y - u * 0.06); }
    ctx.stroke();
    return x;
  }
  function drawCap(i) {
    const u = G.u, b = boltXY(i), bolt = lv.bolts[i], y = b.base - lv.cap * u, col = PALETTE[bolt[0].c];
    ctx.fillStyle = shadeHex(col, -0.25); rr(b.x - G.nutW * 0.36, y - u * 0.34, G.nutW * 0.72, u * 0.36, u * 0.12); ctx.fill();
    const g = ctx.createRadialGradient(b.x - u * 0.15, y - u * 0.55, 1, b.x, y - u * 0.4, u * 0.6);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#9aa3b3');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(b.x, y - u * 0.36, u * 0.46, u * 0.3, 0, Math.PI, 0); ctx.fill();
  }

  function draw() {
    const W = G.w, H = G.h, u = G.u;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // wooden board
    const wood = ctx.createLinearGradient(0, 0, 0, H);
    wood.addColorStop(0, '#f6dfb1'); wood.addColorStop(1, '#e2bd7e');
    ctx.fillStyle = wood; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(150,100,40,.13)'; ctx.lineWidth = 2;
    for (let y = 14; y < H; y += 22) { ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(W * 0.3, y + 7, W * 0.7, y - 7, W, y + 3); ctx.stroke(); }
    for (let r = 1; r <= G.rows; r++) {
      ctx.fillStyle = 'rgba(120,75,25,.2)'; ctx.fillRect(0, 8 + r * G.rowH - u * 0.55, W, u * 0.4);
    }
    const selOk = sel >= 0;
    const flying = [];
    lv.bolts.forEach((bolt, i) => {
      const done = complete(bolt, lv.cap);
      const x = drawRod(i, selOk && canMove(lv, sel, i));
      bolt.forEach((n, s) => {
        const p = pos[n.id];
        const lifted = i === sel && s >= bolt.length - runLen(bolt);
        if (lifted || p.queue.length || p.delay > 0) flying.push([n, p]);
        else drawNut(n, p.x + (x - boltXY(i).x), p.y);
      });
      if (done && bolt.every(n => !pos[n.id].queue.length && Math.abs(pos[n.id].y - home(i, bolt.indexOf(n), false).y) < 1)) drawCap(i);
    });
    flying.forEach(([n, p]) => {
      drawNut(n, p.x, p.y);
    });
    fx.forEach(f => {
      ctx.globalAlpha = Math.max(0, Math.min(1, f.life / f.max * 1.5));
      if (f.text) {
        ctx.font = `${f.size || u}px "Lilita One", system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (f.stroke) { ctx.lineWidth = 4; ctx.strokeStyle = '#3d2a08'; ctx.strokeText(f.text, f.x, f.y); }
        ctx.fillStyle = f.color || '#fff'; ctx.fillText(f.text, f.x, f.y);
      } else if (f.rect) {
        ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.fillStyle = f.color; ctx.fillRect(-4, -2, 8, 4); ctx.restore();
      } else { ctx.fillStyle = f.color; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill(); }
    });
    ctx.globalAlpha = 1;
  }

  // -------- animation --------
  let last = performance.now();
  function settled() {
    return sel < 0 && lv.bolts.every((b, i) => b.every((n, s) => {
      const p = pos[n.id], h = home(i, s, false);
      return !p.queue.length && p.delay <= 0 && Math.abs(p.x - h.x) + Math.abs(p.y - h.y) < 1;
    }));
  }
  function frame(now) {
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
    const speed = G.u * 42 * dt;
    lv.bolts.forEach((bolt, i) => {
      const run = runLen(bolt);
      bolt.forEach((n, s) => {
        const p = pos[n.id];
        if (p.delay > 0) { p.delay -= dt; return; }
        const lifted = i === sel && s >= bolt.length - run;
        const t = p.queue.length ? p.queue[0] : home(i, s, lifted, s - (bolt.length - run));
        const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy);
        if (d <= speed || d < 0.01) { p.x = t.x; p.y = t.y; if (p.queue.length) p.queue.shift(); }
        else { p.x += dx / d * speed; p.y += dy / d * speed; }
      });
    });
    shake = shake.map(v => Math.max(0, v - dt * 3.5));
    fx.forEach(f => { f.life -= dt; if (f.vy) f.y += f.vy * dt; if (f.vx) f.x += f.vx * dt; if (f.g) f.vy += f.g * dt; if (f.vr) f.rot += f.vr * dt; });
    fx = fx.filter(f => f.life > 0);

    if (!resultShown && settled()) {
      const w = won(lv), lost = !w && (lv.left <= 0 || stuck(lv));
      if (w || lost) {
        if (!ended) { ended = now; if (w) confetti(); }
        if (now - ended > (w ? 900 : 500)) {
          resultShown = true;
          if (w) { levelNo++; store.set('ns.level', levelNo); shell.showResult(true); }
          else shell.showResult(false, lv.left <= 0 ? 'Out of moves. And no, there\'s no ad for more. 🔧' : 'Everything\'s jammed. Totally nuts. 🔩');
        }
      }
    }
    draw();
    raf = requestAnimationFrame(frame);
  }
  function confetti() {
    const cols = [...PALETTE, '#ffffff'];
    for (let i = 0; i < 110; i++) fx.push({ rect: true, x: G.w / 2, y: G.h * 0.6, vx: (Math.random() - .5) * G.w * 1.6, vy: -G.h * (0.6 + Math.random() * 0.9), g: G.h * 1.4, rot: Math.random() * 6, vr: (Math.random() - .5) * 12, color: cols[i % cols.length], life: 2.2, max: 2.2 });
  }

  // -------- input --------
  function tapBolt(i) {
    if (resultShown || ended || won(lv) || lv.left <= 0) return;
    touched = true;
    if (sel < 0) { if (movable(lv, i)) sel = i; else shake[i] = 1; }
    else if (i === sel) sel = -1;
    else if (canMove(lv, sel, i)) {
      const from = sel, src = boltXY(from), dst = boltXY(i);
      const res = move(lv, from, i);
      sel = -1;
      res.moved.forEach((n, k) => {
        const y0 = src.base - (lv.cap + 1.75) * G.u, y1 = dst.base - (lv.cap + 1.75) * G.u;
        pos[n.id].queue = [{ x: src.x, y: Math.min(pos[n.id].y, y0) }, { x: dst.x, y: y1 }];
        pos[n.id].delay = k * 0.06;
      });
      if (res.revealed) fx.push({ text: '!', x: src.x, y: src.base - (lv.bolts[from].length + 0.4) * G.u, vy: -G.u * 1.5, color: '#fff', stroke: true, size: G.u * 0.9, life: 0.6, max: 0.6 });
      if (res.completed) {
        setTimeout(() => {
          if (shell.finished) return;
          fx.push({ text: 'TIGHT!', x: dst.x, y: dst.base - (lv.cap + 1.6) * G.u, vy: -G.u * 1.2, color: '#fff7b0', stroke: true, size: G.u * 0.8, life: 0.9, max: 0.9 });
          if (navigator.vibrate) try { navigator.vibrate(30); } catch { /* ignore */ }
        }, 350);
      }
    }
    else if (movable(lv, i)) sel = i;
    else { shake[i] = 1; sel = -1; }
    tip();
  }
  cv.addEventListener('pointerdown', e => {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const row = Math.max(0, Math.min(G.rows - 1, Math.floor((y - 8) / G.rowH)));
    for (let i = row * G.per; i < Math.min(lv.bolts.length, (row + 1) * G.per); i++) {
      if (Math.abs(x - boltXY(i).x) < G.slot / 2) { tapBolt(i); return; }
    }
  });

  root.NutSort._debug = () => ({ lv, sel, settled: settled(), xy: i => { const b = boltXY(i); return { x: b.x, y: b.base - G.u * 2 }; } });
  window.addEventListener('resize', resize);
  requestAnimationFrame(() => { load(false); last = performance.now(); raf = requestAnimationFrame(frame); });
}

root.NutSort = { open, Engine };
})(typeof window !== 'undefined' ? window : globalThis);
