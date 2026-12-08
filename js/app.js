// Nexus Vault UI. One module: navigation, notes, graph, collect, settings, AI sync.
import { esc, render, toggleTask, outline, splitFM, parseFM } from './md.js';
import { TauriStore, IdbStore, FsaStore, BridgeStore, copyVault, checkPath, saveHandle, loadHandle, api } from './store.js';
import { Vault } from './vault.js';
import * as NV from './nav.js'; import * as SC from './sesscap.js'; import * as RF from './refs.js'; import { freshBoot } from './fresh.js'; import { BUILD_ID } from './build-id.js';
import * as O from './organize.js';
import { createCanvas } from './canvasui.js';
import * as C from './collect.js';
import * as AI from './ai.js';
import * as G from './agents.js';
import { bridgeCard, historyCard, projectsCard, loopsCard, pullCard, skillsCard, sessionCard } from './panels.js';
import * as SK from './skills.js';
import * as FD from './feed.js';
import * as MO from './motion.js'; import * as ST from './stepper.js'; import * as TE from './telemetry.js';
import * as PL from './platform.js';
import * as PU from './platformui.js';
import * as K from './capture.js';
import * as AC from './archive.js';
import { MODULES } from './registry.js';
import * as PJ from './projects.js';
import * as ML from './meta.js';
import * as LP from './loops.js';
import * as EV from './evolve.js';
import * as AR from './arena.js';
import * as TL from './tools.js';
import { readJson, isJsonReply, probeBridge } from './net.js'; import * as AK from './aicard.js'; import * as NK from './notekit.js';
import * as SM from './simple.js'; import * as CR from './chartread.js'; import * as SUI from './studioui.js'; import * as BK from './brokerui.js'; import * as UV from './universe.js'; import * as BR from './brief.js'; import * as GH from './ghstore.js'; import * as MB from './mobile.js'; import * as QK from './quick.js';
// phone back online: commit queued captures
addEventListener('online', () => { if (S.store?.kind === 'github') S.store.flush().then(r => r.sent && toast(r.sent + ' queued note(s) synced to GitHub')).catch(e => toast(e.message)); });

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { store: null, vault: null, session: null, cur: null, dirty: false, base: 0, mode: innerWidth <= 768 ? 'view' : 'split', drawer: null, view: 'lib', state: 'loading', err: '',
  pending: JSON.parse(localStorage.getItem('nx-pending') || '[]'), aiOut: null };
S.platform = PL.detect(); S.caps = PL.caps(S.platform); document.documentElement.dataset.platform = S.platform;
const ed = $('#ed'), pv = $('#pv');
const ctx = { resolve: n => S.vault.resolve(n) };

// ---------- helpers ----------
let tt; const toast = (m, ms = 3500) => { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(tt); tt = setTimeout(() => t.style.display = 'none', ms); };
const dlg = $('#dlg');
function modal(html, wire) { return new Promise(res => { dlg.innerHTML = html; dlg.onclose = () => res(dlg.returnValue); dlg.returnValue = ''; wire && wire(dlg); dlg.showModal(); const f = dlg.querySelector('[autofocus],input,textarea,button'); f && f.focus(); }); }
const ask = (title, label, value = '') => modal(`<form method="dialog"><h3>${esc(title)}</h3><label>${esc(label)}<br><input name="v" value="${esc(value)}" style="width:100%" autofocus></label><p style="text-align:right"><button value="">Cancel</button> <button class="pri" value="ok">OK</button></p></form>`,
  ).then(r => r === 'ok' && dlg.querySelector('input').value.trim() || null);
const confirmD = (title, body, ok = 'Confirm', danger = false) => modal(`<form method="dialog"><h3>${esc(title)}</h3><div style="max-height:50vh;overflow:auto">${body}</div><p style="text-align:right"><button value="" autofocus>Cancel</button> <button class="${danger ? 'dng' : 'pri'}" value="ok">${esc(ok)}</button></p></form>`).then(r => r === 'ok');
const j = async (url, body) => { const r = await fetch(api(url), { method: body ? 'POST' : 'GET', headers: { 'X-Nexus-Token': S.session?.token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }); return readJson(r); };
const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };
const today = () => new Date().toISOString().slice(0, 10);
const savePending = () => localStorage.setItem('nx-pending', JSON.stringify(S.pending));

