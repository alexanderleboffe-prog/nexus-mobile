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
import * as GH from './ghstore.js'; import * as MB from './mobile.js'; import * as QK from './quick.js';
// phone back online: commit queued captures
addEventListener('online', () => { if (S.store?.kind === 'github') S.store.flush().then(r => r.sent && toast(r.sent + ' queued note(s) synced to GitHub')).catch(e => toast(e.message)); });

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { store: null, vault: null, session: null, cur: null, dirty: false, base: 0, mode: innerWidth <= 768 ? 'view' : 'split', drawer: null, view: 'notes', state: 'loading', err: '',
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
const j = async (url, body) => { const r = await fetch(api(url), { method: body ? 'POST' : 'GET', headers: { 'X-Nexus-Token': S.session?.token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }); const o = await r.json().catch(() => ({})); if (!r.ok) throw new Error(o.error || 'HTTP ' + r.status); return o; };
const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };
const today = () => new Date().toISOString().slice(0, 10);
const savePending = () => localStorage.setItem('nx-pending', JSON.stringify(S.pending));

// ---------- navigation ----------
function show(v) {
  S.view = v; requestAnimationFrame(placeNav); $$('nav button').forEach(b => b.toggleAttribute('aria-current', b.dataset.v === v)); $$('nav button').forEach(b => b.dataset.v === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  if (v !== 'settings' && S.vault) loadProjMap();
  if (v === 'graph') drawGraph(); if (v === 'collect') collectUI(); if (v === 'settings') settingsUI();
}
$$('nav button').forEach(b => b.onclick = () => show(b.dataset.v));

// ---------- boot / storage ----------
async function boot() {
  const desktop = !!(S.caps.tauriFs || window.__TAURI__ || window.__TAURI_INTERNALS__);
  { const [sha, ms] = BUILD_ID.split('-'), el = document.createElement('div'); el.id = 'buildstamp'; el.className = 'buildstamp';
    el.textContent = `build ${sha}` + (+ms ? ' · ' + new Date(+ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''); el.title = 'Build ' + BUILD_ID; document.body.append(el); }
  if (await freshBoot({ desktop, buildId: BUILD_ID, sw: navigator.serviceWorker, cachesApi: self.caches, ls: localStorage, ss: sessionStorage, reload: () => location.reload() }) === 'reloaded') return;
  // Zero-Key is the default: turn it on once for settings saved before that (the user can still switch it off)
  { const c = AI.cfg.get(); if (!c.zkDefault) { c.zeroKey = true; c.zkDefault = 1; AI.cfg.set(c); } }
  // desktop: the app auto-starts the loopback bridge; give it a few seconds to come up
  for (let i = 0; i < (desktop ? 8 : 1); i++) { try { const sy = PL.getSync(), r = await fetch(api('/api/session'), { headers: sy && sy.pair ? { 'X-Nexus-Pair': sy.pair } : {} }); S.session = r.ok ? await r.json() : null; } catch { S.session = null; } if (S.session) break; if (desktop) await new Promise(r => setTimeout(r, 750)); }
  // Ollama: if the default models aren't installed, point every tier (and the provider default) at an installed one.
  if (S.session?.providers.ollama) try { const ms = (await j('/api/ollama/models')).models || [], t = G.TIERS.ollama; if (ms.length && !Object.values(t).every(m => ms.some(x => x === m || x.split(':')[0] === m))) { G.TIERS.ollama = { light: ms[0], balanced: ms[0], strong: ms[0] }; AI.PROVIDERS.ollama.model = ms[0]; } } catch {}
  let hasDir = false; if (S.caps.tauriFs) try { hasDir = !!(await new TauriStore().ready()); } catch {}
  const mode = PL.startMode(localStorage.getItem('nx-mode'), hasDir);
  await useStore(mode);
  if (S.session || desktop) watchBridge(desktop);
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
    let up = false; try { up = (await fetch(api('/health'), { cache: 'no-store' })).ok; } catch { /* down */ }
    if (up && (lost || !S.session)) {
      try { const r = await fetch(api('/api/session')); if (r.ok) { S.session = await r.json(); if (S.store?.kind === 'bridge') S.store = new BridgeStore(S.session); lost = false; toast('Bridge reconnected.'); } } catch { /* next tick */ }
    } else if (!up && (S.session || desktop)) { lost = true; if (desktop) try { await PU.invoke('bridge_start', { confirm: true }); } catch { /* Python missing: keep retrying */ } }
    wait = up ? 30000 : Math.min(wait * 2, 60000); setTimeout(tick, up ? 30000 : wait);
  };
  setTimeout(tick, 30000);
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
  await organizeGuard(); S.state = 'ready'; document.dispatchEvent(new CustomEvent('nx-log', { detail: { kind: 'index', text: 'indexed ' + S.vault.files.size + ' notes' } })); $('#idxstat').textContent = ''; tree(); filters(); paintEmpty(); manifestSoon(true); handleHash();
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
  const q = $('#q').value, res = S.vault.search(q, { folder: $('#ffolder').value, tag: $('#ftag').value }), box = $('#tree');
  if (!res.length) { const filtered = q || $('#ffolder').value || $('#ftag').value; box.innerHTML = filtered ? '<div class="empty">No matching notes.<p><button id="qclear" class="pri">Clear search and filters</button></p></div>' : '<div class="empty">No notes yet.<p><button id="qnew" class="pri">New note</button> <button id="qimp">Import files</button></p></div>'; const c = $('#qclear'); if (c) c.onclick = () => { $('#q').value = ''; $('#ffolder').value = ''; $('#ftag').value = ''; tree(); }; const n = $('#qnew'); if (n) n.onclick = newNote; const i = $('#qimp'); if (i) i.onclick = () => show('collect'); return; }
  const row = (r) => `<button class="row ${r.f.path === S.cur ? 'on' : ''}" role="listitem" data-p="${esc(r.f.path)}" title="${esc(r.f.path)}">${esc(r.f.title)}${r.snip ? `<br><small class="muted">${esc(r.snip)}</small>` : ''}</button>`;
  if (q.trim() || $('#ftag').value) { box.innerHTML = res.slice(0, 300).map(row).join('') + (res.length > 300 ? '<div class="muted" style="padding:8px">Showing 300 of ' + res.length + '. Narrow the search.</div>' : ''); }
  else {
    const g = {}, ff = $('#ffolder').value; res.filter(r => !NV.isAttachment(r.f.path) || r.f.path === S.cur || ff.includes('/files')).forEach(r => { const d = r.f.path.includes('/') ? r.f.path.slice(0, r.f.path.lastIndexOf('/')) : ''; (g[d] = g[d] || []).push(r); });
    box.innerHTML = Object.keys(g).sort().map(d => d ? `<details ${S.cur && S.cur.startsWith(d + '/') ? 'open' : ''}><summary>${esc(d)} <span class="muted">(${g[d].length})</span></summary>${g[d].map(row).join('')}</details>` : g[d].map(row).join('')).join('');
  }
  $$('.row', box).forEach(b => b.onclick = () => openNote(b.dataset.p));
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
  await modal(`<form method="dialog" class="tools"><h3>Tools</h3>${QK.gridHTML(esc)}${TL.toolsHTML(st, esc)}<div class="trow"><button value="">Close</button></div></form>`, d => d.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return; e.preventDefault(); const a = b.dataset.act;
    if (CMD[a]) return toast((await copy(CMD[a])) ? 'Copied: ' + CMD[a] : 'Copy failed');
    if (a === 'copy-video') { const u = d.querySelector('#tvurl').value.trim(); if (!/^https?:\/\//.test(u)) return toast('Paste an http(s) URL first'); const c = `python .github/scripts/video_digest.py --vault . "${u.replace(/"/g, '')}"`; return toast((await copy(c)) ? 'Copied digest command' : 'Copy failed'); }
    d.close();
    if (a === 'arena') return runArenaUI();
    if (a === 'improve') return evolveUI();
    if (a === 'collect') return show('collect');
    if (a.startsWith('open:')) { const p = a.slice(5); return S.vault.files.has(p) ? openNote(p) : toast('Not found: ' + p); }
    if (a.startsWith('folder:')) return setFolder(a.slice(7));
    if (a === 'latest-session') { const h = NV.hubFor('Sessions', S.vault.files); return h ? openNote(h) : toast('No sessions yet'); }
    if (a === 'distill') { const out = TL.distill(S.vault.files.values()); for (const [p, t] of Object.entries(out)) { const mt = await S.store.write(p, t); S.vault.put(p, t, mt); } return toast(Object.keys(out).length ? 'Lessons added to ' + Object.keys(out).length + ' ledger(s)' : 'No new lessons'); }
    if (a === 'kill') { const p = 'Trading/Kill-Switch.md', t = TL.killNote(!st.bot.paused), mt = await S.store.write(p, t); S.vault.put(p, t, mt); return toast(st.bot.paused ? 'Trading resumed' : 'Trading paused: risk guard blocks every order'); }
  }));
}
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#secs [data-tools]')) toolsUI(); });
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
  if (S.cur && S.cur !== path) (S.hist = S.hist || []).push(S.cur); S.cur = path; S.base = f.mtime; S.dirty = false; ed.value = f.text; $('#ttl').textContent = path; paintNav(); paintEmpty(); paintPreview(); tree(); drawer(S.drawer);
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
async function resync() { const cur = S.cur; await S.vault.load(); await loadProjMap(); await loadMeta(); filters(); tree(); if (cur && S.vault.files.has(cur)) { S.cur = cur; } }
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
function aiDrawer(d, close) {
  const c = AI.cfg.get(), pack = AI.contextPack(S.vault, S.cur, c.budget), list = S.ag.agents.filter(a => a.enabled);
  if (!S.run || !list.find(a => a.id === S.run.agentId)) { const a = list[0]; S.run = a ? { agentId: a.id, difficulty: a.defaultDifficulty, effort: a.effort } : null; }
  const opt = (arr, v) => arr.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('');
  d.innerHTML = close + `<h4>Task runner</h4>` + (!S.session ? '<p class="muted">AI calls need the local bridge. Handoff copy works without it. <button id="rbset">Open Settings</button></p>' : '') + (c.zeroKey ? `<p class="pill" title="Settings → AI connections">Zero-Key Mode · ${avail().has('ollama') ? 'local Ollama runs this; ' : 'no local model running; '}other work goes to your apps below</p>` : '') + (S.run ? `<div class="card">
    <label>Agent <select id="rag" style="width:100%">${list.map(a => `<option value="${esc(a.id)}" ${a.id === S.run.agentId ? 'selected' : ''}>${esc(a.name)} (${a.role})</option>`).join('')}</select></label>
    <div style="display:flex;gap:6px;margin:6px 0"><label style="flex:1"><b>Effort</b><br><select id="reff" style="width:100%">${opt(G.EFFORTS, S.run.effort)}</select></label><label style="flex:1">Difficulty<br><select id="rdif" style="width:100%">${opt(G.DIFFS, S.run.difficulty)}</select></label></div>
    <div id="tele" class="telewrap"></div><div id="stepper"></div><div id="spay" aria-live="polite"></div><p id="rexp" class="muted" style="font-size:12px" aria-live="polite"></p><div style="overflow:auto"><div id="rdiag"></div></div><div id="atrack">${AR.trackHTML(S.arena.track, S.arena.round)}</div><button id="rbig" title="Show the diagram at full size">⤢ Enlarge diagram</button><details open><summary>Text summary</summary><div id="rtab"></div></details>
    <button class="pri" id="rrun">▶ Run</button> <span id="rrec"></span> <label title="At High or Max effort the diagram highlights the Arena branch; you still start it with Run Arena…"><input type="checkbox" id="rarenaon" ${S.arena.on ? 'checked' : ''}> Arena at High/Max</label> <button id="rarena" title="Several variants compete: attack, defend, judge. Costs many model calls.">🏟 Run Arena…</button> <span class="pill" id="ctxpill"></span> <span class="muted" id="metahint" aria-live="polite"></span><br><label title="Adds up to 3 short excerpts from your archived chats and CLI sessions"><input type="checkbox" id="rhist" ${c.useHistory ? 'checked' : ''}> Include relevant past conversations</label></div>` : '<p class="muted">No enabled agents. Add one in Settings → Agents.</p>') + `<div id="aiout"></div>
    <div id="feedbox"></div><h4>Handoff</h4><button id="hpv">Preview packet…</button> <button id="hmcp" title="For Claude Desktop, Claude Code, Codex or Gemini CLI with the vault MCP server added">Copy prompt for my MCP app</button>
    <h4>Open in web app</h4><div style="display:flex;flex-wrap:wrap;gap:6px">${Object.entries(AI.PROVIDERS).filter(([, v]) => v.web).map(([k, v]) => `<button data-w="${k}">${esc(v.label.split(' ')[0])}</button>`).join('')}</div>
    <p class="muted" style="font-size:12px">Copies the packet, then opens the site. You paste it yourself; nothing is injected.</p>
    <h4>Agent file</h4><button id="hfile">Write _handoff file…</button>`;
  $('#hpv').onclick = () => handoff(pack, 'copy'); $('#hmcp').onclick = async () => toast(await copy(AI.mcpPrompt(S.cur) + (extraCtx() ? '\n\n' + extraCtx() : '')) ? 'Copied. Paste it into your MCP-connected app.' : 'Clipboard blocked.', 5000); $$('[data-w]', d).forEach(b => b.onclick = () => handoff(pack, b.dataset.w)); $('#hfile').onclick = () => handoff(pack, 'file');
  if (S.run) {
    const sync = () => { S.run.effort = $('#reff').value; S.run.difficulty = $('#rdif').value; renderPlan(); };
    $('#spay').onchange = e => { if (e.target.id === 'sdry') { S.dry = e.target.checked; renderPlan(); } };
    $('#stepper').onclick = e => { const b = e.target.closest('[data-stage]'), f = e.target.closest('#sfollow'); if (b) S.step = S.step === +b.dataset.stage ? null : +b.dataset.stage; else if (f) S.step = null; else return; renderPlan(); };
    $('#stepper').onkeydown = e => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; e.preventDefault(); const cur = S.step != null ? S.step : ST.liveStage({ running: !!S.running, arenaStage: S.arena.stage }); S.step = ST.step(cur, e.key === 'ArrowRight' ? 1 : -1); renderPlan(); const b = $(`#stepper [data-stage="${S.step}"]`); b && b.focus(); };
    $('#rag').onchange = e => { const a = G.byId(S.ag, e.target.value); S.run = { agentId: a.id, difficulty: a.defaultDifficulty, effort: a.effort }; $('#reff').value = a.effort; $('#rdif').value = a.defaultDifficulty; renderPlan(); };
    $('#rbig').onclick = () => modal(`<form method="dialog"><h3>Routing diagram</h3><div style="overflow:auto">${$('#rdiag').innerHTML}</div><p style="text-align:right"><button autofocus>Close</button></p></form>`); $('#reff').onchange = sync; $('#rdif').onchange = sync; $('#rhist').onchange = e => { const n = AI.cfg.get(); n.useHistory = e.target.checked; AI.cfg.set(n); }; $('#rrun').onclick = runTask; $('#rarena').onclick = runArenaUI; $('#rarenaon').onchange = e => { S.arena.on = e.target.checked; renderPlan(); }; renderPlan();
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
  const plan = G.plan(S.ag, S.run.agentId, S.run, { avail: avail(), baseTokens: c.budget, notes: pack.used.length }); if (plan) { plan.arena = S.arena; plan.project = projInfo(); plan.feed = S.feed || null; }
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
  const noRoute = (plan.kids.length ? plan.kids : [plan.single]).some(n => !n.route.provider); $('#rrun').disabled = noRoute;
  { const rec = $('#rrec'); if (rec) { rec.innerHTML = noRoute ? (AI.cfg.get().zeroKey ? '' : '<button id="rzk" class="pri">Use zero-key Ollama</button> ') + '<button id="rset">Set up a provider</button>' : ''; const z = $('#rzk'); if (z) z.onclick = () => { const n = AI.cfg.get(); n.zeroKey = true; AI.cfg.set(n); S.run = null; S.prevDiag = null; toast('Zero-Key Mode on: only local Ollama and your own apps are used.', 4500); drawer('ai'); }; const st = $('#rset'); if (st) st.onclick = () => show('settings'); } } $('#rrun').title = noRoute ? (AI.cfg.get().zeroKey ? 'Zero-Key Mode: start Ollama, or use the handoff buttons below to run this in your own app' : 'No provider available for this route: configure one in Settings or pin another') : '';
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
  await saveNow(); const out = $('#aiout'), hx = [await historyExcerpts(), extraCtx(), await feedCtx("")].filter(Boolean).join('\n\n'), task = `${splitFM(ed.value).body}\n\nVault context:\n${AI.packetText(currentPlan().pack)}${hx ? '\n\n' + hx : ''}`, c = AI.cfg.get();
  const sys = 'You are a careful expert. Follow the format requested exactly.', t0 = Date.now();
  try {
    CV && CV.busy(true); const r = await AR.runArena({ task, n, seed: Date.now() % 100000, llm: (role, prompt) => AI.call(S.session, rt.provider, prompt, sys, false, { model: rt.model, maxTokens: rt.reasoning.maxTokens }),
      onEvent: e => { const tk = AR.trackFor(e); if (tk) { S.arena.track = tk; renderPlan(); } if (e.type === 'round') S.arena.round = `${e.round}/${e.of}`; if (e.type === 'start') { S.arena.stage = G.ARENA_STAGES[e.role] || ''; renderPlan(); } if (e.type === 'call') { if (quick) pipe(QK.stageOf(e), `${e.calls}/${AR.estimateCalls(n)} calls · ${e.role}`); else out.innerHTML = `<p class="muted" aria-live="polite">Arena: ${e.calls}/${AR.estimateCalls(n)} calls (${esc(e.role)})…</p>`; } } });
    try { const rl = await LP.loadRl(S.store); rl.rounds.push(...LP.rlFromArena(r.log, Date.now() - t0).map(x => ({ ...x, at: Date.now() }))); await LP.saveRl(S.store, rl); } catch { /* optional */ }
    logEpisode({ provider: rt.provider, model: rt.model, rounds: r.rounds, judgeScore: LP.arenaJudgeScore(r.log), roundMs: r.log.map(m => m.ms), markerMissing: r.unjudged > 0, latencyMs: Date.now() - t0 });
    const text = r.winner.sol, meta = AR.arenaMeta(r).join('\n'), md = AI.aiNote(text, { model: `${rt.provider}/${rt.model}`, parent: S.cur }).replace('\n---\n', '\n' + meta + '\n---\n');
    const path = `_inbox/ai-sync/${C.safeName(S.cur.split('/').pop().replace(/\.md$/, ''))} arena ${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.md`;
    const mt = await S.store.write(path, md); S.vault.put(path, md, mt);
    S.aiOut = { text, provider: rt.provider, model: rt.model, parent: S.cur, saved: true, dest: 'inbox-ai-sync', agent: 'Arena' }; showAiOut();
    const sum = `Arena done: ${r.n} variants, ${r.rounds} rounds, ${r.calls} calls${r.unjudged ? `, ${r.unjudged} match(es) the judge could not score (decided by default)` : ''}. Winner filed to <code>${esc(path)}</code>.`;
    out.insertAdjacentHTML('afterbegin', quick ? QK.pipelineHTML(4, '', esc) + `<p class="ok">${sum}</p><details><summary>Inspect Trace ▾</summary>${AR.bracketHTML(r)}</details>` : `<p class="ok">${sum}</p>` + AR.bracketHTML(r));
  } catch (e) { out.innerHTML = `<p class="er" role="alert">${esc(e instanceof TypeError ? 'Bridge not reachable.' : e.message)}</p>`; }
  finally { CV && CV.busy(false); S.arena.stage = ''; S.arena.round = ''; renderPlan(); }
}
async function runTask() {
  const out = $('#aiout'), { plan, pack } = currentPlan(); await saveNow(); const titles = [...S.vault.files.values()].map(f => f.title), parts = [], eff = plan.task.effort;
  const hx = [await historyExcerpts(), extraCtx(), await feedCtx("")].filter(Boolean).join('\n\n'), body = `Task / note:\n${splitFM(ed.value).body}\n\nVault context:\n${AI.packetText(pack)}${hx ? '\n\n' + hx : ''}`, nodes = plan.kids.length ? plan.kids : [plan.single]; let last = null;
  S.running = true; renderPlan(); CV && CV.busy(true); try {
    for (const n of nodes) {
      const r = n.route, label = `${n.item.name} → ${r.provider}/${r.model}`; out.innerHTML = `<p class="muted">Running ${esc(label)}…</p><pre style="white-space:pre-wrap"></pre>`; const pre = out.querySelector('pre');
      const go = (rt) => AI.stream(S.session, rt.provider, body, G.systemFor(n.item, titles, eff), t => { pre.textContent = t; }, { model: rt.model, maxTokens: r.reasoning.maxTokens });
      let text = await go(r), used = r;
      if (r.fallback && G.lowConfidence(text)) { out.innerHTML = `<p class="muted">Low-confidence answer; escalating to ${esc(r.fallback.provider)}/${esc(r.fallback.model)}…</p>`; text = await go(r.fallback); used = r.fallback; }
      parts.push(nodes.length > 1 ? `## ${n.item.name}\n\n${text.trim()}` : text.trim()); last = used;
    }
    S.aiOut = { text: parts.join('\n\n'), provider: last.provider, model: last.model, parent: S.cur, saved: false, dest: plan.dest, agent: plan.agent.name }; showAiOut();
    const c = AI.cfg.get(); if (plan.dest === 'inbox-ai-sync' && c.syncOn && (!c.syncFolder || S.cur.startsWith(c.syncFolder.replace(/\/$/, '') + '/'))) await aiSave();
  } catch (e) { out.innerHTML = `<p class="er" role="alert">${esc(e instanceof TypeError ? 'Bridge not reachable.' : e.message)}</p>`; } finally { S.running = false; CV && CV.busy(false); renderPlan(); }
}
function showAiOut() {
  const o = S.aiOut, out = $('#aiout'); if (!out || !o) return; const sg = AI.suggestions(o.text, S.vault);
  out.innerHTML = `<div class="card"><pre style="white-space:pre-wrap;margin:0;max-height:260px;overflow:auto">${esc(o.text)}</pre><p class="muted">Suggested: ${sg.links.map(l => `[[${esc(l)}]]`).join(' ') || 'no links'} ${sg.tags.map(t => '#' + esc(t)).join(' ')}</p>
   <button id="aicp">Copy</button> ${o.dest === 'current-note-preview' ? '' : o.saved ? '<span class="ok">Filed in vault</span>' : '<button class="pri" id="aisv">' + (o.dest === 'handoff-file' ? 'Write to _handoff/' : o.dest === 'current-note-preview' ? '' : 'File to vault') + '</button>'}</div>`;
  $('#aicp').onclick = async () => toast(await copy(o.text) ? 'Copied.' : 'Copy blocked by the browser.'); $('#aisv') && ($('#aisv').onclick = aiSave);
}
async function aiSave() {
  logEpisode({ provider: S.aiOut.provider, model: S.aiOut.model, judgeScore: 0.6, userAccepted: true });
  const o = S.aiOut, c = AI.cfg.get(), md = AI.aiNote(o.text, { model: o.model || AI.model(c, o.provider), parent: o.parent });
  if (o.dest === 'handoff-file') { const p = `_handoff/${C.safeName(o.parent.split('/').pop().replace(/\.md$/, ''))}-${Date.now()}.md`; const mt = await S.store.write(p, o.text); S.vault.put(p, o.text, mt); o.saved = true; showAiOut(); toast('Wrote ' + p); return; }
  if (c.appendToActive) { const f = S.vault.files.get(o.parent); await writeNote(o.parent, f.text.replace(/\s*$/, '') + `\n\n## AI refined prompt (${AI.model(c, o.provider)}, ${today()})\n\n${o.text.trim()}\n`); }
  else {
    const title = C.safeName(o.parent.split('/').pop().replace(/\.md$/, '')), path = `_inbox/ai-sync/${title} ${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.md`;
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
function collectUI() {
  const box = $('#collect'); if (S.state !== 'ready') { box.innerHTML = '<div class="empty">Open a vault first.<p><button id="cset" class="pri">Open Settings</button> <button id="cnotes">Back to Notes</button></p></div>'; $('#cset').onclick = () => show('settings'); $('#cnotes').onclick = () => show('notes'); return; }
  const have = new Set([...S.vault.files.values()].map(f => f.meta && f.meta.source_id).filter(Boolean));
  box.innerHTML = `<h2>📥 Collect</h2><p class="muted">You always see a preview and destination before anything is written.</p>
  <div class="card"><b>📋 Paste / Drop / Clip</b><label class="muted">Session source <select id="csource"><option value="">Infer from transcript or link</option><option value="chatgpt">ChatGPT</option><option value="gemini">Gemini</option></select></label><input id="ctitle" placeholder="Title (optional)" style="width:100%;margin:6px 0" aria-label="Title"><textarea id="ctext" placeholder="Paste text here…" style="width:100%;height:100px;background:var(--bg);border:1px solid var(--bd);border-radius:6px" aria-label="Pasted text"></textarea>
   <p style="margin:6px 0"><button id="pgo" class="pri">Preview paste</button> <label class="pill filepick" title="Markdown, text, ZIP or conversations.json">📄 Choose or drop files…<input type="file" id="cfile" multiple accept=".md,.txt,.markdown,.json,.zip" aria-label="Choose files"></label></p>
   <p style="margin:6px 0"><input id="curl" placeholder="https://… page or ChatGPT / Claude / Gemini / Grok share link" title="Chat share links become Sessions/ notes; other pages need the bridge" style="width:60%" aria-label="URL"> <button id="cgo">Clip</button> <button id="ccr" ${S.session ? '' : 'disabled'} title="Uses your local Crawl4AI server (optional) for JavaScript-heavy pages">Crawl4AI</button></p></div>
  <details class="more"><summary>More import options ▸</summary>
  <div class="card"><b>🗄 Chat history archive</b><br><span class="muted">Past conversations from ChatGPT or Claude exports (<code>conversations.json</code>, <code>projects.json</code>, or the export ZIP), Gemini Takeout activity, other JSON/Markdown threads. Filed as read-only notes in <code>_archive/&lt;provider&gt;/YYYY-MM/</code> and searchable with “Include archived chats”. Re-importing never duplicates.</span><br><br>
    <label>Treat generic files as <select id="aprov">${AC.archiveProviders.map(p => `<option>${p}</option>`).join('')}</select></label> <label><input type="checkbox" id="abr"> Include alternate ChatGPT branches</label><br><br><input type="file" id="carch" multiple accept=".json,.md,.txt,.zip" aria-label="Choose chat export files"></div>
  <div class="card" id="pullcard"></div>
  <div class="card" id="sessioncard"></div>
  <div class="card"><b>🔖 Bookmarklet</b><br><span class="muted">Drag this to your bookmarks bar. On any page, select text and click it: Nexus opens with a preview before anything is saved.</span><br><br><a id="bkm" class="pill" draggable="true">＋ Send to Nexus</a></div></details>
  <div id="cprev"></div>`;
  // Drop files anywhere on the Collect page: same path as the file picker.
  box.ondragover = e => e.preventDefault(); box.ondrop = e => { e.preventDefault(); if (e.dataTransfer?.files?.length) $('#cfile').onchange({ target: { files: e.dataTransfer.files } }); };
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
  $('#pgo').onclick = async () => { const t = $('#ctext').value, source = $('#csource').value; if (!t.trim()) return fail(new Error('Nothing to import: paste some text first.'));
    if (SC.looksLikeChat(t) || (SC.chatHost(t.trim()) && /^https?:\/\/\S+$/.test(t.trim()))) return /^https?:\/\//.test(t.trim()) ? asSession({ url: t.trim() }) : asSession({ text: t, source }); cand = [await C.fromText(($('#ctitle').value.trim() || 'Pasted ' + today()) + '.md', t)]; cskipped = []; prev(); };
  const clipWith = async (route) => { try { const u = $('#curl').value.trim(); const o = await j(route, { url: u }); const id = 'url:' + o.url; cand = [{ path: C.safeName(o.title), text: await C.withSource(`# ${o.title}\n\n${o.markdown}`, { source: 'clip:' + o.url, source_id: id }), source_id: id }]; cskipped = []; prev();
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
function settingsUI() {
  const box = $('#settings'), c = AI.cfg.get(), m = mcpCfg(), fsaOK = FsaStore.supported() && S.caps.fsa, zk = !!c.zeroKey;
  const grp = (id, title, open) => `<details class="sgrp" data-grp="${id}" ${(S.sgrp || 'vault') === id || open ? 'open' : ''}><summary>${title}</summary>`;
  const off = phone() && !S.session, gh = GH.getGh();   // phone away from the PC: one sync badge, bridge details folded away
  box.innerHTML = `<h2>⚙ Settings</h2>${off ? `<p><span class="pill">${gh && gh.repo ? 'GitHub Sync · ' + esc(gh.repo) + (S.store?.kind === 'github' && S.store.queue().length ? ' · ' + S.store.queue().length + ' queued' : ' · ok') : 'GitHub Sync · not set up'}</span></p>` : ''}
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
  <div class="card" id="agcard"></div>
  <div class="card" id="brcard"></div>
  <div class="card" id="fdcard"></div>
  <div class="card" id="skcard"></div></details>
  ${grp('adv', '🛠 Advanced')}
  <div class="card" id="hscard"></div>
  <div class="card" id="pjcard"></div>
  <div class="card" id="lpcard"></div></details>`;
  box.ontoggle = null; $$('details.sgrp', box).forEach(d => d.ontoggle = () => { if (d.open) S.sgrp = d.dataset.grp; });
  agentsCard(); S.stopBr && S.stopBr(); S.stopBr = bridgeCard($('#brcard'), { S, j, modal, toast }); historyCard($('#hscard'), { S, j, modal, toast }); projectsCard($('#pjcard'), { S, modal, toast, refresh: resync }); PU.platformCard($('#plcard'), { S, j, modal, toast, useStore, redraw: settingsUI, addNotes }); MO.motionCard($('#mocard'), { place: placeNav }); canvasInit().appearanceControls($('#apcard')); FD.connectCard($('#fdcard'), { S, j, modal, toast }); skillsCard($('#skcard'), { S, j, modal, toast, refresh: resync }); loopsCard($('#lpcard'), { S, modal, toast, refresh: resync, evolve: evolveUI, ML, LP });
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
const CMDS = [...QK.ACTIONS.map(([id, ic, label]) => [ic + ' ' + label, () => quickAction(id)]), ['＋ New note', newNote], ['📅 Daily note', () => $('#bdaily').click()], ['✎ Rename / move', () => renameFlow(false)], ['🗑 Delete note', deleteFlow], ['🕸 Graph', () => show('graph')], ['📥 Collect / import', () => show('collect')],
  ['⚙ Settings', () => show('settings')], ['✨ AI panel', () => drawer('ai')], ['🔗 Links panel', () => drawer('links')], ['☰ Outline', () => drawer('outline')], ['✅ Review sync changes', () => drawer('review')]];
async function palette() {
  await saveNow(); const items = q => { q = q.toLowerCase(); return [...CMDS.filter(c => c[0].toLowerCase().includes(q)).map(c => ({ t: c[0], f: c[1] })), ...(S.vault ? S.vault.search(q).slice(0, 8).map(r => ({ t: '📝 ' + r.f.path, f: () => { show('notes'); openNote(r.f.path); } })) : [])].slice(0, 12); };
  let list = items(''), sel = 0;
  const p = modal('<form method="dialog" class="palx"><input id="pin" placeholder="Search notes or type a command…" style="width:100%" aria-label="Search notes or commands" autofocus><div id="plist" role="listbox" style="margin-top:6px;max-height:50vh;overflow:auto"></div></form>', d => {
    const paint = () => { $('#plist', d).innerHTML = list.map((x, i) => `<button type="button" role="option" class="row ${i === sel ? 'on' : ''}" data-i="${i}">${esc(x.t)}</button>`).join('') || '<div class="muted">No match.</div>'; $$('.row', d).forEach(b => b.onclick = () => { d.dataset.i = b.dataset.i; d.close('go'); }); };
    $('#pin', d).oninput = e => { list = items(e.target.value); sel = 0; paint(); };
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
async function quickResult(title, lines, raw) {
  await modal(`<form method="dialog"><h3>${esc(title)}</h3>${lines.map(l => `<p>${esc(l)}</p>`).join('')}${raw ? `<details><summary>Details ▾</summary><pre class="cfg">${esc(raw)}</pre></details>` : ''}<p style="text-align:right"><button value="">Close</button></p></form>`);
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
      return toast('Sync needs the desktop bridge or Phone sync (Settings).');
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
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); } });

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
boot();
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#empty [data-tp]'); if (b) openNote(b.dataset.tp); });
