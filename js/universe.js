// Universe: default landing view. A black-hole core (Home), orbiting cluster hubs (top folders) and note stars,
// drawn as a 3D projection on a 2D canvas (no WebGL dependency). Data comes from the in-memory Vault, so it works
// the same in bridge, desktop-folder and GitHub (phone) mode.
export const CLUSTERS = ['Projects', 'Areas', 'Sessions', 'History', 'Trading', 'Feeds', 'Tools'];
// accents from refs/REFERENCE-NOTES.md (green/amber/cyan data accents, violet/pink graph-only)
const HUE = { Projects: '#fb923c', Areas: '#2ecc71', Sessions: '#a78bfa', Trading: '#f5a524', Feeds: '#4fc3f7', Tools: '#f472b6', History: '#94a3b8' };
const isNote = p => /\.md$/i.test(p) && !p.includes('/files/');
const DAY = 864e5;

// Cluster hubs always exist (count 0 when empty) so the phone never shows a blank sky.
// History = archived chats (_archive/, kept out of the notes index on purpose): only their paths are needed for stars.
export const historyNotes = paths => [...paths].filter(p => isNote(p)).map(p => { const n = p.split('/').pop().replace(/\.md$/i, ''); return { path: p, title: n.replace(/^[0-9a-f]{8}-/, '').replace(/-/g, ' '), links: [], mtime: 0 }; });
export function clusters(files, { perHub = 120, history = [] } = {}) {
  const by = Object.fromEntries(CLUSTERS.map(c => [c, []])); by.History = [...history];
  for (const f of files.values()) { const c = f.path.split('/')[0]; if (by[c] && f.path.includes('/') && isNote(f.path)) by[c].push(f); }
  return CLUSTERS.map(name => ({ name, color: HUE[name], count: by[name].length,
    notes: by[name].sort((a, b) => (+b.mtime || 0) - (+a.mtime || 0)).slice(0, perHub).map(f => ({ path: f.path, title: f.title, links: f.links.length, mtime: +f.mtime || 0 })) }));
}

