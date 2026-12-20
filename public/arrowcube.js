'use strict';
/* Arrow Cube: a turnable cube wrapped in interlocking arrows. Tap an arrow whose
   head has a clear run to the edge of its face and it snakes off. Clear them all.
   No timer, no lives, progress saved.
   Engine (pure, testable in Node) + UI (browser only). */
(function (root) {

// ================================================================ ENGINE ====
const SIZES = {
  big: { label: 'Big', n: 5 },
  huge: { label: 'Huge', n: 7 },
  absurd: { label: 'Absurd', n: 13 },
  ludicrous: { label: 'Ludicrous', n: 18 },
};
const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const faceOf = v => (v[0] ? (v[0] > 0 ? 0 : 1) : v[1] ? (v[1] > 0 ? 2 : 3) : (v[2] > 0 ? 4 : 5));
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const neg = a => [-a[0], -a[1], -a[2]];

function rngFrom(seed) {
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

/* A cell is { f, p }: face index and the centre of the square, in cube
   coordinates 0..n (so the coordinate along the face normal is 0 or n). */
function cellIndex(n, f, p) {
  const ax = f >> 1, u = ax === 0 ? 1 : 0, v = ax === 2 ? 1 : 2;
  return f * n * n + Math.floor(p[u]) * n + Math.floor(p[v]);
}
function cellAt(n, idx) {
  const f = Math.floor(idx / (n * n)), r = idx % (n * n), ax = f >> 1, u = ax === 0 ? 1 : 0, v = ax === 2 ? 1 : 2;
  const p = [0, 0, 0];
  p[ax] = f & 1 ? 0 : n; p[u] = Math.floor(r / n) + 0.5; p[v] = (r % n) + 0.5;
  return { f, p };
}
// One step along d. Going over an edge lands on the neighbouring face, heading away from the edge.
function step(n, f, p, d) {
  const q = add(p, d), k = d[0] ? 0 : d[1] ? 1 : 2;
  if (q[k] > 0 && q[k] < n) return { f, p: q, d };
  return { f: faceOf(d), p: add(add(p, d, 0.5), NORMALS[f], -0.5), d: neg(NORMALS[f]) };
}
// Squares between an arrow's head and the edge of its face.
function rayCells(n, f, p, d) {
  const out = [], k = d[0] ? 0 : d[1] ? 1 : 2;
  for (let q = add(p, d); q[k] > 0 && q[k] < n; q = add(q, d)) out.push(cellIndex(n, f, q));
  return out;
}

/* Arrows are laid down in the reverse of the order they can leave: each new one
   needs a clear run past everything already there, but may lie across the runs
   of earlier arrows. So the cube can always be cleared. */
function buildCube(sizeKey, seed) {
  const n = SIZES[sizeKey].n, rnd = rngFrom(seed), total = 6 * n * n;
  const pick = k => Math.floor(rnd() * k);
  const occ = new Int16Array(total).fill(-1);
  const rayMax = new Int16Array(total).fill(-1);   // newest arrow that needs this square clear in order to leave
  const needs = new Uint8Array(total);              // how many still-unblocked arrows have this square in their run
  const rayOf = [], blocked = [];
  const arrows = [];
  // A body square landing in an arrow's run blocks that arrow from then on.
  const cover = i => {
    if (!needs[i]) return;
    for (let id = 0; id < rayOf.length; id++) {
      if (blocked[id] || !rayOf[id].includes(i)) continue;
      blocked[id] = true; rayOf[id].forEach(q => { needs[q]--; });
    }
  };
  const tangents = f => { const a = [0, 1, 2].filter(k => !NORMALS[f][k]); return [0, 1, 2, 3].map(q => { const d = [0, 0, 0]; d[a[q >> 1]] = q & 1 ? 1 : -1; return d; }); };

  // Head: an empty square with a clear run to the edge and room behind it.
  function findHead(edge) {
    const found = [];
    for (let idx = 0; idx < total; idx++) {
      if (occ[idx] >= 0) continue;
      const c = cellAt(n, idx);
      for (const d of tangents(c.f)) {
        const ray = rayCells(n, c.f, c.p, d);
        if (edge ? ray.length : !ray.length || ray.some(i => occ[i] >= 0)) continue;
        const back = step(n, c.f, c.p, neg(d));
        if (occ[cellIndex(n, back.f, back.p)] >= 0) continue;
        found.push({ idx, c, d, ray, score: Math.min(ray.length, 3) + (needs[idx] ? 2 : 0) + rnd() * 4 });
      }
    }
    return found.sort((a, b) => b.score - a.score).slice(0, 8);
  }
  // Try the body from several heads and keep the one that blocks the most arrows.
  function place(heads, want) {
    let top = null;
    for (const h of heads) {
      const path = walk(h, want);
      if (path.length < 2) continue;
      const hit = new Set();
      path.forEach(i => { if (needs[i]) for (let id = 0; id < rayOf.length; id++) if (!blocked[id] && rayOf[id].includes(i)) hit.add(id); });
      const score = hit.size * 10 + path.length / want + rnd();
      if (!top || score > top.score) top = { h, path, score };
    }
    if (!top) return false;
    const id = arrows.length, best = top.h;
    top.path.reverse().forEach(i => { occ[i] = id; cover(i); });
    best.ray.forEach(i => { rayMax[i] = id; needs[i]++; });
    rayOf.push(best.ray); blocked.push(!best.ray.length);
    arrows.push({ id, cells: top.path, f: best.c.f, d: best.d, gone: false });
    return true;
  }
  function walk(best, want) {
    const own = new Set([best.idx, ...best.ray]);
    const path = [best.idx];
    let cur = { f: best.c.f, p: best.c.p, d: neg(best.d) };
    while (path.length < want) {
      const left = cross(NORMALS[cur.f], cur.d);
      let opts = [cur.d];
      if (path.length > 1) opts = rnd() < 0.72 ? [cur.d, ...(rnd() < 0.5 ? [left, neg(left)] : [neg(left), left])]
        : rnd() < 0.5 ? [left, neg(left), cur.d] : [neg(left), left, cur.d];
      // Of the ways it could go, lean towards lying across another arrow's run.
      let go = null, goI = -1;
      for (const dir of opts) {
        const nx = step(n, cur.f, cur.p, dir), ni = cellIndex(n, nx.f, nx.p);
        if (occ[ni] >= 0 || own.has(ni)) continue;
        if (!go || (needs[ni] && !needs[goI] && rnd() < 0.85)) { go = nx; goI = ni; }
      }
      if (!go) break;
      own.add(goI); path.push(goI); cur = go;
    }
    return path;
  }
  // Grow tails into leftover squares. A tail may lie across the run of any arrow
  // that leaves after it, never one that leaves before it.
  function growTails() {
    for (let again = true; again;) {
      again = false;
      for (const a of arrows) {
        if (a.cells.length >= Math.min(n * 5, 44)) continue;
        const t = cellAt(n, a.cells[0]);
        let goI = -1, seen = 0;
        for (const d of tangents(t.f)) {
          const nx = step(n, t.f, t.p, d), ni = cellIndex(n, nx.f, nx.p);
          if (occ[ni] >= 0 || rayMax[ni] >= a.id) continue;
          const better = goI >= 0 && needs[ni] && !needs[goI];
          if (goI < 0 || better || !needs[ni] === !needs[goI] && rnd() < 1 / ++seen) goI = ni;
        }
        if (goI < 0) continue;
        occ[goI] = a.id; cover(goI); a.cells.unshift(goI); again = true;
      }
    }
  }
  const longish = () => { const r = rnd(); return r < 0.12 ? 2 + pick(3) : r < 0.55 ? 5 + pick(6) : 10 + pick(Math.min(n * 3, 28)); };
  for (let fails = 0; fails < 40;) {
    const heads = findHead(false);
    if (!heads.length) break;
    if (place(heads, longish())) fails = 0; else fails++;
  }
  growTails();
  // Whatever is left can only take arrows whose head sits right on an edge.
  for (let fails = 0; fails < 40;) {
    const heads = findHead(true);
    if (!heads.length) break;
    if (place(heads, 8 + pick(Math.min(n * 3, 24)))) fails = 0; else fails++;
  }
  growTails();
  const g = { size: sizeKey, n, seed, arrows, occ, bumps: 0 };
  /* Arrows that could leave straight away are turned to point the other way
     whenever that runs them into something and the cube can still be cleared.
     Any other arrow is turned too if that makes the knot deeper. */
  let deep = depth(g);
  for (let pass = 0; pass < 2; pass++) {
    for (const a of arrows) {
      const free = !blocker(g, a);
      const was = { cells: a.cells, f: a.f, d: a.d };
      const c0 = cellAt(n, a.cells[0]), c1 = cellAt(n, a.cells[1]);
      a.cells = a.cells.slice().reverse(); a.f = c0.f;
      a.d = c0.f === c1.f ? add(c0.p, c1.p, -1) : neg(NORMALS[c1.f]);
      const d2 = blocker(g, a) ? depth(g) : -1;
      if (d2 > deep || (free && d2 >= deep)) deep = d2; else Object.assign(a, was);
    }
  }
  return g;
}

// How many rounds of "take every free arrow" it takes to clear the cube (-1 if it can't be).
function depth(g) {
  const occ = g.occ.slice(), goneWas = g.arrows.map(a => a.gone), work = { ...g, occ };
  let rounds = 0;
  for (;;) {
    const free = freeArrows(work);
    if (!free.length) break;
    free.forEach(a => remove(work, a)); rounds++;
  }
  const stuck = g.arrows.some(a => !a.gone);
  g.arrows.forEach((a, i) => { a.gone = goneWas[i]; });
  return stuck ? -1 : rounds;
}
// Build a few and keep the most tangled. Same seed, same cube.
function generate(sizeKey, seed) {
  let best = null, bestD = -1;
  for (let k = 0; k < (SIZES[sizeKey].n > 14 ? 1 : 3); k++) {
    const g = buildCube(sizeKey, (seed + k * 9973) >>> 0), d = depth(g);
    if (d > bestD) { best = g; bestD = d; }
  }
  best.seed = seed; best.depth = bestD;
  return best;
}

// What is in this arrow's way: null if it can leave, else the first arrow it would hit.
function blocker(g, a) {
  const head = cellAt(g.n, a.cells[a.cells.length - 1]);
  const ray = rayCells(g.n, a.f, head.p, a.d);
  for (let i = 0; i < ray.length; i++) if (g.occ[ray[i]] >= 0) return { id: g.occ[ray[i]], gap: i, run: ray.length };
  return null;
}
const runLength = (g, a) => rayCells(g.n, a.f, cellAt(g.n, a.cells[a.cells.length - 1]).p, a.d).length;
function remove(g, a) { a.gone = true; a.cells.forEach(i => { g.occ[i] = -1; }); }
function tap(g, a) {
  if (a.gone) return null;
  const b = blocker(g, a);
  if (b) { g.bumps++; return { type: 'bump', ...b }; }
  remove(g, a);
  return { type: 'exit' };
}
const left = g => g.arrows.reduce((s, a) => s + (a.gone ? 0 : 1), 0);
const freeArrows = g => g.arrows.filter(a => !a.gone && !blocker(g, a));

const Engine = { SIZES, NORMALS, generate, blocker, tap, remove, left, freeArrows, runLength, cellAt, cellIndex, step, rayCells };
if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
if (typeof document === 'undefined') return;

// ==================================================================== UI ====
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};
const PAL = ['#e5484d', '#f2811d', '#e2b100', '#30a46c', '#12a5b8', '#3e7bfa', '#8e4ec6', '#e54a9b', '#8d6e4b', '#3c4257'];
const darker = hex => { const v = parseInt(hex.slice(1), 16); return `rgb(${(v >> 16) * 0.5 | 0},${((v >> 8) & 255) * 0.5 | 0},${(v & 255) * 0.5 | 0})`; };
const PALD = PAL.map(darker);
const mulV = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const mulM = (A, B) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]); return o; };
function rot(ax, a) {             // rotation about a unit axis
  const [x, y, z] = ax, c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
const START = mulM(rot([1, 0, 0], 0.5), rot([0, 1, 0], -0.65));

function open({ onClose } = {}) {
  if (document.querySelector('.nt')) return;
  const ov = document.createElement('div');
  ov.className = 'nt ac';
  ov.innerHTML = `
    <div class="nt-bar">
      <div class="nt-head"><b>Arrow Cube</b><span class="nt-stat"></span></div>
      <button data-a="hint">Hint</button>
      <button data-a="new">New</button>
      <button data-a="close" aria-label="Close">✕</button>
    </div>
    <div class="nt-stage"><canvas></canvas>
      <div class="nt-zoom"><button data-z="1.4" aria-label="Zoom in">+</button><button data-z="0.714" aria-label="Zoom out">−</button></div></div>
    <div class="nt-tip"></div>
    <div class="nt-panel" hidden></div>`;
  document.body.appendChild(ov);
  document.body.classList.add('pp-open');
  const $ = s => ov.querySelector(s);
  const cv = $('canvas'), ctx = cv.getContext('2d'), stage = $('.nt-stage'), panel = $('.nt-panel');
  let g = null, geo = [], R = START, W = 300, H = 300, S = 20, S0 = 20, zoom = 1, pan = [0, 0], dpr = 1, raf = 0, dirty = true, closed = false, last = performance.now();
  let exits = [], bumps = new Map(), flash = new Map(), fx = [], hint = null, aim = null, spin = [0, 0], drag = null, done = false;
  let turned = store.get('ac.turned', false);

  // -------- state --------
  function save() {
    store.set('ac.save', { v: 2, size: g.size, seed: g.seed, gone: g.arrows.filter(a => a.gone).map(a => a.id), bumps: g.bumps });
  }
  function restore() {
    const s = store.get('ac.save', null);
    if (!s || s.v !== 2 || !SIZES[s.size]) return false;
    g = generate(s.size, s.seed);
    (s.gone || []).forEach(id => { if (g.arrows[id]) remove(g, g.arrows[id]); });
    g.bumps = s.bumps || 0;
    return left(g) > 0;
  }
  function begin(fresh) {
    exits = []; bumps = new Map(); flash = new Map(); fx = []; hint = null; aim = null; done = false;
    if (fresh) { R = START; spin = [5, 0]; zoom = 1; pan = [0, 0]; }
    geo = g.arrows.map(build);
    layout(); status(); hidePanel();
  }
  function newGame(size) { g = generate(size, (Math.random() * 2 ** 31) | 0); save(); begin(true); }
  function status() {
    $('.nt-stat').textContent = `${left(g)} of ${g.arrows.length} arrows left · ${g.bumps} bumps`;
    $('.nt-tip').textContent = !turned ? 'Tap an arrow with a clear run to the edge of its face. Drag to turn the cube, pinch or use + and − to zoom.' : '';
  }

  // -------- panels --------
  function hidePanel() { panel.hidden = true; panel.innerHTML = ''; }
  function showSizes() {
    panel.innerHTML = `<h3>Arrow Cube</h3>
      <p>Send every arrow off the cube. An arrow can leave when nothing lies between its head and the edge of its face. No timer, no lives, nothing to install. Every cube can be cleared, and your progress is saved.</p>
      ${Object.entries(SIZES).map(([k, Z]) => `<button class="nt-size" data-size="${k}"><b>${Z.label}</b>
        <small>${Z.n} × ${Z.n} squares on each face</small></button>`).join('')}
      ${g && left(g) ? '<button class="nt-ghost" data-p="cancel">Keep playing this one</button>' : '<button class="nt-ghost" data-p="close">Not now</button>'}`;
    panel.hidden = false;
  }
  function showWin() {
    store.set('ac.save', null);
    panel.innerHTML = `<h3>Blank cube! 🧊</h3><p>${g.arrows.length} arrows untangled with ${g.bumps} bump${g.bumps === 1 ? '' : 's'}.</p>
      <button class="nt-size" data-p="sizes"><b>Another cube</b></button>
      <button class="nt-ghost" data-p="close">Close</button>`;
    panel.hidden = false;
  }
  panel.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.size) newGame(b.dataset.size);
    else if (b.dataset.p === 'cancel') hidePanel();
    else if (b.dataset.p === 'sizes') showSizes();
    else if (b.dataset.p === 'close') close();
  });
  ov.querySelector('.nt-bar').addEventListener('click', e => {
    const a = e.target.closest('button')?.dataset.a;
    if (a === 'close') close();
    else if (!g || !panel.hidden) return;
    else if (a === 'new') showSizes();
    else if (a === 'hint') showHint();
  });

  // -------- geometry --------
  /* Each arrow becomes a 3D polyline through its squares (with a point on every
     cube edge it crosses), then straight on past its head, off the cube. */
  function build(a) {
    const n = g.n, h = n / 2, pts = [], tags = [];
    const cells = a.cells.map(i => cellAt(n, i));
    cells.forEach((c, i) => {
      const p = c.p.map(v => v - h);
      if (i) {
        const prev = cells[i - 1];
        if (prev.f !== c.f) {
          const q = pts[pts.length - 1], nn = add(NORMALS[prev.f], NORMALS[c.f]);
          pts.push([(q[0] + p[0]) / 2 + nn[0] * 0.25, (q[1] + p[1]) / 2 + nn[1] * 0.25, (q[2] + p[2]) / 2 + nn[2] * 0.25]);
          tags.push(prev.f);
        }
        tags.push(c.f);
      }
      pts.push(p);
    });
    const bodyPts = pts.length;
    pts.push(add(pts[pts.length - 1], a.d, n * 3)); tags.push(a.f);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
    return { pts, tags, cum, len: cum[bodyPts - 1], color: a.id % PAL.length };
  }
  // The stretch of an arrow's path between two distances along it.
  function slice(G, from, to) {
    const { pts, cum, tags } = G, P = [], T = [];
    const at = (i, s) => { const t = (s - cum[i]) / (cum[i + 1] - cum[i]); return [0, 1, 2].map(k => pts[i][k] + (pts[i + 1][k] - pts[i][k]) * t); };
    for (let i = 0; i < pts.length - 1; i++) {
      if (cum[i + 1] <= from || cum[i] >= to) continue;
      const a = Math.max(from, cum[i]), b = Math.min(to, cum[i + 1]);
      if (!P.length) P.push(at(i, a));
      P.push(at(i, b)); T.push(tags[i]);
    }
    return { P, T };
  }
  function layout() {
    const r = stage.getBoundingClientRect();
    W = Math.max(200, r.width); H = Math.max(200, r.height);
    if (g) { S0 = Math.min(W, H) / (g.n * 1.8); S = S0 * zoom; }
    dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    dirty = true;
  }
  const scr = p => { const v = mulV(R, p); return [W / 2 + pan[0] + v[0] * S, H / 2 + pan[1] - v[1] * S]; };
  // Zoom by a factor, keeping the point (x, y) of the canvas where it is.
  function zoomBy(f, x = W / 2, y = H / 2) {
    const z = Math.max(1, Math.min(6, zoom * f)), r = z / zoom;
    pan = [x - W / 2 - (x - W / 2 - pan[0]) * r, y - H / 2 - (y - H / 2 - pan[1]) * r];
    zoom = z; S = S0 * zoom;
    clampPan(); dirty = true;
  }
  function clampPan() {
    const m = zoom <= 1.001 ? 0 : S * g.n * 0.8;
    pan = [Math.max(-m, Math.min(m, pan[0])), Math.max(-m, Math.min(m, pan[1]))];
  }
  $('.nt-zoom').addEventListener('click', e => { const z = e.target.closest('button')?.dataset.z; if (z && g) zoomBy(Number(z)); });

  // -------- drawing --------
  let vis = [], thin = [];
  // Lines on a face seen nearly edge-on are drawn thinner, as they would look.
  function strokePath(P, T, front, width, extra, style) {
    ctx.strokeStyle = style;
    for (let i = 0; i < T.length;) {
      if (vis[T[i]] !== front) { i++; continue; }
      const t = T[i], a = scr(P[i]);
      ctx.lineWidth = width * thin[t] + extra;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]);
      for (; i < T.length && T[i] === t; i++) { const q = scr(P[i + 1]); ctx.lineTo(q[0], q[1]); }
      ctx.stroke();
    }
  }
  function drawArrow(G, from, front, alpha, lit) {
    const { P, T } = slice(G, from, from + G.len);
    if (!T.length) return;
    const lastT = T[T.length - 1];
    if (!T.some(t => vis[t] === front)) return;
    ctx.globalAlpha = alpha;
    const col = PAL[G.color], dk = lit ? '#ffffff' : PALD[G.color], w = S * 0.34;
    // head: a triangle on the last stretch, pointing the way it travels
    const H1 = P[P.length - 1], H0 = P[P.length - 2];
    const dl = Math.hypot(H1[0] - H0[0], H1[1] - H0[1], H1[2] - H0[2]) || 1;
    const D = [0, 1, 2].map(k => (H1[k] - H0[k]) / dl), side = cross(NORMALS[lastT], D);
    const tip = scr(add(H1, D, 0.46)), b1 = scr(add(add(H1, D, -0.16), side, 0.4)), b2 = scr(add(add(H1, D, -0.16), side, -0.4));
    const head = fill => {
      if (vis[lastT] !== front) return;
      ctx.beginPath(); ctx.moveTo(tip[0], tip[1]); ctx.lineTo(b1[0], b1[1]); ctx.lineTo(b2[0], b2[1]); ctx.closePath();
      if (fill) { ctx.fillStyle = col; ctx.fill(); } else { ctx.lineWidth = lit ? 5 : 3; ctx.strokeStyle = dk; ctx.stroke(); }
    };
    head(false);
    strokePath(P, T, front, w, lit ? 5 : 3, dk);
    strokePath(P, T, front, w, 0, col);
    head(true);
    ctx.globalAlpha = 1;
  }
  function offsetOf(a) {
    const b = bumps.get(a.id);
    if (!b) return 0;
    return (b.gap + 0.22) * Math.sin(Math.PI * Math.min(1, b.t / 0.3));
  }
  function draw() {
    const n = g.n, h = n / 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    vis = NORMALS.map(nm => mulV(R, nm)[2] > 0.001);
    thin = NORMALS.map(nm => 0.3 + 0.7 * Math.min(1, Math.abs(mulV(R, nm)[2]) * 1.6));
    // arrows on their way out, where they pass behind the cube
    exits.forEach(e => drawArrow(geo[e.id], e.off, false, e.alpha, false));
    // the cube
    NORMALS.forEach((nm, f) => {
      if (!vis[f]) return;
      const ax = f >> 1, u = ax === 0 ? 1 : 0, v = ax === 2 ? 1 : 2;
      const pt = (a, b) => { const p = [0, 0, 0]; p[ax] = nm[ax] * h; p[u] = a; p[v] = b; return scr(p); };
      const lightDir = mulV(R, nm), lum = 0.8 + 0.2 * Math.max(0, lightDir[2] * 0.5 + lightDir[1] * 0.6 - lightDir[0] * 0.25);
      const c = Math.round(238 * lum);
      ctx.fillStyle = `rgb(${c + 8},${c + 4},${c - 6})`;
      ctx.beginPath();
      [[-h, -h], [h, -h], [h, h], [-h, h]].forEach(([a, b], i) => { const q = pt(a, b); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(70,60,45,.75)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.strokeStyle = 'rgba(90,80,60,.16)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < n; i++) {
        let a = pt(i - h, -h), b = pt(i - h, h); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
        a = pt(-h, i - h); b = pt(h, i - h); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
    });
    const out = new Set(exits.map(e => e.id));
    g.arrows.forEach(a => {
      if (a.gone || out.has(a.id)) return;
      drawArrow(geo[a.id], offsetOf(a), true, 1, flash.has(a.id) || (hint && hint.id === a.id && Math.floor(hint.t * 5) % 2 === 0));
    });
    exits.forEach(e => drawArrow(geo[e.id], e.off, true, e.alpha, false));
    fx.forEach(f => { ctx.globalAlpha = Math.max(0, Math.min(1, f.life / f.max * 1.5)); ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.fillStyle = f.color; ctx.fillRect(-4, -2, 8, 4); ctx.restore(); });
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    if (closed) return;
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
    if (g) {
      if (!drag && (Math.abs(spin[0]) > 0.02 || Math.abs(spin[1]) > 0.02)) {
        R = mulM(rot([0, 1, 0], spin[0] * dt), mulM(rot([1, 0, 0], spin[1] * dt), R));
        const k = Math.pow(0.03, dt); spin = [spin[0] * k, spin[1] * k]; dirty = true;
      }
      if (aim) {              // turn the hinted arrow's face towards the viewer
        const v = mulV(R, aim), t = [0.3, 0.3, 0.906], ax = cross(v, t), sl = Math.hypot(...ax);
        const ang = Math.atan2(sl, v[0] * t[0] + v[1] * t[1] + v[2] * t[2]);
        if (ang < 0.02 || drag) aim = null;
        else { R = mulM(rot(sl > 1e-6 ? ax.map(q => q / sl) : [0, 1, 0], Math.min(ang, dt * 3.5)), R); dirty = true; }
      }
      if (exits.length) {
        exits.forEach(e => { e.t += dt; e.off = 5 * e.t + 26 * e.t * e.t; e.alpha = Math.max(0, 1 - (e.off - e.run - 0.5 - geo[e.id].len * 0.5) / (g.n * 0.9)); });
        exits = exits.filter(e => e.alpha > 0 && e.off < e.run + geo[e.id].len + g.n * 2);
        dirty = true;
        if (!exits.length && done) finish();
      }
      if (bumps.size) { bumps.forEach((b, id) => { b.t += dt; if (b.t > 0.3) bumps.delete(id); }); dirty = true; }
      if (flash.size) { flash.forEach((t, id) => { if (t - dt <= 0) flash.delete(id); else flash.set(id, t - dt); }); dirty = true; }
      if (hint) { hint.t += dt; if (hint.t > 2.4) hint = null; dirty = true; }
      if (fx.length) {
        fx.forEach(f => { f.life -= dt; f.y += f.vy * dt; f.x += f.vx * dt; f.vy += f.g * dt; f.rot += f.vr * dt; });
        fx = fx.filter(f => f.life > 0); dirty = true;
      }
      if (dirty) { dirty = false; draw(); }
    }
    raf = requestAnimationFrame(frame);
  }

  // -------- play --------
  function tapArrow(a) {
    if (!a || a.gone || !panel.hidden) return;
    const run = runLength(g, a), res = tap(g, a);
    if (!res) return;
    if (hint && hint.id === a.id) hint = null;
    if (res.type === 'exit') {
      exits.push({ id: a.id, t: 0, off: 0, alpha: 1, run });
      if (!left(g)) done = true;
      if (navigator.vibrate) try { navigator.vibrate(12); } catch { /* ignore */ }
    } else {
      bumps.set(a.id, { t: 0, gap: res.gap });
      flash.set(res.id, 0.4);
      if (navigator.vibrate) try { navigator.vibrate(40); } catch { /* ignore */ }
    }
    save(); status(); dirty = true;
  }
  function finish() {
    done = false;
    for (let q = 0; q < 140; q++) fx.push({ x: W / 2, y: H * 0.5, vx: (Math.random() - .5) * W * 1.6, vy: -H * (0.4 + Math.random() * 0.8), g: H * 1.3, rot: Math.random() * 6, vr: (Math.random() - .5) * 12, color: PAL[q % PAL.length], life: 2.4, max: 2.4 });
    setTimeout(() => { if (!closed) showWin(); }, 900);
  }
  function showHint() {
    const free = freeArrows(g);
    if (!free.length) return;
    // prefer one that is already facing the viewer
    const facing = free.filter(a => mulV(R, NORMALS[a.f])[2] > 0.35);
    const a = (facing.length ? facing : free)[0];
    hint = { id: a.id, t: 0 };
    if (!facing.length) aim = NORMALS[a.f];
    dirty = true;
  }
  // Which arrow is under a point on the canvas.
  function hitAt(x, y) {
    const n = g.n, h = n / 2, X = (x - W / 2 - pan[0]) / S, Y = -(y - H / 2 - pan[1]) / S;
    for (let f = 0; f < 6; f++) {
      const nv = mulV(R, NORMALS[f]);
      if (nv[2] <= 0.001) continue;
      const Z = (h - nv[0] * X - nv[1] * Y) / nv[2];
      const c = [R[0] * X + R[3] * Y + R[6] * Z, R[1] * X + R[4] * Y + R[7] * Z, R[2] * X + R[5] * Y + R[8] * Z];
      const ax = f >> 1;
      if (c.some((v, k) => k !== ax && Math.abs(v) > h)) continue;
      const p = c.map(v => Math.max(0.01, Math.min(n - 0.01, v + h)));
      p[ax] = f & 1 ? 0 : n;
      const id = g.occ[cellIndex(n, f, p)];
      return id >= 0 ? g.arrows[id] : null;
    }
    return null;
  }

  // -------- input --------
  const touches = new Map();
  let pinch = null;
  const pinchState = () => { const [a, b] = [...touches.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  cv.addEventListener('wheel', e => {
    if (!g || !panel.hidden) return;
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  cv.addEventListener('pointerdown', e => {
    if (!g || !panel.hidden) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) { pinch = pinchState(); drag = null; return; }
    if (touches.size > 2) return;
    drag = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: performance.now(), moved: false, id: e.pointerId };
    spin = [0, 0];
    try { cv.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  cv.addEventListener('pointermove', e => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size === 2) {
      const now = pinchState(), r = cv.getBoundingClientRect();
      pan = [pan[0] + now.x - pinch.x, pan[1] + now.y - pinch.y];
      zoomBy(now.d / pinch.d, now.x - r.left, now.y - r.top);
      pinch = now;
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 8) drag.moved = true;
    if (drag.moved) {
      const now = performance.now(), k = 1 / (S * g.n * 0.55), ax = (e.clientX - drag.x) * k, ay = (e.clientY - drag.y) * k;
      R = mulM(rot([0, 1, 0], ax), mulM(rot([1, 0, 0], ay), R));
      const el = Math.max(0.004, (now - drag.t) / 1000);
      spin = [spin[0] * 0.5 + 0.5 * ax / el, spin[1] * 0.5 + 0.5 * ay / el];
      drag.t = now; dirty = true;
    }
    drag.x = e.clientX; drag.y = e.clientY;
  });
  const endDrag = e => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (d.moved) {
      if (performance.now() - d.t > 90) spin = [0, 0];
      spin = spin.map(v => Math.max(-8, Math.min(8, v)));
      if (!turned) { turned = true; store.set('ac.turned', true); status(); }
      return;
    }
    if (e.type === 'pointercancel') return;
    const r = cv.getBoundingClientRect();
    tapArrow(hitAt(e.clientX - r.left, e.clientY - r.top));
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  const onKey = e => {
    e.stopPropagation();
    const k = e.key.toLowerCase();
    if (k === 'escape') { if (!panel.hidden && g && left(g)) hidePanel(); else close(); }
    else if (!g || !panel.hidden) return;
    else if (k.startsWith('arrow')) {
      e.preventDefault();
      R = mulM(rot(k === 'arrowleft' || k === 'arrowright' ? [0, 1, 0] : [1, 0, 0], k === 'arrowleft' || k === 'arrowup' ? -0.26 : 0.26), R); dirty = true;
    }
    else if (k === 'h') showHint();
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

  root.ArrowCube._debug = () => ({ g, hitAt, tapArrow, exits: exits.length, hint,
    setR: m => { R = m; spin = [0, 0]; dirty = true; }, zoomBy, view: () => ({ zoom, pan }), face: f => mulV(R, NORMALS[f])[2],
    headXY: a => { const G = geo[a.id]; return scr(G.pts[G.pts.length - 2]); } });
  requestAnimationFrame(() => {
    if (restore()) begin(false); else { g = null; showSizes(); }
    last = performance.now();
    raf = requestAnimationFrame(frame);
  });
}
root.ArrowCube = { open, Engine };
})(typeof window !== 'undefined' ? window : globalThis);
