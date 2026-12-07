// Canvas graph: multi-FORM projections with morphing, pan/zoom, selection, minimap. Hard cap keeps it responsive.
import { layout, lerpPos, easeGlide, colorOf, decorate, groupOf as F_group, MORPH_MAX_NODES } from './forms.js';
import { heatStats, projectLattice } from './views.js';
export const GRAPH_LIMIT = 600;

// Every Area has a Synthesis and a Lesson-Ledger: prefix them with a short area name so the graph tells them apart.
const AREA_SHORT = { 'Trading-And-Markets': 'Trading', 'AI-Agents-And-Automation': 'AI', 'Engineering-And-CAD': 'Eng', 'Local-Hampton-Roads': 'Local' };
export function nodeLabel(path, title) {
  const m = /^Areas\/([^/]+)\/(Synthesis|Lesson-Ledger)\.md$/i.exec(path);
  return m ? `${AREA_SHORT[m[1]] || m[1].split('-')[0]} › ${m[2]}` : title;
}
export function buildGraph(vault, { orphans = true, tags = false, q = '', attachments = true } = {}) {
  vault.idx();
  const nodes = new Map(), edges = [];
  const add = (id, label, kind) => nodes.get(id) || nodes.set(id, { id, label, kind, x: 0, y: 0, vx: 0, vy: 0, deg: 0 }).get(id);
  for (const f of vault.files.values()) {
    add(f.path, nodeLabel(f.path, f.title), 'note');
    for (const l of new Set(f.links)) { const r = vault.resolve(l); if (r.path && r.path !== f.path) edges.push([f.path, r.path]); }
    if (tags) for (const t of f.tags) { add('#' + t, '#' + t, 'tag'); edges.push([f.path, '#' + t]); }
  }
  for (const [a, b] of edges) { nodes.get(a).deg++; nodes.get(b).deg++; }
  let list = [...nodes.values()];
  if (!attachments) list = list.filter(n => !n.id.includes('/files/'));
  if (!orphans) list = list.filter(n => n.deg > 0);
  if (q) { const s = q.toLowerCase(); list = list.filter(n => n.label.toLowerCase().includes(s)); }
  const total = list.length, truncated = total > GRAPH_LIMIT;
  if (truncated) list = list.sort((a, b) => b.deg - a.deg).slice(0, GRAPH_LIMIT);
  const ids = new Set(list.map(n => n.id));
  return { nodes: list, edges: edges.filter(([a, b]) => ids.has(a) && ids.has(b)), total, truncated };
}

