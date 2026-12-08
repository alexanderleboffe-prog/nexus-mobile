// Settings → App & devices: platform line, desktop vault folder (Tauri), local bridge start/stop (desktop), sync endpoint for a phone, backup import,
// and desktop-only hooks (quick-capture shortcut, tray). Everything degrades silently when the desktop API is absent.
import * as PL from './platform.js';
import * as GH from './ghstore.js';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const tauri = () => globalThis.__TAURI__ || null;
export const invoke = (cmd, args) => { const t = tauri(); if (!t || !t.core) throw new Error('Desktop app API not available here.'); return t.core.invoke(cmd, args); };

export function wireDesktop({ onCapture, onInbox }) {                       // events emitted by the Rust side (shortcut / tray)
  const t = tauri(); if (!t || !t.event) return;
  t.event.listen('quick-capture', () => onCapture()); t.event.listen('open-inbox', () => onInbox());
}

const PHONE_URL = 'https://alexanderleboffe-prog.github.io/nexus-mobile/';
export function platformCard(box, { S, j, modal, toast, useStore, redraw, addNotes }) {
  const c = S.caps, p = S.platform, sy = PL.getSync();
  const where = { 'desktop-tauri': 'Desktop app (Tauri): real files in your vault folder', 'mobile-native': 'Phone app (Tauri mobile): notes stay in app storage', 'web-pwa': 'Browser / installed web app' }[p];
  box.innerHTML = `<h3>📱 App &amp; devices</h3><p>Running as: <b>${esc(where)}</b></p>
   ${c.tauriFs ? `<p><button id="tpick">Choose vault folder…</button> <button id="tuse">Use desktop vault</button> <button id="tbr">Start local bridge</button> <button id="tbs">Stop bridge</button><br><span class="muted" id="tmsg">Files are read and written only inside the folder you choose; the bridge only listens on 127.0.0.1.</span></p>` : ''}
   <h4>Phone sync (GitHub, works with the PC off)</h4><p class="muted">Use a fine-grained token limited to your vault repo with <b>Contents: read &amp; write</b>. It stays in this device's storage only.</p>
   <input id="ghrepo" placeholder="owner/nexus-vault" value="${esc(GH.getGh()?.repo || '')}" aria-label="GitHub repo"> <input id="ghtok" type="password" placeholder="${GH.getGh() ? 'token saved (enter to replace)' : 'github_pat_…'}" autocomplete="off" aria-label="GitHub token"> <button id="ghsv" class="pri">Save &amp; use</button> <button id="ghts" ${GH.getGh() ? '' : 'disabled'}>Check sync</button> <button id="ghoff" ${GH.getGh() ? '' : 'disabled'}>Forget token</button> <button id="ghpair" title="Copy a link that opens the phone app with this repo filled in">Pair phone</button><br><span class="muted" id="ghmsg"></span>
   <h4>Sync with my desktop Nexus Vault</h4><p class="muted">${c.localBridge ? 'Optional.' : 'This phone has no local bridge.'} Point the app at a bridge on your private network (home LAN or Tailscale). Public hosts are refused; the bridge must be started with <code>--bind</code> and shows a pairing code.</p>
   <input id="syep" placeholder="http://100.x.y.z:8931 or https://pc.tailnet.ts.net" style="width:100%" value="${esc(sy ? sy.endpoint : '')}" aria-label="Sync endpoint"> <input id="sypr" placeholder="pairing code" style="width:60%" value="${esc(sy ? sy.pair : '')}" aria-label="Pairing code"> <button id="sysv">Save &amp; test</button> <button id="syoff" ${sy ? '' : 'disabled'}>Disconnect</button>
   <h4>Backup</h4><p><button id="bkimp">Import backup (.json)…</button> <span class="muted">Adds notes that are missing; never overwrites.</span><input type="file" id="bkf" accept=".json,application/json" hidden></p>`;
  const q = s => box.querySelector(s);
  if (c.tauriFs) {
    q('#tpick').onclick = async () => { try { const r = await invoke('vault_pick'); if (r) { toast('Vault folder set: ' + r, 5000); await useStore('tauri'); redraw(); } } catch (e) { toast(String(e), 6000); } };
    q('#tuse').onclick = async () => { await useStore('tauri'); redraw(); };
    q('#tbr').onclick = async () => { if (await modal(`<form method="dialog"><h3>Start the local bridge?</h3><p>Runs <code>python -I bridge_server.py --vault &lt;your vault&gt; --port 8931</code>, listening on 127.0.0.1 only.</p><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Start</button></p></form>`) !== 'go') return;
      try { q('#tmsg').textContent = await invoke('bridge_start', { confirm: true }); } catch (e) { q('#tmsg').textContent = String(e); } };
    q('#tbs').onclick = async () => { try { q('#tmsg').textContent = await invoke('bridge_stop'); } catch (e) { q('#tmsg').textContent = String(e); } };
  }
  const ghm = t => q('#ghmsg').textContent = t;
  q('#ghsv').onclick = async () => { try { const o = GH.getGh(); GH.setGh(q('#ghrepo').value.trim(), q('#ghtok').value.trim() || o?.token || ''); const r = await new GH.GithubStore().test(); if (!r.push) throw new Error('Token can read but not write ' + r.repo); ghm('Connected to ' + r.repo + (r.private ? ' (private)' : '')); await useStore('github'); redraw(); } catch (e) { ghm(e.message); } };
  q('#ghts').onclick = async () => { try { const g = new GH.GithubStore(), r = await g.test(), f = await g.flush(); ghm('OK: ' + r.repo + ' · ' + f.sent + ' sent · ' + f.left + ' queued'); } catch (e) { ghm(navigator.onLine ? e.message : 'Offline: ' + new GH.GithubStore().queue().length + ' note(s) queued'); } };
  q('#ghpair').onclick = async () => { const repo = q('#ghrepo').value.trim() || GH.getGh()?.repo || ''; if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return ghm('Type the vault repo (owner/name) first.'); const url = PHONE_URL + '#pair=' + encodeURIComponent(repo); try { await navigator.clipboard.writeText(url); ghm('Link copied. Open it on the phone, then paste your token there once. The token is never in the link.'); } catch { ghm(url); } };
  q('#ghoff').onclick = () => { GH.clearGh(); ghm('Token removed from this device.'); redraw(); };
  q('#sysv').onclick = async () => {
    try { PL.setSync(q('#syep').value.trim(), q('#sypr').value.trim()); const s = PL.getSync(); const r = await fetch(new URL('api/session', s.endpoint + '/').href, { headers: s.pair ? { 'X-Nexus-Pair': s.pair } : {} }); if (!r.ok) throw new Error('Bridge answered ' + r.status + (r.status === 403 ? ' (check the pairing code and --allow-origin)' : '')); toast('Connected. Reloading…', 2500); setTimeout(() => location.reload(), 800); }
    catch (e) { toast(e.message === 'Failed to fetch' ? 'Could not reach that bridge (is it started with --bind and --allow-origin for this app?).' : e.message, 7000); }
  };
  q('#syoff').onclick = () => { PL.setSync(''); toast('Sync endpoint removed. Reloading…'); setTimeout(() => location.reload(), 600); };
  q('#bkimp').onclick = () => q('#bkf').click();
  q('#bkf').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const r = PL.backupItems(await f.text(), new Set(S.vault.files.keys())); if (!r.items.length) return toast(`Nothing new to import (${r.skipped.length} skipped).`, 5000);
      if (await modal(`<form method="dialog"><h3>Import ${r.items.length} note(s)?</h3><p class="muted">${r.skipped.length} existing or unsafe path(s) will be skipped. Nothing is overwritten.</p><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Import</button></p></form>`) !== 'go') return;
      await addNotes(r.items); toast(`Imported ${r.items.length} note(s).`, 5000); } catch (er) { toast(er.message, 6000); }
    e.target.value = '';
  };
}

// Edge-swipe gestures for phones: swipe right on the open drawer closes it; swipe right from the left edge opens the note list.
export function swipeGestures({ closeDrawer, openList, isDrawerOpen, isNarrow }) {
  let x0 = 0, y0 = 0, t0 = 0;
  addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }, { passive: true });
  addEventListener('touchend', e => {
    if (!isNarrow() || Date.now() - t0 > 600) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = Math.abs(t.clientY - y0);
    if (dy > 40 || Math.abs(dx) < 70) return;
    if (dx > 0 && isDrawerOpen() && !e.target.closest('textarea,input,canvas,pre,table')) closeDrawer(); else if (dx > 0 && x0 < 24) openList();
  }, { passive: true });
}
