// In-memory vault index: titles, links, backlinks, tags, search, derived manifest.
import { extract, splitFM } from './md.js';

const SKIP = p => p.startsWith('_trash/') || p.startsWith('_meta/') || p.startsWith('_archive/');   // archived chats stay out of the notes list/graph; they have their own search
const base = p => p.split('/').pop().replace(/\.md$/i, '');
// "2026-12-08 0401 - Research (claude)" -> title from the note (frontmatter title, else first heading, else name without the stamp) + when "2026-12-08 04:01".
const STAMP = /^(\d{4}-\d{2}-\d{2})[ T_](\d{2})(\d{2})\s*-\s*(.+)$/;
export function niceTitle(path, text = '') {
  const name = base(path), m = name.match(STAMP); if (!m) return { title: name, when: '' };
  const fm = (text.match(/^---\n([\s\S]*?)\n---/) || [])[1] || '', ft = ((fm.match(/^title:\s*(.+)$/m) || [])[1] || '').replace(/^["']|["']$/g, '').trim();
  const h = ((text.match(/^#\s+(.+)$/m) || [])[1] || '').trim(), rest = m[4].replace(/\s*\((claude|codex|gemini|grok|chatgpt|other)\)$/i, '').trim();
  const pick = [ft, h].find(x => x && !STAMP.test(x) && x !== name) || rest;
  return { title: pick.slice(0, 120), when: `${m[1]} ${m[2]}:${m[3]}` };
}

export class Vault {
  constructor(store) { this.store = store; this.files = new Map(); this.archivePaths = new Set(); this._acache = new Map(); this.progress = { done: 0, total: 0 }; }
  async load(onProgress) {
    const all = await this.store.list(), list = all.filter(f => !SKIP(f.path)); this.archivePaths = new Set(all.filter(f => f.path.startsWith('_archive/')).map(f => f.path)); this._acache.clear();
    this.files.clear(); this.progress = { done: 0, total: list.length };
    for (let i = 0; i < list.length; i += 20) {
      await Promise.all(list.slice(i, i + 20).map(async f => { try { this.put(f.path, await this.store.read(f.path), f.mtime); } catch { /* unreadable file: skip, shown as missing */ } this.progress.done++; }));
      onProgress && onProgress(this.progress);
    }
    this.rebuild();
  }
  put(path, text, mtime) { this.files.set(path, { path, text, mtime, ...extract(text), ...niceTitle(path, text) }); this._dirty = true; }
  drop(path) { this.files.delete(path); this._dirty = true; }
  rebuild() {
    this.byName = new Map();
    for (const f of this.files.values()) { const k = base(f.path).toLowerCase(); (this.byName.get(k) || this.byName.set(k, []).get(k)).push(f.path); }
    this._dirty = false; // byName is ready; resolve() below must not recurse
    this.back = new Map();
    for (const f of this.files.values()) for (const l of new Set(f.links)) { const r = this.resolve(l, f.path); if (r.path) (this.back.get(r.path) || this.back.set(r.path, []).get(r.path)).push(f.path); }
    this._dirty = false;
  }
  idx() { if (this._dirty) this.rebuild(); return this; }
  // Unambiguous resolution only: a bare name matching several notes is "ambiguous", never guessed.
  resolve(name, from) {
    if (this._dirty) this.rebuild();
    const n = name.replace(/\.md$/i, '');
    if (n.includes('/')) { const p = n + '.md', hit = [...this.files.keys()].filter(k => k.toLowerCase() === p.toLowerCase() || k.toLowerCase().endsWith('/' + p.toLowerCase())); return hit.length === 1 ? { path: hit[0] } : { path: null, ambiguous: hit.length > 1 }; }
    const c = this.byName.get(n.toLowerCase()) || [];
    return c.length === 1 ? { path: c[0] } : { path: null, ambiguous: c.length > 1 };
  }
  backlinks(p) { return this.idx().back.get(p) || []; }
  folders() { return [...new Set([...this.files.keys()].map(p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''))].sort(); }
  tags() { const m = new Map(); for (const f of this.files.values()) for (const t of f.tags) m.set(t, (m.get(t) || 0) + 1); return m; }
  search(q, { folder = '', tag = '' } = {}) {
    q = q.trim().toLowerCase(); const out = [];
    for (const f of this.files.values()) {
      if (folder && !f.path.startsWith(folder + '/')) continue;
      if (tag && !f.tags.some(t => t === tag || t.startsWith(tag + '/'))) continue;
      if (!q) { out.push({ f, score: 0 }); continue; }
      const body = splitFM(f.text).body, ti = f.title.toLowerCase().includes(q), ci = body.toLowerCase().indexOf(q);   // slice the body the index came from (frontmatter would misalign it)
      if (ti || ci >= 0) out.push({ f, score: ti ? 2 : 1, snip: ci >= 0 ? (ci > 40 ? '…' : '') + body.slice(Math.max(0, ci - 40), ci + 80).replace(/\s+/g, ' ').trim() + (ci + 80 < body.length ? '…' : '') : '' });
    }
    return out.sort((a, b) => b.score - a.score || a.f.path.localeCompare(b.f.path));
  }
  // Archived chats/sessions: read lazily (never held in the notes index). Same all-terms match as the bridge's fallback scan.
  async searchArchive(q, { limit = 30, provider = '' } = {}) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean); if (!terms.length) return []; const out = [];
    for (const p of this.archivePaths) {
      if (provider && !p.startsWith(`_archive/${provider}/`)) continue;
      let t = this._acache.get(p); if (t === undefined) { try { t = await this.store.read(p); } catch { t = ''; } if (this._acache.size < 3000) this._acache.set(p, t); }
      const low = t.toLowerCase(); if (!terms.every(x => low.includes(x))) continue; const i = low.indexOf(terms[0]);
      out.push({ path: p, title: ((t.match(/^# (.+)$/m) || [])[1] || p.split('/').pop().replace(/\.md$/, '')), excerpt: t.slice(Math.max(0, i - 100), i + 180).replace(/\s+/g, ' ') }); if (out.length >= limit) break;
    }
    return out;
  }
  manifest() {
    this.idx();
    return { version: 1, generated_at: new Date().toISOString(), archive: { count: this.archivePaths.size, paths: [...this.archivePaths].slice(0, 20000) }, skills: this.skillIndex || [], notes: [...this.files.values()].map(f => ({ path: f.path, title: f.title, tags: f.tags, links: [...new Set(f.links)], backlinks: this.backlinks(f.path) })) };
  }
}
