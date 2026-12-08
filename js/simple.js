// Simple shell: plain-English top bar, Library / New / Automate, and a 3-card Settings. Pure paint + wiring; all data and actions
// come from the same vault, bridge routes and Studio helpers as before (nothing here talks to a new endpoint).
import * as SU from './studio.js';
import { render, splitFM, parseFM } from './md.js';

export const trunc = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export const money = n => typeof n === 'number' ? '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
export const FILTERS = [['all', 'All'], ['note', 'Notes'], ['prompt', 'Prompts'], ['clip', 'Web Clips']];
// What a stored file is, in the words people use.
export function kindOf(f) {
  const head = String(f.text || '').slice(0, 600), t = (/^type:\s*["']?([\w-]+)/m.exec(head) || [])[1] || '';
  if (t === 'prompt' || f.path.startsWith('Prompts/')) return 'prompt';
  if (/^(clip|web|link|web-clip|article)$/.test(t) || /^source(_url)?:\s*(clip:)?https?:/m.test(head) || f.path.startsWith('Clips/')) return 'clip';
  return 'note';
}
const hidden = p => /^(_trash|_meta|_archive|_handoff|Feeds|\.)/.test(p) || p.includes('/files/');
const body = t => String(t || '').replace(/^---\n[\s\S]*?\n---\n?/, '').replace(/^# .*\n/, '');
const preview = t => trunc(body(t).replace(/```\w*/g, '').replace(/[#>*_`\[\]]/g, '').replace(/\s+/g, ' ').trim(), 120);
export const dateOf = f => { const m = /(\d{4}-\d{2}-\d{2})/.exec(f.path) || /^(?:created|updated_at):\s*(\d{4}-\d{2}-\d{2})/m.exec(String(f.text).slice(0, 600)); return m ? m[1] : (+f.mtime ? new Date(+f.mtime).toISOString().slice(0, 10) : ''); };
export function listItems(files, { q = '', kind = 'all' } = {}) {
  q = q.trim().toLowerCase(); const out = [];
  for (const f of files.values()) {
    if (hidden(f.path) || !/\.md$/i.test(f.path)) continue; const k = kindOf(f);
    if (kind !== 'all' && k !== kind) continue;
    const title = parseFM(splitFM(f.text || '').fm).title || f.title;
    const shown = { ...f, title: String(title) };
    if (q && !(shown.title.toLowerCase().includes(q) || body(f.text).toLowerCase().includes(q))) continue;
    out.push({ f: shown, k, date: dateOf(f) });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.f.title.localeCompare(b.f.title));
}
// The 4 plain-English health rows. Pure: takes bridge session, /api/services answer, broker status and the GitHub setup.
export function healthRows({ session, svc, alp, gh, tauri }) {
  const sv = svc || {}, ok = !!session, pe = alp && alp.test && alp.test.paper;
  const cloud = sv.github ? !!sv.github.ok : !!(gh && gh.repo);
  const paperOk = ok && !!pe?.ok;
  const configured = alp?.paper?.configured ?? sv.broker?.paper;
  return [
    { id: 'engine', label: 'Local Engine', ok, text: ok ? 'Ready' : 'Offline', hint: 'Runs AI, clips and the trading check on this computer.', act: ok ? 'Restart' : 'Start', canAct: !ok && !!tauri },
    { id: 'cloud', label: 'Cloud Backup', ok: cloud, text: cloud ? 'Configured' : 'Unavailable', hint: sv.github?.detail || 'Configure Cloud Backup in Settings, then sync your notes.', act: 'Sync Now', canAct: true },
    { id: 'ai', label: 'AI Assistant Link', ok: ok && !!(sv.mcp && sv.mcp.ok), text: ok && sv.mcp && sv.mcp.ok ? 'Connected' : ok ? 'Not linked' : 'Desktop only', hint: 'Lets Claude Code read and write this library.', act: 'Link Now', canAct: ok },
    { id: 'trade', label: 'Trading Account', ok: paperOk, text: paperOk ? (pe && pe.ok ? `Paper Ready — ${money(pe.equity).replace(/\.00$/, '').replace(/,000$/, 'k')}` : 'Paper Ready') : pe?.error ? 'Error' : configured ? 'Not checked' : configured === false ? 'Needs Keys' : 'Unavailable', hint: pe?.error || 'Test your paper connection in Settings. No real money.', act: 'Fix', canAct: true },
  ];
}
export const overall = rows => { const bad = rows.filter(r => !r.ok).length; return bad ? { ok: false, text: `${bad} Item${bad > 1 ? 's' : ''} Need${bad > 1 ? '' : 's'} Attention` } : { ok: true, text: 'Everything Ready' }; };
export const ARENA_STEPS = ['Drafting', 'Critiquing', 'Refining', 'Winner'];
const STEP = { Idle: -1, Matching: 0, Pulling: 0, Attacking: 1, Defending: 2, Judging: 3, Staged: 4 };
export const trackerHTML = (cur, esc = s => s) => { const i = STEP[cur] ?? -1; return `<ol class="atrack" aria-label="Progress">${ARENA_STEPS.map((t, k) => `<li class="${i > k || i === 4 ? 'done' : i === k ? 'on' : ''}">${esc(t)}</li>`).join('')}</ol>`; };
export const signalLines = sa => !sa ? ['No paper check yet. Press “Run Paper Check” to see what the agent would do.']
  : [`Checked ${new Date(sa.run_at).toLocaleString()} on the practice account.`, `Market mood: ${sa.regime || 'unknown'}.`,
    ...(sa.orders && sa.orders.length ? sa.orders.map(o => `${o.side === 'buy' ? 'Practice buy' : 'Practice sell'} ${o.symbol} ($${o.notional}) — ${o.status}.`) : ['No practice trades: the safety checks did not all pass.'])];

export function create(h) {
  const { S, $, $$, esc } = h; const L = S.lib = S.lib || { q: '', kind: 'all', sel: new Set(), open: null, nkind: null };
  const attr = (s, n) => esc(trunc(s, n));
  const sx = () => h.SX;

  // ---------- top bar ----------
  const rows = () => healthRows({ session: S.session, svc: S.svc, alp: S.alp, gh: h.gh(), tauri: !!(S.caps && S.caps.tauriFs) });
  function paintBar() {
    const r = rows(), o = overall(r), p = $('#stpill'); if (!p) return;
    p.className = 'stpill ' + (o.ok ? 'ok' : 'warn'); p.innerHTML = `<i></i><span>${esc(o.text)}</span>`; p.title = o.ok ? 'Everything is ready. Click for details.' : 'Click to see what needs attention.';
    const n = (S.vault && S.vault.files) ? listItems(S.vault.files).length : 0; S.itemCount = n;
    $$('#top [data-v]').forEach(b => { const on = b.dataset.v === S.view || (b.dataset.v === 'auto' && S.view === 'chart'); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  }
  function healthDialog() {
    const r = rows();
    h.modal(`<form method="dialog" class="health"><h3>${esc(overall(r).text)}</h3>${r.map(x => `<div class="hrow"><span class="hdot ${x.ok ? 'ok' : 'warn'}"></span><span class="hl"><b title="${esc(x.label)}">${esc(x.label)}</b><small title="${esc(x.hint)}">${esc(trunc(x.hint, 60))}</small></span><span class="hs" title="${esc(x.text)}">${esc(trunc(x.text, 22))}</span>${x.ok && x.id !== 'cloud' ? '<span></span>' : `<button type="button" class="${x.ok ? '' : 'pri'}" data-fix="${x.id}" ${x.canAct ? '' : 'disabled'}>${esc(x.ok ? 'Sync' : x.act)}</button>`}</div>`).join('')}<p style="text-align:right"><button value="">Close</button></p></form>`, d => {
      d.onclick = async e => { const b = e.target.closest('[data-fix]'); if (!b) return; await fix(b.dataset.fix); d.close(); };
    });
  }
  async function fix(id) {
    if (id === 'engine') return h.startBridge();
    if (id === 'cloud') { await h.quick('sync'); await h.loadServices(); paintBar(); return; }
    if (id === 'ai') { h.show('settings'); return; }
    if (id === 'trade') { S.sgrp = 'ai'; h.show('settings'); return; }
  }
  function wireBar() {
    $('#stpill').onclick = healthDialog;
    $$('#top [data-v]').forEach(b => b.onclick = () => h.show(b.dataset.v));
    $('#topsync').onclick = async () => { try { await h.refreshAll(); } catch (e) { h.toast(e.message || 'Sync failed', 5000); } paintBar(); };
    document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !['universe', 'notes', 'graph'].includes(S.view)) { e.preventDefault(); h.show('lib'); setTimeout(() => $('#lq') && $('#lq').focus(), 30); } });
    paintBar();
  }

  // ---------- Library ----------
  const rowHTML = ({ f, k, date }) => `<li class="lrow${L.open === f.path ? ' on' : ''}" data-lp="${esc(f.path)}"><input type="checkbox" class="lck" data-ck="${esc(f.path)}" ${L.sel.has(f.path) ? 'checked' : ''} aria-label="Select ${esc(trunc(f.title, 40))}"><button type="button" class="lopen" data-open="${esc(f.path)}" title="${esc(f.title)}"><span class="lt">${esc(trunc(f.title, 60))}</span><span class="lm"><em class="kd ${k}">${k === 'clip' ? 'Web Clip' : k === 'prompt' ? 'Prompt' : 'Note'}</em> ${esc(f.when || date)}</span><span class="lp">${esc(preview(f.text))}</span></button></li>`;
  function libHTML() {
    const total = S.vault ? listItems(S.vault.files).length : 0;
    return `<div class="lib"><section class="lcol" aria-label="Find anything"><div class="lsearch"><input id="lq" type="search" value="${esc(L.q)}" placeholder="Search ${total} items…" aria-label="Search your library"><kbd>Ctrl K</kbd></div>
      <div class="ftabs" role="tablist">${FILTERS.map(([v, l]) => `<button type="button" role="tab" class="${L.kind === v ? 'on' : ''}" aria-selected="${L.kind === v}" data-fk="${v}">${l}</button>`).join('')}</div><button type="button" id="lchart" class="lchart" title="Chart Read: price history, indicators and the Crawler Log from your saved market feeds">Chart Read ▸</button><ul id="llist" class="llist"></ul></section>
      <section class="rcol" id="lread" aria-label="Reader"></section><div id="lbar" class="lbar" hidden></div></div>`;
  }
  function paintList() {
    const ul = $('#llist'); if (!ul) return; const items = S.vault ? listItems(S.vault.files, L) : [], shown = items.slice(0, 300);
    ul.innerHTML = shown.map(rowHTML).join('') || `<li class="lempty">${S.state === 'ready' ? 'Nothing matches. Try a shorter search, or add something in New.' : 'Opening your library…'}</li>`;
    if (items.length > shown.length) ul.insertAdjacentHTML('beforeend', `<li class="lempty">Showing the first ${shown.length} of ${items.length}. Search to narrow down.</li>`);
    paintSel();
  }
  function paintSel() {
    const b = $('#lbar'); if (!b) return; const n = L.sel.size; b.hidden = n < 2;
    b.innerHTML = n >= 2 ? `<button type="button" class="pri" id="lcomb">Combine ${n} Items into Master Prompt</button><button type="button" id="lclr" aria-label="Clear selection">Clear</button>` : '';
  }
  function paintReader() {
    const box = $('#lread'); if (!box) return; const f = L.open && S.vault && S.vault.files.get(L.open);
    if (!f) { box.innerHTML = '<div class="rempty"><h3>Pick something to read</h3><p class="muted">Your notes, prompts and web clips open here, one at a time, with nothing else on screen.</p></div>'; return; }
    const k = kindOf(f); box.innerHTML = `<header class="rhead"><button type="button" class="back" data-ra="back" aria-label="Back to list">←</button><h2 title="${esc(f.title)}">${esc(trunc(f.title, 80))}</h2><div class="rbtns"><button type="button" class="pri" data-ra="copy">Copy</button>${k === 'prompt' ? '<button type="button" data-ra="improve">Improve Prompt</button>' : ''}<button type="button" data-ra="send">Send to AI</button><span class="more"><button type="button" data-ra="more" aria-haspopup="menu">More ▾</button><div class="menu" id="rmenu" role="menu" hidden><button type="button" role="menuitem" data-ra="arena">Run Arena</button><button type="button" role="menuitem" data-ra="export">Export</button><button type="button" role="menuitem" data-ra="edit">Open in editor</button><button type="button" role="menuitem" class="dng" data-ra="del">Delete</button></div></span></div></header>
      <p class="muted rsub" title="${esc(f.path)}">${esc(trunc(f.path, 70))} · ${esc(dateOf(f))}</p><article class="rbody">${render(body(f.text), { resolve: n => S.vault.resolve(n) })}</article>`;
  }
  const promptOf = f => kindOf(f) === 'prompt' ? SU.extractPrompt(f.text) : body(f.text).trim();
  async function readerAct(a) {
    const f = L.open && S.vault.files.get(L.open); if (!f) return; const t = promptOf(f), m = $('#rmenu');
    if (a === 'back') { $('#lib .lib').classList.remove('reading'); return; }
    if (a === 'more') { m.hidden = !m.hidden; return; } if (m) m.hidden = true;
    if (a === 'copy') return h.toast(await h.copy(t) ? 'Copied.' : 'Copy blocked by the browser.');
    if (a === 'improve') return sx().refineUI(t, { title: f.title + ' (improved)' });
    if (a === 'send') return h.sendToAI(t);
    if (a === 'arena') { S.autoPick = f.path; return h.show('auto'); }
    if (a === 'edit') { h.openNote(f.path); return; }
    if (a === 'export') { const blob = new Blob([f.text], { type: 'text/markdown' }), u = URL.createObjectURL(blob), el = document.createElement('a'); el.href = u; el.download = f.path.split('/').pop(); el.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); return; }
    if (a === 'del') { if (!await h.confirm('Delete this item?', `<p>“${esc(trunc(f.title, 80))}” moves to the trash folder in your library. You can restore it from there.</p>`, 'Delete', true)) return; try { await h.trash(f.path); L.open = null; L.sel.delete(f.path); paintList(); paintReader(); h.toast('Moved to trash.'); } catch (e) { h.toast(e.message, 6000); } }
  }
  function libUI() {
    const box = $('#lib'); if (!box) return; box.innerHTML = libHTML(); paintList(); paintReader();
    let tm; $('#lq').oninput = e => { L.q = e.target.value; clearTimeout(tm); tm = setTimeout(paintList, 120); };
    box.onclick = async e => {
      const t = e.target, fk = t.closest('[data-fk]'), op = t.closest('[data-open]'), ra = t.closest('[data-ra]');
      if (fk) { L.kind = fk.dataset.fk; $$('.ftabs button', box).forEach(b => { const on = b.dataset.fk === L.kind; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); return paintList(); }
      if (op) { L.open = op.dataset.open; $$('.lrow', box).forEach(r => r.classList.toggle('on', r.dataset.lp === L.open)); paintReader(); $('.lib', box).classList.add('reading'); return; }
      if (ra) return readerAct(ra.dataset.ra);
      if (t.closest('#lchart')) return h.show('chart');
      if (t.closest('#lclr')) { L.sel.clear(); return paintList(); }
      if (t.closest('#lcomb')) { S.tray = [...L.sel]; return sx().mergeUI('prompt'); }
    };
    box.onchange = e => { const c = e.target.closest('[data-ck]'); if (!c) return; c.checked ? L.sel.add(c.dataset.ck) : L.sel.delete(c.dataset.ck); paintSel(); };
  }

  // ---------- New: one smart box ----------
  const KLAB = { clip: 'Web Clip', prompt: 'Prompt', note: 'Note' };
  const kindFor = text => { const k = SU.detectKind(text); return k === 'url' ? 'clip' : k === 'prompt' ? 'prompt' : 'note'; };
  function newUI() {
    const box = $('#newbox'); if (!box) return;
    box.innerHTML = `<div class="newwrap"><h2>What would you like to save?</h2><textarea id="ntext" rows="7" placeholder="Paste a web link, write a note, or draft a prompt…" aria-label="Paste a web link, write a note, or draft a prompt"></textarea>
      <p class="saving" id="nsave" aria-live="polite"></p><div class="nbtns"><button type="button" class="pri big" id="nsv">Save to Library</button><button type="button" class="big" id="nai">Improve with AI</button></div></div>`;
    const t = $('#ntext'), pill = $('#nsave'); let manual = null;
    const cur = () => manual || kindFor(t.value);
    const paint = () => { pill.innerHTML = t.value.trim() ? `Saving as: <button type="button" class="kpill" id="nk" title="Click to change what this is">${KLAB[cur()]} ▾</button>` : ''; };
    t.oninput = () => { if (!t.value.trim()) manual = null; paint(); };
    pill.onclick = e => { if (!e.target.closest('#nk')) return; const o = ['note', 'prompt', 'clip']; manual = o[(o.indexOf(cur()) + 1) % 3]; paint(); };
    $('#nsv').onclick = async () => {
      const text = t.value.trim(); if (!text) return h.toast('Type or paste something first.'); const k = cur();
      try {
        if (k === 'clip') { const r = await h.clipUrl(text); h.toast(r || 'Web clip saved.', 4000); }
        else { const p = await sx().saveDoc(SU.buildItem(k, text)); h.toast('Saved to your Library.', 3500); L.open = p; }
        t.value = ''; manual = null; paint(); S.itemCount = null; paintBar();
      } catch (e) { h.toast(e.message || 'Could not save.', 6000); }
    };
    $('#nai').onclick = () => { const text = t.value.trim(); if (!text) return h.toast('Type or paste something first.'); if (cur() === 'clip') return h.toast('Save the link first, then improve the clip from your Library.'); sx().refineUI(text, { onSaved: () => { t.value = ''; paint(); } }); };
    paint();
  }

  // ---------- Automate ----------
  async function stockData() {
    let sa = null; try { sa = JSON.parse(await S.store.read('Feeds/bot_signals_latest.json')).stock_agent; } catch { /* none yet */ } return sa;
  }
  async function autoUI() {
    const box = $('#autobox'); if (!box) return; const prompts = S.vault ? listItems(S.vault.files, { kind: 'prompt' }) : [];
    if (S.autoPick && !prompts.find(p => p.f.path === S.autoPick) && S.vault && S.vault.files.get(S.autoPick)) prompts.unshift({ f: S.vault.files.get(S.autoPick) });
    const pick = S.autoPick || (prompts[0] && prompts[0].f.path) || '';
    box.innerHTML = `<div class="acards"><section class="acard" id="arenacard"><h3>Prompt Arena</h3><p class="muted">Several answers compete. The best one wins.</p>
      <label class="sel">Pick a saved prompt<select id="apick" aria-label="Saved prompt">${prompts.length ? prompts.map(p => `<option value="${esc(p.f.path)}" ${p.f.path === pick ? 'selected' : ''} title="${esc(p.f.title)}">${esc(trunc(p.f.title, 48))}</option>`).join('') : '<option value="">No saved prompts yet</option>'}</select></label>
      <button type="button" class="pri big" id="ago" ${prompts.length ? '' : 'disabled'}>Find Best Answer</button><div id="atrk">${trackerHTML('Idle', esc)}</div><div id="awin" aria-live="polite"></div></section>
      <section class="acard" id="evocard"><h3>🧬 Improve a Prompt</h3><ol class="steps muted"><li>Pick a saved prompt above.</li><li>Press <b>Evolve</b>: the AI writes a few better versions and scores each one.</li><li>The best versions are saved as new notes for you to read. Your original never changes.</li></ol><button type="button" class="pri big" id="aevo" ${prompts.length ? '' : 'disabled'}>Evolve This Prompt</button><button type="button" class="big" id="aloop" title="Learning log, pinned-note checks and staged upgrades">Learning &amp; Checks</button><p class="muted">Learning &amp; Checks shows how past runs scored and lets you pin notes so a change that breaks their links or tags is caught. Nothing is applied without your OK.</p></section>
      <section class="acard" id="stockcard2"><h3>Stock Agent <span class="uchip ok mode paper" title="Practice account only. No real money.">PAPER MODE</span></h3><div class="bal"><div><small>Paper Balance</small><b id="abal">—</b></div><div><small>Buying Power</small><b id="abp">—</b></div></div>
      <button type="button" class="pri big" id="astock" data-quick-run>Run Paper Check</button><button type="button" class="big" id="achart" title="Chart Read: price history, indicators and the Crawler Log from your saved market feeds">Chart Read</button><p id="account-status" class="muted" role="status">Checking paper account…</p><h4>Recent signals</h4><ul id="afeed" class="afeed"><li class="muted">Loading…</li></ul></section></div>`;
    $('#apick').onchange = e => { S.autoPick = e.target.value; }; $('#aevo').onclick = () => h.evolveNote($('#apick').value); $('#aloop').onclick = () => h.openLoops();
    $('#ago').onclick = async () => {
      const path = $('#apick').value; if (!path) return; S.autoPick = path; const trk = $('#atrk'), win = $('#awin'); win.innerHTML = ''; trk.innerHTML = trackerHTML('Matching', esc); $('#ago').disabled = true;
      try {
        const r = await sx().runOn(sx().itemsOf([path]), 'arena', { onStage: tk => { trk.innerHTML = trackerHTML(tk, esc); } });
        trk.innerHTML = trackerHTML('Staged', esc);
        win.innerHTML = r.status === 'done' ? `<div class="winner"><h4>Winning answer</h4><pre>${esc(r.text)}</pre><p><button type="button" id="wcp">Copy</button> <span class="muted" title="${esc(r.path)}">Saved to ${esc(trunc(r.path, 40))}</span></p></div>`
          : `<div class="winner"><h4>Ready for your AI</h4><p>No AI is connected to run this here, so the Arena prompt was ${r.copied ? 'copied' : 'prepared'} for ${esc(r.target.label)}. Paste it there.</p></div>`;
        const w = $('#wcp'); if (w) w.onclick = async () => h.toast(await h.copy(r.text) ? 'Copied.' : 'Copy blocked.');
      } catch (e) { trk.innerHTML = trackerHTML('Idle', esc); win.innerHTML = `<p class="er">${esc(e.message || 'The Arena could not run.')}</p>`; }
      $('#ago').disabled = false;
    };
    $('#astock').onclick = async () => { await h.quick('stock'); paintStock(); };
    $('#achart').onclick = () => h.show('chart');
    paintStock();
  }
  async function paintStock() {
    const sa = await stockData(), f = $('#afeed'); if (f) f.innerHTML = signalLines(sa).map(l => `<li>${esc(l)}</li>`).join('');
    try { if (S.session) { S.alp = { ...(S.alp || {}), ...(await h.j('/api/alpaca/status', {})) }; if (S.alp.paper.configured) { S.alp.test = await h.j('/api/alpaca/test', {}); S.alp.testAt = Date.now(); } } } catch (e) { S.alp = { ...(S.alp || {}), test: { paper: { ok: false, error: e.message || 'Account request failed' } } }; }
    const p = S.alp && S.alp.test && S.alp.test.paper; if ($('#abal')) { $('#abal').textContent = p && p.ok ? money(p.equity) : '—'; $('#abp').textContent = p && p.ok ? money(p.buying_power) : '—'; }
    const msg = $('#account-status'); if (msg) msg.textContent = p?.ok ? 'Paper account checked.' : 'Unavailable: ' + (p?.error || 'Test your paper connection in Settings.');
    paintBar();
  }

  // ---------- Settings: 3 simple cards ----------
  function settingsHTML() {
    const r = rows(), c = h.AI.cfg.get(), provs = Object.entries(h.AI.PROVIDERS).filter(([k]) => k !== 'ollama'), model = (k) => (c.models && c.models[k]) || h.AI.PROVIDERS[k].model, pk = S.alp && S.alp.paper, lk = S.alp && S.alp.live;
    const fast = c.fastProvider || 'gemini', def = c.defaultProvider || 'anthropic';
    const opt = (cur) => provs.map(([k, p]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(p.label)} — ${esc(trunc(model(k), 28))}</option>`).join('');
    return `<h2>Settings</h2>
    <section class="card"><h3>1. Connections &amp; Backup</h3>${r.map(x => `<div class="hrow"><span class="hdot ${x.ok ? 'ok' : 'warn'}"></span><span class="hl"><b title="${esc(x.label)}">${esc(x.label)}</b><small title="${esc(x.hint)}">${esc(trunc(x.hint, 56))}</small></span><span class="hs" title="${esc(x.text)}">${esc(trunc(x.text, 24))}</span><button type="button" data-fix="${x.id}" class="${x.ok ? '' : 'pri'}" ${x.canAct || x.id === 'cloud' || x.id === 'trade' ? '' : 'disabled'}>${esc(x.id === 'cloud' ? 'Sync Now' : x.ok ? 'Check' : x.act)}</button></div>`).join('')}</section>
    <section class="card"><h3>2. AI Models</h3><label class="sel">Default Model<select id="mdef" aria-label="Default model">${opt(def)}</select></label><label class="sel">Fast Model<select id="mfast" aria-label="Fast model">${opt(fast)}</select></label><p class="muted">Cloud models only. Local Ollama is used only if you pick it under Advanced.</p></section>
    <section class="card"><h3>3. Trading Keys</h3><div class="hrow"><span class="hdot ${pk && pk.configured ? 'ok' : 'warn'}"></span><span class="hl"><b>Paper</b><small>Practice money</small></span><span class="hs" title="${esc(pk && pk.key || '')}">${pk && pk.configured ? esc(trunc(pk.key, 14)) + ' — Saved' : 'No keys'}</span></div>
      <div class="hrow"><span class="hdot ${lk && lk.configured ? 'lock' : 'warn'}"></span><span class="hl"><b>Live</b><small>Real money</small></span><span class="hs" title="${esc(lk && lk.key || '')}">${lk && lk.configured ? esc(trunc(lk.key, 14)) + ' — Locked' : 'No keys'}</span></div>
      <p><button type="button" id="ktest">Test Connections</button> <label class="lockbox" title="Live execution is unavailable in this workspace."><input type="checkbox" checked disabled> Paper Mode Only</label></p><p id="kout" class="muted" aria-live="polite"></p></section>
    <details class="card adv" id="advbox"><summary>Advanced</summary><p class="muted">Add or change keys, bridge, skills, history and the classic workspace.</p><p><button type="button" data-classic="universe">Classic Explore</button> <button type="button" data-classic="notes">Notes editor</button> <button type="button" data-classic="graph">Graph</button> <button type="button" data-classic="collect">Classic Capture</button> <button type="button" data-classic="run">Classic Run</button></p><div id="settings"></div></details>`;
  }
  function settingsUI(fresh = false) {   // fresh = a new visit: rebuild the classic cards too; a repaint inside one visit keeps them
    const box = $('#simpleset'); if (!box) return; const keep = fresh ? null : $('#settings');   // classic cards keep their state across repaints of the 3 simple cards
    box.innerHTML = settingsHTML();
    const c = () => h.AI.cfg.get(), save = (k, v) => h.AI.cfg.set({ ...c(), [k]: v });
    $('#mdef').onchange = e => save('defaultProvider', e.target.value); $('#mfast').onchange = e => save('fastProvider', e.target.value);
    $('#ktest').onclick = async () => { const o = $('#kout'); o.textContent = 'Testing…'; try { const t = await h.j('/api/alpaca/test', {}); S.alp = { ...(S.alp || {}), test: t }; o.textContent = `Paper: ${t.paper.ok ? 'Connected (' + money(t.paper.equity) + ')' : t.paper.error || 'not connected'} · Live: ${t.live.ok ? 'Connected, locked' : t.live.configured ? t.live.error || 'not connected' : 'no keys'}`; paintBar(); } catch (e) { o.textContent = e.message || 'Could not reach the Local Engine.'; } };
    box.onclick = async e => { const f = e.target.closest('[data-fix]'), cl = e.target.closest('[data-classic]'); if (f) { await fix(f.dataset.fix); await h.loadServices(); if (S.view === 'settings') settingsUI(); paintBar(); } if (cl) h.show(cl.dataset.classic); };
    const adv = $('#advbox'); if (keep && keep.children.length) $('#settings').replaceWith(keep); else h.classicSettings();   // classic cards live inside Advanced (collapsed, but always present for deep links and tests)
    adv.open = !!S.advOpen || S.sgrp === 'ai'; adv.ontoggle = () => { S.advOpen = adv.open; };
  }
  return { wireBar, paintBar, libUI, newUI, autoUI, settingsUI, paintList, paintReader, healthDialog };
}