// ---------- navigation ----------
function show(v) {
  S.view = v; requestAnimationFrame(placeNav); $$('nav button').forEach(b => b.toggleAttribute('aria-current', b.dataset.v === v)); $$('nav button').forEach(b => b.dataset.v === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  if (v !== 'settings' && S.vault) loadProjMap();
  if (v !== 'chart' && CHART) CHART.stop();
  if (SMUI) { SMUI.paintBar(); if (v === 'chart') CHART.open(); if (v === 'lib') SMUI.libUI(); if (v === 'new') SMUI.newUI(); if (v === 'auto') SMUI.autoUI(); }
  if (v === 'graph') drawGraph(); if (v === 'collect') collectUI(); if (v === 'settings') { SMUI.settingsUI(true); const prev = JSON.stringify(S.svc); loadServices().then(() => { if (S.view === 'settings' && JSON.stringify(S.svc) !== prev) SMUI.settingsUI(); SMUI.paintBar(); }); } if (v === 'universe') uniRefresh(); if (v === 'run') runUI();
}
$$('nav button').forEach(b => b.onclick = () => show(b.dataset.v));
let SMUI = null, CHART = null;   // simple shell (top bar, Library, New, Automate, Settings); wired once the helpers below exist

// ---------- boot / storage ----------
async function boot() {
  const desktop = !!(S.caps.tauriFs || window.__TAURI__ || window.__TAURI_INTERNALS__);
  { const [sha, ms] = BUILD_ID.split('-'), el = document.createElement('div'); el.id = 'buildstamp'; el.className = 'buildstamp';
    el.textContent = `build ${sha}` + (+ms ? ' · ' + new Date(+ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''); el.title = 'Build ' + BUILD_ID; document.body.append(el); }
  if (await freshBoot({ desktop, buildId: BUILD_ID, sw: navigator.serviceWorker, cachesApi: self.caches, ls: localStorage, ss: sessionStorage, reload: () => location.reload() }) === 'reloaded') return;
  // Zero-Key is the default: turn it on once for settings saved before that (the user can still switch it off)
  { const c = AI.cfg.get(); if (!c.zkDefault) { c.zeroKey = true; c.zkDefault = 1; AI.cfg.set(c); } }
  // desktop: the app auto-starts the loopback bridge; give it a few seconds to come up
  for (let i = 0; i < (desktop ? 8 : 1); i++) { const sy = PL.getSync(); S.session = await probeBridge(api('/api/session'), { headers: sy && sy.pair ? { 'X-Nexus-Pair': sy.pair } : {} }); if (S.session) break; if (desktop) await new Promise(r => setTimeout(r, 750)); }
  // Ollama: if the default models aren't installed, point every tier (and the provider default) at an installed one.
  if (S.session?.providers.ollama) try { const ms = (await j('/api/ollama/models')).models || [], t = G.TIERS.ollama; if (ms.length && !Object.values(t).every(m => ms.some(x => x === m || x.split(':')[0] === m))) { G.TIERS.ollama = { light: ms[0], balanced: ms[0], strong: ms[0] }; AI.PROVIDERS.ollama.model = ms[0]; } } catch {}
  let hasDir = false; if (S.caps.tauriFs) try { hasDir = !!(await new TauriStore().ready()); } catch {}
  let mode = PL.startMode(localStorage.getItem('nx-mode'), hasDir);
  // Cloud Session Mode: bridge offline, no local vault folder, GitHub repo set → read/write the repo, no error popup
  if (!S.session && !hasDir && GH.getGh() && mode !== 'fsa') mode = 'github';
  await useStore(mode);
  if (S.session || desktop) watchBridge(desktop);
  if (desktop && !S.session && S.caps.tauriFs) bridgeBanner();
  if (!desktop) phonePair();
  if (!desktop && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(r => {
    const maybeNotice = () => { if (r.waiting && navigator.serviceWorker.controller) updateNotice(r.waiting); };
    const watch = () => { const w = r.installing; if (!w) return; const installed = () => { if (w.state === 'installed') maybeNotice(); }; w.addEventListener('statechange', installed); installed(); };
    r.addEventListener('updatefound', watch); navigator.serviceWorker.addEventListener('controllerchange', maybeNotice); watch(); maybeNotice();
  }).catch(() => {});
}
// #clip (bookmarklet) / #capture (extension): payload is plain text; always previewed and confirmed before anything is written.
async function handleHash() {
  const fromHash = K.parseHash(location.hash), h = fromHash || PL.parseShare(location.search); if (!h || S.state !== 'ready') return; history.replaceState(null, '', fromHash ? location.pathname + location.search : location.pathname);
  const cap = h.kind === 'capture', dest = cap ? '_inbox/ai-sync/' : '_inbox/', title = h.title || (cap ? 'Captured reply' : 'Clip');
  const v = await modal(`<form method="dialog"><h3>${cap ? 'Save captured AI reply' : 'Save clipped selection'}?</h3><p class="muted">From ${esc(h.url || 'unknown page')}${h.model ? ' · ' + esc(h.model) : ''}</p><pre class="cfg" style="max-height:200px;overflow:auto;white-space:pre-wrap">${esc(h.text.slice(0, 2000) || '(empty)')}</pre><p>Goes to <code>${esc(dest)}</code> as a new note.</p><p style="text-align:right"><button value="">Discard</button> <button value="go" class="pri">Save</button></p></form>`);
  if (v !== 'go' || !h.text.trim()) return;
  const id = (cap ? 'capture:' : 'clip:') + await C.sha(h.url + '\n' + h.text); if ([...S.vault.files.values()].some(f => f.meta && f.meta.source_id === id)) return toast('Already saved (same source and text).');
  const text = await C.withSource(`# ${title}\n\n${h.text.trim()}\n`, { source: (cap ? 'capture:' : 'clip:') + (h.url || 'unknown'), source_id: id }); const path = dest + C.safeName(title) + '.md';
  const mt = await S.store.write(path, text); S.vault.put(path, text, mt); toast('Saved to ' + path); autoOrganize([path]); if (S.drawer === null) show('collect');
}
// Self-healing bridge link: check /health, and when it drops retry with backoff (2s..60s); the desktop app restarts its own
// bridge. A restarted bridge has a new session token, so the session (and a bridge store) is refreshed when it answers again.
function watchBridge(desktop) {
  let wait = 2000, lost = false;
  const tick = async () => {
    let up = false; try { up = isJsonReply(await fetch(api('/health'), { cache: 'no-store' })); } catch { /* down */ }
    if (up && (lost || !S.session)) {
      try { const r = await fetch(api('/api/session')); if (isJsonReply(r)) { S.session = await r.json(); if (S.store?.kind === 'bridge') S.store = new BridgeStore(S.session); lost = false; toast('Bridge reconnected.'); } } catch { /* next tick */ }
    } else if (!up && (S.session || desktop)) { lost = true; if (desktop) try { await PU.invoke('bridge_start', { confirm: true }); } catch { /* Python missing: keep retrying */ } }
    wait = up ? 30000 : Math.min(wait * 2, 60000); setTimeout(tick, up ? 30000 : wait);
  };
  setTimeout(tick, 30000);
}
// Snapshot images (<img data-asset>): bridge on desktop, GitHub API on the phone; click opens a full-size lightbox
async function assetBlob(p) {
  if (S.session) { const r = await fetch(api('/api/vault/asset?path=' + encodeURIComponent(p)), { headers: { 'X-Nexus-Token': S.session.token } }); if (r.ok && /^image\//.test(r.headers.get('content-type') || '')) return r.blob(); }
  if (S.store?.asset) return S.store.asset(p); throw new Error('no source');
}
const ASSET = new Map();
function hydrateAssets(root = document) {
  for (const im of root.querySelectorAll('img[data-asset]:not([src])')) {
    const p = im.dataset.asset; im.src = 'data:,'; im.title = 'Open full size';
    (ASSET.get(p) || ASSET.set(p, assetBlob(p).then(b => URL.createObjectURL(b))).get(p)).then(u => { im.src = u; }, () => { ASSET.delete(p); im.replaceWith(Object.assign(document.createElement('span'), { className: 'muted', textContent: '🖼 Snapshot not synced yet (' + p.split('/').pop() + ')' })); });
  }
}
new MutationObserver(() => hydrateAssets()).observe(document.body, { childList: true, subtree: true });
document.addEventListener('click', e => { const im = e.target.closest && e.target.closest('img.snap'); if (im && im.src.startsWith('blob:')) modal(`<form method="dialog" class="lightbox"><img src="${im.src}" alt="${esc(im.alt)}"><p style="text-align:right"><button value="">Close</button></p></form>`); });
function cloudPill() { const p = $('#cloudpill'); if (!p) return; const c = S.store?.kind === 'github'; p.textContent = c ? '☁ Cloud' : '● Local'; p.title = c ? 'Cloud mode: reading and committing to ' + (GH.getGh()?.repo || 'GitHub') : 'Local mode: ' + (S.store?.kind || 'device') + ' vault'; }
// Cloud Session: compact packet + checkpoint note in Sessions/, then copy and open claude.ai
async function cloudSession(cs) {
  const gh = GH.getGh(), ses = [...S.vault.files.keys()].filter(p => p.startsWith('Sessions/') && !p.includes('Cloud checkpoint')).sort().pop();
  const latest = ses ? { path: ses, summary: splitFM(S.vault.files.get(ses)?.text || '').body } : null;
  const cur = S.cur && S.vault.files.get(S.cur), note = cur ? { path: S.cur, body: splitFM(cur.text).body } : null;
  const task = S.card.task.trim() || (note && note.body.trim() ? 'Continue the work described in the open note below.' : '');   // empty box: the open note is the task
  if (!task) { toast('Type the task first: a Cloud Session needs one.', 5000); return $('#rtask')?.focus(); }
  const packet = AK.cloudPacket({ proj: cs.proj, task, latest, note, repo: gh?.repo, branch: gh?.branch }), n = AK.checkpointNote(cs.proj, packet);
  try { const mt = await S.store.write(n.path, n.text); S.vault.put(n.path, n.text, mt); } catch (e) { toast('Checkpoint not saved: ' + e.message, 6000); }
  const copied = await copy(packet); await openExternal(cs.tgt.web);
  toast(copied ? 'Cloud session ready & copied — press Ctrl+V' : 'Cloud session ready — copy failed, the packet is in ' + n.path, 7000);
}
function updateNotice(w) { S.updateReady = true; const t = $('#toast'); t.innerHTML = 'Update ready <button id="rl">Reload</button>'; t.style.display = 'block'; $('#rl').onclick = () => { w.postMessage('skip'); location.reload(); }; }

async function useStore(mode) {
  S.state = 'loading'; S.err = ''; paintEmpty();
  try {
    if (mode === 'fsa') {
      const h = await loadHandle(); if (!h) throw Object.assign(new Error('No folder chosen yet.'), { perm: true });
      const s = new FsaStore(h); if (!await s.permission(false)) { S.store = s; S.state = 'denied'; localStorage.setItem('nx-mode', mode); S.vault = new Vault(s); return paintEmpty(); } S.store = s;
    } else if (mode === 'bridge') {
      if (!S.session) throw new Error('The bridge is not running. Start bridge_server.py and open the app from it.'); S.store = new BridgeStore(S.session);
    } else if (mode === 'tauri' && S.caps.tauriFs) {
      const s = new TauriStore(); if (!await s.ready()) throw Object.assign(new Error('Choose a vault folder in Settings → App & devices.'), { perm: true }); S.store = s;
    } else if (mode === 'github') {
      if (!GH.getGh()) throw Object.assign(new Error('Add your GitHub repo and token in Settings → Phone sync.'), { perm: true }); S.store = new GH.GithubStore();
    } else S.store = new IdbStore();
    localStorage.setItem('nx-mode', mode); await loadVault();
  } catch (e) { S.state = e.perm ? 'denied' : 'error'; S.err = e.message; if (mode !== 'idb' && !S.store) { S.store = new IdbStore(); S.vault = new Vault(S.store); } paintEmpty(); }
}
async function loadVault() {
  S.vault = new Vault(S.store); S.state = 'loading'; paintEmpty();
  await loadProjMap(); await loadMeta(); await S.vault.load(p => { $('#idxstat').textContent = `Indexing ${p.done}/${p.total}…`; });
  if (!S.vault.files.size && S.store.kind === 'idb') await S.store.write('Welcome.md', '# Welcome\n\nLink notes with [[Ideas]], tag with #start.\n\n- [x] Open the app\n- [ ] Write something\n\n> [!tip] Tip\n> Use Collect to import chats and files.\n'), await S.store.write('Ideas.md', '# Ideas\n\nBack to [[Welcome]]. #start\n'), await S.vault.load();
  await organizeGuard(); S.state = 'ready'; cloudPill(); simpleRefresh(); document.dispatchEvent(new CustomEvent('nx-log', { detail: { kind: 'index', text: 'indexed ' + S.vault.files.size + ' notes' } })); $('#idxstat').textContent = ''; tree(); filters(); paintEmpty(); manifestSoon(true); uniRefresh(); handleHash();
  const first = S.cur && S.vault.files.has(S.cur) ? S.cur : [...S.vault.files.keys()].sort()[0]; if (first) openNote(first); else paintEmpty();
  autoOrganize([...S.vault.files.keys()].filter(O.eligible));      // loose notes that arrived while the app was closed
}
function paintEmpty() {
  const e = $('#empty'), ready = S.state === 'ready' && S.cur; e.style.display = ready ? 'none' : 'block'; ed.hidden = pv.hidden = !ready;
  $('#modepill').textContent = S.store ? (S.store.kind === 'idb' ? 'IndexedDB' : S.store.kind === 'fsa' ? 'Folder' : S.store.kind === 'tauri' ? 'Desktop folder' : S.store.kind === 'github' ? 'GitHub' + (S.store.queue().length ? ' · ' + S.store.queue().length + ' queued' : '') : 'Bridge') + (S.state === 'denied' ? ' · access needed' : '') : '';
  if (ready) return;
  const m = { loading: '<h2>Loading vault…</h2>', error: `<h2 class="er">Could not open the vault</h2><p>${esc(S.err)}</p><button id="eset">Open Settings</button>`,
    denied: '<h2>Permission needed</h2><p>The browser needs your OK to access the vault folder again.</p><button class="pri" id="eres">Restore access</button> <button id="eset">Open Settings</button>',
    ready: S.vault && S.vault.files.size ? '<h2>Today</h2>' + QK.gridHTML(esc) + todayLinks() + '<p class="muted">' + S.vault.files.size + ' notes in this vault. Recent:</p>' + [...S.vault.files.values()].sort((a, b) => (+b.mtime || 0) - (+a.mtime || 0)).slice(0, 5).map(f => `<button class="row" data-p="${esc(f.path)}">${esc(f.title || f.path)}</button>`).join('') + '<p><button class="pri" id="enew">New note</button> <button id="ecol">Import files</button></p>'
      : '<h2>No notes yet</h2><p>Create a note, or use Collect to import files.</p><button class="pri" id="enew">New note</button> <button id="ecol">Import files</button>' }[S.state];
  e.innerHTML = m; $('#eset') && ($('#eset').onclick = () => show('settings')); $('#enew') && ($('#enew').onclick = newNote); $('#ecol') && ($('#ecol').onclick = () => show('collect')); $$('[data-p]', e).forEach(b => b.onclick = () => openNote(b.dataset.p));
  $('#eres') && ($('#eres').onclick = async () => { if (await S.store.permission(true)) await loadVault(); else toast('Permission was not granted.'); });
}

// ---------- sidebar ----------
function filters() {
  const f = $('#ffolder'), t = $('#ftag'), fv = f.value, tv = t.value;
  f.innerHTML = '<option value="">All folders</option>' + S.vault.folders().filter(Boolean).map(x => `<option ${x === fv ? 'selected' : ''}>${esc(x)}</option>`).join('');
  t.innerHTML = '<option value="">All tags</option>' + [...S.vault.tags()].sort().map(([k, n]) => `<option value="${esc(k)}" ${k === tv ? 'selected' : ''}>#${esc(k)} (${n})</option>`).join('');
}
let archSeq = 0;
async function archiveResults() {                    // results from _archive/: bridge FTS5 when the vault lives in the bridge, otherwise a lazy scan
  const q = $('#q').value.trim(), box = $('#archres'); if (!box) return; if (!$('#qarch').checked || !q) { box.innerHTML = ''; return; }
  const my = ++archSeq; let res = [], note = '';
  try { if (S.session && S.store.kind === 'bridge') res = (await j('/api/history/search?q=' + encodeURIComponent(q) + '&limit=20')).results; else res = await S.vault.searchArchive(q, { limit: 20 }); } catch (e) { note = e.message; }
  if (my !== archSeq) return;
  box.innerHTML = `<div class="muted" style="padding:6px 8px">Archived chats &amp; sessions (${res.length}${note ? ', ' + esc(note) : ''})</div>` + res.map(r => `<button class="row" data-arch="${esc(r.path)}" title="${esc(r.path)}">🗄 ${esc(r.title)}<br><small class="muted">${esc(String(r.excerpt || '').slice(0, 160))}</small></button>`).join('');
  $$('[data-arch]', box).forEach(b => b.onclick = () => viewArchive(b.dataset.arch));
}
async function viewArchive(path) {                   // read-only viewer: archived conversations are never opened in the editor
  try { const t = await S.store.read(path); await modal(`<form method="dialog"><h3>🗄 ${esc(path.split('/').pop())}</h3><p class="muted">${esc(path)} · read-only</p><div style="max-height:60vh;overflow:auto">${render(t, { resolve: () => ({}) })}</div><p style="text-align:right"><button type="button" id="acp">Copy</button> <button autofocus>Close</button></p></form>`, d => { d.querySelector('#acp').onclick = async () => toast(await copy(t) ? 'Copied.' : 'Copy blocked.'); }); } catch (e) { toast(e.message); }
}
function tree() {
  archiveResults(); paintNav();
  paintFilters(); const q = $('#q').value, res = S.vault.search(q, { folder: $('#ffolder').value, tag: $('#ftag').value }).filter(r => NK.matchFilter(S.sfilt, r.f) && (S.sfilt === 'All' || !NV.isAttachment(r.f.path))), box = $('#tree');
  if (!res.length) { const filtered = q || $('#ffolder').value || $('#ftag').value || S.sfilt !== 'All'; box.innerHTML = filtered ? '<div class="empty">No matching notes.<p><button id="qclear" class="pri">Clear search and filters</button></p></div>' : '<div class="empty">No notes yet.<p><button id="qnew" class="pri">New note</button> <button id="qimp">Import files</button></p></div>'; const c = $('#qclear'); if (c) c.onclick = () => { $('#q').value = ''; $('#ffolder').value = ''; $('#ftag').value = ''; S.sfilt = 'All'; tree(); }; const n = $('#qnew'); if (n) n.onclick = newNote; const i = $('#qimp'); if (i) i.onclick = () => show('collect'); return; }
  const row = (r) => { const t = dtitle(r.f); return `<button class="row ${r.f.path === S.cur ? 'on' : ''}" role="listitem" data-p="${esc(r.f.path)}" title="${esc(r.f.path)}">${esc(NV.trunc(t.title, 80))}${t.sub ? `<span class="rsub">${esc(t.sub)}</span>` : ''}${r.snip ? `<small class="muted">${esc(r.snip)}</small>` : ''}</button>`; };
  if (q.trim() || $('#ftag').value || S.sfilt !== 'All') { box.innerHTML = res.slice(0, 300).map(row).join('') + (res.length > 300 ? '<div class="muted" style="padding:8px">Showing 300 of ' + res.length + '. Narrow the search.</div>' : ''); }
  else {
    const g = {}, ff = $('#ffolder').value; res.filter(r => !NV.isAttachment(r.f.path) || r.f.path === S.cur || ff.includes('/files')).forEach(r => { const d = r.f.path.includes('/') ? r.f.path.slice(0, r.f.path.lastIndexOf('/')) : ''; (g[d] = g[d] || []).push(r); });
    box.innerHTML = Object.keys(g).sort().map(d => d ? `<details ${S.cur && S.cur.startsWith(d + '/') ? 'open' : ''}><summary>${esc(d)} <span class="muted">(${g[d].length})</span></summary>${g[d].map(row).join('')}</details>` : g[d].map(row).join('')).join('');
  }
  $$('.row', box).forEach(b => b.onclick = () => openNote(b.dataset.p));
}
// Readable session titles (cached per path+mtime; the file name stays on hover) and one-click search filters.
const dtCache = new Map();
function dtitle(f) { const c = dtCache.get(f.path); if (c && c.mt === f.mtime && c.len === f.text.length) return c.v; const v = NK.displayTitle(f.path, f.text); dtCache.set(f.path, { mt: f.mtime, len: f.text.length, v }); return v; }
S.sfilt = 'All';
function paintFilters() { const b = $('#sfilt'); if (b) b.innerHTML = NK.FILTERS.map(k => `<button type="button" data-sf="${k}" aria-pressed="${k === S.sfilt}">${k}</button>`).join(''); }
$('#sfilt').onclick = e => { const b = e.target.closest('[data-sf]'); if (b) { S.sfilt = b.dataset.sf; tree(); } };
// Note strip: Prompts & Code, Decisions & Next Steps, Full Note (+ Saved Prompts). Two clicks: open the note, pick a chip.
function paintStrip() {
  const s = $('#nstrip'), box = $('#ncards'), panes = $('#panes'); if (!s) return;
  const sb = $('#sbarwrap'); if (sb) { sb.innerHTML = S.cur && S.vault && S.vault.files.has(S.cur) ? SX.stripHTML(S.cur) : ''; SX.wireStrip(sb); }
  if (!S.cur) { s.style.display = box.style.display = 'none'; panes.style.display = ''; return; }
  const cards = NK.promptCards(ed.value), dec = NK.decisions(ed.value), v = S.nview || 'full';
  s.hidden = false; s.style.display = ''; s.innerHTML = NK.stripChips(cards, dec).map(([k, l]) => `<button type="button" data-nv="${k}" aria-pressed="${k === v}">${esc(l)}</button>`).join('') + '<button type="button" data-nv="saved" title="Saved Prompts: reuse or send in one click">📌 Saved Prompts</button>';
  panes.style.display = v === 'full' ? '' : 'none'; box.hidden = false; box.style.display = v === 'full' ? 'none' : '';
  const card = (label, text, i, send = true) => `<div class="ncard"><div class="nh"><b title="${esc(label)}">${esc(NV.trunc(label, 60))}</b><button type="button" data-cp="${i}">Copy</button>${send ? `<button type="button" data-send="${i}" title="Put it in the AI task box">Send to AI</button>` : ''}</div><pre>${esc(text)}</pre></div>`;
  if (v === 'prompts') { S.ncards = cards.map(c => c.text); box.innerHTML = cards.map((c, i) => card(c.kind === 'code' ? '⌨ ' + c.label : '💬 ' + NV.trunc(NK.promptHead(c.text) || c.text.split('\n')[0], 60), c.text, i)).join('') || '<p class="muted">No prompts or code blocks in this note.</p>'; }
  if (v === 'decisions') { const items = [...dec.sections.map(x => [x.title, x.text]), ...(dec.tasks.length ? [['Action items', dec.tasks.map(t => `- [${t.done ? 'x' : ' '}] ${t.text}`).join('\n')]] : [])]; S.ncards = items.map(x => x[1]); box.innerHTML = items.map(([h, t], i) => card(h, t, i, false)).join('') || '<p class="muted">No decisions, takeaways, last reply or action items found.</p>'; }
}
const sendToAI = t => { S.card.task = t; S.card.proj = null; S.card.dest = null; drawer('ai'); };
$('#nstrip').onclick = e => { const b = e.target.closest('[data-nv]'); if (!b) return; if (b.dataset.nv === 'saved') return savedPromptsUI(); S.nview = b.dataset.nv; paintStrip(); };
$('#ncards').onclick = async e => { const b = e.target.closest('[data-cp],[data-send]'); if (!b) return; const t = S.ncards[+(b.dataset.cp ?? b.dataset.send)]; if (b.dataset.cp !== undefined) return toast(await copy(t) ? 'Copied.' : 'Copy blocked by the browser.'); sendToAI(t); };
async function savedPromptsUI() {
  const all = NK.savedPrompts(S.vault ? S.vault.files.values() : []); let list = all;
  await modal(`<form method="dialog" class="palx"><h3>📌 Saved Prompts</h3><input id="spq" placeholder="Filter prompts…" style="width:100%" aria-label="Filter prompts" autofocus><div id="spl" style="max-height:55vh;overflow:auto;margin-top:6px"></div><p class="muted" style="font-size:12px">From Prompts/, notes tagged #prompt and prompt code blocks.</p><p style="text-align:right"><button value="">Close</button></p></form>`, d => {
    const paint = () => { $('#spl', d).innerHTML = list.slice(0, 100).map((p, i) => `<div class="ncard"><div class="nh"><b title="${esc(p.path)}">${esc(NV.trunc(p.title, 40))}</b><button type="button" data-cp="${i}">Copy</button><button type="button" class="pri" data-send="${i}">Send to AI</button></div><small class="muted">${esc(NV.trunc(p.text.replace(/\s+/g, ' '), 140))}</small></div>`).join('') || '<p class="muted">No saved prompts yet. Put prompts in a Prompts/ folder, tag a note #prompt, or fence one as a prompt block.</p>'; };
    $('#spq', d).oninput = e => { const q = e.target.value.toLowerCase(); list = all.filter(p => (p.title + ' ' + p.text).toLowerCase().includes(q)); paint(); };
    $('#spl', d).onclick = async e => { const b = e.target.closest('[data-cp],[data-send]'); if (!b) return; e.preventDefault(); const p = list[+(b.dataset.cp ?? b.dataset.send)]; if (b.dataset.cp !== undefined) return toast(await copy(p.text) ? 'Copied.' : 'Copy blocked by the browser.'); d.close(); sendToAI(p.text); };
    paint();
  });
}
// Two-click navigation: section chips (click 1 = list, click 2 = note) and a breadcrumb with Home/Back on every note
function paintNav() {
  const s = $('#secs'), c = $('#crumbs'); if (!S.vault) return;
  if (s) { s.innerHTML = NV.sectionHTML(NV.sectionCounts(S.vault.files.keys()), esc) + '<button class="sec" data-tools title="Arena, self-improvement, digest, sessions, bot">Tools</button>'; const fv = $('#ffolder').value; for (const b of s.children) b.setAttribute('aria-pressed', String(!!b.dataset.sec && (fv === b.dataset.sec || fv.startsWith(b.dataset.sec + '/')))); }
  if (c) c.innerHTML = NV.crumbHTML(S.cur, esc);
}
function setFolder(folder) {
  const f = $('#ffolder'); if (folder && ![...f.options].some(o => o.value === folder)) f.add(new Option(folder, folder));
  f.value = folder; $('#q').value = ''; $('#ftag').value = ''; $('#side').classList.remove('closed'); if (S.view !== 'notes') show('notes'); tree();
}
// Tools launcher (one modal, every action 1 click from the chip)
async function toolsUI() {
  const files = S.vault.files.values(); let calibration = null;
  if (S.store.kind !== 'bridge' && S.vault.files.has('Feeds/source_calibration.json')) try { calibration = JSON.parse(await S.store.read('Feeds/source_calibration.json')); } catch { /* none yet */ }
  const st = { rules: TL.ruleCount(files), calibration, hasCalibration: S.vault.files.has('Feeds/source_calibration.json'), bot: TL.botStatus(S.vault.files.values()), sessions: TL.sessionStatus(S.vault.files.values()), plugins: TL.pluginStatus(S.vault.files.values()) };
  const CMD = { 'copy-resume': 'nexus-resume', 'copy-cloud': 'nexus-cloud', 'copy-learn': 'python -m bot_pipeline.outcome_learner .' };
  await modal(`<form method="dialog" class="tools"><h3>Tools</h3><div class="trow"><button type="button" data-act="view:graph">🕸 Graph</button><button type="button" data-act="view:settings">⚙ Settings</button></div>${QK.gridHTML(esc)}${TL.toolsHTML(st, esc)}<div class="trow"><button value="">Close</button></div></form>`, d => d.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return; e.preventDefault(); const a = b.dataset.act;
    if (CMD[a]) return toast((await copy(CMD[a])) ? 'Copied: ' + CMD[a] : 'Copy failed');
    if (a === 'copy-video') { const u = d.querySelector('#tvurl').value.trim(); if (!/^https?:\/\//.test(u)) return toast('Paste an http(s) URL first'); const c = `python .github/scripts/video_digest.py --vault . "${u.replace(/"/g, '')}"`; return toast((await copy(c)) ? 'Copied digest command' : 'Copy failed'); }
    d.close();
    if (a === 'arena') return runArenaUI();
    if (a === 'improve') return evolveUI();
    if (a === 'collect') return show('collect');
    if (a.startsWith('view:')) return show(a.slice(5));
    if (a.startsWith('open:')) { const p = a.slice(5); return S.vault.files.has(p) ? openNote(p) : toast('Not found: ' + p); }
    if (a.startsWith('folder:')) return setFolder(a.slice(7));
    if (a === 'latest-session') { const h = NV.hubFor('Sessions', S.vault.files); return h ? openNote(h) : toast('No sessions yet'); }
    if (a === 'distill') { const out = TL.distill(S.vault.files.values()); for (const [p, t] of Object.entries(out)) { const mt = await S.store.write(p, t); S.vault.put(p, t, mt); } return toast(Object.keys(out).length ? 'Lessons added to ' + Object.keys(out).length + ' ledger(s)' : 'No new lessons'); }
    if (a === 'kill') { const p = 'Trading/Kill-Switch.md', t = TL.killNote(!st.bot.paused), mt = await S.store.write(p, t); S.vault.put(p, t, mt); return toast(st.bot.paused ? 'Trading resumed' : 'Trading paused: risk guard blocks every order'); }
  }));
}
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#secs [data-tools], #navtools')) toolsUI(); });
document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('#secs [data-sec], #secs [data-graph], #crumbs [data-folder], #crumbs [data-home], #crumbs [data-back]'); if (!t) return;
  if (t.dataset.graph !== undefined) show('graph'); else if (t.dataset.sec) { setFolder(t.dataset.sec); const h = NV.hubFor(t.dataset.sec, S.vault.files); if (h) openNote(h); }
  else if (t.dataset.folder !== undefined) setFolder(t.dataset.folder); else if (t.dataset.home !== undefined) setFolder('');
  else if (t.dataset.back !== undefined) { const p = (S.hist || []).pop(); if (p && S.vault.files.has(p)) { openNote(p).then(() => S.hist.pop()); } else setFolder(''); } });
let qt; ['#q', '#ffolder', '#ftag'].forEach(s => $(s).oninput = () => { clearTimeout(qt); qt = setTimeout(tree, 120); }); $('#qarch').onchange = tree;
$('#bside').onclick = () => $('#side').classList.toggle('closed');

// ---------- editor ----------
async function openNote(path) {
  if (S.dirty) await saveNow();
  const f = S.vault.files.get(path); if (!f) return toast('Note not found.');
  if (S.cur && S.cur !== path) (S.hist = S.hist || []).push(S.cur); S.cur = path; S.base = f.mtime; S.dirty = false; ed.value = f.text; $('#ttl').textContent = path; S.nview = 'full'; paintNav(); paintEmpty(); paintPreview(); paintStrip(); tree(); drawer(S.drawer);
  if (innerWidth <= 768) $('#side').classList.add('closed'); setMode(S.mode);
}
function paintPreview() {
  if (!S.cur) return; const { raw } = splitFM(ed.value), off = raw ? raw.split('\n').length - 1 : 0;
  pv.innerHTML = render(ed.value.slice(raw.length), ctx, off);
}
function setMode(m) { S.mode = m; $('#panes').className = 'm-' + m; $('#bmode').textContent = { edit: '✏️', split: '◫', view: '👁' }[m]; }
$('#bmode').onclick = () => setMode(PL.isNarrow() ? (S.mode === 'edit' ? 'view' : 'edit') : { edit: 'split', split: 'view', view: 'edit' }[S.mode]);   // phones: Edit <-> Preview only
let st, pt;
ed.oninput = () => { S.dirty = true; $('#modepill').textContent = $('#modepill').textContent.replace(/ ·.*/, '') + ' · unsaved'; clearTimeout(pt); pt = setTimeout(paintPreview, 150); clearTimeout(st); st = setTimeout(saveNow, 1500); autocomplete(); };
async function saveNow() {
  clearTimeout(st); if (!S.cur || !S.dirty) return; const path = S.cur, text = ed.value;
  try {
    const m = await S.store.stat(path).catch(() => null);
    if (m != null && S.base && m !== S.base) return conflict(path, text);
    const mt = await S.store.write(path, text); S.base = mt; S.vault.put(path, text, mt); if (ed.value === text) S.dirty = false; CV && CV.note('write', path, 'saved');
    $('#modepill').textContent = $('#modepill').textContent.replace(/ ·.*/, '') + ' · saved'; manifestSoon(); filters(); autoOrganize([path]);
  } catch (e) { toast('Save failed: ' + e.message, 7000); }
}
window.addEventListener('beforeunload', e => { if (S.dirty) { e.preventDefault(); } });
pv.onclick = async e => {
  const a = e.target.closest('a.wl'); if (a) { e.preventDefault(); const r = S.vault.resolve(a.dataset.link); if (r.path) return openNote(r.path); if (r.ambiguous) return toast('Several notes share that name; use a folder path in the link.'); if (await confirmD('Create note?', `<p>“${esc(a.dataset.link)}” does not exist yet.</p>`, 'Create')) createNote(a.dataset.link + '.md', ''); return; }
  const c = e.target.closest('input[type=checkbox][data-line]'); if (c) { const { raw } = splitFM(ed.value); ed.value = toggleTask(ed.value, +c.dataset.line); ed.oninput(); }
};

// autocomplete for [[links]] and #tags
const ac = $('#ac');
function autocomplete() {
  const pos = ed.selectionStart, before = ed.value.slice(0, pos); let m, items = [], start, pre = '', post = '';
  if ((m = before.match(/\[\[([^\]\n]*)$/))) { const q = m[1].toLowerCase(); items = [...S.vault.files.values()].filter(f => f.title.toLowerCase().includes(q)).slice(0, 8).map(f => f.title); start = pos - m[1].length; post = ']]'; }
  else if ((m = before.match(/(?:^|\s)#([\w/-]*)$/))) { items = [...S.vault.tags().keys()].filter(t => t.toLowerCase().startsWith(m[1].toLowerCase())).slice(0, 8); start = pos - m[1].length; post = ' '; }
  if (!items.length) { ac.style.display = 'none'; return; }
  ac.style.display = 'block'; ac.style.left = '16px'; ac.style.top = '40px'; ac.innerHTML = items.map(i => `<button data-i="${esc(i)}">${esc(i)}</button>`).join('');
  $$('button', ac).forEach(b => b.onmousedown = ev => { ev.preventDefault(); ed.setRangeText(b.dataset.i + post, start, pos, 'end'); ac.style.display = 'none'; ed.oninput(); });
}
ed.onkeydown = e => { if (e.key === 'Escape') ac.style.display = 'none'; if (e.key === 'Tab' && ac.style.display === 'block') { e.preventDefault(); ac.querySelector('button').onmousedown(e); } };

// ---------- note operations ----------
async function createNote(path, text) {
  try { checkPath(path); if (S.vault.files.has(path) || await S.store.exists(path)) return toast('A note with that path exists.'); }
  catch (e) { return toast(e.message); }
  const mt = await S.store.write(path, text); S.vault.put(path, text, mt); filters(); openNote(path); manifestSoon();
}
async function newNote() {
  const n = await ask('New note', 'Name (folders allowed: Projects/Idea)'); if (!n) return;
  createNote(n.replace(/\.md$/i, '').split('/').map(C.safeName).join('/') + '.md', '# ' + n.split('/').pop() + '\n\n');
}
$('#bnew').onclick = newNote;
$('#bdaily').onclick = async () => { const p = `Daily/${today()}.md`; S.vault.files.has(p) ? openNote(p) : createNote(p, `# ${today()}\n\n`); };

async function renameFlow(move) {
  if (!S.cur) return; await saveNow(); const old = S.cur, oldName = S.vault.files.get(old).title;
  const target = await ask(move ? 'Move note' : 'Rename note', 'New path (e.g. Projects/Plan.md)', old); if (!target) return;
  const np = target.endsWith('.md') ? target : target + '.md'; try { checkPath(np); } catch (e) { return toast(e.message); }
  if (np === old) return; if (S.vault.files.has(np)) return toast('Target already exists.');
  const newName = np.split('/').pop().replace(/\.md$/, '');
  const aff = oldName !== newName ? [...S.vault.files.values()].filter(f => f.path !== old && f.links.some(l => S.vault.resolve(l).path === old)) : [];
  const amb = oldName !== newName ? [...S.vault.files.values()].filter(f => f.links.some(l => { const r = S.vault.resolve(l); return !r.path && r.ambiguous && l.toLowerCase().replace(/\.md$/, '') === oldName.toLowerCase(); })).length : 0;
  const ok = await confirmD('Confirm rename', `<p><code>${esc(old)}</code> → <code>${esc(np)}</code></p>` + (aff.length ? `<p>Links will be updated in ${aff.length} note(s):</p><ul>${aff.map(f => `<li>${esc(f.path)}</li>`).join('')}</ul>` : '<p class="muted">No links need updating.</p>') + (amb ? `<p class="er">${amb} note(s) use an ambiguous name and will NOT be changed.</p>` : ''), 'Rename');
  if (!ok) return;
  try {
    await S.store.rename(old, np); const f = S.vault.files.get(old); S.vault.drop(old); S.vault.put(np, f.text, f.mtime);
    const re = new RegExp('\\[\\[' + oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\]|#])', 'g'); let n = 0;
    for (const a of aff) { const t = S.vault.files.get(a.path).text.replace(re, '[[' + newName); if (await writeNote(a.path, t)) n++; }
    S.cur = np; await openNote(np); toast(`Renamed. Updated ${n} linking note(s).`); manifestSoon();
  } catch (e) { toast('Rename failed: ' + e.message, 7000); await resync(); }
}
async function deleteFlow() {
  if (!S.cur || !await confirmD('Delete note?', `<p><code>${esc(S.cur)}</code> will be moved to <code>_trash/</code>. You can restore it by moving the file back.</p>`, 'Move to trash', true)) return;
  const p = S.cur; S.dirty = false; try { const t = await S.store.remove(p); S.vault.drop(p); S.cur = null; filters(); const n = [...S.vault.files.keys()].sort()[0]; n ? openNote(n) : (tree(), paintEmpty()); toast('Moved to ' + t); manifestSoon(); } catch (e) { toast('Delete failed: ' + e.message, 7000); }
}
$('#bren').onclick = () => renameFlow(false);
$('#bdel').onclick = deleteFlow;
// Write to a note other than the one being typed in; refuses (never overwrites) if it changed on disk.
// ---------- live auto-organizer (rules in organize.js; Sessions/ naming lives in session_link.py) ----------
const OG = O.guard();
async function organizeGuard() {
  S.orgOff = localStorage.getItem('nx-autoorg') === 'off'; S.orgMap = null;
  try { const t = await S.store.read(PJ.MAP_PATH); if (JSON.parse(t).autosort === false) S.orgOff = true; else S.orgMap = PJ.parseMap(t); } catch { /* no project map: live organizing stays on */ }
  if (!S.orgOff && S.store.kind === 'tauri') try { S.orgOff = O.isGuarded(await S.store._i('vault_get')); } catch { S.orgOff = true; }
  if (!S.orgOff && S.store.kind === 'fsa') S.orgOff = /^vault$/i.test(S.store.root?.name || '');      // folder picker hides the parent: be safe with any folder named "vault"
  S.vaultPath = S.store.kind === 'tauri' ? String(await S.store._i('vault_get').catch(() => '') || '').replace(/^\\\\\?\\/, '') : S.store.root?.name || '';
  S.locked = /(^|[\\/])vault[\\/]?$/i.test(S.vaultPath || '');
  let b = $('#lockbar'); if (!b) { b = document.createElement('div'); b.id = 'lockbar'; b.className = 'lockbar'; b.setAttribute('role', 'alert'); document.body.prepend(b); }
  b.hidden = !S.locked; b.textContent = S.locked ? `🔒 Read-only: "${S.vaultPath}" is a separate vault. Nothing here is changed. Open Documents\\NexusVault in Settings → Vault & Sync to edit.` : '';
}
async function autoOrganize(paths) {
  if (!S.vault || S.state !== 'ready') return; await organizeGuard(); if (S.orgOff) return; let moved = 0;     // re-read: the Auto-sort toggle can change at any time
  const known = [...new Set([...S.vault.files.keys()].filter(p => p.startsWith('Projects/')).map(p => p.split('/')[1]))];
  for (const old of paths) {
    const f = S.vault.files.get(old); if (!f || (old === S.cur && S.dirty)) continue;
    if (!OG.ok(old)) { CV && CV.note('skip', old, old.split('/').pop()); continue; }
    let np = O.routeFor(old, f.text, { known: known.concat(Object.values(S.orgMap?.projects || {}).map(p => p.title)), taken: p => S.vault.files.has(p) }); if (!np) continue;
    const pm = S.orgMap?.projects[PJ.slugify(np.split('/')[1])]; if (pm) { np = `${pm.path}/Notes/${np.split('/').pop()}`; if (S.vault.files.has(np)) continue; }   // mapped project: its canonical Notes/ folder
    if ((S.vault.idx().byName.get(f.title.toLowerCase()) || []).length > 1) continue;        // a bare [[Name]] would turn ambiguous: leave it
    try {
      OG.mark(old, np); await S.store.rename(old, np); S.vault.drop(old); const mt = await S.store.stat(np).catch(() => f.mtime); S.vault.put(np, f.text, mt);
      if (S.cur === old) { S.cur = np; S.base = mt; $('#ttl').textContent = np; }
      for (const g of [...S.vault.files.values()]) {
        const t = O.rewriteLinks(g.text, old, np); if (t === g.text) continue;
        if (g.path === S.cur && S.dirty) { ed.value = O.rewriteLinks(ed.value, old, np); continue; }      // unsaved edits: fix the buffer, autosave writes it
        await writeNote(g.path, t);
      }
      moved++; CV && CV.note('organize', np, np.split('/').pop());
    } catch (e) { toast('Auto-organize failed: ' + e.message, 6000); }
  }
  if (moved) { filters(); tree(); manifestSoon(); if (S.view === 'graph') drawGraph(); toast(`Organized ${moved} note(s) into Projects/.`); }
}
async function writeNote(path, text) {
  const f = S.vault.files.get(path); const m = await S.store.stat(path).catch(() => null);
  if (f && m != null && m !== f.mtime) { toast(`${path} changed on disk; not modified.`, 6000); return false; }
  const mt = await S.store.write(path, text); S.vault.put(path, text, mt); if (path === S.cur) { ed.value = text; S.base = mt; paintPreview(); } return true;
}

// ---------- external changes + conflicts ----------
async function conflict(path, mine) {
  const theirs = await S.store.read(path).catch(() => '');
  const r = await modal(`<form method="dialog"><h3>Conflict: ${esc(path)}</h3><p>This note changed outside the app while you were editing. Nothing has been overwritten.</p><div class="cols"><div><b>Your version</b><textarea readonly>${esc(mine)}</textarea></div><div><b>On disk</b><textarea readonly>${esc(theirs)}</textarea></div></div>
   <p style="text-align:right"><button value="later" autofocus>Decide later</button> <button value="copy">Save mine as copy</button> <button value="theirs">Use disk version</button> <button value="mine" class="dng">Keep mine (overwrite disk)</button></p></form>`);
  if (r === 'mine') { await S.store.write(trashCopy(path), theirs); S.base = await S.store.stat(path); await S.store.write(path, mine).then(m => { S.base = m; S.vault.put(path, mine, m); S.dirty = false; toast('Saved. Disk version kept in _trash/.'); }); }
  else if (r === 'theirs') { const m = await S.store.stat(path); S.vault.put(path, theirs, m); S.base = m; S.dirty = false; ed.value = theirs; paintPreview(); }
  else if (r === 'copy') { const cp = path.replace(/\.md$/, '') + ' (conflict ' + today() + ').md'; const m = await S.store.write(cp, mine); S.vault.put(cp, mine, m); S.base = await S.store.stat(path); S.vault.put(path, theirs, S.base); ed.value = theirs; S.dirty = false; paintPreview(); filters(); toast('Mine saved as ' + cp); }
  tree();
}
const trashCopy = p => '_trash/' + p.replace(/\//g, '__').replace(/\.md$/, '') + '.disk.' + Date.now() + '.md';
async function resync() { const cur = S.cur; await S.vault.load(); await loadProjMap(); await loadMeta(); filters(); tree(); simpleRefresh(); if (cur && S.vault.files.has(cur)) { S.cur = cur; } }
let polling = false;
async function poll() {
  if (polling || S.state !== 'ready' || document.hidden || S.view === 'settings' && false) return; polling = true;
  try {
    const all = await S.store.list(), list = all.filter(f => !f.path.startsWith('_trash/') && !f.path.startsWith('_meta/') && !f.path.startsWith('_archive/')), seen = new Set(); let changed = false;
    S.vault.archivePaths = new Set(all.filter(f => f.path.startsWith('_archive/')).map(f => f.path));
    const fresh = [];
    for (const f of list) {
      seen.add(f.path); const old = S.vault.files.get(f.path); if (old && old.mtime === f.mtime) continue;
      if (old && f.path === S.cur && f.mtime === S.base) continue;
      const text = await S.store.read(f.path); if (old && old.text === text) { old.mtime = f.mtime; continue; } changed = true;
      if (f.path === S.cur) { if (S.dirty) { await conflict(f.path, ed.value); } else { S.vault.put(f.path, text, f.mtime); S.base = f.mtime; ed.value = text; paintPreview(); toast('Updated from disk (external change).'); } }
      else S.vault.put(f.path, text, f.mtime);
      fresh.push(f.path);
    }
    for (const p of [...S.vault.files.keys()]) if (!seen.has(p)) { S.vault.drop(p); changed = true; if (p === S.cur) { toast('The open note was removed outside the app.'); S.cur = null; S.dirty = false; paintEmpty(); } }
    if (changed) { filters(); tree(); manifestSoon(); if (S.drawer) drawer(S.drawer); if (S.view === 'graph') drawGraph(); }
    for (const p of fresh.slice(0, 20)) CV && CV.note(/^Sessions\//.test(p) ? 'session' : /^Feeds\//.test(p) ? 'feed' : 'sync', p, p.split('/').pop());
    if (fresh.length) await autoOrganize(fresh);
  } catch { /* store temporarily unavailable; next poll retries */ } finally { polling = false; }
}
let pollT; const schedule = () => { clearInterval(pollT); pollT = setInterval(poll, S.vault && S.vault.files.size > 2000 ? 30000 : 4000); };
window.addEventListener('hashchange', handleHash); window.addEventListener('focus', poll); document.addEventListener('visibilitychange', () => !document.hidden && poll()); schedule();

// ---------- derived manifest ----------
let mt0, lastM = ''; function manifestSoon(now) {
  clearTimeout(mt0); mt0 = setTimeout(async () => {
    try { const m = S.vault.manifest(), key = JSON.stringify(m.notes); if (key === lastM) return; lastM = key; await S.store.write('_meta/vault-index.json', JSON.stringify(m, null, 1)); } catch { /* manifest is derived; failing is harmless */ }
  }, now ? 50 : 1500);
}

// ---------- motion: active tab indicator glides via transform ----------
const placeNav = () => MO.placeIndicator($('nav'));
MO.applyMotion(); addEventListener('resize', placeNav); document.fonts && document.fonts.ready.then(placeNav); setTimeout(placeNav, 0);

// ---------- drawers ----------
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#rbset')) return show('settings'); const b = e.target.closest('[data-d]'); if (b) drawer(b.id === 'bpanel' && S.drawer ? null : b.dataset.d); });
function drawer(k) {
  S.drawer = k; const d = $('#drawer'); d.classList.toggle('on', !!k); if (!k) return;
  if (!S.cur && S.vault && S.vault.files.size && !S.autoOpen) { S.autoOpen = true; const rec = [...S.vault.files.values()].sort((a, b) => (+b.mtime || 0) - (+a.mtime || 0))[0]; openNote(rec.path).then(() => drawer(k), () => {}).finally(() => { S.autoOpen = false; }); return; }   // one click on AI/Links opens the latest note first
  if (!S.cur) { d.innerHTML = '<div class="tabs"><b style="flex:1"></b><button id="dxx" aria-label="Close panel">✕</button></div><h4>No note open</h4><p class="muted">Links, outline, properties and AI work on the open note.</p><p><button class="pri" id="dnew">New note</button></p>' + [...(S.vault ? S.vault.files.values() : [])].sort((a, b) => (+b.mtime || 0) - (+a.mtime || 0)).slice(0, 5).map(f => `<button class="row" data-p="${esc(f.path)}">${esc(f.title || f.path)}</button>`).join(''); $('#dxx').onclick = () => drawer(null); $('#dnew').onclick = newNote; $$('[data-p]', d).forEach(b => b.onclick = () => openNote(b.dataset.p)); return; }
  const f = S.vault.files.get(S.cur); const TABS = [['links', '🔗', 'Links'], ['outline', '☰', 'Outline'], ['props', '🏷', 'Props'], ['ai', '✨', 'AI'], ['review', '✅', 'Review' + (S.pending.length ? ' (' + S.pending.length + ')' : '')]];
  const close = '<div class="tabs" role="tablist">' + TABS.map(([id, ic, t]) => `<button role="tab" data-d="${id}" aria-selected="${id === k}" title="${t}" class="${id === k ? 'on' : ''}">${ic}<span>${t}</span></button>`).join('') + '<button id="dclose" aria-label="Close panel">✕</button></div>';
  if (k === 'outline') d.innerHTML = close + '<h4>Outline</h4>' + (outline(ed.value).map(o => `<button class="row" data-ln="${o.line}" style="padding-left:${o.lvl * 8}px">${esc(o.text)}</button>`).join('') || '<p class="muted">No headings.</p>');
  if (k === 'links') { const b = S.vault.backlinks(S.cur), out = [...new Set(f.links)]; d.innerHTML = close + `<h4>Backlinks (${b.length})</h4>` + (b.map(p => `<button class="row" data-p="${esc(p)}">${esc(p)}</button>`).join('') || '<p class="muted">None.</p>') + `<h4>Outgoing</h4>` + (out.map(l => { const r = S.vault.resolve(l); return `<button class="row" ${r.path ? `data-p="${esc(r.path)}"` : 'disabled'}>${esc(l)}${r.path ? '' : r.ambiguous ? ' <span class="muted">(ambiguous)</span>' : ' <span class="muted">(unresolved)</span>'}</button>`; }).join('') || '<p class="muted">None.</p>'); }
  if (k === 'props') { const fm = parseFM(splitFM(ed.value).fm); d.innerHTML = close + '<h4>Properties</h4>' + (Object.keys(fm).length ? `<table>${Object.entries(fm).map(([a, b]) => `<tr><td class="muted">${esc(a)}</td><td>${esc([].concat(b).join(', '))}</td></tr>`).join('')}</table><p class="muted">Edit properties in the note’s frontmatter; unknown fields are preserved.</p>` : '<p class="muted">No frontmatter.</p>') + (f.tags.length ? `<details class="gtagsx"><summary>Tags (${f.tags.length}) ▸</summary>${f.tags.slice(0, 5).map(t => `<span class="tag">#${esc(t)}</span>`).join(' ')}${f.tags.length > 5 ? `<details class="gmoretags"><summary>+${f.tags.length - 5} more</summary>${f.tags.slice(5).map(t => `<span class="tag">#${esc(t)}</span>`).join(' ')}</details>` : ''}</details>` : '<h4>Tags</h4><span class="muted">none</span>'); }
  if (k === 'ai') aiDrawer(d, close);
  if (k === 'review') reviewDrawer(d, close);
  $('#dclose') && ($('#dclose').onclick = () => drawer(null));
  $$('.row[data-p]', d).forEach(b => b.onclick = () => openNote(b.dataset.p));
  $$('.row[data-ln]', d).forEach(b => b.onclick = () => { const lines = ed.value.split('\n'), fmN = splitFM(ed.value).raw.split('\n').length - 1; let pos = 0; for (let i = 0; i < +b.dataset.ln + fmN; i++) pos += lines[i].length + 1; setMode(S.mode === 'view' ? 'split' : S.mode); ed.focus(); ed.setSelectionRange(pos, pos); });
}

// ---------- AI drawer ----------
const configured = () => [...AI.availableProviders(S.session, AI.cfg.get())];
const avail = () => AI.availableProviders(S.session, AI.cfg.get());
S.ag = G.load(localStorage); S.run = null; S.prevDiag = null; S.step = null; S.running = false; S.dry = false; S.arena = { on: false, open: false, stage: '', round: '', track: 'Idle' };
const agSave = () => G.save(localStorage, S.ag);
// AI card: Task + Project / Target / Destination pills. proj/dest null = follow the guess (open note, task words, resolver).
S.card = { task: '', proj: null, dest: null, target: localStorage.getItem('nx-target') || AK.DEFAULT_TARGET };
function cardState() {
  const opts = S.vault ? AK.projectOptions(S.vault.files.keys()) : [], pi = projInfo();
  const f = S.cur && S.vault.files.get(S.cur), linked = f ? f.links.map(l => S.vault.resolve(l).path).filter(Boolean) : [];
  const proj = S.card.proj ?? AK.guessProject(opts, S.cur || '', S.card.task, pi ? pi.path : '', linked), dest = S.card.dest ?? AK.destDefault(proj), tgt = AK.targetById(S.card.target);
  return { opts, proj, dest, tgt, mode: AK.runMode(tgt, avail()) };
}
const destFolder = d => d === 'Preview' || d === 'current-note-preview' ? null : d === 'inbox-ai-sync' ? '_inbox/ai-sync' : d;
const taskBody = () => { const t = S.card.task.trim(), note = splitFM(ed.value).body; return t ? `Task:\n${t}\n\nOpen note (${S.cur}):\n${note}` : `Task / note:\n${note}`; };
function paintRun() {
  const r = $('#rrun'); if (!r) return; const cs = cardState(), arena = S.arena.on;
  r.textContent = '▶ ' + (cs.mode === 'api' ? (arena ? 'Run Arena' : 'Run') + ' on ' + cs.tgt.label : cs.mode === 'mcp' ? `Copy for ${cs.tgt.label}${arena ? ' (Arena)' : ''}` : cs.mode === 'missing' ? 'Run on Local Ollama' : `Open ${cs.tgt.label} & Copy${arena ? ' (Arena)' : ''}`);
  r.title = cs.mode === 'api' ? 'This app calls the model; the stage bar below is live' : cs.mode === 'mcp' ? 'Copies a prompt that reads the vault through the nexus-vault MCP tools' : cs.mode === 'missing' ? 'Ollama is not running' : 'Copies the prompt and opens the chat tab; you paste it there';
  r.disabled = cs.mode === 'missing';
  const rec = $('#rrec'); if (rec) { rec.innerHTML = cs.mode === 'missing' ? '<span class="muted">Ollama is not running: start it, or pick another Target.</span> <button id="rset">Set up a provider</button>' : ''; const st = $('#rset'); if (st) st.onclick = () => show('settings'); }
}
// One Run button: the app runs the model itself (API key or picked Ollama), or hands the prompt to a chat tab / MCP app.
async function runCard() {
  const cs = cardState(), arena = S.arena.on, rec = $('#rrec'), say = h => { if ($('#rrec')) $('#rrec').innerHTML = h; };
  if (cs.mode === 'api') return arena ? runArenaUI() : runTask();
  if (cs.mode === 'cloud') return cloudSession(cs);
  if (cs.mode === 'missing') return toast('Ollama is not running. Start it, or pick another Target.', 6000);
  await saveNow(); const { pack } = currentPlan(), task = S.card.task.trim() || splitFM(ed.value).body.trim(), x = extraCtx(), file = cs.dest !== 'Preview' ? ' File the answer to ' + AK.destLabel(cs.dest) + '.' : '';
  if (cs.mode === 'mcp') return cliHandoff(cs, AI.mcpPrompt(S.cur, arena ? AK.arenaPrompt(task) : task) + (x ? '\n\n' + x : '') + file);
  // Chat tab: copy, queue for the companion extension, wait ~1.5 s for its ack; otherwise open the site in the default browser.
  const ctx = [AI.packetText(pack), x].filter(Boolean).join('\n\n'), t = (arena ? AK.arenaPrompt(task, ctx) : AK.chatPrompt(task, ctx)) + file, copied = await copy(t);
  say(`<span class="muted">Sending to ${esc(cs.tgt.label)}…</span>`); let st = 'none', q = null;
  if (S.session) try { q = await j('/api/handoff', { site: cs.tgt.id, text: t }); if (q.extension) st = await AK.waitAck(() => j('/api/handoff/status?id=' + q.id)); } catch { /* bridge down: open the site */ }
  if (q && st !== 'delivered') j('/api/handoff/cancel', { id: q.id }).catch(() => {});
  if (st !== 'delivered') { if (!copied) return handoff(pack, 'copy'); await openExternal(cs.tgt.web); }
  S.arena.track = 'Idle'; renderPlan(); say(`<span class="${st === 'delivered' ? 'ok' : 'muted'}">${esc(AK.deliveryText(st, cs.tgt.label))}</span>`);
  toast(st === 'delivered' ? `Delivered to your open ${cs.tgt.label} tab${arena ? ' (Arena prompt)' : ''}: review it and press Send.` : `Copied to clipboard & opened ${cs.tgt.label.replace(/ Chat$/, '')} — press Ctrl+V`, 7000);
}
// Desktop webview has no shell access: the bridge opens allow-listed chat sites in the default browser.
async function openExternal(url) { if (S.platform === 'desktop-tauri' && S.session) { try { await j('/api/open', { url }); return; } catch { /* fall back */ } } window.open(url, '_blank', 'noopener'); }
// CLI target: write the packet to _handoff/ (the bridge's existing run queue) and copy a one-line command; Run now goes through /api/run.
async function cliHandoff(cs, text) {
  const tool = AK.cliTool(cs.tgt.id), rel = `_handoff/${C.safeName(S.cur.split('/').pop().replace(/\.md$/, ''))}-${tool}-${Date.now()}.md`;
  try { checkPath(rel); const mt = await S.store.write(rel, text); S.vault.put(rel, text, mt); } catch (e) { return toast(e.message, 6000); }
  const cmd = AK.cliCommand(cs.tgt.id, S.session && S.store.kind === 'bridge' ? S.session.vaultPath : '', rel), ok = await copy(cmd), bridge = S.session && S.store.kind === 'bridge';
  const r = $('#rrec'); if (r) { r.innerHTML = `<span class="muted">Wrote ${esc(rel)}. ${ok ? 'Command copied' : 'Copy this command'}:</span><pre class="cfg">${esc(cmd)}</pre>${bridge ? `<button id="rrunb" title="The bridge runs ${esc(tool)} on this file in the vault folder">Run now via bridge…</button>` : ''}`;
    const b = $('#rrunb'); if (b) b.onclick = async () => { if (await modal(`<form method="dialog"><h3>Run ${esc(tool)}?</h3><p>The bridge runs ${esc(tool)} on <code>${esc(rel)}</code> in your vault folder. It can read and change vault files.</p><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Run</button></p></form>`) !== 'go') return;
      try { const o = await j('/api/run', { tool, file: rel, confirm: true }); await modal(`<form method="dialog"><h3>${esc(tool)} finished (exit ${o.code})</h3><pre class="cfg">${esc((o.stdout || o.stderr || '').slice(-3000))}</pre><button>Close</button></form>`); } catch (e) { toast(e.message, 7000); } }; }
  toast(ok ? `Command copied: paste it in a terminal to start ${cs.tgt.label} on the handoff file.` : 'Clipboard blocked: copy the command shown under Run.', 7000);
}
async function newProjectFlow() {
  const v = await modal(`<form method="dialog"><h3>New project or area</h3><label>Name <input id="npn" autofocus style="width:100%" maxlength="60"></label><p style="text-align:right"><button value="">Cancel</button> <button value="Areas">Area</button> <button value="Projects" class="pri">Project</button></p></form>`, d => d.querySelector('form').addEventListener('submit', () => { d._n = d.querySelector('#npn').value; }));
  const name = AK.safeFolder(dlg._n || ''); if (!v || !name) return;
  const h = AK.hubNote(v, name); if (!S.vault.files.has(h.path)) { try { checkPath(h.path); const mt = await S.store.write(h.path, h.text); S.vault.put(h.path, h.text, mt); filters(); tree(); } catch (e) { return toast(e.message, 6000); } }
  S.card.proj = v + '/' + name; S.card.dest = null; drawer('ai');
}
// ---------- Prompt & Note Studio (Capture composer, Explore strip + merge tray, Run launcher) ----------
const SX = SUI.create({ S, $, $$, esc, toast: (...a) => toast(...a), copy: t => copy(t), modal: (...a) => modal(...a), j: (...a) => j(...a), sendToAI: t => sendToAI(t), cardState: () => cardState(),
  filters: () => filters(), tree: () => tree(), manifestSoon: () => manifestSoon(), show: v => show(v), rerunUI: () => runUI(), refreshReader: () => S.cur && S.view === 'universe' && uRead(S.cur) });
SX.paintTray();
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-add]'); if (!b) return; e.preventDefault(); e.stopPropagation(); SX.addToTray(b.dataset.add); });
// ---------- Run tab: Send to AI + Stock Agent (PAPER) ----------
const RUN_AIS = ['claude', 'chatgpt', 'gemini', 'grok', 'claude-code'];   // never Ollama here
const reAI = () => S.view === 'run' ? runUI() : drawer('ai');
const stockLine = sa => !sa ? 'No Stock Agent run yet. Run it once: it checks the account, reads the market regime and the MemLabs stacker output, then passes 5 safety gates. Paper only.'
  : `Last run ${new Date(sa.run_at).toLocaleString()}: ${sa.mode === 'paper' ? 'paper account' : sa.mode} · market regime ${sa.regime || 'unknown'} · ${sa.orders && sa.orders.length ? sa.orders.length + ' paper order(s): ' + sa.orders.map(o => `${o.side} ${o.symbol} $${o.notional} (${o.status})`).join(', ') : 'no orders (every gate must pass)'}.`;
// Run tab Stock Agent card: PAPER MODE / LIVE ARMED badge + paper and live equity when keys are connected (checked at most once a minute).
async function stockModeLoad() {
  if (!S.session) return; const paint = () => { const m = $('#stmode'), e = $('#steq'); if (m) m.innerHTML = BK.modeBadge(S.alp, esc); if (e) e.innerHTML = S.alp && S.alp.test ? BK.equityLine(S.alp.test, esc) : ''; };
  try { S.alp = { ...(S.alp || {}), ...(await j('/api/alpaca/status', {})) }; paint(); if (!S.alp.test || Date.now() - (S.alp.testAt || 0) > 60000) { if (S.alp.paper.configured || S.alp.live.configured) { S.alp.test = await j('/api/alpaca/test', {}); S.alp.testAt = Date.now(); paint(); } } } catch { /* badge stays on the safe default */ }
}
async function runUI() {
  const box = $('#run'); if (!box) return;
  if (S.state !== 'ready') { box.innerHTML = '<div class="empty">Open a vault first.<p><button class="pri" id="rbset">Open Settings</button></p></div>'; return; }
  if (!RUN_AIS.includes(S.card.target)) S.card.target = 'claude';
  S.drawer = null; $('#drawer').classList.remove('on'); $('#drawer').innerHTML = '';   // one AI card on screen, so its ids stay unique
  let f = null; try { f = JSON.parse(await S.store.read('Feeds/bot_signals_latest.json')); } catch { /* no runs yet */ }
  const sa = f && f.stock_agent;
  box.innerHTML = `<h2>Run <button type="button" class="upill" data-refresh title="Re-fetch notes, indexes and feeds">⟳ Refresh</button></h2><div class="runcards">${SX.runCardHTML()}<section class="card"><h3>Send to AI</h3><div id="runai"></div></section>
   <section class="card" id="stockcard"><h3>Stock Agent <span id="stmode">${BK.modeBadge(S.alp, esc)}</span></h3><p id="steq" class="muted" aria-live="polite"></p><p>${esc(stockLine(sa))}</p>
   <p><button class="pri runbig" data-quick="stock" title="Runs stock_agent.py in paper mode: account, regime, MemLabs stacker signal, 5 gates">▶ Run Stock Agent</button></p>
   <details><summary>Details ▾</summary><pre class="cfg">${esc(sa ? JSON.stringify(sa, null, 1) : 'No trace yet: the Run button shows the full trace and gates.')}</pre></details></section></div>`;
  aiDrawer($('#runai'), ''); SX.wireRunCard(box); stockModeLoad();
}
function aiDrawer(d, close) {
  const c = AI.cfg.get(), pack = AI.contextPack(S.vault, S.cur, c.budget), list = S.ag.agents.filter(a => a.enabled);
  if (!S.run || !list.find(a => a.id === S.run.agentId)) { const a = list[0]; S.run = a ? { agentId: a.id, difficulty: a.defaultDifficulty, effort: a.effort } : null; }
  const opt = (arr, v) => arr.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('');
  const cs = cardState(), pill = (name, items, cur) => `<div class="pills" role="radiogroup" aria-label="${name}">${items.map(([v, l, tip]) => `<button type="button" class="pl${v === cur ? ' on' : ''}" role="radio" aria-checked="${v === cur}" data-${name}="${esc(v)}" title="${esc(tip || l)}">${esc(NV.trunc(l, 24))}</button>`).join('')}</div>`;
  const dests = AK.destOptions(cs.proj, cs.opts), more = dests.slice(3);
  d.innerHTML = close + `<h4>AI / Arena</h4>` + (!S.session ? '<p class="muted">The app calls models only through the local bridge; chat tabs and MCP apps work without it. <button id="rbset">Open Settings</button></p>' : '') + `<div class="card aicard">
    <textarea id="rtask" rows="3" aria-label="Task" placeholder="Task (empty: the open note is the task)">${esc(S.card.task)}</textarea>
    <div class="prow"><span class="plab">Project</span>${pill('proj', [['', 'None'], ...cs.opts.map(o => [o.path, o.name, o.path]), ['+new', '+ New', 'New project or area']], cs.proj)}</div>
    <div class="prow"><span class="plab">Target</span>${pill('tgt', (d.id === 'runai' ? AK.TARGETS.filter(t => RUN_AIS.includes(t.id)) : AK.TARGETS).map(t => [t.id, t.label, t.kind === 'mcp' ? t.label + ' over the nexus-vault MCP server' : t.kind === 'local' ? 'Runs on local Ollama (only when picked here)' : t.label + ': the app calls it when a key is set, else copies the prompt and opens the tab']), cs.tgt.id)}</div>
    <div class="prow"><span class="plab">Save to</span>${pill('dest', dests.slice(0, 3).map(x => [x, AK.destShort(x), x === 'Preview' ? 'Show the answer here; file nothing' : x + '/']), cs.dest)}${more.length ? `<select id="rdmore" aria-label="Other destination" title="Other project or area"><option value="">Other…</option>${more.map(x => `<option ${x === cs.dest ? 'selected' : ''} value="${esc(x)}">${esc(NV.trunc(x, 32))}</option>`).join('')}</select>` : ''}</div>
    <button class="pri runbig" id="rrun"></button> <span id="rrec" aria-live="polite"></span>
    <div id="atrack">${AR.trackHTML(S.arena.track, S.arena.round)}</div>` + (S.run ? `<details id="ropts" ${S.optsOpen ? 'open' : ''}><summary>Options ▾</summary>
    <label>Agent <select id="rag" style="width:100%">${list.map(a => `<option value="${esc(a.id)}" ${a.id === S.run.agentId ? 'selected' : ''}>${esc(a.name)} (${a.role})</option>`).join('')}</select></label>
    <div style="display:flex;gap:6px;margin:6px 0"><label style="flex:1"><b>Effort gate</b><br><select id="reff" style="width:100%">${opt(G.EFFORTS, S.run.effort)}</select></label><label style="flex:1">Difficulty<br><select id="rdif" style="width:100%">${opt(G.DIFFS, S.run.difficulty)}</select></label></div>
    <label title="Run becomes an Arena: variants are spawned, attacked, defended and judged"><input type="checkbox" id="rarenaon" ${S.arena.on ? 'checked' : ''}> Arena tournament (Spawn → Attack → Defend → Judge)</label><br>
    <label title="Adds up to 3 short excerpts from your archived chats and CLI sessions"><input type="checkbox" id="rhist" ${c.useHistory ? 'checked' : ''}> Include relevant past conversations</label><br>
    <span class="pill" id="ctxpill"></span> <span class="muted" id="metahint" aria-live="polite"></span>
    <div id="tele" class="telewrap"></div><div id="stepper"></div><div id="spay" aria-live="polite"></div><p id="rexp" class="muted" style="font-size:12px" aria-live="polite"></p><div style="overflow:auto"><div id="rdiag"></div></div><button id="rbig" title="Show the diagram at full size">⤢ Enlarge diagram</button><details open><summary>Text summary</summary><div id="rtab"></div></details>
    <p><button id="hfile" title="Write the context packet to _handoff/ for a local agent">Write _handoff file…</button></p></details>` : '<p class="muted">No enabled agents. Add one in Settings → Agents.</p>') + `</div><div id="aiout"></div><div id="feedbox"></div>`;
  $('#hfile') && ($('#hfile').onclick = () => handoff(pack, 'file')); $('#rrun').onclick = runCard; $('#rbset') && ($('#rbset').onclick = () => show('settings'));
  $('#rtask').oninput = e => { S.card.task = e.target.value; if (S.card.proj == null) { clearTimeout(S.card.t); S.card.t = setTimeout(() => { if (cardState().proj !== cs.proj) reAI(); }, 600); } };
  d.querySelector('.aicard').addEventListener('click', async e => {
    const b = e.target.closest('[data-proj],[data-tgt],[data-dest]'); if (!b) return;
    if (b.dataset.proj === '+new') return newProjectFlow();
    if (b.dataset.proj !== undefined) { S.card.proj = b.dataset.proj; S.card.dest = null; }
    if (b.dataset.tgt) { S.card.target = b.dataset.tgt; localStorage.setItem('nx-target', b.dataset.tgt); S.prevDiag = null; }
    if (b.dataset.dest) S.card.dest = b.dataset.dest;
    reAI();
  });
  $('#rdmore') && ($('#rdmore').onchange = e => { if (e.target.value) { S.card.dest = e.target.value; reAI(); } });
  $('#ropts') && ($('#ropts').ontoggle = e => { S.optsOpen = e.target.open; });
  paintRun();
  if (S.run) {
    const sync = () => { S.run.effort = $('#reff').value; S.run.difficulty = $('#rdif').value; renderPlan(); };
    $('#spay').onchange = e => { if (e.target.id === 'sdry') { S.dry = e.target.checked; renderPlan(); } };
    $('#stepper').onclick = e => { const b = e.target.closest('[data-stage]'), f = e.target.closest('#sfollow'); if (b) S.step = S.step === +b.dataset.stage ? null : +b.dataset.stage; else if (f) S.step = null; else return; renderPlan(); };
    $('#stepper').onkeydown = e => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; e.preventDefault(); const cur = S.step != null ? S.step : ST.liveStage({ running: !!S.running, arenaStage: S.arena.stage }); S.step = ST.step(cur, e.key === 'ArrowRight' ? 1 : -1); renderPlan(); const b = $(`#stepper [data-stage="${S.step}"]`); b && b.focus(); };
    $('#rag').onchange = e => { const a = G.byId(S.ag, e.target.value); S.run = { agentId: a.id, difficulty: a.defaultDifficulty, effort: a.effort }; $('#reff').value = a.effort; $('#rdif').value = a.defaultDifficulty; renderPlan(); };
    $('#rbig').onclick = () => modal(`<form method="dialog"><h3>Routing diagram</h3><div style="overflow:auto">${$('#rdiag').innerHTML}</div><p style="text-align:right"><button autofocus>Close</button></p></form>`); $('#reff').onchange = sync; $('#rdif').onchange = sync; $('#rhist').onchange = e => { const n = AI.cfg.get(); n.useHistory = e.target.checked; AI.cfg.set(n); }; $('#rarenaon').onchange = e => { S.arena.on = e.target.checked; renderPlan(); }; renderPlan();
  }
  FD.feedPanel($('#feedbox'), { S, j, modal, toast, openNote, onState: () => { if (S.run) renderPlan(); } });
  if (S.aiOut) showAiOut();
}
async function loadMeta() { try { S.meta = await LP.loadMeta(S.store); } catch { S.meta = ML.createMetaStore(); } }
async function logEpisode(extra) {                 // bounded: 500 episodes; failures never block the user's task
  try { if (!S.meta) await loadMeta(); const { plan } = currentPlan(), c = AI.cfg.get(); ML.recordEpisode(S.meta, { taskCategory: plan.task.category, difficulty: plan.task.difficulty, effort: plan.task.effort, subagents: plan.kids.map(k => k.item.name), ...extra }); await LP.saveMeta(S.store, S.meta); } catch { /* learning is optional */ }
}
function attachFile(f) {                        // files attached to the next AI run: at most 3, 1500 chars each, already redacted
  S.attachFiles = [...(S.attachFiles || []).filter(x => x.srcPath !== f.srcPath), { name: f.name, srcPath: f.srcPath, text: f.text.slice(0, 1500) }].slice(-3); toast(`Attached ${f.name} to the next AI run (${S.attachFiles.length}/3).`, 5000);
}
function extraCtx() {                            // same reference text for every AI/CLI: skill ids + attached file excerpts
  const pi = projInfo(), proj = pi && S.pjmap.projects[pi.slug], parts = [];
  if (proj) { const t = SK.skillContext(pi.slug, proj); if (t) parts.push(t); }
  if ((S.attachFiles || []).length) parts.push('### Attached files (read-only excerpts)\n' + S.attachFiles.map(f => `#### ${f.name} (${f.srcPath})\n${f.text}`).join('\n\n'));
  return parts.join('\n\n');
}
S.extraCtx = extraCtx;                          // read-only handle for tests
const AI_OF = { anthropic: 'claude', openai: 'codex', gemini: 'gemini', xai: 'grok' };
async function feedCtx(provider) {              // bounded vault -> AI packet from the bridge; empty without a bridge
  if (!S.session || !S.cur) return '';
  try { const r = await j('/api/feed/stage', { action: 'pull', ai: AI_OF[provider] || 'mcp-client', path: S.cur, budget: 4000 }); return r.text ? '### Vault context packet (reference only)\n' + r.text : ''; } catch { return ''; }
}
async function addNotes(items) { for (const it of items) { const mt = await S.store.write(it.path, it.text); S.vault.put(it.path, it.text, mt); } filters(); tree(); manifestSoon(); }
async function loadProjMap() { try { S.pjmap = PJ.parseMap(await S.store.read(PJ.MAP_PATH)); } catch { S.pjmap = PJ.emptyMap(); } S.vault.skillIndex = SK.indexEntries(S.pjmap); }
function projInfo() { const f = S.cur && S.vault.files.get(S.cur), m = S.pjmap; if (!f || !m) return null; const k = PJ.classify(f, m); return k.slug ? { slug: k.slug, title: m.projects[k.slug].title, path: m.projects[k.slug].path, high: !!k.high, skills: m.projects[k.slug].skills.map(x => x.id) } : null; }
function currentPlan() {
  const c = AI.cfg.get(), cp = G.contextPlan(S.run.effort, c.budget), pack = AI.contextPack(S.vault, S.cur, cp.budget, { links: cp.links, tags: cp.tags });
  const cs = cardState(), api = cs.mode === 'api', plan = G.plan(S.ag, S.run.agentId, S.run, { avail: avail(), baseTokens: c.budget, notes: pack.used.length, pin: api ? cs.tgt.provider : '', handoff: api ? '' : cs.tgt.label });
  if (plan) { const pi = projInfo(); plan.arena = S.arena; plan.project = cs.proj ? { title: cs.proj.split('/')[1], path: cs.proj, high: true, skills: pi && pi.path === cs.proj ? pi.skills : [] } : null; plan.feed = S.feed || null; plan.destLabel = AK.destLabel(cs.dest); }
  return { plan, pack };
}
// Stage stepper: S.step = stage the user scrubbed to (null = follow the live run, if any). Highlights the matching diagram nodes via classes only.
function paintStepper(plan, pack) {
  const live = ST.liveStage({ running: !!S.running, arenaStage: S.arena.stage, saved: false }), act = S.step != null ? S.step : live;
  $('#stepper').innerHTML = ST.stepperHTML(act, live) + `<span class="muted" style="font-size:11px">${S.step != null ? 'Inspecting (use ← →). <button id="sfollow" type="button">Follow live</button>' : live >= 0 ? 'Following the live run.' : 'Click a stage to inspect it.'}</span>`;
  const dr = act >= 0 && S.dry ? ST.dryRun(plan, act, { estimate: AR.estimateCalls, arenaN: 4, ctxNotes: pack ? pack.used.length : 0, titleCount: S.vault.files.size, skills: (S.skillIds || []), feed: ((S.feed && S.feed.items) || []).length }) : null;
  $('#spay').innerHTML = act >= 0 ? `<div class="spayw"><b>${ST.pad(act)} · ${esc(ST.STAGES[act].label)}</b> <label class="muted" style="font-size:11px"><input type="checkbox" id="sdry" ${S.dry ? 'checked' : ''}> Dry run</label>${ST.payloadHTML(ST.payload(plan, act, { files: (S.attachFiles || []).length }))}${dr ? `<div class="sdry"><span class="gchip">DRY RUN · nothing sent</span>${ST.payloadHTML(dr.rows)}</div>` : ''}</div>` : '';
  const cl = ST.classesFor(plan, act); document.querySelectorAll('#rdiag g.nd').forEach(g => { g.classList.remove('lead', 'done', 'dim'); const c = cl && cl[g.dataset.n]; if (c) g.classList.add(c); });
  const eps = (S.meta && S.meta.episodes) || []; $('#tele').innerHTML = TE.stripHTML({ eps, live: { turn: eps.length, round: S.arena.round, stage: S.arena.stage } }, MO.sparkSVG);
}
function renderPlan() {
  const { plan, pack } = currentPlan(); if (!plan || !$('#rdiag')) return; const dg = G.diagramSVG(plan, S.prevDiag); S.prevDiag = dg.state;
  $('#rexp').textContent = plan.explanation; $('#rdiag').innerHTML = dg.svg; if ($('#atrack')) $('#atrack').innerHTML = AR.trackHTML(S.arena.track, S.arena.round); $('#rtab').innerHTML = G.tableHTML(plan); paintStepper(plan, pack); $('#ctxpill').textContent = pack.pill; const rec = S.meta && ML.recommendFromMeta(S.meta, { taskCategory: plan.task.category, difficulty: plan.task.difficulty, fallbackEffort: plan.task.effort }), mh = $('#metahint'); if (mh) mh.textContent = rec && rec.sampleCount ? `Meta-learner: ${rec.recommendedEffort} effort worked best here (${rec.reason}) Your choice still applies.` : '';
  paintRun();
}
// Arena: bounded single-elimination tournament (see arena.js). Always asks first and shows the call estimate; High/Max effort defaults to more variants.
async function historyExcerpts() {              // bounded: at most 3 excerpts; bridge FTS5 when available, else the in-browser scan
  if (!AI.cfg.get().useHistory || !S.cur) return ''; const f = S.vault.files.get(S.cur), q = AI.historyQuery(f.title, splitFM(ed.value).body); if (!q) return '';
  try { const hits = S.session && S.store.kind === 'bridge' ? (await j('/api/history/search?q=' + encodeURIComponent(q) + '&limit=3')).results : await S.vault.searchArchive(q, { limit: 3 }); return AI.historyText(hits); } catch { return ''; }
}
async function evolveUI() {                      // bounded GA over the note's text as a prompt; stages candidates, never applies them
  const { plan } = currentPlan(), node = plan.single || plan.kids[0], rt = node && node.route; if (!rt || !rt.provider) return toast('Evolving prompts needs a model this app can call (e.g. local Ollama).', 6000);
  const gens = 2, pop = 4, calls = gens * pop;
  if (await modal(`<form method="dialog"><h3>🧬 Evolve this prompt</h3><p>${gens} generations × ${pop} variants, each scored once by <b>${esc(rt.provider)}/${esc(rt.model)}</b>: about ${calls} model calls. The best candidates are filed under <code>${LP.EVOLVED_DIR}</code> for review; nothing is applied.</p><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Evolve</button></p></form>`) !== 'go') return;
  const body = splitFM(ed.value).body.trim().slice(0, 4000); if (!body) return toast('The note is empty.');
  const score = async v => { const t = await AI.call(S.session, rt.provider, `Rate from 0 to 10 how well this prompt would make an AI produce a correct, specific, well-structured answer. Reply with just the number.\n\nPrompt:\n${v.prompt}`, 'You are a strict prompt reviewer.', false, { model: rt.model, maxTokens: 20 }); const m = String(t).match(/\d+(\.\d+)?/); return m ? Math.min(10, +m[0]) / 10 : 0; };
  try { const r = await EV.evolveVariants({ seedVariants: [{ id: 'seed', prompt: body }], scoreFn: score, generations: gens, populationSize: pop }), p = await LP.stageEvolved(S.store, { title: S.cur.split('/').pop().replace(/\.md$/, ''), ranked: r.ranked, history: r.history }); await resync(); toast('Filed evolved candidates (best fitness ' + r.ranked[0].fitness + ').', 6000); } catch (e) { toast(e instanceof TypeError ? 'Bridge not reachable.' : e.message, 6000); }
}
async function runArenaUI(q) {
  const quick = q === true;   // onclick passes the click event
  const { plan, pack } = currentPlan(), node = plan.single || plan.kids[0], rt = node && node.route;
  if (quick && (!rt || !rt.provider)) { const t = 'Run an Arena on this task: generate several answers, critique each, score them, give the winner.\n\n' + splitFM(ed.value).body + '\n\nContext:\n' + AI.packetText(pack); return toast(await copy(t) ? 'No model here: Arena prompt copied, paste it into Claude or Codex.' : 'No model available here.', 6000); }
  if (!rt || !rt.provider) return toast(AI.cfg.get().zeroKey ? 'Arena needs a model this app can call itself. In Zero-Key Mode that means local Ollama: start it, or run the task by hand in your own apps.' : 'No provider available for this route.', 7000);
  S.arena.open = true; S.arena.track = 'Idle'; renderPlan(); const eff = plan.task.effort, defN = eff === 'low' ? 2 : eff === 'medium' ? 4 : eff === 'high' ? 4 : 8;
  const v = quick ? 'go' : await modal(`<form method="dialog"><h3>🏟 Run Arena</h3><p>Variants compete in a bracket: each is generated, attacked, defended and judged by <b>${esc(rt.provider)}/${esc(rt.model)}</b>.</p>
   <label>Variants <select id="arn">${[2, 3, 4, 5, 6, 7, 8].map(n => `<option ${n === defN ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
   <p id="arest" class="muted"></p><p class="muted">Effort is <b>${esc(eff)}</b>. This can use many requests on your provider account.</p><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Run Arena</button></p></form>`,
    d => { const u = () => d.querySelector('#arest').textContent = `About ${AR.estimateCalls(+d.querySelector('#arn').value)} model calls.`; d.querySelector('#arn').onchange = u; u(); });
  S.arena.open = false; if (v !== 'go') return renderPlan(); const n = quick ? defN : +dlg.querySelector('#arn')?.value || defN;
  if (quick) { drawer('ai'); }
  const pipe = (st, line) => { const o = $('#aiout'); if (quick && o) o.innerHTML = QK.pipelineHTML(st, line, esc); };
  pipe(0, `Framing the task for ${n} variants (${rt.provider}/${rt.model})…`);
  await saveNow(); const out = $('#aiout'), hx = [await historyExcerpts(), extraCtx(), await feedCtx("")].filter(Boolean).join('\n\n'), task = `${taskBody()}\n\nVault context:\n${AI.packetText(currentPlan().pack)}${hx ? '\n\n' + hx : ''}`, c = AI.cfg.get();
  const sys = 'You are a careful expert. Follow the format requested exactly.', t0 = Date.now();
  try {
    CV && CV.busy(true); const r = await AR.runArena({ task, n, seed: Date.now() % 100000, llm: (role, prompt) => AI.call(S.session, rt.provider, prompt, sys, false, { model: rt.model, maxTokens: rt.reasoning.maxTokens }),
      onEvent: e => { const tk = AR.trackFor(e); if (tk) { S.arena.track = tk; renderPlan(); } if (e.type === 'round') S.arena.round = `${e.round}/${e.of}`; if (e.type === 'start') { S.arena.stage = G.ARENA_STAGES[e.role] || ''; renderPlan(); } if (e.type === 'call') { if (quick) pipe(QK.stageOf(e), `${e.calls}/${AR.estimateCalls(n)} calls · ${e.role}`); else out.innerHTML = `<p class="muted" aria-live="polite">Arena: ${e.calls}/${AR.estimateCalls(n)} calls (${esc(e.role)})…</p>`; } } });
    try { const rl = await LP.loadRl(S.store); rl.rounds.push(...LP.rlFromArena(r.log, Date.now() - t0).map(x => ({ ...x, at: Date.now() }))); await LP.saveRl(S.store, rl); } catch { /* optional */ }
    logEpisode({ provider: rt.provider, model: rt.model, rounds: r.rounds, judgeScore: LP.arenaJudgeScore(r.log), roundMs: r.log.map(m => m.ms), markerMissing: r.unjudged > 0, latencyMs: Date.now() - t0 });
    const text = r.winner.sol, meta = AR.arenaMeta(r).join('\n'), md = AI.aiNote(text, { model: `${rt.provider}/${rt.model}`, parent: S.cur }).replace('\n---\n', '\n' + meta + '\n---\n');
    const path = `${destFolder(cardState().dest) || '_inbox/ai-sync'}/${C.safeName(S.cur.split('/').pop().replace(/\.md$/, ''))} arena ${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.md`;
    const mt = await S.store.write(path, md); S.vault.put(path, md, mt);
    S.aiOut = { text, provider: rt.provider, model: rt.model, parent: S.cur, saved: true, dest: destFolder(cardState().dest) || 'inbox-ai-sync', agent: 'Arena' }; showAiOut();
    const sum = `Arena done: ${r.n} variants, ${r.rounds} rounds, ${r.calls} calls${r.unjudged ? `, ${r.unjudged} match(es) the judge could not score (decided by default)` : ''}. Winner filed to <code>${esc(path)}</code>.`;
    out.insertAdjacentHTML('afterbegin', quick ? QK.pipelineHTML(4, '', esc) + `<p class="ok">${sum}</p><details><summary>Inspect Trace ▾</summary>${AR.bracketHTML(r)}</details>` : `<p class="ok">${sum}</p>` + AR.bracketHTML(r));
  } catch (e) { out.innerHTML = `<p class="er" role="alert">${esc(e instanceof TypeError ? 'Bridge not reachable.' : e.message)}</p>`; }
  finally { CV && CV.busy(false); S.arena.stage = ''; S.arena.round = ''; renderPlan(); }
}
async function runTask() {
  const out = $('#aiout'), { plan, pack } = currentPlan(); await saveNow(); const titles = [...S.vault.files.values()].map(f => f.title), parts = [], eff = plan.task.effort;
  const hx = [await historyExcerpts(), extraCtx(), await feedCtx("")].filter(Boolean).join('\n\n'), body = `${taskBody()}\n\nVault context:\n${AI.packetText(pack)}${hx ? '\n\n' + hx : ''}`, nodes = plan.kids.length ? plan.kids : [plan.single]; let last = null;
  S.running = true; renderPlan(); CV && CV.busy(true); try {
    for (const n of nodes) {
      const r = n.route, label = `${n.item.name} → ${r.provider}/${r.model}`; out.innerHTML = `<p class="muted">Running ${esc(label)}…</p><pre style="white-space:pre-wrap"></pre>`; const pre = out.querySelector('pre');
      const go = (rt) => AI.stream(S.session, rt.provider, body, G.systemFor(n.item, titles, eff), t => { pre.textContent = t; }, { model: rt.model, maxTokens: r.reasoning.maxTokens });
      let text = await go(r), used = r;
      if (r.fallback && G.lowConfidence(text)) { out.innerHTML = `<p class="muted">Low-confidence answer; escalating to ${esc(r.fallback.provider)}/${esc(r.fallback.model)}…</p>`; text = await go(r.fallback); used = r.fallback; }
      parts.push(nodes.length > 1 ? `## ${n.item.name}\n\n${text.trim()}` : text.trim()); last = used;
    }
    S.aiOut = { text: parts.join('\n\n'), provider: last.provider, model: last.model, parent: S.cur, saved: false, dest: cardState().dest, agent: plan.agent.name }; showAiOut();
    const c = AI.cfg.get(); if (destFolder(S.aiOut.dest) && c.syncOn && (!c.syncFolder || S.cur.startsWith(c.syncFolder.replace(/\/$/, '') + '/'))) await aiSave();
  } catch (e) { out.innerHTML = `<p class="er" role="alert">${esc(e instanceof TypeError ? 'Bridge not reachable.' : e.message)}</p>`; } finally { S.running = false; CV && CV.busy(false); renderPlan(); }
}
function showAiOut() {
  const o = S.aiOut, out = $('#aiout'); if (!out || !o) return; const sg = AI.suggestions(o.text, S.vault);
  out.innerHTML = `<div class="card"><pre style="white-space:pre-wrap;margin:0;max-height:260px;overflow:auto">${esc(o.text)}</pre><p class="muted">Suggested: ${sg.links.map(l => `[[${esc(l)}]]`).join(' ') || 'no links'} ${sg.tags.map(t => '#' + esc(t)).join(' ')}</p>
   <button id="aicp">Copy</button> ${o.dest === 'handoff-file' ? (o.saved ? '<span class="ok">Written</span>' : '<button class="pri" id="aisv">Write to _handoff/</button>') : !destFolder(o.dest) ? '' : o.saved ? '<span class="ok">Filed in ' + esc(destFolder(o.dest)) + '/</span>' : '<button class="pri" id="aisv">File to ' + esc(destFolder(o.dest)) + '/</button>'}</div>`;
  $('#aicp').onclick = async () => toast(await copy(o.text) ? 'Copied.' : 'Copy blocked by the browser.'); $('#aisv') && ($('#aisv').onclick = aiSave);
}
async function aiSave() {
  logEpisode({ provider: S.aiOut.provider, model: S.aiOut.model, judgeScore: 0.6, userAccepted: true });
  const o = S.aiOut, c = AI.cfg.get(), md = AI.aiNote(o.text, { model: o.model || AI.model(c, o.provider), parent: o.parent });
  if (o.dest === 'handoff-file') { const p = `_handoff/${C.safeName(o.parent.split('/').pop().replace(/\.md$/, ''))}-${Date.now()}.md`; const mt = await S.store.write(p, o.text); S.vault.put(p, o.text, mt); o.saved = true; showAiOut(); toast('Wrote ' + p); return; }
  if (c.appendToActive) { const f = S.vault.files.get(o.parent); await writeNote(o.parent, f.text.replace(/\s*$/, '') + `\n\n## AI refined prompt (${AI.model(c, o.provider)}, ${today()})\n\n${o.text.trim()}\n`); }
  else {
    const title = C.safeName(o.parent.split('/').pop().replace(/\.md$/, '')), path = `${destFolder(o.dest) || '_inbox/ai-sync'}/${title} ${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.md`;
    const mt = await S.store.write(path, md); S.vault.put(path, md, mt);
    // Knowledge spread: propose (never apply) reciprocal links in existing notes the AI referenced.
    const sg = AI.suggestions(o.text, S.vault), name = path.split('/').pop().replace(/\.md$/, '');
    for (const l of sg.existing) { const t = S.vault.resolve(l).path; if (t && t !== o.parent) S.pending.push({ id: Date.now() + Math.random(), target: t, line: `- [[${name}]] (AI synthesis from [[${o.parent.split('/').pop().replace(/\.md$/, '')}]])`, reason: `Mentioned in AI output` }); }
    savePending();
  }
  o.saved = true; showAiOut(); filters(); tree(); manifestSoon(); toast('Filed in the vault.');
}
function reviewDrawer(d, close) {
  d.innerHTML = close + `<h4>Review Sync Changes</h4>` + (S.pending.length ? S.pending.map(p => `<div class="card"><b>${esc(p.target)}</b><br><span class="muted">${esc(p.reason)}</span><pre style="white-space:pre-wrap">${esc(p.line)}</pre><button class="pri" data-ok="${p.id}">Append</button> <button data-no="${p.id}">Reject</button></div>`).join('') : '<p class="muted">Nothing to review. Proposed edits to existing notes appear here; none are applied without your approval.</p>');
  $$('[data-ok]', d).forEach(b => b.onclick = async () => { const p = S.pending.find(x => x.id == b.dataset.ok), f = S.vault.files.get(p.target); if (!f) return toast('Target is gone.'); if (p.target === S.cur) await saveNow(); if (await writeNote(p.target, S.vault.files.get(p.target).text.replace(/\s*$/, '') + '\n' + p.line + '\n')) { S.pending = S.pending.filter(x => x !== p); savePending(); drawer('review'); manifestSoon(); } });
  $$('[data-no]', d).forEach(b => b.onclick = () => { S.pending = S.pending.filter(x => x.id != b.dataset.no); savePending(); drawer('review'); });
  $('#dclose') && ($('#dclose').onclick = () => drawer(null));
}
async function handoff(pack, how) {
  const sel = pack.used.map((u, i) => `<label style="display:block"><input type="checkbox" data-i="${i}" checked> ${esc(u.path)} <span class="muted">(${u.kind})</span></label>`).join('');
  const r = await modal(`<form method="dialog"><h3>Handoff packet</h3><p class="muted">Only what is ticked is included. Edit the text before copying.</p>${sel}<textarea id="hp" style="width:100%;height:40vh;background:var(--bg);border:1px solid var(--bd);border-radius:6px;margin-top:8px" aria-label="Packet text"></textarea><p style="text-align:right"><button value="">Cancel</button> <button class="pri" value="go">${how === 'file' ? 'Write to _handoff/' : 'Copy packet' + (how !== 'copy' ? ' & open ' + esc(AI.PROVIDERS[how].label) : '')}</button></p></form>`, d => {
    const upd = () => { $('#hp', d).value = 'Context from my notes (read-only reference):\n\n' + AI.packetText({ used: $$('input[data-i]:checked', d).map(c => pack.used[+c.dataset.i]) }) + (extraCtx() ? '\n\n' + extraCtx() : ''); }; $$('input[data-i]', d).forEach(c => c.onchange = upd); upd();
  }); if (r !== 'go') return; const text = $('#hp', dlg).value;
  if (how === 'file') {
    const p = `_handoff/${C.safeName(S.cur.split('/').pop().replace(/\.md$/, ''))}-${Date.now()}.md`; const mt = await S.store.write(p, text); S.vault.put(p, text, mt); toast('Wrote ' + p);
    if (S.store.kind === 'bridge') {
      const t = await modal(`<form method="dialog"><h3>Run a local agent?</h3><p>This is a separate step. The bridge will run exactly this command in your vault folder:</p><pre class="cfg" id="cmdp"></pre><p class="er">The agent can read and change files in the vault. Only continue if you trust it.</p><p style="text-align:right"><button value="" autofocus>Don’t run</button> <button value="claude">Run claude</button> <button value="codex">Run codex</button> <button value="gemini">Run gemini</button></p></form>`, d => { $('#cmdp', d).textContent = `claude -p "Read the handoff file ${p} in this folder and follow it."   (or: codex exec … / gemini -p …)`; });
      if (t) { try { const o = await j('/api/run', { tool: t, file: p, confirm: true }); await modal(`<form method="dialog"><h3>${esc(t)} finished (exit ${o.code})</h3><pre class="cfg">${esc((o.stdout || o.stderr).slice(-3000))}</pre><button>Close</button></form>`); await poll(); } catch (e) { toast(e.message, 7000); } }
    } else toast('File written. Running agents needs the bridge vault mode.');
    return;
  }
  const ok = await copy(text); toast(ok ? 'Packet copied to clipboard.' : 'Clipboard blocked; select the text and copy manually.');
  if (how !== 'copy') window.open(AI.PROVIDERS[how].web, '_blank', 'noopener'), toast('Packet copied. Paste it into the new tab yourself; nothing is auto-inserted.', 6000);
}

// ---------- graph ----------
let CV;
const canvasLLM = async prompt => {                       // research/companion calls: test hook, else the routed model for this note, else local Ollama
  if (typeof S.llmOverride === 'function') return { text: await S.llmOverride(prompt), ai: 'test' };
  let rt = null; try { const { plan } = currentPlan(), node = plan.single || plan.kids[0]; rt = node && node.route; } catch { /* no active note */ }
  const provider = rt && rt.provider || 'ollama'; if (!S.session) throw new TypeError('no bridge');
  return { text: await AI.call(S.session, provider, prompt, 'You are a careful research assistant. Use only the supplied notes.', false, { model: rt && rt.model, maxTokens: 900 }), ai: provider };
};
function canvasInit() {
  if (CV) return CV; const goto = (v, sel) => { show(v); setTimeout(() => { const e = sel && $(sel); e && e.scrollIntoView({ block: 'center' }); }, 60); };
  CV = createCanvas({ S, $, j, toast, esc, modal, llm: canvasLLM, actions: {
    open: p => { show('notes'); openNote(p); },
    pull: p => { goto('collect', '#pullcard'); toast('Pull files into the project that owns ' + p.split('/').pop() + '.', 4500); },
    skill: () => { goto('settings', '#skcard'); toast('Attach or enable skills here; they follow the project blueprint.', 4500); },
    route: async p => { show('notes'); await openNote(p); drawer('ai'); } } });
  CV.wireOrb(); S.canvas = CV; return CV;
}
const drawGraph = () => canvasInit().draw();

// ---------- collect ----------
let cand = [], cskipped = [];
const CAP_FOLDERS = ['Projects', 'Areas', 'Sessions', 'Trading'];
const isLink = t => /^https?:\/\/\S+$/i.test(t);   // one token only: "see https://x" stays text
const capFolder = t => /\b(stocks?|trad(e|es|ing)|tickers?|options?|earnings|spy|qqq|alpaca|form 4|insider)\b/i.test(t) ? 'Trading' : SC.looksLikeChat(t) ? 'Sessions' : /\b(project|build|ship|feature|bug|todo|deadline|launch)\b/i.test(t) ? 'Projects' : 'Areas';
function collectUI() {
  const box = $('#collect'); if (S.state !== 'ready') { box.innerHTML = '<div class="empty">Open a vault first.<p><button id="cset" class="pri">Open Settings</button> <button id="cnotes">Back to Notes</button></p></div>'; $('#cset').onclick = () => show('settings'); $('#cnotes').onclick = () => show('notes'); return; }
  const have = new Set([...S.vault.files.values()].map(f => f.meta && f.meta.source_id).filter(Boolean));
  box.innerHTML = `<h2>Capture</h2>
  <div class="card capbox">${SX.composerHTML()}<textarea id="ctext" placeholder="Type a note or prompt, paste an https link, or drop a file…" style="width:100%;height:120px" aria-label="Text, link or file"></textarea>
   <div class="pills" id="cfold" role="radiogroup" aria-label="Folder">${[['', 'Auto'], ...CAP_FOLDERS.map(f => [f, f])].map(([v, l]) => `<button type="button" class="pl${(S.capFold || '') === v ? ' on' : ''}" role="radio" aria-checked="${(S.capFold || '') === v}" data-cf="${v}" title="${v ? 'Save in ' + v + '/' : 'Pick the folder from the text'}">${l}</button>`).join('')}<span class="muted" id="cauto" aria-live="polite"></span></div>
   <p style="margin:6px 0"><button id="psave" class="pri" title="Saves a note or a prompt, clips a link, files a dropped file">Save Note</button> <button id="prefine" type="button" title="Rewrite a rough idea as a structured, low-token prompt (Before / After)">✨ Refine Prompt</button></p></div>
  <details class="more"><summary>More ▾</summary>
  <div class="card"><input id="ctitle" placeholder="Title (optional)" style="width:100%;margin:6px 0" aria-label="Title">
   <p style="margin:6px 0"><input id="curl" placeholder="https://… page or ChatGPT / Claude / Gemini / Grok share link" title="Chat share links become Sessions/ notes; other pages need the bridge" style="width:60%" aria-label="URL"> <button id="cgo">Clip</button> <button id="ccr" ${S.session ? '' : 'disabled'} title="Uses your local Crawl4AI server (optional) for JavaScript-heavy pages">Crawl4AI</button></p>
   <p style="margin:6px 0"><button id="pgo">Preview paste</button> <label class="pill filepick" title="Markdown, text, ZIP or conversations.json">📄 Choose or drop files…<input type="file" id="cfile" multiple accept=".md,.txt,.markdown,.json,.zip" aria-label="Choose files"></label> <label class="muted">Source <select id="csource"><option value="">Infer from transcript or link</option><option value="chatgpt">ChatGPT</option><option value="gemini">Gemini</option></select></label></p></div>
  <div class="card"><b title="ChatGPT/Claude exports, Gemini Takeout; filed read-only in _archive/, never duplicated">🗄 Import chat history</b><br><br>
    <label>Treat generic files as <select id="aprov">${AC.archiveProviders.map(p => `<option>${p}</option>`).join('')}</select></label> <label><input type="checkbox" id="abr"> Include alternate ChatGPT branches</label><br><br><input type="file" id="carch" multiple accept=".json,.md,.txt,.zip" aria-label="Choose chat export files"></div>
  <div class="card" id="pullcard"></div>
  <div class="card" id="sessioncard"></div>
  <div class="card"><b>🔖 Bookmarklet</b> <span class="muted">Drag to bookmarks bar.</span><br><br><a id="bkm" class="pill" draggable="true">＋ Send to Nexus</a></div></details>
  <div id="cprev"></div>`;
  // Drop files anywhere on the Collect page: same path as the file picker.
  box.ondragover = e => e.preventDefault(); box.ondrop = e => { e.preventDefault(); const fs = [...(e.dataTransfer?.files || [])]; if (!fs.length) return;
    if (fs.every(f => /\.(md|txt|markdown)$/i.test(f.name) && f.size < 5e6)) return dropSave(fs);   // plain notes: saved straight away, no preview
    $('#cfile').onchange({ target: { files: fs } }); };
  $('#bkm').href = K.bookmarklet(new URL('./', document.baseURI).href);
  const prev = () => {
    const el = $('#cprev'); if (!cand.length && !cskipped.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="card"><b>Preview (${cand.length})</b><br>Destination folder <input id="cdest" value="_inbox/imports" aria-label="Destination folder"><ul style="padding-left:0;list-style:none">${cand.map((c, i) => { const dup = have.has(c.source_id) || (c.abs && S.vault.archivePaths.has(c.path)); return `<li><label><input type="checkbox" data-i="${i}" ${dup ? '' : 'checked'}> ${esc(c.path)} ${dup ? '<span class="er">already imported</span>' : ''}</label></li>`; }).join('')}</ul>
      ${cskipped.length ? `<details><summary>${cskipped.length} skipped</summary><ul>${cskipped.map(s => `<li>${esc(s)}</li>`).join('')}</ul></details>` : ''}
      <details><summary>Preview first note</summary><div style="max-height:200px;overflow:auto">${cand[0] ? render(cand[0].text, { resolve: () => ({}) }) : ''}</div></details><br><button class="pri" id="cimp">⬇ Import selected</button> <button id="ccan">Cancel</button></div>`;
    $('#ccan').onclick = () => { cand = []; cskipped = []; prev(); };
    $('#cimp').onclick = async () => {
      const dest = $('#cdest').value.trim().replace(/^\/|\/$/g, ''); let n = 0, fail = [], pm = null;
      for (const cb of $$('input[data-i]:checked', el)) {
        const c = cand[+cb.dataset.i]; let p = c.abs ? c.path : (dest ? dest + '/' : '') + c.path + '.md';
        if (!c.abs) { pm = pm || await PJ.parseMap(await S.store.read(PJ.MAP_PATH).catch(() => '')); const k = pm.autosort && PJ.classify({ text: c.text }, pm); if (k && k.high) p = pm.projects[k.slug].path + '/Notes/' + c.path.split('/').pop() + '.md'; }
        try { checkPath(p); if (c.abs) { if (S.vault.archivePaths.has(p)) continue; const mt = await S.store.write(p, c.text); S.vault.archivePaths.add(p); S.vault._acache.delete(p); n++; if (n % 50 === 0) toast(`Archived ${n}…`, 1500); continue; } if (S.vault.files.has(p)) p = p.replace(/\.md$/, ` (${c.source_id.slice(-4)}).md`); const mt = await S.store.write(p, c.text); S.vault.put(p, c.text, mt); n++; } catch (e) { fail.push(p + ': ' + e.message); }
      }
      cand = []; cskipped = []; filters(); tree(); manifestSoon(); toast(`Imported ${n} note(s).` + (fail.length ? ` ${fail.length} failed.` : ''), 6000); collectUI(); if (fail.length) $('#cprev').innerHTML = `<p class="er">${fail.map(esc).join('<br>')}</p>`;
    };
  };
  $('#carch').onchange = async e => {
    cand = []; cskipped = [];
    try {
      const prov = $('#aprov').value, branches = $('#abr').checked, jsons = [], mds = [];
      for (const f of e.target.files) {
        if (f.size > 500e6) throw new Error(f.name + ' is too large (limit 500 MB).');
        if (/\.zip$/i.test(f.name)) { const r = await C.fromZip(await f.arrayBuffer(), f.name, { json: true }); for (const it of r.items) it.rawJson ? jsons.push({ text: it.rawJson, name: f.name + '!' + it.name }) : mds.push({ name: it.path + '.md', text: it.text.replace(/^---[\s\S]*?\n---\n/, ''), mtime: f.lastModified }); cskipped.push(...r.skipped); }
        else if (/\.json$/i.test(f.name)) jsons.push({ text: await f.text(), name: f.name });
        else mds.push({ name: f.name, text: await f.text(), mtime: f.lastModified });
      }
      const parsed = []; for (const j0 of jsons) { try { parsed.push({ ...j0, data: JSON.parse(j0.text) }); } catch { cskipped.push(j0.name + ' (not valid JSON)'); } }
      const projects = parsed.filter(p => AC.isProjectsJson(p.data)).flatMap(p => p.data);
      for (const p of parsed) { if (AC.isProjectsJson(p.data) && !projects.length) continue; try { cand.push(...await AC.fromArchiveJson(p.data, { name: p.name, provider: prov === 'other' ? '' : prov, branches, projects: AC.isProjectsJson(p.data) ? [] : projects })); } catch (er) { cskipped.push(p.name + ' (' + er.message + ')'); } }
      if (projects.length && !cand.some(c => c.source_id.startsWith('claude-project:'))) { try { cand.push(...(await AC.fromClaude([], { projects })).filter(c => c.source_id.startsWith('claude-project:'))); } catch {} }
      for (const m of mds) cand.push(await AC.fromMarkdownArchive(m.name, m.text, prov, m.mtime));
      const seen = new Set(); cand = cand.filter(c => !seen.has(c.path) && seen.add(c.path));
      if (!cand.length) throw new Error('Nothing importable found.'); prev();
    } catch (er) { fail(er); }
  };
  pullCard($('#pullcard'), { S, j, modal, toast, refresh: resync, attach: attachFile });
  sessionCard($('#sessioncard'), { S, j, toast, refresh: resync, addNotes, esc });
  const fail = e => { $('#cprev').innerHTML = `<p class="er" role="alert">${esc(e.message)}</p>`; };
  $('#cfile').onchange = async e => {
    cand = []; cskipped = [];
    try {
      for (const f of e.target.files) {
        if (f.size > 100e6) throw new Error(f.name + ' is too large (limit 100 MB).');
        if (/\.zip$/i.test(f.name)) { const r = await C.fromZip(await f.arrayBuffer(), f.name); cand.push(...r.items); cskipped.push(...r.skipped); }
        else if (/\.json$/i.test(f.name)) cand.push(...await C.fromConversations(await f.text(), f.name));
        else cand.push(await C.fromText(f.name, await f.text()));
      }
      if (!cand.length) throw new Error('Nothing importable found.'); prev();
    } catch (er) { fail(er); }
  };
  // A pasted chat transcript or an AI share link becomes a linked Sessions/ note (bridge: full pipeline; desktop alone: local note, same format).
  const asSession = async ({ text = '', url = '', source = '' }) => {
    try {
      if (!source && !url) source = SC.toolOf(text).toLowerCase();
      if (S.session) { const r = await j('/api/import-session', url ? { url, source, confirm: true } : { text, source, confirm: true }); await resync(); toast(`Session saved: ${r.session}`, 5000); return; }
      const red = text ? RF.redact(text) : { text: '', n: 0 }, sn = SC.sessionNote({ text: red.text, url, source, redactions: red.n }), p = SC.existingPath(S.vault.files.values(), sn.id) || sn.path;
      checkPath(p); const mt = await S.store.write(p, sn.text); S.vault.put(p, sn.text, mt); filters(); tree(); toast(`Session saved: ${p}`, 5000);
    } catch (e) { fail(e); }
  };
  // Save Note: plain text and/or a title; an empty URL box is fine.
  const saveNote = async () => { const n = NK.noteFromPaste({ title: $('#ctitle').value, text: $('#ctext').value, date: today() }); if (!n) return fail(new Error('Type a title or some text first.'));
    try { const c = await C.fromText(n.name + '.md', n.text); let p = c.path.endsWith('.md') ? c.path : c.path + '.md'; for (let i = 2; S.vault.files.has(p); i++) p = c.path.replace(/(\.md)?$/, ` ${i}.md`); checkPath(p);
      const mt = await S.store.write(p, c.text); S.vault.put(p, c.text, mt); filters(); tree(); manifestSoon(); $('#ctext').value = ''; $('#ctitle').value = ''; toast('Saved ' + p, 4000); show('notes'); openNote(p); } catch (e) { fail(e); } };
  // Capture: one input. A lone https link is clipped (or kept as a link note when clipping fails), text is a note, chats become Sessions.
  const writeIn = async (folder, name, text) => { const c = await C.fromText(name + '.md', text); let p = folder + '/' + c.path.split('/').pop().replace(/\.md$/, '') + '.md';
    for (let i = 2; S.vault.files.has(p); i++) p = p.replace(/( \d+)?\.md$/, ` ${i}.md`); checkPath(p); const mt = await S.store.write(p, c.text); S.vault.put(p, c.text, mt); filters(); tree(); manifestSoon(); return p; };
  // Visual snapshot card + referenced passages, each with Copy Quote / Open Source
  const clipPreview = (p, tx, status) => { const fm = parseFM(splitFM(tx).fm || ''), cites = NK.clipCitations(tx), src = fm.source_url || '', dom = (() => { try { return new URL(src).hostname; } catch { return ''; } })();
    $('#cprev').innerHTML = `<div class="card clipcard">${fm.snapshot ? `<img class="snap" data-asset="${esc(fm.snapshot)}" alt="Visual Snapshot">` : ''}<div><b title="${esc(fm.title || p)}">${esc(NV.trunc(String(fm.title || p).replace(/^"|"$/g, ''), 70))}</b><br><span class="muted">${esc(dom)} · ${esc(String(fm.captured_at || '').slice(0, 16).replace('T', ' '))} · <span class="badge">${esc(status || fm.status || '')}</span></span></div>
      ${cites.length ? '<ol class="cites">' + cites.map(c => `<li><q>${esc(c.quote)}</q>${c.section ? ` <span class="muted">— ${esc(c.section)}</span>` : ''} <button data-cq="${esc(c.quote)}">Copy Quote</button> ${src ? `<a class="btn" href="${esc(src)}" target="_blank" rel="noopener noreferrer">Open Source</a>` : ''}</li>`).join('') + '</ol>' : '<p class="muted">No quotable passages found.</p>'}
      <p><button data-open="${esc(p)}" class="pri">Open note</button></p></div>`;
    $$('[data-cq]', $('#cprev')).forEach(b => b.onclick = () => copy(b.dataset.cq).then(ok => toast(ok ? 'Quote copied' : 'Copy failed'))); const ob = $('[data-open]', $('#cprev')); if (ob) ob.onclick = () => { show('notes'); openNote(ob.dataset.open); }; };
  const smartSave = async () => { const t = $('#ctext').value.trim(); if (!t) return fail(new Error('Type, paste a link or drop a file first.'));
    const folder = S.capFold || capFolder(t);
    try { let p;
      if (isLink(t)) { if (SC.chatHost(t)) return asSession({ url: t });
        // desktop: bridge crawls literally + visually and saves the note itself; phone/cloud: pending note, hydrated by the desktop later
        let o = null; if (S.session) { $('#cprev').innerHTML = '<p class="muted">Crawling ' + esc(new URL(t).hostname) + '… (page, screenshot, citations)</p>'; try { o = await j('/api/capture', { input: t, folder }); } catch { /* fall back to a pending note */ } }
        if (o) { p = o.path; const tx = await S.store.read(p); S.vault.put(p, tx, Date.now()); filters(); tree(); manifestSoon(); $('#ctext').value = ''; clipPreview(p, tx, o.status); return toast('Saved ' + p, 4000); }
        p = await writeIn(folder, new URL(t).hostname, NK.pendingClipNote(t)); toast('Saved — the screenshot and citations are added on the next desktop sync', 6000);
      } else if (!S.capFold && SC.looksLikeChat(t)) return asSession({ text: t });
      else { const n = NK.noteFromPaste({ text: t, date: today() }); p = await writeIn(folder, n.name, n.text); }
      $('#ctext').value = ''; $('#cauto').textContent = ''; $('#cprev').innerHTML = ''; toast('Saved ' + p, 4000);
    } catch (e) { fail(e); } };
  const dropSave = async fs => { try { const out = []; for (const f of fs) { const t = await f.text(); out.push(await writeIn(S.capFold || capFolder(t), f.name.replace(/\.(md|txt|markdown)$/i, ''), t)); } toast('Saved ' + out.join(', '), 5000); } catch (e) { fail(e); } };
  $('#psave').onclick = smartSave;
  $('#ctext').oninput = e => { const t = e.target.value.trim(); $('#cauto').textContent = t && !S.capFold ? '→ ' + (isLink(t) ? 'link · ' : '') + capFolder(t) : ''; };
  SX.wireComposer(box, fail);
  $('#cfold').onclick = e => { const b = e.target.closest('[data-cf]'); if (!b) return; S.capFold = b.dataset.cf || null; $$('[data-cf]', box).forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); }); $('#ctext').oninput({ target: $('#ctext') }); };
  $('#pgo').onclick = async () => { const t = $('#ctext').value, source = $('#csource').value; if (!t.trim()) return fail(new Error('Nothing to import: paste some text first.'));
    if (SC.looksLikeChat(t) || (SC.chatHost(t.trim()) && /^https?:\/\/\S+$/.test(t.trim()))) return /^https?:\/\//.test(t.trim()) ? asSession({ url: t.trim() }) : asSession({ text: t, source }); cand = [await C.fromText(($('#ctitle').value.trim() || 'Pasted ' + today()) + '.md', t)]; cskipped = []; prev(); };
  const clipWith = async (route) => { try { const u = $('#curl').value.trim(); if (!u) return $('#ctext').value.trim() || $('#ctitle').value.trim() ? saveNote() : fail(new Error('Paste a web address to clip, or type a title or text and press Save Note.')); const o = await j(route, { url: u }); const id = 'url:' + o.url; cand = [{ path: C.safeName(o.title), text: await C.withSource(`# ${o.title}\n\n${o.markdown}`, { source: 'clip:' + o.url, source_id: id }), source_id: id }]; cskipped = []; prev();
    document.dispatchEvent(new CustomEvent('nx-log', { detail: { kind: 'sync', text: (route === '/api/crawl' ? 'crawled ' : 'clipped ') + (() => { try { return new URL(o.url).hostname; } catch { return 'page'; } })() } })); if (route === '/api/clip' && K.looksJsDependent(o.markdown)) skillHint(); } catch (er) { fail(er); } };
  $('#cgo').onclick = () => SC.chatHost($('#curl').value) ? asSession({ url: $('#curl').value.trim() }) : clipWith('/api/clip'); $('#ccr').onclick = () => clipWith('/api/crawl');
  const skillHint = async () => { let cat; try { cat = (await (await fetch(new URL('data/scraping-skills.json', document.baseURI))).json()).skills; } catch { return; } const sg = K.suggestSkills(cat, { jsHeavy: true });
    if (!sg.length) return; $('#cprev').insertAdjacentHTML('afterbegin', `<div class="card"><b>This page may need JavaScript rendering.</b> Try “Clip with Crawl4AI”, or look at these community scraping skills (copy-only; nothing is installed from here):<ul style="padding-left:16px">${sg.map(x => `<li>${esc(x.name)} <span class="muted">${esc(x.description)}</span> <button data-sk="${esc(x.id)}">Show command…</button></li>`).join('')}</ul></div>`);
    $$('[data-sk]', $('#cprev')).forEach(b => b.onclick = async () => { const x = sg.find(y => y.id === b.dataset.sk); const v = await modal(`<form method="dialog"><h3>${esc(x.name)}</h3><p>${esc(x.description)}</p><p class="muted">Third-party code${x.paid ? ' (needs a paid account or API key)' : ''}. Review it before installing: <a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.url)}</a></p><pre class="cfg">${esc(K.safeInstall(x.install))}</pre><p style="text-align:right"><button value="">Close</button> <button value="cp" class="pri">Copy command</button></p></form>`); if (v === 'cp') toast(await copy(K.safeInstall(x.install)) ? 'Copied. Run it yourself in a terminal.' : 'Copy blocked.'); }); };
}

// ---------- settings ----------
function mcpCfg() {
  // the bridge's own interpreter: never the Windows Store "python" alias
  const s = S.session; if (!s) return null; const py = s.python && !/WindowsApps/i.test(s.python) ? s.python : 'py', args = [s.script, '--vault', s.vaultPath, '--mcp-stdio'], q = a => /\s/.test(a) ? `"${a}"` : a;
  return { claude: `claude mcp add nexus-vault -- ${py} ${args.map(q).join(' ')}`, json: JSON.stringify({ mcpServers: { 'nexus-vault': { command: py, args } } }, null, 2), toml: `[mcp_servers.nexus-vault]\ncommand = "${py}"\nargs = ${JSON.stringify(args)}` };
}
async function loadServices() { if (!S.session) { S.svc = null; SMUI && SMUI.paintBar(); return; } try { S.svc = await j('/api/services'); } catch { S.svc = null; } SMUI && SMUI.paintBar(); }
function simpleRefresh() { if (!SMUI) return; SMUI.paintBar(); if (S.view === 'lib') { if (!$('#llist')) SMUI.libUI(); else { SMUI.paintList(); SMUI.paintReader(); } } }
function settingsUI() {
  const box = $('#settings'); if (!box) return;
  const c = AI.cfg.get(), m = mcpCfg(), fsaOK = FsaStore.supported() && S.caps.fsa, zk = !!c.zeroKey;
  const grp = (id, title, open) => `<details class="sgrp" data-grp="${id}" ${(S.sgrp || 'vault') === id || open ? 'open' : ''}><summary>${title}</summary>`;
  const off = phone() && !S.session, gh = GH.getGh();   // phone away from the PC: one sync badge, bridge details folded away
  // One status row per service: badge + one action (heal where one exists, else open its section)
  const ok = !!S.session, sv = S.svc || {}, det = (k, d) => (ok && sv[k] && sv[k].detail) || d;   // real per-service checks from /api/services (the bridge), not 'is there a session'
  const rows = [['Bridge :8931', det('bridge', 'Local server for AI, clips and trading'), ok, !ok && S.caps.tauriFs ? 'start' : 'sync'], ['GitHub Sync', det('github', 'Keeps phone and desktop in step'), sv.github ? !!sv.github.ok : !!(gh && gh.repo), 'sync'],
    ['MCP status', det('mcp', 'Lets Claude Code read this vault'), ok && !!(sv.mcp && sv.mcp.ok), 'adv'], ['Effort gate', 'Caps model and effort per task', (S.ag?.agents || []).some(a => a.enabled), 'adv'],
    ['Arena', det('arena', 'Variants attacked and judged'), ok && (sv.arena ? !!sv.arena.ok : true), 'adv'], ['Token budget', `Context cap: ${c.budget || '—'} tokens`, !!c.budget, 'adv'], ['Broker connectors', det('broker', 'Alpaca paper, Robinhood read-only'), ok && !!(sv.broker && sv.broker.ok), 'keys']];
  const deskOnly = l => !PU.tauri() && !S.session && l !== 'GitHub Sync' && l !== 'Effort gate' && l !== 'Token budget';   // phone without a bridge: these run on the computer
  const status = `<div class="card svc">${rows.map(([l, d, g, act]) => `<div class="svcrow"><span class="svl"><b title="${esc(l)}">${esc(NV.trunc(l, 22))}</b><small class="muted" title="${esc(d)}">${esc(NV.trunc(d, 44))}</small></span><span class="uchip ${g ? 'ok' : deskOnly(l) ? '' : 'bad'}">${g ? 'Connected' : deskOnly(l) ? 'Desktop only' : 'Needs Setup'}</span>${deskOnly(l) && !g ? `<button type="button" disabled title="Runs on your computer. This phone reads the same vault through GitHub Sync.">—</button>` : act === 'start' ? `<button type="button" class="pri" data-startbridge>Start Bridge</button>` : act === 'adv' ? `<button type="button" data-sopen="${l === 'MCP status' ? 'ai' : 'adv'}">${g ? 'Open' : 'Heal'}</button>` : act === 'keys' ? `<button type="button" data-sopen="ai">${g ? 'Keys' : 'Add keys'}</button>` : `<button type="button" data-quick="${act}" title="${act === 'sync' ? 'Sync & Heal' : 'Paper Pulse check'}">${g ? 'Check' : 'Heal'}</button>`}</div>`).join('')}</div>`;
  box.innerHTML = `<h2>⚙ Settings <button type="button" class="upill" data-refresh title="Re-fetch notes, indexes and feeds">⟳ Refresh</button></h2>${status}${off ? `<p><span class="pill">${gh && gh.repo ? 'GitHub Sync · ' + esc(gh.repo) + (S.store?.kind === 'github' && S.store.queue().length ? ' · ' + S.store.queue().length + ' queued' : ' · ok') : 'GitHub Sync · not set up'}</span></p>` : ''}
  ${grp('vault', '💾 Vault &amp; Sync')}
  <div class="card" id="plcard"></div>
  <div class="card"><h3>💾 Storage</h3><p>Active: <b class="trunc" title="${esc(S.vaultPath || '')}">${esc(S.vaultPath || (S.store ? S.store.label : '—'))}</b>${S.locked ? ' 🔒 read-only' : ''} <span class="muted">${S.state === 'ready' ? '· access active' : '· ' + S.state}</span></p>
   <label><input type="radio" name="sm" value="idb" ${S.store?.kind === 'idb' ? 'checked' : ''}> Browser database (IndexedDB) — works everywhere; export to back up.</label><br>
   <label><input type="radio" name="sm" value="fsa" ${S.store?.kind === 'fsa' ? 'checked' : ''} ${fsaOK ? '' : 'disabled'}> Local folder${fsaOK ? '' : S.caps.tauriFs ? ' (the desktop app uses the vault folder chosen above)' : ' (not available in this browser: use the desktop app or export/import)'} — plain .md files on disk.</label> <button id="pick" ${fsaOK ? '' : 'disabled'}>Choose folder…</button><br>
   <label><input type="radio" name="sm" value="bridge" ${S.store?.kind === 'bridge' ? 'checked' : ''} ${S.session ? '' : 'disabled'}> Bridge vault${S.session ? ' (' + esc(S.session.vault) + ')' : ' (start bridge_server.py)'} — shared with MCP clients.</label>
   <p><button id="swap">Switch to selected mode</button> <button id="cp">Copy notes to selected mode…</button> <button id="exp">📦 Export backup (.json)</button></p>
   <p class="muted">Switching never merges or deletes. “Copy” adds only notes missing in the target and skips existing paths. Browser permissions are not a secure store; keep sensitive notes in a folder you back up.</p></div>
  <div class="card"><h3>🔄 Two-way sync</h3><label><input type="checkbox" id="syncOn" ${c.syncOn ? 'checked' : ''}> Automatically file AI answers into the vault (<code>_inbox/ai-sync/</code>)</label><br>
   <label>Only for notes in folder <input id="syncFolder" value="${esc(c.syncFolder)}" placeholder="(all)"></label><br><label><input type="checkbox" id="appendA" ${c.appendToActive ? 'checked' : ''}> Append to the active note instead</label><br>
   <label>Context budget (tokens) <input id="budget" type="number" min="500" max="30000" value="${c.budget}" style="width:90px"></label>
   <p class="muted">Edits to existing notes are never automatic: they wait in the Review drawer.</p><button id="svsync">Save sync rules</button></div>
  <div class="card"><h3>🗂 Index</h3><button id="rebuild">Rebuild index</button> <span class="muted">${S.vault ? S.vault.files.size + ' notes' : ''}</span></div></details>
  ${grp('look', '🎨 Appearance')}<div class="card" id="apcard"></div><div class="card" id="mocard"></div></details>
  ${grp('ai', off ? '🖥 Desktop Bridge (LAN)' : '🔌 AI &amp; Bridge')}
  <div class="card"><h3>🔌 AI connections</h3>
   <p><span class="dot ${S.session ? 'ok' : 'bad'}"></span>Local bridge ${S.session ? 'connected' : 'not running'} <button id="tall" ${S.session ? '' : 'disabled'}>⚡ Test &amp; Connect All</button></p>
   <div class="card" style="border-color:var(--ac)"><label><input type="checkbox" id="zk" ${zk ? 'checked' : ''}> <b>Zero-Key Mode</b>: use my apps &amp; browser only</label>
    <p class="muted" style="margin:4px 0">No paid API keys needed. The router, Arena and prompt refiner use only <b>local Ollama</b>; for anything else you hand the task to <b>Claude Desktop / Claude Code / Codex CLI / Gemini CLI</b> (logged in with your own account, they read and write this vault through MCP) or to a <b>logged-in chat tab</b> via the companion extension. Cloud key fields are hidden and never used while this is on.</p><div id="zkapps" class="muted"></div></div>
   ${Object.entries(AI.PROVIDERS).map(([k, v]) => `<div style="margin:6px 0${zk && k !== 'ollama' ? ';opacity:.45' : ''}"><span class="dot" id="dot-${k}"></span><b>${esc(v.label)}</b> <span class="muted" id="st-${k}">${k === 'ollama' ? (S.session?.providers.ollama ? 'running locally' : 'not detected on 127.0.0.1:11434') : zk ? 'not used in Zero-Key Mode' : S.session?.providers[k] ? 'key in bridge .env' : c.browserKeys[k] ? 'browser key' : 'no key'}</span><br>
    <input data-model="${k}" value="${esc(AI.model(c, k))}" aria-label="${esc(v.label)} model" style="width:46%"> <input type="password" data-key="${k}" ${k === 'ollama' || zk ? 'hidden' : ''} placeholder="optional browser key" autocomplete="off" style="width:46%" aria-label="${esc(v.label)} key"></div>`).join('')}
   <p class="muted">Preferred: put keys in <code>.env</code> next to bridge_server.py (<code>ANTHROPIC_API_KEY</code>, <code>OPENAI_API_KEY</code>, <code>GEMINI_API_KEY</code>, <code>XAI_API_KEY</code>). A key typed above is kept in this browser’s <b>localStorage</b>, readable by anything running on this origin. <button id="clrk" class="dng">Clear browser keys</button></p>
   <p><button id="svai">Save models/keys</button></p>
   <h4>MCP vault server (Claude Desktop, Claude Code, Codex, Gemini CLI)</h4>${m ? `<p class="muted">Copy the registration for your tool. The browser cannot edit those files itself.</p>
   <b>Claude Code</b><pre class="cfg">${esc(m.claude)}</pre><button data-c="claude">Copy</button><br><b>Claude Desktop / Gemini CLI / .mcp.json</b><pre class="cfg">${esc(m.json)}</pre><button data-c="json">Copy</button><br><b>Codex (~/.codex/config.toml)</b><pre class="cfg">${esc(m.toml)}</pre><button data-c="toml">Copy</button>` : '<p class="muted">Start the bridge to get the exact commands.</p>'}</div>
  <div class="card" id="bkcard"></div>
  <div class="card" id="agcard"></div>
  <div class="card" id="brcard"></div>
  <div class="card" id="fdcard"></div>
  <div class="card" id="skcard"></div></details>
  ${grp('adv', '🛠 Advanced')}
  <div class="card" id="hscard"></div>
  <div class="card" id="pjcard"></div>
  <div class="card" id="lpcard"></div></details>`;
  box.ontoggle = null; $$('details.sgrp', box).forEach(d => d.ontoggle = () => { if (d.open) S.sgrp = d.dataset.grp; });
  $$('[data-sopen]', box).forEach(b => b.onclick = () => { const g = box.querySelector(`details[data-grp="${b.dataset.sopen}"]`); if (g) { g.open = true; g.scrollIntoView({ block: 'start' }); } });
  BK.brokerCard($('#bkcard'), { S, j, modal, toast, esc, onChange: () => loadServices().then(() => { if (S.view === 'settings') SMUI.settingsUI(); }) }); agentsCard(); S.stopBr && S.stopBr(); S.stopBr = bridgeCard($('#brcard'), { S, j, modal, toast }); historyCard($('#hscard'), { S, j, modal, toast }); projectsCard($('#pjcard'), { S, modal, toast, refresh: resync }); PU.platformCard($('#plcard'), { S, j, modal, toast, useStore, redraw: settingsUI, addNotes }); MO.motionCard($('#mocard'), { place: placeNav }); canvasInit().appearanceControls($('#apcard')); FD.connectCard($('#fdcard'), { S, j, modal, toast }); skillsCard($('#skcard'), { S, j, modal, toast, refresh: resync }); loopsCard($('#lpcard'), { S, modal, toast, refresh: resync, evolve: evolveUI, ML, LP });
  const mode = () => $('input[name=sm]:checked', box).value;
  $('#pick').onclick = async () => { try { const h = await showDirectoryPicker({ mode: 'readwrite' }); await saveHandle(h); await useStore('fsa'); settingsUI(); toast('Vault folder set.'); } catch (e) { if (e.name !== 'AbortError') toast('Could not open folder: ' + e.message); } };
  $('#swap').onclick = async () => { await useStore(mode()); settingsUI(); };
  $('#cp').onclick = async () => {
    try { const to = mode() === 'idb' ? new IdbStore() : mode() === 'bridge' ? new BridgeStore(S.session) : new FsaStore(await loadHandle()); if (to.kind === S.store.kind) return toast('Pick a different target mode.');
      if (to.kind === 'fsa' && !await to.permission(true)) return toast('Folder permission denied.');
      if (!await confirmD('Copy notes?', `<p>Copy notes from <b>${esc(S.store.label)}</b> to <b>${esc(to.label)}</b>. Existing notes in the target are kept untouched.</p>`, 'Copy')) return;
      const r = await copyVault(S.store, to); toast(`Copied ${r.copied}, skipped ${r.skipped} existing.`, 6000); } catch (e) { toast('Copy failed: ' + e.message, 7000); }
  };
  $('#exp').onclick = async () => { const o = {}; for (const f of S.vault.files.values()) o[f.path] = f.text; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ nexus_backup: 1, notes: o }, null, 1)], { type: 'application/json' })); a.download = `nexus-backup-${today()}.json`; a.click(); };
  const saveAi = () => { const n = AI.cfg.get(); $$('[data-model]', box).forEach(i => { const k = i.dataset.model; n.models[k] = i.value.trim() || AI.PROVIDERS[k].model; }); $$('[data-key]', box).forEach(i => { if (i.value) n.browserKeys[i.dataset.key] = i.value.trim(); }); AI.cfg.set(n); };
  $('#zk').onchange = e => { const n = AI.cfg.get(); n.zeroKey = e.target.checked; AI.cfg.set(n); S.run = null; S.prevDiag = null; toast(n.zeroKey ? 'Zero-Key Mode on: only local Ollama and your own apps are used.' : 'Zero-Key Mode off.', 5000); settingsUI(); if (S.drawer === 'ai') drawer('ai'); };
  (async () => { const el = $('#zkapps'); if (!el) return; const rows = [['Ollama (local)', S.session?.providers.ollama ? 'running' : 'not detected']];
    if (S.session) {
      try { const cli = await j('/api/cli'); for (const [n, ok] of Object.entries(cli)) rows.push([n === 'claude' ? 'Claude Code' : n === 'codex' ? 'Codex CLI' : 'Gemini CLI', ok ? 'installed' : 'not found']); } catch {}
      let reg = {}; try { reg = (await j('/api/feed/status')).registered || {}; } catch {}
      for (const [tool, label] of [['desktop', 'Claude Desktop'], ['claude-mcp', 'Claude Code MCP'], ['codex', 'Codex CLI MCP'], ['gemini', 'Gemini CLI MCP']]) {
        try { const mcp = await j('/api/mcp/config/preview?tool=' + tool); rows.push([label, (tool === 'claude-mcp' && reg.claude_code) || (tool === 'codex' && reg.codex) || (tool === 'gemini' && reg.gemini) ? 'registered' : mcp.action === 'unchanged' ? 'vault MCP configured' : mcp.action === 'refuse' ? 'manual config check needed' : mcp.exists ? 'config found; vault MCP not registered' : 'not configured']); } catch {}
      }
    } else rows.push(['MCP', 'waiting for local bridge']);
    rows.push(['Browser tabs', 'via the companion extension (chatgpt.com, claude.ai, gemini.google.com, grok.com)']); el.innerHTML = rows.map(([a, b]) => `${esc(a)}: <b>${esc(b)}</b>`).join('<br>'); })();
  $('#svai').onclick = () => { saveAi(); toast('Saved.'); settingsUI(); };
  $('#clrk').onclick = () => { const n = AI.cfg.get(); n.browserKeys = {}; AI.cfg.set(n); toast('Browser keys cleared.'); settingsUI(); };
  $('#tall').onclick = async () => { saveAi(); for (const k of Object.keys(AI.PROVIDERS)) { const dot = $('#dot-' + k), s = $('#st-' + k); try { if (zk && k !== 'ollama') { s.textContent = 'not used (Zero-Key Mode)'; dot.className = 'dot'; continue; } if (!S.session.providers[k] && !(k !== 'ollama' && AI.cfg.get().browserKeys[k])) { s.textContent = k === 'ollama' ? 'not detected' : 'no key'; dot.className = 'dot'; continue; } s.textContent = 'testing…'; await AI.call(S.session, k, '', '', true); dot.className = 'dot ok'; s.textContent = 'connected'; } catch (e) { dot.className = 'dot bad'; s.textContent = e instanceof TypeError ? 'bridge not reachable (stopped?) — restart bridge_server.py and reload' : e.message; } } };
  $$('[data-c]', box).forEach(b => b.onclick = async () => toast(await copy(m[b.dataset.c]) ? 'Copied.' : 'Clipboard blocked.'));
  $('#svsync').onclick = () => { const n = AI.cfg.get(); n.syncOn = $('#syncOn').checked; n.syncFolder = $('#syncFolder').value.trim(); n.appendToActive = $('#appendA').checked; n.budget = Math.max(500, Math.min(30000, +$('#budget').value || 3000)); AI.cfg.set(n); toast('Sync rules saved.'); };
  $('#rebuild').onclick = async () => { lastM = ''; await loadVault(); toast('Index rebuilt.'); settingsUI(); };
}

// ---------- command palette (Ctrl/Cmd+K): every action in two clicks or one keystroke ----------
const CMDS = [...QK.ACTIONS.map(([id, ic, label]) => [ic + ' ' + label, () => quickAction(id)]), ['＋ New note', newNote], ['📌 Saved Prompts', () => savedPromptsUI()], ['📅 Daily note', () => $('#bdaily').click()], ['✎ Rename / move', () => renameFlow(false)], ['🗑 Delete note', deleteFlow], ['🕸 Graph', () => show('graph')], ['📥 Collect / import', () => show('collect')],
  ['⚙ Settings', () => show('settings')], ['✨ AI panel', () => drawer('ai')], ['🔗 Links panel', () => drawer('links')], ['☰ Outline', () => drawer('outline')], ['✅ Review sync changes', () => drawer('review')]];
async function palette() {
  await saveNow(); const items = q => { q = q.toLowerCase(); return [...CMDS.filter(c => c[0].toLowerCase().includes(q)).map(c => ({ t: c[0], f: c[1] })), ...(S.vault ? S.vault.search(q).filter(r => NK.matchFilter(pf, r.f)).slice(0, 8).map(r => ({ t: '📝 ' + dtitle(r.f).title, sub: r.snip || dtitle(r.f).sub, tip: r.f.path, f: () => { show('notes'); openNote(r.f.path); } })) : [])].slice(0, 12); };
  let pf = 'All', list = items(''), sel = 0;
  const p = modal('<form method="dialog" class="palx"><input id="pin" placeholder="Search notes or type a command…" style="width:100%" aria-label="Search notes or commands" autofocus><div id="pfilt" class="sfilt" role="group" aria-label="Search filter"></div><div id="plist" role="listbox" style="margin-top:6px;max-height:50vh;overflow:auto"></div></form>', d => {
    const paint = () => { $('#pfilt', d).innerHTML = NK.FILTERS.map(k => `<button type="button" data-pf="${k}" aria-pressed="${k === pf}">${k}</button>`).join(''); $('#plist', d).innerHTML = list.map((x, i) => `<button type="button" role="option" class="row ${i === sel ? 'on' : ''}" data-i="${i}"${x.tip ? ` title="${esc(x.tip)}"` : ''}>${esc(NV.trunc(x.t, 80))}${x.sub ? `<small class="rsub">${esc(x.sub)}</small>` : ''}</button>`).join('') || '<div class="muted">No match.</div>'; $$('.row', d).forEach(b => b.onclick = () => { d.dataset.i = b.dataset.i; d.close('go'); }); };
    $('#pin', d).oninput = e => { list = items(e.target.value); sel = 0; paint(); };
    $('#pfilt', d).onclick = e => { const b = e.target.closest('[data-pf]'); if (!b) return; e.preventDefault(); pf = b.dataset.pf; list = items($('#pin', d).value); sel = 0; paint(); $('#pin', d).focus(); };
    $('#pin', d).onkeydown = e => { if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, list.length - 1); paint(); e.preventDefault(); } if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); paint(); e.preventDefault(); } if (e.key === 'Enter') { e.preventDefault(); d.dataset.i = sel; d.close('go'); } };
    paint();
  });
  if (await p === 'go') { const x = list[+dlg.dataset.i]; x && x.f(); }
}
// Phone quick capture: one tap on ＋, type or paste, Save -> redacted _inbox/ note (source: iphone), committed to GitHub or queued offline
async function quickCapture() {
  if (await modal(`<form method="dialog" class="qcap"><h3>Quick capture</h3><input id="qct" placeholder="Title (optional)" aria-label="Title"><textarea id="qcx" rows="8" placeholder="Note, idea or pasted chat…" aria-label="Capture text" autofocus></textarea><p class="muted">Secrets are redacted. Goes to _inbox/${S.store?.kind === 'github' ? (navigator.onLine ? ', committed to GitHub' : ', queued until online') : ''}.</p><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Save</button></p></form>`,
    d => d.querySelector('form').addEventListener('submit', () => { d._t = d.querySelector('#qcx').value; d._h = d.querySelector('#qct').value; })) !== 'go') return;
  try {
    if (SC.looksLikeChat(dlg._t)) { const red = RF.redact(dlg._t), sn = SC.sessionNote({ text: red.text, redactions: red.n }), p = SC.existingPath(S.vault.files.values(), sn.id) || sn.path, t = sn.text.replace(/^---\n/, '---\ncaptured_on: iphone\n'); const mt = await S.store.write(p, t); S.vault.put(p, t, mt); filters(); tree(); return toast('Session saved: ' + p, 4000); }
    const n = MB.quickNote({ text: dlg._t, title: dlg._h, files: [...S.vault.files.keys()] }); checkPath(n.path);
    const mt = await S.store.write(n.path, n.text); S.vault.put(n.path, n.text, mt); filters(); tree();
    const q = S.store.kind === 'github' ? S.store.queue().length : 0; paintEmpty();
    toast((q ? 'Saved, ' + q + ' queued for GitHub' : 'Saved to ' + n.path) + (n.redactions ? ' · ' + n.redactions + ' secret(s) redacted' : ''), 4000);
  } catch (e) { toast(e.message, 6000); }
}
const phone = () => S.caps.mobile || matchMedia('(max-width:768px)').matches;
// ---------- Quick Actions: one tap each (Today, Tools, Ctrl+K) ----------
function todayLinks() {
  const fs = S.vault.files, has = p => fs.has(p), ses = [...fs.keys()].filter(p => /^Sessions\/[^/]+\.md$/.test(p)).sort().pop();
  const links = [['Market pulse', 'Feeds/Live-Market-Pulse.md'], ['Pending intents', 'Trading/Pending-Intents.md'], ['Latest session', ses]].filter(([, p]) => p && has(p));
  return links.length ? '<p class="tlinks">' + links.map(([t, p]) => `<button class="sec" data-tp="${esc(p)}" title="${esc(p)}">${esc(t)}</button>`).join('') + '<button class="sec" data-inbox>Inbox</button></p>' : '';
}
async function quickResult(title, lines, raw, label = 'Details') {
  await modal(`<form method="dialog"><h3>${esc(title)}</h3>${lines.map(l => `<p>${esc(l)}</p>`).join('')}${raw ? `<details><summary>${esc(label)} ▾</summary><pre class="cfg">${esc(raw)}</pre></details>` : ''}<p style="text-align:right"><button value="">Close</button></p></form>`);
}
async function quickAction(id) {
  const bridge = S.store && S.store.kind === 'bridge' && S.session, cli = async c => { toast('Running ' + c + '…', 2500); return j('/api/quick/' + c, {}); };
  try {
    if (id === 'save') return quickCapture();
    if (id === 'arena') return S.cur ? runArenaUI(true) : toast('Open a note first: it becomes the Arena task.');
    if (id === 'sharpen') {
      if (!S.cur) return toast('Open a note first.');
      const text = QK.sharpen(ed.value, S.cur.split('/').pop().replace(/\.md$/, ''));
      const v = await modal(`<form method="dialog"><h3>Sharpened prompt</h3><textarea id="shp" rows="14" style="width:100%">${esc(text)}</textarea><p style="text-align:right"><button value="">Close</button> <button value="arena">Send to Arena</button> <button value="copy" class="pri">Copy</button></p></form>`);
      const t = dlg.querySelector('#shp')?.value || text;
      if (v === 'copy') return toast(await copy(t) ? 'Prompt copied.' : 'Copy blocked.');
      if (v === 'arena') { ed.value = ed.value.replace(/\s*$/, '') + '\n\n' + t; S.dirty = true; return runArenaUI(true); }
      return;
    }
    if (id === 'handoff') { const t = bridge ? (await j('/api/quick/handoff', {})).text : QK.handoffText(S.vault.files.values()); return toast(await copy(t) ? 'Handoff copied (' + t.length + ' chars).' : 'Copy blocked.'); }
    if (id === 'sync') {
      if (bridge) { const r = await cli('sync'); return quickResult('Sync & Heal', r.summary || [], JSON.stringify(r, null, 1)); }
      if (S.store?.kind === 'github') { const f = await S.store.flush(), t = await S.store.test(); paintEmpty(); return quickResult('GitHub Sync', [`Sent ${f.sent}, ${f.left} still queued`, `Repo ${t.repo}: ${t.push ? 'can push' : 'read-only'}`]); }
      openPhoneSync(); return toast('Paste your GitHub token once below: this phone then shows the same vault as the desktop.', 6000);
    }
    if (id === 'stock') {
      if (!bridge) return toast('Unavailable: start the Local Engine in Settings.');
      toast('Running paper check…', 2500);
      const r = await j('/api/quick/stock', { mode: 'paper' });
      if (r.blocked || r.ok === false) return toast(r.blocked || r.error || 'Paper check failed.', 7000);
      if (S.view === 'run') runUI();
      return quickResult('Paper Check', r.summary || [], r.trace || JSON.stringify(r, null, 1), 'Agent Trace');
    }
    if (id === 'pulse') {
      if (bridge) { const r = await cli('pulse'); return quickResult('Paper Pulse (PAPER)', r.summary || [], JSON.stringify(r.result || r, null, 1)); }
      const p = 'Feeds/bot_signals_latest.json', ft = S.vault.files.has(p) ? await S.store.read(p) : '';
      return quickResult('Paper Pulse (read-only)', QK.pulseLines(ft, TL.botStatus(S.vault.files.values())), ft.slice(0, 4000));
    }
  } catch (e) { toast(e instanceof TypeError ? 'Bridge not reachable.' : e.message, 6000); }
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-quick]'); if (!b) return; e.preventDefault(); if (dlg.open) dlg.close(); quickAction(b.dataset.quick); });
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-inbox]')) { if (dlg.open) dlg.close(); setFolder('_inbox'); } });
// Mobile tabs: Today and Vault are one-screen sheets, so every destination is two taps away
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('nav [data-m]'); if (!t || !S.vault) return; const m = t.dataset.m;
  if (m === 'tools') return toolsUI();
  if (m === 'home') return homeUI();
  if (m === 'today') return modal(`<form method="dialog" class="sheet"><h3>Today</h3>${QK.gridHTML(esc)}${todayLinks()}<p style="text-align:right"><button value="">Close</button></p></form>`, d => $$('[data-tp]', d).forEach(b => b.onclick = () => { d.close(); show('notes'); openNote(b.dataset.p); }));
  const v = await modal(`<form method="dialog" class="sheet"><h3>Vault</h3><input id="vq" type="search" placeholder="Search notes…" aria-label="Search notes"><div class="secs">${NV.sectionHTML(NV.sectionCounts(S.vault.files.keys()), esc)}</div><p><button value="graph">🕸 Graph</button> <button value="settings">⚙ Settings</button> <button value="">Close</button></p></form>`, d => {
    $$('[data-sec]', d).forEach(b => b.onclick = ev => { ev.preventDefault(); d.close(); setFolder(b.dataset.sec); const h = NV.hubFor(b.dataset.sec, S.vault.files); if (h) openNote(h); });
    $('#vq', d).onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); const q = ev.target.value; d.close(); show('notes'); $('#q').value = q; $('#side').classList.remove('closed'); tree(); } };
  });
  if (v === 'graph' || v === 'settings') show(v);
});
$('#bpal').onclick = palette; $('#fab').onclick = () => phone() ? quickCapture() : newNote();
PU.wireDesktop({ onCapture: () => { show('notes'); newNote(); }, onInbox: () => show('collect') });
PU.swipeGestures({ closeDrawer: () => drawer(null), openList: () => $('#side').classList.remove('closed'), isDrawerOpen: () => !!S.drawer, isNarrow: () => PL.isNarrow() });
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (S.view === 'universe') { $('#ureader').hidden = false; $('#urq').focus(); } else if (!['lib', 'new', 'auto', 'settings'].includes(S.view)) palette(); } });

