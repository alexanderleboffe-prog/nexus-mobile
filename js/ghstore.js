// GitHub-backed vault for the phone (works with the PC off): reads/writes the private nexus-vault repo through the
// GitHub REST API with a fine-grained token kept only in this device's localStorage. Every file read is mirrored in
// IndexedDB, so the vault opens offline; writes made offline wait in a queue and are committed when the phone is back online.
import { checkPath, PathError, IdbStore, Base } from './store.js';
import { readJson } from './net.js';

const KEY = 'nx-gh', QKEY = 'nx-gh-queue';
export const getGh = (ls = localStorage) => { try { const o = JSON.parse(ls.getItem(KEY) || 'null'); return o && o.repo && o.token ? o : null; } catch { return null; } };
export const setGh = (repo, token, branch = 'main', ls = localStorage) => {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Repo must look like owner/name');
  if (!token) throw new Error('Token required');
  ls.setItem(KEY, JSON.stringify({ repo, token, branch: branch || 'main' }));
};
export const clearGh = (ls = localStorage) => ls.removeItem(KEY);
// base64 <-> UTF-8 text (GitHub contents API)
export const b64dec = b => new TextDecoder().decode(Uint8Array.from(atob(String(b).replace(/\n/g, '')), c => c.charCodeAt(0)));
export const b64enc = s => { const u = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < u.length; i += 0x8000) o += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(o); };
// commit message from a path: one line, no control chars, bounded (paths come from note titles typed on the phone)
export const commitMsg = (p, verb = 'cloud') => (verb + ': ' + String(p).split('/').pop().replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 72);
const SKIP =/^(\.git|\.github|_trash|node_modules|bot_pipeline|__pycache__)\//;

export class GithubStore extends Base {
  kind = 'github';
  constructor(cfg = getGh(), { fetchFn = (...a) => fetch(...a), ls = localStorage, online = () => navigator.onLine, mirror = null } = {}) {
    super(); this.m = mirror || new IdbStore('nexus-gh'); if (!cfg) throw new PathError('GitHub vault not configured.');
    this.c = cfg; this.f = fetchFn; this.ls = ls; this.online = online; this.label = 'GitHub: ' + cfg.repo; this.sha = {};
  }
  async _gh(path, init = {}) {
    const r = await this.f('https://api.github.com/repos/' + this.c.repo + path, { ...init, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + this.c.token, 'X-GitHub-Api-Version': '2022-11-28', ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
    if (r.status === 404) throw new PathError('Not found');
    if (!r.ok) throw new PathError('GitHub ' + r.status + (r.status === 401 ? ' (check the token)' : r.status === 409 ? ' (file changed, retry)' : ''));
    return readJson(r);
  }
  // sha of each mirrored copy: an unchanged file is read from the phone, not downloaded again
  _have(set) { if (set) return this.ls.setItem('nx-gh-have', JSON.stringify(set)); try { return JSON.parse(this.ls.getItem('nx-gh-have') || '{}'); } catch { return {}; } }
  queue() { try { return JSON.parse(this.ls.getItem(QKEY) || '[]'); } catch { return []; } }
  _setQueue(q) { this.ls.setItem(QKEY, JSON.stringify(q)); }
  async test() { const r = await this._gh(''); return { repo: r.full_name, private: r.private, push: !!(r.permissions && r.permissions.push) }; }
  // whole tree in one call; falls back to the offline mirror
  async list() {
    if (!this.online()) return this.m.list();
    try {
      const t = await this._gh('/git/trees/' + encodeURIComponent(this.c.branch) + '?recursive=1');
      const now = Date.now(), out = [];
      for (const n of t.tree) if (n.type === 'blob' && /\.(md|json)$/i.test(n.path) && !SKIP.test(n.path)) { this.sha[n.path] = n.sha; if (/\.md$/i.test(n.path)) out.push({ path: n.path, mtime: now }); }
      for (const q of this.queue()) if (!out.some(f => f.path === q.path)) out.push({ path: q.path, mtime: q.t });
      return out;
    } catch (e) { if (/401|403/.test(e.message)) throw e; return this.m.list(); }
  }
  async read(p) {
    checkPath(p); const q = this.queue().find(x => x.path === p); if (q) return q.text;
    const have = this._have(); if (this.sha[p] && have[p] === this.sha[p]) try { return await this.m.read(p); } catch { /* mirror missing: fetch */ }
    if (this.online()) try {
      const j = await this._gh('/contents/' + p.split('/').map(encodeURIComponent).join('/') + '?ref=' + encodeURIComponent(this.c.branch));
      this.sha[p] = j.sha; const text = b64dec(j.content); await this.m.write(p, text); this._have({ ...have, [p]: j.sha }); return text;
    } catch (e) { if (/Not found|401|403/.test(e.message)) throw e; }   // network trouble: serve the offline copy
    return this.m.read(p);
  }
  async stat(p) { return this.m.stat(p).catch(() => (this.sha[p] ? Date.now() : Promise.reject(new PathError('Not found')))); }
  // queue first (never lose a capture), then try to commit right away
  async write(p, text) {
    checkPath(p); const mt = await this.m.write(p, text);
    this._setQueue([...this.queue().filter(x => x.path !== p), { path: p, text, t: mt }]); await this.flush(); return mt;
  }
  async flush() {
    if (!this.online()) return { sent: 0, left: this.queue().length };
    let sent = 0;
    for (const q of this.queue()) {
      try {
        const body = { message: commitMsg(q.path), content: b64enc(q.text), branch: this.c.branch };
        if (this.sha[q.path] === undefined) try { this.sha[q.path] = (await this._gh('/contents/' + q.path.split('/').map(encodeURIComponent).join('/') + '?ref=' + encodeURIComponent(this.c.branch))).sha; } catch { this.sha[q.path] = null; }
        if (this.sha[q.path]) body.sha = this.sha[q.path];
        const r = await this._gh('/contents/' + q.path.split('/').map(encodeURIComponent).join('/'), { method: 'PUT', body: JSON.stringify(body) });
        this.sha[q.path] = r.content.sha; this._have({ ...this._have(), [q.path]: r.content.sha }); this._setQueue(this.queue().filter(x => !(x.path === q.path && x.t === q.t))); sent++;
      } catch (e) { if (/401|403/.test(e.message)) throw e; break; }   // offline or conflict: keep it queued
    }
    return { sent, left: this.queue().length };
  }
  // binary asset (snapshot png) as a blob: private repo, so through the API with the token, raw media type
  async asset(p) {
    checkPath(p); const r = await this.f('https://api.github.com/repos/' + this.c.repo + '/contents/' + p.split('/').map(encodeURIComponent).join('/') + '?ref=' + encodeURIComponent(this.c.branch), { headers: { Accept: 'application/vnd.github.raw', Authorization: 'Bearer ' + this.c.token, 'X-GitHub-Api-Version': '2022-11-28' } });
    if (!r.ok) throw new PathError('GitHub ' + r.status); return r.blob();
  }
  async _del(p) {
    await this.m._del(p).catch(() => {}); if (!this.sha[p]) return;
    await this._gh('/contents/' + p.split('/').map(encodeURIComponent).join('/'), { method: 'DELETE', body: JSON.stringify({ message: 'mobile: delete ' + p, sha: this.sha[p], branch: this.c.branch }) }); delete this.sha[p];
  }
}
