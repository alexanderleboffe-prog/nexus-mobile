// Graph VIEW modes (what the canvas shows), separate from FORM (how nodes are laid out). Pure helpers, no DOM.
export const VIEWS = [['graph', 'Graph'], ['heat', 'Heat / Density'], ['lattice', '3D-Lattice'], ['split', 'Split'], ['compare', 'Compare'], ['replay', 'Replay'], ['glass', 'Glass View']];
export const VIEW_IDS = VIEWS.map(v => v[0]);
export const cleanView = v => VIEW_IDS.includes(v) ? v : 'graph';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ---- Heat / Density: a coarse grid of node weight (degree, recency) so the canvas can show where the vault is dense.
export function heatStats(nodes, pos, W, H, { cols = 12, rows = 8, now = Date.now() } = {}) {
  const cells = new Array(cols * rows).fill(0), week = 7 * 864e5;
  const weight = n => 1 + Math.min(n.deg || 0, 8) * .35 + (n.t && now - n.t < week ? 1 : 0);
  for (const n of nodes) { const p = pos.get(n.id); if (!p) continue; const c = clamp(Math.floor(p.x / W * cols), 0, cols - 1), r = clamp(Math.floor(p.y / H * rows), 0, rows - 1); cells[r * cols + c] += weight(n); }
  const max = Math.max(0, ...cells), hot = cells.indexOf(max);
  return { cols, rows, cells, max, hotCell: max ? { col: hot % cols, row: Math.floor(hot / cols) } : null, weight };
}

// ---- 3D-Lattice: yaw/pitch rotation and a perspective divide over (x, y, depth). depth is 0..1 (layout z).
export function projectLattice(pos, W, H, { yaw = .38, pitch = -.28, dist = 900 } = {}) {
  const out = new Map(), cx = W / 2, cy = H / 2, cy_ = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  for (const [id, p] of pos) {
    const X = p.x - cx, Y = p.y - cy, Z = ((p.z == null ? .5 : p.z) - .5) * Math.min(W, H) * .9;
    const X2 = X * cy_ + Z * sy, Z2 = -X * sy + Z * cy_, Y2 = Y * cp - Z2 * sp, Z3 = Y * sp + Z2 * cp, s = clamp(dist / (dist - Z3), .45, 1.9);
    out.set(id, { x: cx + X2 * s, y: cy + Y2 * s, z: p.z, s, a: clamp(.35 + .65 * (s - .45) / 1.0, .25, 1) });
  }
  return out;
}

// ---- Compare: two notes side by side, or two projects.
const words = t => (String(t || '').replace(/^---[\s\S]*?\n---\s*/, '').match(/\S+/g) || []).length;
export function compareNotes(vault, a, b) {
  const fa = vault.files.get(a), fb = vault.files.get(b); if (!fa || !fb) return null;
  const info = f => ({ path: f.path, title: f.title || f.path, project: (/^Projects\/([^/]+)\//.exec(f.path) || [])[1] || (f.path.includes('/') ? f.path.split('/')[0] : 'loose'), tags: [...(f.tags || [])], words: words(f.text), out: [...new Set(f.links || [])].length, back: vault.backlinks(f.path).length, mtime: +f.mtime || 0, links: [...new Set(f.links || [])] });
  const A = info(fa), B = info(fb), sharedLinks = A.links.filter(x => B.links.includes(x)), sharedTags = A.tags.filter(x => B.tags.includes(x));
  return { a: A, b: B, sharedLinks, sharedTags, onlyA: A.links.filter(x => !B.links.includes(x)), onlyB: B.links.filter(x => !A.links.includes(x)) };
}
export function projectStats(g, key) {
  const ids = new Set(g.nodes.filter(n => n.project === key).map(n => n.id)), nodes = g.nodes.filter(n => ids.has(n.id));
  let links = 0; for (const [s, t] of g.edges) if (ids.has(s) || ids.has(t)) links++;
  const deg = nodes.reduce((s, n) => s + (n.deg || 0), 0), last = Math.max(0, ...nodes.map(n => n.t || 0));
  return { key, notes: nodes.length, links, orphans: nodes.filter(n => !n.deg).length, avgDegree: nodes.length ? +(deg / nodes.length).toFixed(1) : 0, latest: last };
}
export const compareProjects = (g, a, b) => ({ a: projectStats(g, a), b: projectStats(g, b) });

// ---- Replay: ordered events = activity log + recently changed notes, so replay always has something to step through.
export function replayEvents(vault, logItems = [], limit = 40) {
  const ev = [];
  for (const f of vault.files.values()) if (+f.mtime) ev.push({ id: 'n:' + f.path, ts: +f.mtime, kind: 'write', path: f.path, text: 'note changed: ' + (f.title || f.path) });
  for (const e of logItems) ev.push({ id: 'l:' + e.id, ts: +e.ts || 0, kind: e.kind || 'sync', path: e.path || '', text: e.text || e.kind });
  return ev.filter(e => e.ts).sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1)).slice(-limit);
}
export const stepIndex = (i, d, n) => n ? clamp(i + d, 0, n - 1) : 0;

// ---- Split: a short plain-text preview of a note body.
export const preview = (text, max = 1400) => { const t = String(text || '').replace(/^---[\s\S]*?\n---\s*/, '').trim(); return t.length > max ? t.slice(0, max).trimEnd() + '…' : t; };