// ---------- Settings → Agents ----------
function agentsCard() {
  const box = $('#agcard'); if (!box) return; const sel = (name, arr, v) => `<select data-f="${name}">${arr.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
  const paint = () => {
    box.innerHTML = `<h3>🤖 Agents</h3><p class="muted">Agents orchestrate subagents; the router picks provider and model from task, difficulty and effort. Ollama: <b>${S.session?.providers.ollama ? 'running' : 'not detected'}</b>. Model IDs are editable; blank = chosen from the tier table below.</p>` +
      S.ag.agents.map(a => `<details class="card" data-aid="${esc(a.id)}"><summary><b>${esc(a.name)}</b> <span class="pill">${a.role}</span> <span class="pill">effort ${a.effort}</span> ${a.enabled ? '' : '<span class="pill">disabled</span>'}</summary>
       <p><label>Name <input data-f="name" value="${esc(a.name)}"></label> <label><input type="checkbox" data-f="enabled" ${a.enabled ? 'checked' : ''}> Enabled</label></p>
       <p>Role ${sel('role', ['agent', 'subagent'], a.role)} Category ${sel('taskCategory', G.CATS, a.taskCategory)} Difficulty ${sel('defaultDifficulty', G.DIFFS, a.defaultDifficulty)} <b>Effort</b> ${sel('effort', G.EFFORTS, a.effort)}</p>
       <p>Provider ${sel('preferredProvider', G.PROVS, a.preferredProvider)} Model <input data-f="model" value="${esc(a.model)}" placeholder="auto" style="width:12em"> Output ${sel('outputDestination', G.DESTS, a.outputDestination)}</p>
       ${a.role === 'agent' ? `<p>Subagents: ${S.ag.agents.filter(x => x.id !== a.id).map(x => `<label style="margin-right:10px"><input type="checkbox" data-sub="${esc(x.id)}" ${a.subagentIds.includes(x.id) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('') || '<span class="muted">none yet</span>'}</p>` : ''}
       <p><label>Custom instructions (optional)<br><textarea data-f="systemPrompt" style="width:100%;height:60px;background:var(--bg);border:1px solid var(--bd);border-radius:6px">${esc(a.systemPrompt)}</textarea></label></p>
       <button class="dng" data-del="${esc(a.id)}">Delete</button></details>`).join('') +
      `<p><button id="agnew">＋ Add agent</button> <button id="agnewsub">＋ Add subagent</button> <button id="agreset" class="dng">Reset to defaults</button></p>
       <h4>Model tiers (used when a model is not pinned)</h4><table>${Object.keys(S.ag.tiers).map(p => `<tr><td>${esc(p)}</td>${['light', 'balanced', 'strong'].map(t => `<td><input data-tier="${p}.${t}" value="${esc(S.ag.tiers[p][t] || '')}" style="width:11em" aria-label="${esc(p)} ${t} model"></td>`).join('')}</tr>`).join('')}</table>`;
  };
  paint();
  const commit = el => { const card = el.closest('[data-aid]'); if (!card) return; const a = { ...G.byId(S.ag, card.dataset.aid) };
    $$('[data-f]', card).forEach(i => { a[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value; }); if (a.role === 'agent') a.subagentIds = $$('[data-sub]:checked', card).map(i => i.dataset.sub);
    G.upsert(S.ag, a); agSave(); S.prevDiag = null; if (S.drawer === 'ai') drawer('ai'); };
  box.onchange = e => { if (e.target.dataset.tier) { const [p, t] = e.target.dataset.tier.split('.'); S.ag.tiers[p][t] = e.target.value.trim().replace(/[^\w.\-:]/g, ''); agSave(); return; } const open = e.target.closest('[data-aid]')?.dataset.aid; commit(e.target); paint(); open && box.querySelector(`[data-aid="${open}"]`)?.setAttribute('open', ''); };
  box.onclick = e => {
    const t = e.target; if (t.dataset.del) { if (confirm('Delete this agent?')) { G.remove(S.ag, t.dataset.del); agSave(); paint(); } }
    if (t.id === 'agnew' || t.id === 'agnewsub') { const a = G.upsert(S.ag, { id: 'a' + Date.now().toString(36), name: t.id === 'agnew' ? 'New agent' : 'New subagent', role: t.id === 'agnew' ? 'agent' : 'subagent', taskCategory: 'custom' }); agSave(); paint(); box.querySelector(`[data-aid="${a.id}"]`)?.setAttribute('open', ''); }
    if (t.id === 'agreset' && confirm('Replace all agents and model tiers with the defaults?')) { S.ag = { agents: G.defaultAgents(), tiers: structuredClone(G.TIERS) }; agSave(); paint(); }
  };
}