// [[wikilink]] edges between notes; resolve(name, from) -> {path}. Capped so phones stay smooth.
export function edgesOf(files, resolve, max = 1500) {
  const out = []; for (const f of files.values()) for (const l of new Set(f.links || [])) { const r = resolve(l, f.path); if (r && r.path && r.path !== f.path) out.push([f.path, r.path]); if (out.length >= max) return out; }
  return out;
}
const summary = t => String(t || '').replace(/^---[\s\S]*?\n---\s*/, '').replace(/^#.*$/gm, '').replace(/[*_`>#\[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 110);
export const noteSummary = summary;

// Telemetry for the Home modal. Pure, so it is unit-tested.
export function homeStats(vault, now = Date.now()) {
  const fs = [...vault.files.values()].filter(f => isNote(f.path)), wk = now - 7 * DAY;
  const days = n => Array.from({ length: n }, (_, i) => fs.filter(f => { const a = now - (n - i) * DAY; return +f.mtime > a && +f.mtime <= a + DAY; }).length);
  const links = fs.reduce((s, f) => s + f.links.length, 0), tags = fs.reduce((s, f) => s + f.tags.length, 0);
  const deg = f => f.links.length + vault.backlinks(f.path).length;
  const groups = ['Projects', 'Areas', 'Sessions', 'Trading', 'Feeds'].map(g => [g, fs.filter(f => f.path.startsWith(g + '/')).length]);
  const sdate = f => (/(\d{4}-\d{2}-\d{2})/.exec(f.path) || [])[1] || '';
  return {
    pages: fs.length, newWeek: fs.filter(f => +f.mtime > wk).length,
    ideas: tags, ideasAvg: fs.length ? +(tags / fs.length).toFixed(1) : 0,
    links, linksAvg: fs.length ? +(links / fs.length).toFixed(1) : 0,
    week: days(7), month: days(30), groups,
    top: fs.map(f => ({ path: f.path, title: f.title, n: deg(f) })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 8),
    recent: [...fs].sort((a, b) => (+b.mtime || 0) - (+a.mtime || 0)).slice(0, 6).map(f => ({ path: f.path, title: f.title, mtime: +f.mtime || 0 })),
    convos: fs.filter(f => f.path.startsWith('Sessions/')).sort((a, b) => sdate(b).localeCompare(sdate(a)) || (+b.mtime || 0) - (+a.mtime || 0)).slice(0, 5).map(f => ({ path: f.path, title: f.title, sum: summary(f.text) })),
  };
}

const bars = (vals, color) => { const m = Math.max(1, ...vals); return `<span class="ubars" aria-hidden="true">${vals.map(v => `<i style="height:${Math.round(8 + 92 * v / m)}%;background:${color}"></i>`).join('')}</span>`; };
const row = (esc, trunc, p, title, extra) => `<button class="urow" data-up="${esc(p)}" title="${esc(title)}"><span>${esc(trunc(title, 42))}</span>${extra}</button>`;
export function homeHTML(s, esc, trunc) {
  const card = (cls, label, big, sub, viz) => `<div class="umet ${cls}"><small>${label}</small><b>${big}</b><span class="muted">${sub}</span>${viz}</div>`;
  const gmax = Math.max(1, ...s.groups.map(g => g[1]));
  return `<div class="uhome"><input id="uhq" type="search" placeholder="Search every page, session, and conversation…" aria-label="Search everything" autofocus><div id="uhres" class="ulist"></div>
  <div class="umets">${card('o', 'Pages', s.pages, `+${s.newWeek} this week`, bars(s.week, '#fb923c'))}${card('g', 'Ideas / Signals', s.ideas, `${s.ideasAvg} avg/page`, '')}${card('c', 'Links', s.links, `${s.linksAvg} avg/page`, '')}${card('v', 'Updated this week', s.week.reduce((a, b) => a + b, 0), 'last 7 days', bars(s.week, '#a78bfa'))}</div>
  <div class="ucols"><div><h4>Pages updated</h4>${bars(s.month, '#8b5cf6')}<small class="muted">last 30 days</small></div>
   <div><h4>Notes by group</h4>${s.groups.map(([g, n]) => `<div class="ugrp"><span>${g}</span><i><em style="width:${Math.round(100 * n / gmax)}%"></em></i><small>${n}</small></div>`).join('')}</div>
   <div><h4>Most connected pages</h4><div class="ulist">${s.top.map(t => row(esc, trunc, t.path, t.title, `<small>${t.n}</small>`)).join('') || '<p class="muted">No links yet.</p>'}</div></div></div>
  <div class="ucols two"><div><h4>Recent activity</h4><div class="ulist">${s.recent.map(r => row(esc, trunc, r.path, r.title, `<small>${r.mtime ? new Date(r.mtime).toLocaleDateString() : ''}</small>`)).join('')}</div></div>
   <div><h4>Newest conversation summaries</h4><div class="ulist">${s.convos.map(c => row(esc, trunc, c.path, c.title, `<small class="muted">${esc(trunc(c.sum, 60))}</small>`)).join('') || '<p class="muted">No sessions yet.</p>'}</div></div></div></div>`;
}

// Live Pulse & Levels card: compact by default, indicator / insider / connection drawers fold out. Signal only.
const num = (v, d = 2) => v == null || isNaN(v) ? '–' : (+v).toFixed(d);
export function pulseHTML(L, ins, feed, esc) {
  if (!L || !L.symbols) return `<div class="upulse"><b>Live Pulse &amp; Levels</b> <span class="muted">no data yet: run Paper Pulse (⚡ Tools) on the desktop</span></div>`;
  const ses = L.session || {}, age = L.generated_at ? Math.round((Date.now() - Date.parse(L.generated_at)) / 6e4) : null;
  const sym = s => s.error ? `<div class="ups"><b>${esc(s.symbol)}</b><span class="muted">${esc(s.error)}</span></div>` :
    `<div class="ups"><b>${esc(s.symbol)}</b><span>${num(s.price)}</span><span class="${s.delta < 0 ? 'dn' : 'up'}" title="vs volume-profile POC ${num(s.target)}">${s.delta > 0 ? '+' : ''}${num(s.delta)} (${num(s.delta_pct)}%)</span><span title="RSI 14">RSI ${num(s.rsi, 0)}</span></div>`;
  const ind = s => s.error ? '' : `<tr><td>${esc(s.symbol)}</td><td>${num(s.ema20)} / ${num(s.ema50)}</td><td>${s.macd ? num(s.macd.hist, 2) : '–'}</td><td>${s.volume_profile ? num(s.volume_profile.val) + ' · ' + num(s.volume_profile.poc) + ' · ' + num(s.volume_profile.vah) : '–'}</td><td>${num(s.call_wall)} / ${num(s.put_wall)} / ${num(s.gamma_flip)}</td></tr>`;
  const it = (ins && ins.tickers || []).map(t => `<li><b>${esc(t.symbol)}</b> ${t.note || t.error ? esc(t.note || t.error) : `${t.buys} buy · ${t.sells} sell${t.plan_trades ? ` · ${t.plan_trades} 10b5-1` : ''}`}</li>`).join('');
  const fh = Object.entries(feed && feed.feed_health || {}).map(([k, v]) => `<span class="uchip ${v === 'ok' ? 'ok' : 'bad'}" title="${esc(k)}: ${esc(v)}">${esc(k.length > 14 ? k.slice(0, 13) + '…' : k)}</span>`).join('');
  return `<div class="upulse"><div class="uphead"><b>Live Pulse &amp; Levels</b><span class="uchip">${esc(ses.status || '?')}${ses.minutes_left ? ' · ' + ses.minutes_left + 'm left' : ''}</span>${L.vix != null ? `<span class="uchip ${L.regime === 'stress' || L.regime === 'elevated' ? 'bad' : 'ok'}">VIX ${num(L.vix, 1)} · ${esc(L.regime)}</span>` : ''}<span class="uchip">paper · signal only</span><small class="muted">${age == null ? '' : age + 'm ago'}</small></div>
  ${L.symbols.map(sym).join('')}
  <details><summary>Indicators &amp; levels</summary><table class="utab"><tr><th></th><th>EMA20/50</th><th>MACD hist</th><th>VAL · POC · VAH</th><th>Call / Put wall / Gamma flip</th></tr>${L.symbols.map(ind).join('')}</table><small class="muted">Walls and gamma flip appear when Feeds/options_levels.json is present.</small></details>
  <details><summary>Insiders (SEC Form 4)</summary>${it ? `<ul>${it}</ul>` : '<p class="muted">No Form 4 summary yet.</p>'}</details>
  <details><summary>Connections</summary>${fh || '<span class="muted">no feed health yet</span>'}</details></div>`;
}

// ---------- renderer ----------
export class Universe {
  constructor(canvas, { onOpen, onFocus, onHover, mobile = false } = {}) {
    this.c = canvas; this.x = canvas.getContext('2d'); this.onOpen = onOpen; this.onFocus = onFocus; this.onHover = onHover; this.mobile = mobile;
    this.cam = { yaw: 0, pitch: -.35, dist: 900, tx: 0, ty: 0, tz: 0 }; this.goal = { ...this.cam }; this.pts = []; this.focus = null; this.ptr = new Map();
    const R = Math.random; this.sky = Array.from({ length: mobile ? 140 : 380 }, () => [R(), R(), R() * 1.2 + .2, R()]);
    this.dust = Array.from({ length: mobile ? 60 : 180 }, () => [R() * Math.PI * 2, 70 + R() * 80, (R() - .5) * 10, .2 + R() * .6]);
    this._wire(); this._loop = this._loop.bind(this); this.t0 = performance.now(); requestAnimationFrame(this._loop);
  }
  // Three layouts of the same points; switching animates each point to its new place.
  // galaxy: hubs orbit the core; ring: every note on a time ring (newest first), hubs inside; grid: one column per cluster.
  set(cl, edges = []) {
    this.cl = cl; this.pts = []; const stars = [];
    cl.forEach((h, i) => {
      const a = i / cl.length * Math.PI * 2, g = { x: Math.cos(a) * 380, y: (i % 2 ? 40 : -40), z: Math.sin(a) * 380 };
      const hub = { kind: 'hub', name: h.name, color: h.color, count: h.count, galaxy: g, ring: { x: Math.cos(a) * 150, y: 0, z: Math.sin(a) * 150 }, grid: { x: (i - (cl.length - 1) / 2) * 170, y: -250, z: 0 } };
      this.pts.push(hub);
      h.notes.forEach((n, j) => { const k = j + 1, th = k * 2.399963, r = 30 + 9 * Math.sqrt(k), ph = (k * .618 % 1) * Math.PI - Math.PI / 2;
        const s = { kind: 'star', hub, path: n.path, title: n.title, links: n.links, mtime: n.mtime || 0, color: h.color,
          galaxy: { x: g.x + r * Math.cos(th) * Math.cos(ph), y: g.y + r * Math.sin(ph) * .7, z: g.z + r * Math.sin(th) * Math.cos(ph) },
          grid: { x: hub.grid.x + (j % 4 - 1.5) * 30, y: -200 + Math.floor(j / 4) * 30, z: 0 } };
        this.pts.push(s); stars.push(s); });
    });
    stars.sort((a, b) => b.mtime - a.mtime).forEach((s, i) => { const a = i / Math.max(1, stars.length) * Math.PI * 2 - Math.PI / 2, r = 260 + CLUSTERS.indexOf(s.hub.name) * 22; s.ring = { x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r }; });
    const at = new Map(stars.map(s => [s.path, s])); this.edges = edges.map(([a, b]) => [at.get(a), at.get(b)]).filter(([a, b]) => a && b && a !== b);
    this.view = this.view || 'galaxy'; for (const p of this.pts) Object.assign(p, p[this.view]);
  }
  mode(v) {
    if (!['galaxy', 'ring', 'grid'].includes(v)) return; this.view = v; this.focus = null; this.onFocus && this.onFocus(null);
    Object.assign(this.goal, { tx: 0, ty: v === 'grid' ? -60 : 0, tz: 0, dist: v === 'grid' ? 1000 : 900, pitch: v === 'ring' ? -1.15 : v === 'grid' ? 0 : -.35, yaw: v === 'grid' ? 0 : this.goal.yaw });
  }
  zoom(f) { this.goal.dist = Math.max(160, Math.min(2200, this.goal.dist * f)); }
  reset() { this.focus = null; Object.assign(this.goal, { tx: 0, ty: 0, tz: 0, dist: 900, pitch: -.35 }); this.onFocus && this.onFocus(null); }
  focusHub(name) { const h = this.pts.find(p => p.kind === 'hub' && p.name === name); if (!h) return; if (this.view === 'grid') return this.onFocus && this.onFocus(name); this.focus = name; Object.assign(this.goal, { tx: h.x, ty: h.y, tz: h.z, dist: 360 }); this.onFocus && this.onFocus(name); }
  _proj(p, W, H) {
    const c = this.cam, X = p.x - c.tx, Y = p.y - c.ty, Z = p.z - c.tz, cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    const x1 = X * cy - Z * sy, z1 = X * sy + Z * cy, y2 = Y * cp - z1 * sp, z2 = Y * sp + z1 * cp + c.dist; if (z2 < 20) return null;
    const s = Math.min(W, H) * .9 / z2; return { x: W / 2 + x1 * s, y: H / 2 + y2 * s, s, z: z2 };
  }
  _loop(t) {
    if (!this.c.isConnected) return; requestAnimationFrame(this._loop);
    if (!this.c.offsetParent) return;   // view hidden: skip the frame, keep the loop alive cheaply
    const dpr = Math.min(devicePixelRatio || 1, this.mobile ? 1.5 : 2), W = this.c.clientWidth, H = this.c.clientHeight;
    if (this.c.width !== W * dpr || this.c.height !== H * dpr) { this.c.width = W * dpr; this.c.height = H * dpr; }
    const x = this.x, sec = (t - this.t0) / 1000; x.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.view !== 'grid' && !this.drag && !this.focus && !this.hov && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.goal.yaw += .0004;
    for (const k of Object.keys(this.goal)) this.cam[k] += (this.goal[k] - this.cam[k]) * .08;
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    const neb = x.createRadialGradient(W * .3, H * .35, 0, W * .3, H * .35, Math.max(W, H) * .7); neb.addColorStop(0, 'rgba(76,29,149,.08)'); neb.addColorStop(1, 'rgba(5,5,7,0)'); x.fillStyle = neb; x.fillRect(0, 0, W, H);
    for (const [u, v, r, ph] of this.sky) { x.globalAlpha = .35 + .35 * Math.sin(sec * 1.3 + ph * 9); x.fillStyle = '#cbd5e1'; x.fillRect(((u * W - this.cam.yaw * 40) % W + W) % W, v * H, r, r); }
    x.globalAlpha = 1;
    // black hole core: lensing glow, accretion ring, dust orbit, event horizon
    const o = this._proj({ x: 0, y: 0, z: 0 }, W, H);
    if (o) {
      const r = Math.max(8, 52 * o.s), g = x.createRadialGradient(o.x, o.y, r * .6, o.x, o.y, r * 3.2); g.addColorStop(0, 'rgba(251,191,36,.55)'); g.addColorStop(.35, 'rgba(234,88,12,.18)'); g.addColorStop(1, 'rgba(5,5,7,0)');
      x.fillStyle = g; x.beginPath(); x.arc(o.x, o.y, r * 3.2, 0, 7); x.fill();
      x.save(); x.translate(o.x, o.y); x.scale(1, .32 + .25 * Math.abs(Math.sin(this.cam.pitch))); x.strokeStyle = 'rgba(253,186,116,.85)'; x.lineWidth = Math.max(1.5, r * .22); x.beginPath(); x.arc(0, 0, r * 1.7, 0, 7); x.stroke(); x.restore();
      for (const [a, d, y, sz] of this.dust) { const p = this._proj({ x: Math.cos(a + sec * (60 / d)) * d, y, z: Math.sin(a + sec * (60 / d)) * d }, W, H); if (p) { x.fillStyle = `rgba(253,224,171,${sz})`; x.fillRect(p.x, p.y, 1.6, 1.6); } }
      x.fillStyle = '#000'; x.beginPath(); x.arc(o.x, o.y, r, 0, 7); x.fill(); x.strokeStyle = 'rgba(254,215,170,.9)'; x.lineWidth = 1.2; x.stroke();
    }
    for (const p of this.pts) { const g = p[this.view]; if (g) { p.x += (g.x - p.x) * .1; p.y += (g.y - p.y) * .1; p.z += (g.z - p.z) * .1; } }
    // constellation lines, then stars, then hubs (far to near)
    const P = this.pts.map(p => [p, this._proj(p, W, H)]).filter(a => a[1]); this.proj = P;
    x.lineWidth = .6;
    x.strokeStyle = 'rgba(226,232,240,.10)'; for (const [a, b] of this.edges || []) { const qa = this._proj(a, W, H), qb = qa && this._proj(b, W, H); if (qb) { x.beginPath(); x.moveTo(qa.x, qa.y); x.lineTo(qb.x, qb.y); x.stroke(); } }   // [[wikilink]] edges
    for (const [p, q] of P) if (p.kind === 'star') { const h = this._proj(p.hub, W, H); if (h) { x.strokeStyle = p.color + (this.focus === p.hub.name ? '55' : '22'); x.beginPath(); x.moveTo(h.x, h.y); x.lineTo(q.x, q.y); x.stroke(); } }
    P.sort((a, b) => b[1].z - a[1].z);
    for (const [p, q] of P) {
      const hov = this.hov === p;
      if (p.kind === 'star') { const r = Math.min(6, Math.max(1.2, (1.5 + Math.min(3, p.links * .3)) * q.s * 1.2)); x.fillStyle = p.color; x.globalAlpha = hov ? 1 : .85; x.beginPath(); x.arc(q.x, q.y, hov ? r + 2 : r, 0, 7); x.fill(); x.globalAlpha = 1; }
      else { const r = Math.max(5, 16 * q.s * 1.6), g = x.createRadialGradient(q.x, q.y, 0, q.x, q.y, r * 2.6); g.addColorStop(0, p.color); g.addColorStop(.35, p.color + '66'); g.addColorStop(1, p.color + '00');
        x.fillStyle = g; x.beginPath(); x.arc(q.x, q.y, r * 2.6, 0, 7); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(q.x, q.y, r * .45, 0, 7); x.fill();
        x.fillStyle = '#d4d4d8'; x.font = '500 11px ui-monospace,Consolas,monospace'; x.textAlign = 'center'; x.fillText(`${p.name} · ${p.count} note${p.count === 1 ? "" : "s"}`, q.x, q.y + r * 2.6 + 12); }
    }
  }
  _hit(mx, my) { let best = null, bd = 18 * 18; for (const [p, q] of this.proj || []) { const d = (q.x - mx) ** 2 + (q.y - my) ** 2 - (p.kind === 'hub' ? 300 : 0); if (d < bd) { bd = d; best = p; } } return best; }
  _wire() {
    const c = this.c, pos = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', e => { try { c.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } this.ptr.set(e.pointerId, [e.clientX, e.clientY]); this.moved = 0; this.drag = true; });
    c.addEventListener('pointermove', e => {
      const prev = this.ptr.get(e.pointerId);
      if (prev) {
        if (this.ptr.size === 2) { const [a, b] = [...this.ptr.values()], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]); this.ptr.set(e.pointerId, [e.clientX, e.clientY]); const [a2, b2] = [...this.ptr.values()], d1 = Math.hypot(a2[0] - b2[0], a2[1] - b2[1]); if (d0 && d1) this.zoom(d0 / d1); this.moved += 10; return; }
        const dx = e.clientX - prev[0], dy = e.clientY - prev[1]; this.moved += Math.abs(dx) + Math.abs(dy); this.ptr.set(e.pointerId, [e.clientX, e.clientY]);
        this.goal.yaw += dx * .006; this.goal.pitch = Math.max(-1.3, Math.min(1.3, this.goal.pitch + dy * .005)); return;
      }
      const [mx, my] = pos(e), h = this._hit(mx, my); if (h !== this.hov) { this.hov = h; c.style.cursor = h ? 'pointer' : 'grab'; this.onHover && this.onHover(h, mx, my); }
    });
    const up = e => { const tap = this.moved < 6 && this.ptr.size === 1; this.ptr.delete(e.pointerId); this.drag = this.ptr.size > 0;
      if (!tap) return; const [mx, my] = pos(e), h = this._hit(mx, my); if (!h) return;
      if (h.kind === 'hub') this.focusHub(h.name); else { if (this.focus !== h.hub.name) this.focusHub(h.hub.name); this.onOpen && this.onOpen(h.path); } };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', e => { this.ptr.delete(e.pointerId); this.drag = this.ptr.size > 0; });
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12); }, { passive: false });
    c.addEventListener('pointerleave', () => { if (this.hov) { this.hov = null; this.onHover && this.onHover(null); } });
  }
}
