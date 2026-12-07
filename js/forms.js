// Graph FORM projections: pure, deterministic layouts (no DOM). Each returns { pos: Map(id -> {x,y,z}), rings: [{r,key,stats?}], histogram? }.
// The canvas morphs between two layouts by interpolating coordinates (transform-only look; no per-node DOM).
export const FORMS = [['constellation', 'Constellation'], ['grid', 'Perspective Grid'], ['radial', 'Radial / Wheel'], ['timeline', 'Timeline / Lanes'], ['organic', 'Organic'], ['spike', 'Spike / Counts'], ['cluster', 'Cluster / Neural'], ['orbital', 'Orbital Focus'], ['planetary', 'Planetary'], ['tree', 'Tree / Branch'], ['topics', 'Topics'], ['table', 'Table']];
export const AXES = [['project', 'Project'], ['degree', 'Link degree'], ['tag', 'Tag'], ['kind', 'Kind']];
export const PALETTES = { aurora: ['#8b5cf6', '#06b6d4', '#ec4899', '#f59e0b', '#10b981', '#ececf1'], ember: ['#f97316', '#ef4444', '#f59e0b', '#fb7185', '#facc15', '#fde68a'], frost: ['#38bdf8', '#a5f3fc', '#818cf8', '#22d3ee', '#e0f2fe', '#94a3b8'], mono: ['#ececf1', '#b4b4be', '#8a8a96', '#d4d4dc', '#6b6b76', '#f5f5f7'] };
export const PALETTE = [...PALETTES.aurora];
export const setPalette = name => { PALETTE.splice(0, PALETTE.length, ...(PALETTES[name] || PALETTES.aurora)); return PALETTE; };
export const MORPH_MAX_NODES = 1200;