canvasInit(); window.__nx = S; // read-only handle for debugging/tests
SMUI = SM.create({ evolveNote: async p => { if (p) await openNote(p); return evolveUI(); }, openLoops: () => { S.advOpen = true; show('settings'); setTimeout(() => $('#lpcard')?.scrollIntoView({ block: 'start' }), 50); }, S, $, $$, esc, j: (...a) => j(...a), toast: (...a) => toast(...a), modal: (...a) => modal(...a), copy: t => copy(t), confirm: (...a) => confirmD(...a), AI, get SX() { return SX; },
  show: v => show(v), startBridge: () => startBridge(), quick: id => quickAction(id), loadServices: () => loadServices(), refreshAll: () => refreshAll(), sendToAI: t => sendToAI(t), openNote: p => { show('notes'); return openNote(p); },
  gh: () => GH.getGh(), classicSettings: () => settingsUI(),
  trash: async p => { await S.store.remove(p); S.vault.drop(p); filters(); manifestSoon(); },
  clipUrl: async u => { const o = await j('/api/clip', { url: u }); const text = await C.withSource(`# ${o.title}\n\n${o.markdown}`, { source: 'clip:' + o.url, source_id: 'url:' + o.url }); const p = await SX.saveDoc({ path: 'Clips/' + C.safeName(o.title), text }); return 'Saved web clip to ' + p; } });