const reduced = () => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) || document.documentElement.dataset.motion === 'off';
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${n >> 8 & 255},${n & 255},${a})`; };

export class GraphView {
  // cb: { onOpen(id), onSelect(id|null), onRing(ring|null, x, y), onHover(node|null) }
  constructor(canvas, cb = {}) {
    if (typeof cb === 'function') cb = { onOpen: cb };
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.cb = cb; this.k = 1; this.ox = 0; this.oy = 0; this.g = { nodes: [], edges: [] }; this.cur = null; this.sel = null; this.hov = null;
    this.form = 'constellation'; this.axis = 'project'; this.keys = []; this.pos = new Map(); this.lay = null; this.opts = { continuous: true, subtitles: false, labels: 'zoom' }; this.minimap = true; this.t = 0; this.view = 'graph'; this.yaw = .38; this.pitch = -.28; this.cmp = null; this.asOf = 0; this.focusId = null; this.vpos = null;
    let drag = null, moved = false;
    canvas.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, ox: this.ox, oy: this.oy }; moved = false; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = e => {
      if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) moved = true; this.ox = drag.ox + dx; this.oy = drag.oy + dy; this.draw(); return; }
      if (this.view === 'lattice' && !reduced()) { const W = this.c.clientWidth, H = this.c.clientHeight; this.yaw = (e.offsetX / W - .5) * .9; this.pitch = -.12 - (e.offsetY / H) * .35; this.draw(); }
      const n = this.hit(e), r = n ? null : this.ringAt(e); if (n !== this.hov) { this.hov = n; this.cb.onHover && this.cb.onHover(n); this.draw(); } this.cb.onRing && this.cb.onRing(r, e.offsetX, e.offsetY);
    };
    canvas.onpointerup = e => { drag = null; if (moved) return; const n = this.hit(e); if (n) this.select(n.id); else { const r = this.ringAt(e); if (r) this.focusRing(r); else this.select(null); } };
    canvas.ondblclick = e => { const n = this.hit(e); if (n && n.kind === 'note') this.cb.onOpen && this.cb.onOpen(n.id); };
    canvas.onwheel = e => { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.offsetX, e.offsetY); };
    canvas.tabIndex = 0; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'Note graph. Click selects, double-click or Enter opens, plus and minus zoom.');
    canvas.onkeydown = e => { if (e.key === '+' || e.key === '=') this.zoom(1.2); if (e.key === '-') this.zoom(1 / 1.2); if (e.key === 'Enter' && this.sel) this.cb.onOpen && this.cb.onOpen(this.sel); if (e.key === 'Escape') this.select(null); };
  }
  zoom(f, x = this.c.clientWidth / 2, y = this.c.clientHeight / 2) { this.ox = x - (x - this.ox) * f; this.oy = y - (y - this.oy) * f; this.k = Math.min(12, Math.max(.2, this.k * f)); this.draw(); }
  toWorld(e) { return [(e.offsetX - this.ox) / this.k, (e.offsetY - this.oy) / this.k]; }
  hit(e) { const [x, y] = this.toWorld(e); const P = this.vpos || this.pos; let best = null, bd = 9 / this.k + 3; for (const n of this.g.nodes) { const p = P.get(n.id); if (!p) continue; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = n; } } return best; }
  ringAt(e) { if (this.form !== 'planetary' || !this.lay) return null; const [x, y] = this.toWorld(e), W = this.c.clientWidth, H = this.c.clientHeight, d = Math.hypot(x - W / 2, y - H / 2); return this.lay.rings.find(r => r.stats && Math.abs(r.r - d) < 10 / this.k + 4) || null; }
  highlight(set) { this.hl = set && set.size ? set : null; this.draw(); }
  select(id) { if (this.view === 'compare' && this.sel && id && id !== this.sel) { this.cmp = id; this.draw(); this.cb.onSelect && this.cb.onSelect(id); return; } this.sel = id; if (this.form === 'orbital') this.setForm('orbital'); else this.draw(); this.cb.onSelect && this.cb.onSelect(id); }
  focusRing(r) { const W = this.c.clientWidth, H = this.c.clientHeight, k = Math.min(6, Math.min(W, H) / 2 / (r.r + 24)) * 1.0; this.glideView(k, W / 2 - W / 2 * k, H / 2 - H / 2 * k); this.cb.onRing && this.cb.onRing(r, W / 2, H / 2, true); }
  resetView() { this.glideView(1, 0, 0); }
  glideView(k, ox, oy) { if (reduced()) { this.k = k; this.ox = ox; this.oy = oy; this.draw(); return; } const a = [this.k, this.ox, this.oy], t0 = performance.now(); cancelAnimationFrame(this.vraf); const step = now => { const u = Math.min(1, (now - t0) / 420), e = easeGlide(u); this.k = a[0] + (k - a[0]) * e; this.ox = a[1] + (ox - a[1]) * e; this.oy = a[2] + (oy - a[2]) * e; this.draw(); if (u < 1) this.vraf = requestAnimationFrame(step); }; this.vraf = requestAnimationFrame(step); }
  // g must already be decorated (see forms.decorate); keys = cluster order for colors.
  set(g, cur, keys) { this.g = g; this.cur = cur; this.keys = keys || decorate(g, { files: new Map() }); this.idx = new Map(g.nodes.map(n => [n.id, n])); if (this.sel && !this.idx.has(this.sel)) this.sel = null; this.apply(false); }
  setForm(form, axis = this.axis) { this.form = form; this.axis = axis; this.apply(true); }
  apply(animate) {
    const W = this.c.clientWidth || this.c.width || 900, H = this.c.clientHeight || this.c.height || 600, focus = this.sel || this.cur, next = layout(this.form, this.g, { W, H, axis: this.axis, focus: this.form === 'orbital' ? focus : null });
    const from = this.pos; this.lay = next; cancelAnimationFrame(this.raf);
    if (animate && !reduced() && from.size && this.g.nodes.length <= MORPH_MAX_NODES) { const t0 = performance.now(), D = 560; const step = now => { const u = Math.min(1, (now - t0) / D); this.pos = lerpPos(from, next.pos, easeGlide(u)); this.t = u; this.draw(); if (u < 1) this.raf = requestAnimationFrame(step); }; this.raf = requestAnimationFrame(step); }
    else { this.pos = next.pos; this.t = 1; this.draw(); }
  }
  draw() {
    const c = this.ctx, dpr = Math.min(2, devicePixelRatio || 1), W = this.c.clientWidth, H = this.c.clientHeight; if (this.c.width !== W * dpr || this.c.height !== H * dpr) { this.c.width = W * dpr; this.c.height = H * dpr; }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); if (!this.lay) return;
    const css = getComputedStyle(this.c), ac = css.getPropertyValue('--gac').trim() || '#8b5cf6', hair = 'rgba(255,255,255,.09)', o = this.opts, view = this.view, pos = this.vpos = view === 'lattice' ? projectLattice(this.pos, W, H, { yaw: this.yaw, pitch: this.pitch }) : this.pos, sel = this.sel, near = this.neighbors(sel || (this.hov && this.hov.id));
    c.save(); c.translate(this.ox, this.oy); c.scale(this.k, this.k); c.lineWidth = 1 / this.k;
    // rings and lanes (1px rules)
    c.strokeStyle = hair; for (const r of this.lay.rings) { c.beginPath(); if (r.line != null) { c.moveTo(0, r.line); c.lineTo(W, r.line); } else if (r.r) c.arc(W / 2, H / 2, r.r, 0, 7); c.stroke(); if (r.key && (r.stats || r.lane)) { c.fillStyle = 'rgba(236,236,241,.45)'; c.font = `${10 / this.k}px ui-monospace,Consolas,monospace`; c.fillText(String(r.key).toUpperCase(), r.line != null ? 6 : W / 2 + 4, r.line != null ? r.line - 3 : H / 2 - r.r - 3); } }
    if (this.form === 'tree') { const head = new Map(this.lay.rings.filter(r => r.branch).map(r => [r.key, r.branch])); c.strokeStyle = 'rgba(255,255,255,.12)'; c.beginPath(); for (const n of this.g.nodes) { const h = head.get(String(F_group(n, this.axis))), p = pos.get(n.id); if (h && p && (p.x !== h[0] || p.y !== h[1])) { c.moveTo(h[0], h[1]); c.bezierCurveTo(h[0], (h[1] + p.y) / 2, p.x, (h[1] + p.y) / 2, p.x, p.y); } } c.stroke();
      c.fillStyle = 'rgba(236,236,241,.6)'; c.font = `600 ${10 / this.k}px ui-monospace,Consolas,monospace`; for (const [k, h] of head) { const t = k.toUpperCase(); c.fillText(t.length > 18 ? t.slice(0, 17) + '…' : t, h[0] - 30, h[1] - 10 / this.k); } }
    if (view === 'heat') this.heat(c, pos, W, H);
    if (view === 'lattice') this.floor(c, W, H);
    // edges: continuous polylines in timeline lanes, otherwise graph links
    const faded = !!(sel || this.hov);
    if (this.form === 'timeline' && o.continuous) { const lanes = new Map(); for (const n of this.g.nodes) { const p = pos.get(n.id); if (!p) continue; const k = Math.round(p.y / 4); (lanes.get(n.project) || lanes.set(n.project, []).get(n.project)).push(p); } for (const [key, ps] of lanes) { ps.sort((a, b) => a.x - b.x); c.strokeStyle = rgba(colorOf(key, this.keys), .35); c.beginPath(); ps.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.stroke(); } }
    else if (o.continuous || this.form !== 'timeline') { c.strokeStyle = faded ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.13)'; c.beginPath(); for (const [s, t] of this.g.edges) { if (near && (near.has(s) && near.has(t))) continue; const p = pos.get(s), q = pos.get(t); if (!p || !q) continue; c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); } c.stroke();
      if (near) { c.strokeStyle = rgba(ac, .8); c.beginPath(); for (const [s, t] of this.g.edges) { if (!(near.has(s) && near.has(t) && (s === near.root || t === near.root))) continue; const p = pos.get(s), q = pos.get(t); if (p && q) { c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); } } c.stroke(); } }
    // nodes: cluster color, depth-scaled
    c.font = `${11 / this.k}px system-ui,sans-serif`; const mode = o.labels, many = this.g.nodes.length > 250;
    // Reserve the selected/hovered labels first so neighbours yield to them, not the other way round.
    const taken = [], box = n => { const p = pos.get(n.id), t = n.label.length > 28 ? n.label.slice(0, 27) + '…' : n.label; return p && [p.x - 2, p.y - 9 / this.k, p.x + 14 / this.k + t.length * 6.2 / this.k, p.y + 4 / this.k]; };
    for (const n of this.g.nodes) if (n.id === sel || (this.hov && this.hov.id === n.id)) { const b = box(n); b && taken.push(b); }
    for (const n of this.g.nodes) {
      const p = pos.get(n.id); if (!p) continue; const col = n.kind === 'tag' ? '#10b981' : colorOf(n.project || '', this.keys), z = p.z || 0, isSel = n.id === sel, isCur = n.id === this.cur, hit = this.hl && this.hl.has(n.id), dim = (n.dim || (near && !near.has(n.id)) || (this.hl && !hit) || (this.asOf && n.t && n.t > this.asOf)) && !isSel;
      const ses = n.id.startsWith('Sessions/') && !n.id.includes('/files/'), leaf = n.id.includes('/files/');
      const r = (ses ? 1.6 : leaf ? .7 : 1) * ((2.6 + Math.min(n.deg, 8) * .45) * (this.form === 'grid' ? .7 + z * .6 : 1) * (p.s || 1)) / Math.sqrt(this.k) * (o.scale || 1) + .8;
      if (o.glow > 0 && !dim) { c.globalAlpha = Math.min(.5, o.glow * .45); c.fillStyle = col; c.beginPath(); c.arc(p.x, p.y, r * (1.8 + o.glow * 1.6), 0, 7); c.fill(); }
      c.globalAlpha = dim ? .18 : view === 'lattice' ? p.a : view === 'heat' ? .85 : (this.form === 'grid' ? .45 + z * .55 : 1); c.fillStyle = isSel ? '#fff' : ses ? ac : leaf ? '#7b7f8c' : col; c.beginPath(); c.arc(p.x, p.y, isSel ? r + 1.4 : r, 0, 7); c.fill();
      if (hit && !isSel) { c.globalAlpha = 1; c.strokeStyle = rgba(ac, .9); c.beginPath(); c.arc(p.x, p.y, r + 3 / this.k, 0, 7); c.stroke(); }
      if (isSel || isCur) { c.globalAlpha = 1; c.strokeStyle = rgba(isSel ? ac : col, .9); c.beginPath(); c.arc(p.x, p.y, r + 4 / this.k, 0, 7); c.stroke(); }
      const show = hit && this.hl.size <= 40 ? true : mode === 'selected' ? isSel : mode === 'hover' ? (this.hov && this.hov.id === n.id) || isSel : (this.form === 'table' && this.k > .4) || ((leaf ? this.k >= .75 : this.k > .5) && !many) || (ses && this.k > .3) || isSel || isCur || (this.hov && this.hov.id === n.id) || (this.form === 'orbital' && near && near.has(n.id) && this.k > .5);
      // Declutter: skip a label whose box would overlap one already drawn (selected/hovered always win, they draw anyway).
      const lt = n.label.length > 28 ? n.label.slice(0, 27) + '…' : n.label, lb = show && !dim && [p.x + r + 4, p.y - 9 / this.k, p.x + r + 4 + lt.length * 6.2 / this.k, p.y + 4 / this.k];
      const clash = lb && !isSel && !(this.hov && this.hov.id === n.id) && taken.some(q => lb[0] < q[2] && q[0] < lb[2] && lb[1] < q[3] && q[1] < lb[3]); if (lb && !clash && !isSel && !(this.hov && this.hov.id === n.id)) taken.push(lb);
      if (show && !dim && !clash) { c.globalAlpha = 1; c.fillStyle = '#ececf1'; c.fillText(n.label.length > 28 ? n.label.slice(0, 27) + '…' : n.label, p.x + r + 4, p.y + 3); if (o.subtitles && n.excerpt && (isSel || this.k > 1.4 || (this.hov && this.hov.id === n.id))) { c.fillStyle = 'rgba(236,236,241,.45)'; c.font = `${9.5 / this.k}px system-ui,sans-serif`; c.fillText(n.excerpt.slice(0, 70), p.x + r + 4, p.y + 14 / this.k); c.font = `${11 / this.k}px system-ui,sans-serif`; } }
    }
    for (const [id, col, tag] of [[this.sel, '#ffffff', view === 'compare' ? 'A' : ''], [this.cmp, '#06b6d4', 'B'], [this.focusId, '#f59e0b', '']]) { const p = id && (view === 'compare' || id === this.focusId) ? pos.get(id) : null; if (!p) continue; c.globalAlpha = 1; c.strokeStyle = col; c.lineWidth = 1.5 / this.k; c.beginPath(); c.arc(p.x, p.y, 9 / this.k + 2, 0, 7); c.stroke(); if (tag) { c.fillStyle = col; c.font = `600 ${11 / this.k}px ui-monospace,monospace`; c.fillText(tag, p.x + 12 / this.k, p.y - 8 / this.k); } }
    c.globalAlpha = 1; c.restore();
    if (this.lay.histogram) this.spikes(c, W, H);
    if (this.minimap && this.g.nodes.length) this.mini(c, W, H);
  }
  // heat: additive glow per node (more links and recent edits burn hotter) plus the hottest grid cell for the legend
  heat(c, pos, W, H) {
    const st = this.heatStats = heatStats(this.g.nodes, pos, W, H), prev = c.globalCompositeOperation; c.globalCompositeOperation = 'lighter';
    for (const n of this.g.nodes) { const p = pos.get(n.id); if (!p) continue; const w = st.weight(n), R = 26 + w * 7, col = n.kind === 'tag' ? '#10b981' : colorOf(n.project || '', this.keys), gr = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, R); gr.addColorStop(0, rgba(col, Math.min(.5, .12 * w))); gr.addColorStop(1, rgba(col, 0)); c.fillStyle = gr; c.beginPath(); c.arc(p.x, p.y, R, 0, 7); c.fill(); }
    c.globalCompositeOperation = prev;
  }
  floor(c, W, H) { c.strokeStyle = 'rgba(139,92,246,.10)'; c.lineWidth = 1 / this.k; const yaw = this.yaw, g = projectLattice(new Map([['a', { x: 0, y: H, z: 0 }], ['b', { x: W, y: H, z: 0 }], ['c', { x: 0, y: H, z: 1 }], ['d', { x: W, y: H, z: 1 }]]), W, H, { yaw, pitch: this.pitch }); for (let i = 0; i <= 8; i++) { const u = i / 8, near = [g.get('a').x + (g.get('b').x - g.get('a').x) * u, g.get('a').y + (g.get('b').y - g.get('a').y) * u], far = [g.get('c').x + (g.get('d').x - g.get('c').x) * u, g.get('c').y + (g.get('d').y - g.get('c').y) * u]; c.beginPath(); c.moveTo(near[0], near[1]); c.lineTo(far[0], far[1]); c.stroke(); } }
  neighbors(id) { if (!id || !this.g.edges) return null; const s = new Set([id]); for (const [a, b] of this.g.edges) { if (a === id) s.add(b); else if (b === id) s.add(a); } s.root = id; return s; }
  spikes(c, W, H) { const hh = this.lay.histogram, mx = Math.max(1, ...hh), bw = (W * .88) / hh.length; c.fillStyle = 'rgba(139,92,246,.35)'; hh.forEach((v, i) => { const h = v / mx * 34; c.fillRect(W * .06 + i * bw + 1, H - 8 - h, Math.max(1, bw - 2), h); }); c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(W * .06, H - 8, W * .88, 1); }
  mini(c, W, H) { const w = 120, h = 80, x0 = W - w - 12, y0 = H - h - (this.lay.histogram ? 56 : 12); c.fillStyle = 'rgba(10,10,13,.72)'; c.strokeStyle = 'rgba(255,255,255,.12)'; c.fillRect(x0, y0, w, h); c.strokeRect(x0 + .5, y0 + .5, w, h); const sx = w / W, sy = h / H;
    for (const n of this.g.nodes) { const p = this.pos.get(n.id); if (!p) continue; c.fillStyle = n.id === this.sel ? '#fff' : colorOf(n.project || '', this.keys); c.fillRect(x0 + p.x * sx, y0 + p.y * sy, 1.6, 1.6); }
    c.strokeStyle = 'rgba(255,255,255,.55)'; const vx = -this.ox / this.k * sx, vy = -this.oy / this.k * sy, vw = W / this.k * sx, vh = H / this.k * sy; c.strokeRect(x0 + Math.max(0, vx) + .5, y0 + Math.max(0, vy) + .5, Math.min(w, vw), Math.min(h, vh)); }
}