const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
export const projectOf = (path, fm) => (/^Projects\/([^/]+)\//.exec(path) || [])[1] || (fm && typeof fm.project === 'string' && fm.project) || (path.includes('/') ? path.split('/')[0] : 'loose');
// Adds project / time / tag / excerpt to graph nodes from the vault index. Returns group keys by size (stable order).
export function decorate(g, vault) {
  for (const n of g.nodes) {
    const f = n.kind === 'note' ? vault.files.get(n.id) : null;
    n.project = f ? projectOf(f.path, f.meta) : '#tags'; n.t = f && f.mtime ? +f.mtime : 0; n.tag = f && f.tags && f.tags[0] || '–';
    n.excerpt = f ? String(f.text || '').replace(/^---[\s\S]*?\n---\s*/, '').replace(/[#>*_`\[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90) : '';
  }
  const c = new Map(); for (const n of g.nodes) c.set(n.project, (c.get(n.project) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(x => x[0]);
}
export const colorOf = (key, keys) => PALETTE[Math.max(0, keys.indexOf(key)) % PALETTE.length];
const bucket = d => d >= 6 ? 'hub' : d >= 2 ? 'linked' : 'leaf';
export const groupOf = (n, axis) => axis === 'degree' ? bucket(n.deg) : axis === 'tag' ? n.tag || '–' : axis === 'kind' ? n.kind : n.project || 'loose';
const groups = (nodes, axis) => { const m = new Map(); for (const n of nodes) { const k = groupOf(n, axis); (m.get(k) || m.set(k, []).get(k)).push(n); } return [...m.entries()].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)); };
const golden = 2.399963229728653;

function fit(pos, rings, W, H, cx = W / 2, cy = H / 2, m = 14) {
  let dx = 1, dy = 1; for (const p of pos.values()) { dx = Math.max(dx, Math.abs(p.x - cx)); dy = Math.max(dy, Math.abs(p.y - cy)); }
  for (const r of rings) { dx = Math.max(dx, r.r); dy = Math.max(dy, r.r); }
  const s = Math.min(1, (W / 2 - m) / dx, (H / 2 - m) / dy);
  if (s < 1) { for (const p of pos.values()) { p.x = cx + (p.x - cx) * s; p.y = cy + (p.y - cy) * s; } for (const r of rings) r.r *= s; }
  for (const p of pos.values()) { p.x = Math.min(W - 2, Math.max(2, p.x)); p.y = Math.min(H - 2, Math.max(2, p.y)); }
}
const timeRank = nodes => { const s = [...nodes].sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1)), r = new Map(); s.forEach((n, i) => r.set(n.id, s.length > 1 ? i / (s.length - 1) : .5)); return r; };

// Pushes apart nodes closer than `min` (spatial hash, so O(n) per pass): attachment halos fan out instead of stacking.
export function collide(N, pos, base) {
  const hub = new Set(N.filter(n => n.id.startsWith('Sessions/') && !n.id.includes('/files/')).map(n => n.id)), rad = new Map(), min = base * 2.5;
  for (const n of N) { const p = pos.get(n.id); if (p) rad.set(p, hub.has(n.id) ? base * 1.25 : base / 2); }
  const cell = new Map(), key = (x, y) => Math.floor(x / min) + ',' + Math.floor(y / min);
  for (const n of N) { const p = pos.get(n.id); if (p) { const k = key(p.x, p.y); (cell.get(k) || cell.set(k, []).get(k)).push(p); } }
  for (const [k, list] of cell) { const [cx, cy] = k.split(',').map(Number);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const other = cell.get((cx + dx) + ',' + (cy + dy)); if (!other) continue;
      for (const p of list) for (const q of other) { if (p === q) continue; const ex = q.x - p.x, ey = q.y - p.y, d = Math.hypot(ex, ey), want = rad.get(p) + rad.get(q); if (d >= want) continue; const u = d || 1, s = (want - d) / 2, ux = d ? ex / u : Math.cos(cx + cy), uy = d ? ey / u : Math.sin(cx + cy); p.x -= ux * s; p.y -= uy * s; q.x += ux * s; q.y += uy * s; } } }
}
export function layout(form, g, { W = 900, H = 600, axis = 'project', focus = null } = {}) {
  const N = g.nodes, cx = W / 2, cy = H / 2, R = Math.min(W, H) * .45, pos = new Map(), rings = []; let histogram = null, meta = {};
  const put = (n, x, y, z = hash(n.id)) => pos.set(n.id, { x, y, z });
  if (form === 'grid') {
    const gs = groups(N, axis).slice(0, 10), rank = timeRank(N), rows = 8, cells = new Map();
    for (const n of N) {
      const gi = Math.max(0, gs.findIndex(x => x[0] === groupOf(n, axis))), row = Math.min(rows - 1, Math.floor((rank.get(n.id) || 0) * rows)), k = gi + ':' + row, i = cells.get(k) || 0; cells.set(k, i + 1);
      const rt = row / (rows - 1), colX = W * (.1 + .8 * (gs.length > 1 ? gi / (gs.length - 1) : .5)), x = cx + (colX - cx) * (.5 + .5 * rt) + ((i % 5) - 2) * 7 * (.6 + rt), y = H * .1 + Math.pow(rt, 1.35) * H * .8 + Math.floor(i / 5) * 6;
      put(n, x, y, rt);
    }
    for (let r = 0; r < rows; r++) rings.push({ r: 0, key: 'row' + r, line: H * .1 + Math.pow(r / (rows - 1), 1.35) * H * .8 });
  } else if (form === 'radial') {
    const gs = groups(N, axis), rank = timeRank(N), sector = 2 * Math.PI / Math.max(1, gs.length), gi = new Map(gs.map(([k], i) => [k, i]));
    for (const n of N) { const a = gi.get(groupOf(n, axis)) * sector + (rank.get(n.id) || 0) * sector * .92 - Math.PI / 2, r = R * (.12 + .88 * (1 - Math.min(n.deg, 10) / 11)); put(n, cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    for (const f of [.33, .66, 1]) rings.push({ r: R * f, key: 'g' + f });
  } else if (form === 'timeline') {
    const gs = groups(N, axis === 'degree' ? 'project' : axis).slice(0, 12), ts = N.map(n => n.t).filter(Boolean), t0 = Math.min(...ts), t1 = Math.max(...ts), span = t1 > t0 ? t1 - t0 : 0, lane = H * .78 / Math.max(1, gs.length), cnt = new Map();
    const rank = timeRank(N);
    for (const n of N) {
      let li = gs.findIndex(x => x[0] === groupOf(n, axis === 'degree' ? 'project' : axis)); if (li < 0) li = gs.length - 1;
      const u = span && n.t ? (n.t - t0) / span : rank.get(n.id), k = cnt.get(li) || 0; cnt.set(li, k + 1);
      put(n, W * .06 + u * W * .88, H * .08 + lane * (li + .5) + ((k % 5) - 2) * Math.min(7, lane / 6));
    }
    gs.forEach(([k], i) => rings.push({ r: 0, key: String(k), line: H * .08 + lane * (i + .5), lane: true }));
    const bins = 24, hh = new Array(bins).fill(0); for (const n of N) hh[Math.min(bins - 1, Math.floor((span && n.t ? (n.t - t0) / span : rank.get(n.id)) * bins))]++; histogram = hh;
  } else if (form === 'organic') {
    const gs = groups(N, axis), gc = gs.map((_, i) => { const a = i * golden, d = i === 0 ? 0 : R * .55 * Math.sqrt(i / Math.max(1, gs.length - 1) + .15); return [cx + Math.cos(a) * d, cy + Math.sin(a) * d]; });
    gs.forEach(([, list], gi) => { const s = [...list].sort((a, b) => b.deg - a.deg || (a.id < b.id ? -1 : 1)), sp = 11 * Math.sqrt(1 + Math.log2(1 + s.length) * .6); s.forEach((n, i) => { const a = i * golden, r = sp * Math.sqrt(i + .3) * (.9 + .2 * hash(n.id)); put(n, gc[gi][0] + Math.cos(a) * r, gc[gi][1] + Math.sin(a) * r); }); });
  } else if (form === 'spike') {                       // one column per group, nodes stacked up from a baseline; the histogram bars at the bottom are the per-group counts
    const gs = groups(N, axis).slice(0, 14), idx = new Map(gs.map(([k], i) => [k, i])), base = H * .84, step = Math.min(11, base * .8 / Math.max(1, ...gs.map(x => x[1].length))), cnt = new Array(gs.length).fill(0), colW = W * .88 / Math.max(1, gs.length);
    for (const n of N) { let gi = idx.get(groupOf(n, axis)); if (gi == null) gi = gs.length - 1; const k = cnt[gi]++, wob = ((k % 3) - 1) * Math.min(6, colW / 5); put(n, W * .06 + colW * (gi + .5) + wob, base - 6 - k * step, k / Math.max(1, gs[gi][1].length)); }
    rings.push({ r: 0, key: 'baseline', line: base }); histogram = gs.map(x => x[1].length);
  } else if (form === 'cluster') {                      // layered "neural" view: columns by link degree (leaf -> hub), nodes spread down each layer
    const L = n => n.deg === 0 ? 0 : n.deg === 1 ? 1 : n.deg <= 3 ? 2 : n.deg <= 5 ? 3 : 4, layers = [[], [], [], [], []]; for (const n of [...N].sort((a, b) => (a.project < b.project ? -1 : a.project > b.project ? 1 : a.id < b.id ? -1 : 1))) layers[L(n)].push(n);
    layers.forEach((list, li) => list.forEach((n, i) => { const per = Math.ceil(list.length / Math.max(1, Math.floor(H * .8 / 20))), col = i % per, row = Math.floor(i / per), rows = Math.ceil(list.length / per); put(n, W * (.1 + .8 * li / 4) + (col - (per - 1) / 2) * 22, H * .1 + H * .8 * (rows > 1 ? row / (rows - 1) : .5), li / 4); }));
  } else if (form === 'orbital') {
    const byId = new Map(N.map(n => [n.id, n])), adj = new Map(N.map(n => [n.id, new Set()])); for (const [a, b] of g.edges) { adj.get(a)?.add(b); adj.get(b)?.add(a); }
    const f = byId.get(focus) || [...N].sort((a, b) => b.deg - a.deg || (a.id < b.id ? -1 : 1))[0]; meta.focus = f && f.id;
    if (f) {
      const h1 = [...adj.get(f.id)].filter(id => byId.has(id)), s1 = new Set(h1), h2 = [...new Set(h1.flatMap(id => [...adj.get(id)]))].filter(id => id !== f.id && !s1.has(id) && byId.has(id)), s2 = new Set(h2), rest = N.filter(n => n.id !== f.id && !s1.has(n.id) && !s2.has(n.id));
      put(f, cx, cy, 0); const ring = (ids, r, off) => ids.forEach((id, i) => { const a = i / Math.max(1, ids.length) * Math.PI * 2 + off; put(byId.get(id), cx + Math.cos(a) * r, cy + Math.sin(a) * r, r / R); });
      ring(h1, R * .36, -Math.PI / 2); ring(h2, R * .68, -Math.PI / 2 + .3); rest.forEach((n, i) => { n.dim = true; const a = i / Math.max(1, rest.length) * Math.PI * 2; put(n, cx + Math.cos(a) * R * .97, cy + Math.sin(a) * R * .97, 1); });
      for (const n of N) if (n.id === f.id || s1.has(n.id) || s2.has(n.id)) n.dim = false;
      rings.push({ r: R * .36, key: '1-hop' }, { r: R * .68, key: '2-hop' }); meta.hop1 = h1; meta.hop2 = h2;
    }
  } else if (form === 'planetary') {
    const ps = groups(N, 'project'), deg = N.slice().sort((a, b) => b.deg - a.deg || (a.id < b.id ? -1 : 1)), core = deg[0];
    if (core) put(core, cx, cy, 0);
    const edgesOf = new Map(); for (const [a, b] of g.edges) { edgesOf.set(a, (edgesOf.get(a) || 0) + 1); edgesOf.set(b, (edgesOf.get(b) || 0) + 1); }
    ps.forEach(([key, list], i) => {
      const r0 = R * (.16 + .8 * (i + 1) / ps.length), items = list.filter(n => n !== core).sort((a, b) => b.deg - a.deg || (a.id < b.id ? -1 : 1)); let ri = 0, placed = 0;
      while (placed < items.length) { const r = r0 + ri * 9, cap = Math.max(6, Math.floor(2 * Math.PI * r / 13)), chunk = items.slice(placed, placed + cap); chunk.forEach((n, k) => { const a = k / chunk.length * Math.PI * 2 + hash(key) * 6.28 + ri * .5; put(n, cx + Math.cos(a) * r, cy + Math.sin(a) * r, i / Math.max(1, ps.length)); }); placed += chunk.length; ri++; }
      const sub = list.filter(n => n.kind === 'note' && n.id.split('/').length > 3).length, links = list.reduce((s, n) => s + (edgesOf.get(n.id) || 0), 0), unl = list.filter(n => n.deg === 0).length;
      rings.push({ r: r0, key, stats: { notes: list.length, subnotes: sub, links, unlinked: unl } });
    });
  } else if (form === 'tree') {                         // branches = groups (projects/areas) spread left->right, leaves hang below each branch head
    // Leaves hang in label-wide sub-columns (~190px: node + 28-char label) one per row, so labels never overlap.
    const LW = 190, RH = 20, gs = groups(N, axis), colW = Math.max(LW, W * .9 / Math.max(1, gs.length)), top = H * .1;
    gs.forEach(([key, list], gi) => { const bx = W * .05 + colW * gi + 8, s = [...list].sort((a, b) => b.deg - a.deg || (a.id < b.id ? -1 : 1)), per = Math.max(1, Math.floor(colW / LW)), rows = Math.ceil((s.length - 1) / per);
      s.forEach((n, i) => { const j = i - 1, col = Math.floor(j / Math.max(1, rows)), row = j % Math.max(1, rows); put(n, i === 0 ? bx : bx + 10 + col * LW, i === 0 ? top : top + 28 + row * RH, i === 0 ? 0 : .5); });
      rings.push({ r: 0, key: String(key), branch: [bx, top], lane: false }); });
    meta.branches = gs.length;
  } else if (form === 'table') {                        // sortable-looking grid: one row per note, grouped, newest first
    const s = [...N].sort((a, b) => (groupOf(a, axis) < groupOf(b, axis) ? -1 : groupOf(a, axis) > groupOf(b, axis) ? 1 : b.t - a.t)), cols = Math.max(1, Math.floor(W / 220)), rows = Math.ceil(s.length / cols);
    s.forEach((n, i) => put(n, W * .04 + (i % cols) * (W * .92 / cols), H * .06 + Math.floor(i / cols) * Math.max(12, H * .88 / Math.max(1, rows)), 0));
  } else if (form === 'topics') {                       // organic clusters keyed by first tag
    const sub = layout('organic', g, { W, H, axis: 'tag' }); return { ...sub, form };
  } else {                                                                     // constellation: cluster-seeded, edge-relaxed, with depth
    const gs = groups(N, axis), cen = new Map(), idx = new Map(N.map(n => [n.id, n]));
    gs.forEach(([k, list], i) => { const a = i * golden, d = gs.length === 1 ? 0 : R * .6 * Math.sqrt((i + .5) / gs.length), c = [cx + Math.cos(a) * d, cy + Math.sin(a) * d]; cen.set(k, c); list.forEach((n, j) => { const b = j * golden, r = 16 * Math.sqrt(j + 1); put(n, c[0] + Math.cos(b) * r, c[1] + Math.sin(b) * r); }); });
    if (N.length <= 700) for (let it = 0; it < 40; it++) { for (const [s, t] of g.edges) { const p = pos.get(s), q = pos.get(t); if (!p || !q) continue; const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, f = Math.max(0, d - 90) * .02; p.x += dx / d * f; p.y += dy / d * f; q.x -= dx / d * f; q.y -= dy / d * f; } for (const n of N) { const c = cen.get(groupOf(n, axis)), p = pos.get(n.id); p.x += (c[0] - p.x) * .012; p.y += (c[1] - p.y) * .012; } collide(N, pos, 34); }
    meta.idx = idx.size;
  }
  fit(pos, rings.filter(r => r.r), W, H, cx, cy);
  return { pos, rings, histogram, meta, form };
}
// Interpolates two position maps. t in [0,1], eased by the caller. Nodes missing in `from` start at the target (no pop-in from 0,0).
export function lerpPos(from, to, t) { const out = new Map(); for (const [id, b] of to) { const a = from.get(id) || b; out.set(id, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }); } return out; }
export const easeGlide = t => { const u = 1 - t; return 1 - u * u * u * u; };       // close to cubic-bezier(.32,.72,0,1): fast start, soft landing