SMUI.wireBar(); CHART = CR.create({ S, $, $$, esc, show: v => show(v) });
boot();
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#empty [data-tp]'); if (b) openNote(b.dataset.tp); });

// ---------- Universe: default landing view (3D sky, HUD, briefing, reader, Home telemetry) ----------
let UNI = null, uIdx = null;
const uFiles = () => S.vault && S.vault.files.size ? S.vault.files : uIdx || new Map();
async function uniRefresh() {
  const c = $('#uc'); if (!c) return;
  if (!UNI) UNI = new UV.Universe(c, { mobile: phone(), onOpen: uRead, onFocus: uCrumb,
    onHover: (h, x, y) => { const t = $('#utip'); if (!h) return t.hidden = true; const f = h.path && uFiles().get(h.path);
      t.innerHTML = h.kind === 'hub' ? `<b>${esc(h.name)}</b>${h.count} notes · tap to fly in` : `<b title="${esc(h.title)}">${esc(NV.trunc(h.title, 40))}</b>${esc(NV.trunc(UV.noteSummary(f && f.text), 90))}`;
      t.style.left = Math.min(x + 14, c.clientWidth - 270) + 'px'; t.style.top = (y + 14) + 'px'; t.hidden = false; } });
  if (!S.uni && phone()) $("#ubrief").classList.add("min");   // phone: keep the core visible, briefing one tap away
  if (!S.uni) { const m = localStorage.getItem('nx-umode'); if (m) setTimeout(() => document.querySelector(`[data-um=${m}]`)?.click()); }
  S.uni = UNI;
  // phone in GitHub mode with nothing indexed yet: the sync job's _meta/vault-index.json still lights up the sky in one request
  if (!(S.vault && S.vault.files.size) && S.store?.kind === 'github' && !uIdx) try { const ix = JSON.parse(await S.store.read('_meta/graph_index.json').catch(() => S.store.read('_meta/vault-index.json'))); uIdx = new Map((ix.notes || []).map(n => [n.path, { ...n, text: '', mtime: 0, links: n.links || [], tags: n.tags || [] }])); } catch { uIdx = new Map(); }
  UNI.mobile = phone(); const fs = uFiles(), byName = new Map([...fs.values()].map(f => [String(f.title || '').toLowerCase(), f.path]));
  const res = S.vault && S.vault.files.size ? (n, from) => S.vault.resolve(n, from) : n => ({ path: fs.has(n + '.md') ? n + '.md' : byName.get(n.split('/').pop().toLowerCase()) });
  UNI.set(UV.clusters(fs, { perHub: phone() ? 40 : 120, history: UV.historyNotes(S.vault ? S.vault.archivePaths : []) }), UV.edgesOf(fs, res, phone() ? 400 : 1500)); uCrumb(UNI.focus); uBrief();
}
function uCrumb(name) {
  const b = $('#ucrumb'), q = S.store?.kind === 'github' ? S.store.queue().length : 0;
  const st = S.state === 'error' || S.state === 'denied' ? 'Not synced · tap to sync' : S.state === 'loading' ? 'Loading…' : `${uFiles().size} notes · ${S.store ? (S.store.kind === 'github' ? 'GitHub Sync' + (q ? ' · ' + q + ' queued' : '') : S.store.label || S.store.kind) : ''}`;
  b.innerHTML = name ? `<b>← ${esc(name)}</b><small>back to the core</small>` : `<b>Nexus Vault</b><small title="${esc(st)}">${esc(st)}</small>`;
  b.onclick = () => name ? UNI.reset() : (S.state === 'ready' ? homeUI() : quickAction('sync').then(() => useStore(localStorage.getItem('nx-mode') || 'idb')));
}
function uBrief(min) {
  const box = $('#ubrief'); if (!box || !S.vault) return; if (min || box.classList.contains('min')) { box.classList.add('min'); box.innerHTML = '<button class="upill" id="ubopen">Briefing</button>'; return $('#ubopen').onclick = () => { box.classList.remove('min'); uBrief(); }; }
  const st = UV.homeStats(S.vault), b = BR.brief(S.vault), who = localStorage.getItem('nx-name');
  box.innerHTML = `<h3>Welcome back${who ? ', ' + esc(who) : ''}.</h3><p class="muted" style="margin:0;font-size:12px">${st.week[6]} page${st.week[6] === 1 ? '' : 's'} updated today · ${st.newWeek} new this week · ${st.groups.find(g => g[0] === 'Sessions')[1]} conversation records<br>Feed: ${b.feed.path ? b.feed.signals + ' signals · ' + b.feed.kalshi + ' Kalshi' : 'no feed yet'} · trading: paper</p>
   <h4 style="margin:8px 0 2px;font-size:11px;letter-spacing:.06em;color:var(--mu)">WHAT'S UP</h4><div class="ulist">${b.recent.map(r => `<button class="urow" data-up="${esc(r.path)}" title="${esc(r.title)}"><span>${esc(NV.trunc(r.title, 36))}</span></button>`).join('') || '<p class="muted">Nothing new.</p>'}</div>
   <p style="text-align:right;margin:4px 0 0"><button id="ubmin" class="upill" style="display:inline-flex">Hide</button></p>`;
  $('#ubmin').onclick = () => uBrief(true);
}
function uRead(path) {
  const r = $('#ureader'), f = S.vault && S.vault.files.get(path); r.hidden = false; $('#urres').innerHTML = ''; uBrief(true);
  if (!f && path.startsWith('_archive/')) return S.store.read(path).then(t => { $('#urbody').innerHTML = `<h2 title="${esc(path)}">${esc(NV.trunc(path.split('/').pop().replace(/\.md$/, ''), 60))}</h2><p class="muted" style="font-size:12px">History · archived chat · read-only</p><div class="md">${render(splitFM(t).body, { resolve: () => ({}) })}</div>`; }).catch(e => { $('#urbody').innerHTML = `<p class="muted">${esc(e.message)}</p>`; });
  if (!f) return $('#urbody').innerHTML = `<p class="muted">${esc(path)} is not downloaded yet. <button id="ursync">⟳ Sync Vault</button></p>`, $('#ursync').onclick = () => quickAction('sync');
  const back = S.vault.backlinks(path), { body } = splitFM(f.text), cards = NK.promptCards(f.text), dec = NK.decisions(f.text), v = S.rview || 'full';
  const take = [...dec.sections.map(x => [x.title, x.text]), ...(dec.tasks.length ? [['Next steps', dec.tasks.map(t => `- [${t.done ? 'x' : ' '}] ${t.text}`).join('\n')]] : [])];
  S.rcards = v === 'prompts' ? cards.map(c => c.text) : v === 'snap' ? NK.clipCitations(f.text).map(c => c.quote) : take.map(x => x[1]);
  const blk = (h, t, i) => `<div class="ncard"><div class="nh"><b title="${esc(h)}">${esc(NV.trunc(h, 48))}</b><button type="button" data-rcp="${i}">Copy</button></div><pre>${esc(t)}</pre></div>`;
  const snap = parseFM(splitFM(f.text).fm || '').snapshot, cites = NK.clipCitations(f.text);
  const main = v === 'snap' ? (snap ? `<img class="snap" data-asset="${esc(snap)}" alt="Visual Snapshot">` : '<p class="muted">No snapshot for this note.</p>') + cites.map(c => blk('[' + c.n + '] ' + (c.section || 'Excerpt'), c.quote, c.n - 1)).join('')
    : v === 'prompts' ? cards.map((c, i) => blk(c.kind === 'code' ? c.label : NK.promptHead(c.text) || c.text.split('\n')[0], c.text, i)).join('') || '<p class="muted">No prompts in this note.</p>'
    : v === 'take' ? take.map(([h, t], i) => blk(h, t, i)).join('') || '<p class="muted">No decisions or next steps found.</p>' : `<div class="md">${render(body, { resolve: n => S.vault.resolve(n, path) })}</div>`;
  const pills = [['prompts', `Prompts (${cards.length})`], ['take', `Takeaways (${take.length})`], ...(snap || cites.length ? [['snap', 'Visual Snapshot']] : []), ['full', 'Full Note']].map(([k, l]) => `<button type="button" class="pl${k === v ? ' on' : ''}" data-rv="${k}" aria-pressed="${k === v}">${l}</button>`).join('');
  $('#urbody').innerHTML = `<h2 title="${esc(path)}">${esc(NV.trunc(f.title, 60))}</h2>${SX.stripHTML(path)}<p class="muted" style="margin:0 0 8px;font-size:12px">Updated ${+f.mtime ? new Date(+f.mtime).toLocaleString() : '—'} · <button id="ured">✎ Edit</button> <button id="urcap">＋ Capture</button></p>
   <div class="pills" id="urpills">${pills}</div>${main}${back.length ? `<h4>Backlinks</h4><div class="ulist">${back.map(p => `<button class="urow" data-up="${esc(p)}" title="${esc(p)}"><span>${esc(NV.trunc(p.split('/').pop().replace(/\.md$/, ''), 44))}</span></button>`).join('')}</div>` : ''}`;
  $('#ured').onclick = () => { show('notes'); openNote(path); }; $('#urcap').onclick = () => quickCapture();
  SX.wireStrip($('#urbody'));
  $('#urpills').onclick = e => { const b = e.target.closest('[data-rv]'); if (b) { S.rview = b.dataset.rv; uRead(path); } };
  $$('[data-rcp]', $('#urbody')).forEach(b => b.onclick = async () => toast(await copy(S.rcards[+b.dataset.rcp]) ? 'Copied.' : 'Copy blocked.'));
}
// Refresh: re-list the vault (bridge, desktop folder or GitHub), reload both _meta indexes and the feeds the cards read.
async function refreshAll(btn) {
  if (!S.vault || S.refreshing) return; S.refreshing = true; btn && (btn.classList.add('spin'), btn.setAttribute('aria-busy', 'true'));
  try { await resync(); await loadServices(); await uniRefresh(); if (S.view === 'run') await runUI(); toast(S.store?.kind === 'github' ? `Refreshed from GitHub (${S.vault.files.size} nodes)` : `Synced ${S.vault.files.size} nodes`); }
  catch (e) { toast(e instanceof TypeError ? 'Refresh failed: offline?' : e.message, 6000); }
  finally { S.refreshing = false; btn && (btn.classList.remove('spin'), btn.removeAttribute('aria-busy')); }
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-refresh]'); if (b) refreshAll(b); });
// Desktop without a bridge: one click starts it (the app's Rust side reuses a healthy one, so never two on :8931).
async function startBridge() {
  try { await PU.invoke('bridge_start', { confirm: true }); } catch (e) { return toast('Start Bridge failed: ' + e, 7000); }
  for (let i = 0; i < 12 && !S.session; i++) { await new Promise(r => setTimeout(r, 700)); try { const r = await fetch(api('/api/session')); if (isJsonReply(r)) S.session = await r.json(); } catch { /* not yet */ } }
  if (S.session) { try { await resync(); } catch { /* badges below still refresh */ } await loadServices(); }
  toast(S.session ? 'Bridge started.' : 'Bridge did not answer yet: try again in a moment.', 5000); if (S.view === 'settings') SMUI.settingsUI(); if (S.view === 'run') runUI();
}
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-startbridge]')) startBridge(); });
// Phone with no bridge and no GitHub token sees only its own few notes: offer the one-time connection (repo prefilled by a #pair= link from the desktop).
function openPhoneSync() { S.advOpen = true; show('settings'); setTimeout(() => { const r = $('#ghrepo'); if (r && !r.value) r.value = localStorage.getItem('nx-pair-repo') || ''; $('#plcard')?.scrollIntoView({ block: 'start' }); $('#ghtok')?.focus(); }, 80); }
function phonePair() {
  const m = location.hash.match(/^#pair=([\w.-]+(?:\/|%2F)[\w.-]+)$/i); if (m) { localStorage.setItem('nx-pair-repo', decodeURIComponent(m[1])); history.replaceState(null, '', location.pathname + location.search); }
  if (S.session || GH.getGh()) return;
  const t = $('#toast'); t.innerHTML = 'This phone shows only its own notes. <button type="button" class="pri" data-pairgo>Connect to my vault</button>'; t.style.display = 'block';
  t.querySelector('[data-pairgo]').onclick = () => { t.style.display = 'none'; openPhoneSync(); };
}
function bridgeBanner() { const t = $('#toast'); t.innerHTML = 'Bridge is not running. <button data-startbridge class="pri">Start Bridge</button>'; t.style.display = 'block'; }
async function homeUI() {
  if (!S.vault) return; const st = UV.homeStats(S.vault); const pj = await uPulse();
  dlg.classList.add('uhd');
  await modal(`<form method="dialog"><div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0">⌂ Home</h3><button value="" aria-label="Close">✕</button></div>${pj}${UV.homeHTML(st, esc, NV.trunc)}</form>`, d => {
    const q = $('#uhq', d); q.oninput = () => { const v = q.value.trim(); $('#uhres', d).innerHTML = v ? S.vault.search(v).slice(0, 12).map(h => { const p = h.f.path; return `<button class="urow" data-up="${esc(p)}" title="${esc(p)}"><span>${esc(NV.trunc(p.replace(/\.md$/, ''), 60))}</span></button>`; }).join('') || '<p class="muted">No match.</p>' : ''; };
  });
  dlg.classList.remove('uhd');
}
// any [data-up] row opens that note in the reader (one click), from the briefing, Home, reader results or backlinks
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-up]'); if (!b) return; e.preventDefault(); if (dlg.open) dlg.close(); if (S.view !== 'universe') show('universe'); uRead(b.dataset.up); });
document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('#urbody a.wl'); if (!a) return; e.preventDefault(); const r = S.vault.resolve(a.dataset.link); r.path ? uRead(r.path) : toast('Note not found.'); });
$('#uhome').onclick = homeUI;$('#udtools').onclick = () => toolsUI(); $('#ucap').onclick = () => quickCapture();
$('#uzi').onclick = () => UNI && UNI.zoom(1 / 1.25); $('#uzo').onclick = () => UNI && UNI.zoom(1.25); $('#ureset').onclick = () => UNI && UNI.reset();
$('#upages').onclick = () => { const r = $('#ureader'); r.hidden = !r.hidden; if (!r.hidden) $('#urq').focus(); };
$('#urx').onclick = () => $('#ureader').hidden = true;
$('#urq').oninput = e => { const v = e.target.value.trim(); $('#urres').innerHTML = v && S.vault ? S.vault.search(v).slice(0, 10).map(h => { const p = h.f.path; return `<div class="urow2"><button class="urow" data-up="${esc(p)}" title="${esc(p)}"><span>${esc(NV.trunc(p.replace(/\.md$/, ''), 50))}</span></button><button class="urplus" data-add="${esc(p)}" title="Add to merge" aria-label="Add to merge">+</button></div>`; }).join('') : ''; };
$('#uc').addEventListener('pointerdown', () => { if (!$('#ubrief').classList.contains('min')) uBrief(true); }, { once: true });
document.querySelectorAll('[data-um]').forEach(b => b.onclick = () => { if (!UNI) return; UNI.mode(b.dataset.um); localStorage.setItem('nx-umode', b.dataset.um); document.querySelectorAll('[data-um]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
// Pulse card data: JSON files the desktop pulse writes into Feeds/ (synced to the phone via GitHub like any note)
async function uPulse() { const rd = async p => { try { return JSON.parse(await S.store.read(p)); } catch { return null; } };
  const [l, i, f] = await Promise.all(['Feeds/levels_latest.json', 'Feeds/insider_form4_latest.json', 'Feeds/bot_signals_latest.json'].map(rd)); return UV.pulseHTML(l, i, f, esc); }
