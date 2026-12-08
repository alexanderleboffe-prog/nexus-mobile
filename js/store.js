// Storage backends with one interface: list() read(p) write(p,t) remove(p) rename(a,b) stat(p)
// Backends: idb (browser database), fsa (File System Access folder), bridge (vault folder served by bridge_server.py).
import { readJson, BridgeError } from './net.js';
export class PathError extends Error {}
export function checkPath(p) {
  if (typeof p !== 'string' || !p || p.length > 300 || p.includes('\\') || p.includes('\0') || p.startsWith('/') || /^[A-Za-z]:/.test(p)) throw new PathError('Invalid path: ' + p);
  if (p.split('/').some(s => s === '' || s === '.' || s === '..')) throw new PathError('Invalid path: ' + p);
  if (!/\.(md|json)$/i.test(p)) throw new PathError('Only .md/.json files: ' + p);
  return p;
}
const trashName = p => '_trash/' + p.replace(/\//g, '__').replace(/\.md$/i, '') + '.' + Date.now() + '.md';

export class Base {
  async remove(p) { const t = await this.read(p); await this.write(trashName(p), t); await this._del(p); return trashName(p); }
  async rename(a, b) { checkPath(b); if (await this.exists(b)) throw new PathError('Target exists: ' + b); await this.write(b, await this.read(a)); await this._del(a); }
  async exists(p) { try { await this.stat(p); return true; } catch { return false; } }
}

// ---- IndexedDB
// Document-relative so the app works under a subdirectory (e.g. /apps/nexus/).
// Bridge calls go to the optional sync endpoint (private network) when one is set; otherwise document-relative.
// desktop: /api calls go to the auto-started loopback bridge
export const api = p => {
  let b = /^(tauri:|https?:\/\/tauri\.localhost)/.test(document.baseURI) ? 'http://127.0.0.1:8931/' : document.baseURI;
  try { const o = JSON.parse(localStorage.getItem('nx-sync') || 'null'); if (o && o.endpoint) b = o.endpoint.replace(/\/?$/, '/'); } catch { /* default */ }
  return new URL(String(p).replace(/^\//, ''), b).href;
};
export class IdbStore extends Base {
  kind = 'idb'; label = 'Browser database (IndexedDB)';
  constructor(name = 'nexus-vault') { super(); this.db = new Promise((res, rej) => { const q = indexedDB.open(name, 1); q.onupgradeneeded = () => q.result.createObjectStore('files'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
  async _tx(mode, f) { const d = await this.db; return new Promise((res, rej) => { const r = f(d.transaction('files', mode).objectStore('files')); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async list() { const ks = await this._tx('readonly', s => s.getAllKeys()), vs = await this._tx('readonly', s => s.getAll()); return ks.map((k, i) => ({ path: k, mtime: vs[i].mtime })).filter(f => f.path.endsWith('.md')); }
  async read(p) { checkPath(p); const v = await this._tx('readonly', s => s.get(p)); if (!v) throw new PathError('Not found: ' + p); return v.text; }
  async stat(p) { const v = await this._tx('readonly', s => s.get(p)); if (!v) throw new PathError('Not found'); return v.mtime; }
  async write(p, text) { checkPath(p); const mtime = Date.now(); await this._tx('readwrite', s => s.put({ text, mtime }, p)); return mtime; }
  async _del(p) { await this._tx('readwrite', s => s.delete(p)); }
}

// ---- File System Access API
export class FsaStore extends Base {
  kind = 'fsa';
  constructor(root) { super(); this.root = root; this.label = 'Local folder: ' + root.name; }
  static supported() { return 'showDirectoryPicker' in window; }
  async permission(ask) { const o = { mode: 'readwrite' }; if (await this.root.queryPermission(o) === 'granted') return true; return ask && await this.root.requestPermission(o) === 'granted'; }
  async _dir(p, create) { let d = this.root; for (const s of p.split('/').slice(0, -1)) d = await d.getDirectoryHandle(s, { create }); return d; }
  async _file(p, create) { checkPath(p); return (await this._dir(p, create)).getFileHandle(p.split('/').pop(), { create }); }
  async list() {
    const out = []; const walk = async (d, pre) => {
      for await (const [n, h] of d.entries()) {
        if (n.startsWith('.') || (!pre && n === '_trash')) continue;
        if (h.kind === 'directory') await walk(h, pre + n + '/');
        else if (n.toLowerCase().endsWith('.md')) out.push({ path: pre + n, mtime: (await h.getFile()).lastModified });
        if (out.length > 20000) return;
      }
    }; await walk(this.root, ''); return out;
  }
  async read(p) { return (await (await this._file(p)).getFile()).text(); }
  async stat(p) { return (await (await this._file(p)).getFile()).lastModified; }
  async write(p, text) { const h = await this._file(p, true), w = await h.createWritable(); await w.write(text); await w.close(); return (await h.getFile()).lastModified; }
  async _del(p) { await (await this._dir(p)).removeEntry(p.split('/').pop()); }
}

// ---- Bridge vault (shares the folder with MCP clients)
export class BridgeStore extends Base {
  kind = 'bridge';
  constructor(session) { super(); this.s = session; this.label = 'Bridge vault: ' + session.vault; }
  async _f(path, body) {
    const r = await fetch(api(path), { method: body ? 'POST' : 'GET', headers: { 'X-Nexus-Token': this.s.token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    try { return await readJson(r); } catch (e) { throw e instanceof BridgeError ? e : new PathError(e.message.replace(/^HTTP /, 'Bridge error ')); }
  }
  list() { return this._f('/api/vault/list'); }
  async read(p) { return (await this._f('/api/vault/read?path=' + encodeURIComponent(checkPath(p)))).text; }
  async stat(p) { return (await this._f('/api/vault/stat?path=' + encodeURIComponent(checkPath(p)))).mtime; }
  async write(p, text) { return (await this._f('/api/vault/write', { path: checkPath(p), text })).mtime; }
  async remove(p) { return '_trash/' + (await this._f('/api/vault/delete', { path: checkPath(p) })).trashed; }
  async rename(a, b) { await this._f('/api/vault/rename', { from: checkPath(a), to: checkPath(b) }); }
}

// ---- Desktop app (Tauri v2): real .md files in the vault folder the user picked. All path checks happen again in Rust; this class only forwards.
export class TauriStore extends Base {
  kind = 'tauri'; label = 'Desktop vault folder';
  _i(cmd, args) { const t = globalThis.__TAURI__; if (!t || !t.core) throw new PathError('Desktop app API not available.'); return t.core.invoke(cmd, args); }
  async ready() { return !!(await this._i('vault_get')); }
  async list() { return (await this._i('vault_list')).filter(f => /\.md$/i.test(f.path)); }
  async read(p) { return this._i('vault_read', { path: checkPath(p) }); }
  async stat(p) { return this._i('vault_stat', { path: checkPath(p) }); }
  async write(p, text) { return this._i('vault_write', { path: checkPath(p), text }); }
  async _del(p) { await this._i('vault_del', { path: checkPath(p) }); }
}

// Switching modes: copy only files that don't exist in the target; never overwrite or delete anything.
export async function copyVault(from, to, onProgress) {
  const res = { copied: 0, skipped: 0 };
  const have = new Set((await to.list()).map(f => f.path));
  for (const f of await from.list()) {
    if (have.has(f.path)) { res.skipped++; continue; }
    await to.write(f.path, await from.read(f.path)); res.copied++; onProgress && onProgress(res);
  }
  return res;
}

// Persist the chosen folder handle (handles are structured-cloneable into IndexedDB).
const meta = () => new Promise((res, rej) => { const q = indexedDB.open('nexus-meta', 1); q.onupgradeneeded = () => q.result.createObjectStore('m'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
export const saveHandle = async h => { const d = await meta(); return new Promise(r => { const t = d.transaction('m', 'readwrite'); t.objectStore('m').put(h, 'root'); t.oncomplete = r; }); };
export const loadHandle = async () => { const d = await meta(); return new Promise(r => { const q = d.transaction('m').objectStore('m').get('root'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }); };
