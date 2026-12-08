import * as PJ from './projects.js';
import * as R from './refs.js';
import * as SK from './skills.js';
import * as C from './collect.js'; import * as SC from './sesscap.js';
import { sparkSVG, gaugeHTML } from './motion.js'; import { stripHTML } from './telemetry.js';
// Settings panel for bridge-backed tools: scoped status (polled only while visible, ETag/304), Ollama models, CLI detection + MCP registration, Crawl4AI health.
// Nothing here runs a command without a confirmation dialog that shows the exact command first.
import { api } from './store.js'; import { readJson } from './net.js';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function bridgeCard(box, { S, j, modal, toast }) {
  if (!S.session) { box.innerHTML = '<h3>🛰 Bridge tools</h3><p class="muted">Start <code>bridge_server.py</code> to see status, local models and CLI registration.</p>'; return () => {}; }
  box.innerHTML = `<h3>🛰 Bridge tools</h3><div id="bst" class="muted" aria-live="polite">Loading status…</div>
   <h4>Local models (Ollama)</h4><div id="bol" class="muted">…</div>
   <h4>AI command-line tools</h4><p class="muted">One click registers this vault as an MCP server. You see the exact command first and confirm it.</p><div id="bcli" class="muted">…</div><div id="bcfg"></div>`;
  configHelpers(box.querySelector('#bcfg'), { j, modal, toast });
  const q = s => box.querySelector(s); let etag = '', stop = false;
  const hdr = () => ({ 'X-Nexus-Token': S.session.token });
  async function status() {
    if (stop || !box.isConnected || document.hidden) return;               // poll only while this panel is on screen and the tab is visible
    try {
      const r = await fetch(api('/api/status?scope=' + encodeURIComponent(S.session.scope)), { headers: { ...hdr(), ...(etag ? { 'If-None-Match': etag } : {}) }, cache: 'no-store' });
      if (r.status === 304) return; if (!r.ok) throw 0; etag = r.headers.get('ETag') || ''; const s = await readJson(r);
      q('#bst').innerHTML = `<span class="dot ok"></span>Bridge ok · ${s.index.notes} notes · inbox pending <b>${s.inbox.pending}</b> · requests ${s.concurrency.active}/${s.concurrency.cap} · index manifest ${s.index.manifest ? 'present' : 'not written'}<br>` +
        `<span class="dot ${s.ollama ? 'ok' : 'bad'}"></span>Ollama ${s.ollama ? 'online' : 'offline'} · <span class="dot ${s.crawl4ai ? 'ok' : 'bad'}"></span>Crawl4AI ${s.crawl4ai ? 'online' : 'offline (optional)'} <span class="muted">· local only, no telemetry leaves this machine</span>`;
    } catch { q('#bst') && (q('#bst').innerHTML = '<span class="dot bad"></span>Status unavailable.'); }
  }
  (async () => {
    try { const o = await j('/api/ollama/models'); q('#bol').innerHTML = o.offline ? 'Ollama is not running (optional: install from ollama.com, then <code>ollama pull llama3.2</code>).' : (o.models.length ? o.models.map(m => `<span class="pill">${esc(m.name || m)}</span>`).join(' ') : 'Running, but no models installed yet.'); } catch { q('#bol').textContent = 'Could not read models.'; }
    try {
      const cli = await j('/api/cli');
      q('#bcli').innerHTML = Object.entries(cli).map(([n, ok]) => `<div style="margin:4px 0"><span class="dot ${ok ? 'ok' : 'bad'}"></span><b>${esc(n)}</b> ${ok ? '<button data-reg="' + esc(n) + '">Register vault MCP…</button>' : '<span class="muted">not found on PATH</span>'}</div>`).join('');
      box.querySelectorAll('[data-reg]').forEach(b => b.onclick = async () => {
        try {
          const p = await j('/api/mcp/preview?tool=' + encodeURIComponent(b.dataset.reg));
          const v = await modal(`<form method="dialog"><h3>Register with ${esc(b.dataset.reg)}</h3><p>This will run exactly:</p><pre class="cfg">${esc(p.display)}</pre><p class="muted">It adds a server named “nexus-vault” to that tool’s own config, pointing at this vault. Remove it later with the tool’s <code>mcp remove</code> command.</p><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Run it</button></p></form>`);
          if (v !== 'go') return; const o = await j('/api/mcp/register', { tool: b.dataset.reg, confirm: true });
          await modal(`<form method="dialog"><h3>${o.code === 0 ? 'Registered' : 'Command failed (exit ' + o.code + ')'}</h3><pre class="cfg">${esc((o.stdout + o.stderr).slice(-1500) || '(no output)')}</pre><button>Close</button></form>`);
        } catch (e) { toast(e.message, 6000); }
      });
    } catch { q('#bcli').textContent = 'Could not detect CLIs.'; }
  })();
  status(); const t = setInterval(status, 5000); document.addEventListener('visibilitychange', status);
  return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', status); };
}

// ---- MCP config files (Claude Desktop / Codex / Gemini) and native messaging: always preview first, then an explicit confirm.
export function configHelpers(box, { j, modal, toast }) {
  box.innerHTML = `<h4>Desktop &amp; CLI config files</h4><p class="muted">Lets Claude Desktop, Codex CLI and Gemini CLI (logged in with your own account) read, search and write this vault. You see the exact change; an existing file is backed up first.</p>
   <div id="cfgbtn"></div><h4>Browser extension: native messaging (optional)</h4><p class="muted">Lets the companion extension send captured chats straight to the vault without the local web port. Paste the extension's id from <code>chrome://extensions</code>.</p>
   <input id="nmid" placeholder="extension id (32 letters a–p)" style="width:60%" aria-label="Extension id"> <button id="nmgo">Preview…</button>`;
  const NAMES = { desktop: 'Claude Desktop', codex: 'Codex CLI', gemini: 'Gemini CLI' };
  box.querySelector('#cfgbtn').innerHTML = Object.entries(NAMES).map(([k, n]) => `<button data-cfg="${k}">${n}…</button>`).join(' ');
  box.querySelectorAll('[data-cfg]').forEach(b => b.onclick = async () => {
    try {
      const p = await j('/api/mcp/config/preview?tool=' + b.dataset.cfg), can = p.action === 'add' || p.action === 'update';
      const v = await modal(`<form method="dialog"><h3>${esc(NAMES[b.dataset.cfg])}</h3><p>File: <code>${esc(p.path)}</code> ${p.exists ? '(exists, will be backed up)' : '(will be created)'}</p>
        ${p.action === 'refuse' ? `<p class="er">Not changed: ${esc(p.reason)}</p>` : p.action === 'unchanged' ? '<p class="ok">Already configured.</p>' : `<p>This will ${p.action === 'update' ? 'update' : 'add'}:</p><pre class="cfg">${esc(p.shown)}</pre>`}
        <p class="muted">Restart the app afterwards so it picks the server up.</p><p style="text-align:right"><button value="">Close</button> ${can ? '<button value="go" class="pri">Write it</button>' : ''}</p></form>`);
      if (v !== 'go') return; const o = await j('/api/mcp/config/write', { tool: b.dataset.cfg, confirm: true }); toast(o.written ? 'Written.' + (o.backup ? ' Backup: ' + o.backup : '') : 'Nothing changed.', 7000);
    } catch (e) { toast(e.message, 6000); }
  });
  box.querySelector('#nmgo').onclick = async () => {
    try {
      const id = box.querySelector('#nmid').value.trim(), p = await j('/api/native/preview?ext=' + encodeURIComponent(id));
      const v = await modal(`<form method="dialog"><h3>Native messaging host</h3><p>${esc(p.note)}</p><p>Files:</p><pre class="cfg">${esc(p.manifest_path)}\n${esc(p.launcher_path)}</pre>${p.registry.length ? `<p>Registry (current user only):</p><pre class="cfg">${p.registry.map(esc).join('\n')}</pre>` : ''}<p>Allowed extension: <code>${esc(p.manifest.allowed_origins[0])}</code></p><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Install</button></p></form>`);
      if (v !== 'go') return; await j('/api/native/install', { ext: id, confirm: true }); toast('Installed. Reload the extension and enable “native messaging” in its popup.', 8000);
    } catch (e) { toast(e.message, 6000); }
  };
}

// ---- History & Sessions: opt-in CLI session indexing + archive index status
export function historyCard(box, { S, j, modal, toast }) {
  if (!S.session) { box.innerHTML = '<h3>🗄 History &amp; sessions</h3><p class="muted">Needs the bridge. Archived chats imported in Collect are still searchable without it.</p>'; return; }
  const NAMES = { claude: 'Claude Code', codex: 'Codex CLI', gemini: 'Gemini CLI' };
  const paint = async () => {
    const h = await j('/api/history/status').catch(() => null); if (!h) { box.textContent = 'History status unavailable.'; return; }
    box.innerHTML = `<h3>🗄 History &amp; sessions</h3><p class="muted">Opt in per tool. Only the one folder shown is read, nothing is changed there, and secrets (API keys, tokens, <code>.env</code> values) are removed before a digest is written to <code>_archive/cli-sessions/</code> in your vault.</p>` +
      Object.entries(NAMES).map(([k, n]) => `<div style="margin:6px 0"><label><input type="checkbox" data-hs="${k}" ${h.config[k] ? 'checked' : ''} ${h.roots[k].exists ? '' : 'disabled'}> <b>${n}</b></label> <code>${esc(h.roots[k].path)}</code> ${h.roots[k].exists ? '' : '<span class="muted">(not found)</span>'} ${h.config[k] ? `<button data-run="${k}">Index now</button>` : ''}</div>`).join('') +
      `<p class="muted">Archive index: ${h.docs} document(s) · ${h.fts ? 'SQLite FTS5 search' : 'plain-text scan (this Python has no FTS5)'} <button id="hsre">Rebuild index</button></p><div id="hsout" class="muted" aria-live="polite"></div>`;
    box.querySelectorAll('[data-hs]').forEach(c => c.onchange = async () => {
      const k = c.dataset.hs, on = c.checked;
      if (on) { const v = await modal(`<form method="dialog"><h3>Allow reading ${NAMES[k]} sessions?</h3><p>The bridge will read <code>${esc(h.roots[k].path)}</code> (that folder only, read-only) and write short digests into <code>_archive/cli-sessions/${k}/</code> in your vault. Secrets are redacted first. You can turn this off any time.</p><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Allow</button></p></form>`); if (v !== 'go') { c.checked = false; return; } }
      try { await j('/api/history/config', { tool: k, enabled: on, confirm: true }); } catch (e) { toast(e.message); } paint();
    });
    box.querySelectorAll('[data-run]').forEach(b => b.onclick = async () => {
      b.disabled = true; box.querySelector('#hsout').textContent = 'Indexing…';
      try { const o = await j('/api/history/harvest', { tool: b.dataset.run, confirm: true }), s = o.stats; document.dispatchEvent(new CustomEvent('nx-log', { detail: { kind: 'sync', text: 'harvest ' + b.dataset.run + ': ' + s.written + ' written, ' + s.errors + ' errors' } })); box.querySelector('#hsout').textContent = `Scanned ${s.files} session file(s): ${s.written} written, ${s.unchanged} unchanged, ${s.empty} empty, ${s.errors} unreadable${s.truncated ? ', ' + s.truncated + ' oversized (first part read)' : ''}; ${s.redactions} secret(s) redacted.`; S.vault && S.vault.load && await S.vault.load(); } catch (e) { box.querySelector('#hsout').textContent = e.message; } b.disabled = false;
    });
    box.querySelector('#hsre').onclick = async () => { const o = await j('/api/history/reindex', {}).catch(e => ({ docs: e.message })); toast('Indexed ' + o.docs + ' document(s).'); paint(); };
  };
  paint();
}

// ---- Projects: blueprint map (_meta/project-map.json), canonical trees, normalize preview. Every write/move is previewed and confirmed; deletes go to _trash/.
export function projectsCard(box, { S, modal, toast, refresh }) {
  const readMap = async () => { try { return PJ.parseMap(await S.store.read(PJ.MAP_PATH)); } catch { return PJ.emptyMap(); } };
  const save = m => S.store.write(PJ.MAP_PATH, JSON.stringify(m, null, 2));
  const okAbs = p => /^([A-Za-z]:[\/]|\/)/.test(p) && !/(^|[\/])\.\.([\/]|$)/.test(p) && !p.includes('\0') && p.length < 300;
  const paint = async () => {
    const m = await readMap(), slugs = Object.keys(m.projects);
    box.innerHTML = `<h3>📁 Projects</h3><p class="muted">Where each project lives and how it is built (<code>${PJ.MAP_PATH}</code>). Notes are matched by <code>project:</code> frontmatter, <code>#project/&lt;slug&gt;</code> tags, folder, or links to the project hub.</p>
      <label><input type="checkbox" id="pjauto" ${m.autosort ? 'checked' : ''}> Auto-sort: live-organize loose notes on save, import and outside changes (high-confidence matches go to the project's <code>Notes/</code>; ambiguous ones are only suggested). Unchecked turns live organizing off for this vault</label>
      ${slugs.map(s => { const p = m.projects[s]; return `<details class="card" data-s="${s}"><summary><b>${esc(p.title)}</b> <span class="muted">${esc(p.path)}/</span></summary>
        <label>Stack / runtime <input data-f="stack" value="${esc(p.stack)}" style="width:100%"></label><label>Entrypoint <input data-f="entry" value="${esc(p.entry)}" style="width:100%"></label>
        <label>Verification commands (one per line) <textarea data-f="verify" rows="2" style="width:100%">${esc(p.verify.join('\n'))}</textarea></label>
        <label>Default effort <select data-f="effort">${['low', 'medium', 'high', 'max'].map(e => `<option ${e === p.effort ? 'selected' : ''}>${e}</option>`).join('')}</select></label> <label>Agent <input data-f="agent" value="${esc(p.agent)}"></label>
        <p class="muted">Handoffs: <code>${esc(p.handoff)}/</code> · External workspace: <code>${esc(p.workspace || 'none')}</code> <button data-ws>Link folder…</button></p>
        <button data-save class="pri">Save blueprint</button> <button data-tree>Create folder tree…</button></details>`; }).join('') || '<p class="muted">No projects yet.</p>'}
      <p><input id="pjname" placeholder="New project name" aria-label="New project name"> <button id="pjadd">Add project</button> <button id="pjclean">Clean up / normalize tree…</button></p>`;
    box.querySelector('#pjauto').onchange = async e => { m.autosort = e.target.checked; await save(m); toast(m.autosort ? 'Auto-sort on.' : 'Auto-sort off.'); };
    box.querySelector('#pjadd').onclick = async () => { try { PJ.addProject(m, box.querySelector('#pjname').value); await save(m); paint(); } catch (e) { toast(e.message); } };
    box.querySelectorAll('details[data-s]').forEach(d => { const s = d.dataset.s, p = m.projects[s], val = f => d.querySelector(`[data-f=${f}]`).value;
      d.querySelector('[data-save]').onclick = async () => { Object.assign(p, { stack: val('stack'), entry: val('entry'), verify: val('verify').split('\n').map(x => x.trim()).filter(Boolean), effort: val('effort'), agent: val('agent') }); await save(m); toast('Saved.'); };
      d.querySelector('[data-ws]').onclick = async () => { let v = ''; if (await modal(`<form method="dialog"><h3>Link external workspace</h3><label>Absolute folder path <input id="wsp" value="${esc(p.workspace || '')}" style="width:100%"></label><p style="text-align:right"><button value="">Cancel</button> <button value="ok" class="pri">Next</button></p></form>`, dl => dl.querySelector('#wsp').oninput = e => { v = e.target.value.trim(); }) !== 'ok') return; v = v || p.workspace; if (!v) return; if (!okAbs(v)) return toast('Use an absolute path without ".." segments.');
        if (await modal(`<form method="dialog"><h3>Link external workspace?</h3><p><code>${esc(v)}</code></p><p>Only this path is stored in the project map so agents know where the code lives. Nexus never reads or writes it itself.</p><p style="text-align:right"><button value="">Cancel</button> <button value="ok" class="pri">Link</button></p></form>`) === 'ok') { p.workspace = v; await save(m); paint(); } };
      d.querySelector('[data-tree]').onclick = async () => { const f = PJ.skeleton(s, p), have = f.map(x => S.vault.files.has(x[0]));
        if (await modal(`<form method="dialog"><h3>Create folder tree for ${esc(p.title)}</h3><ul>${f.map((x, i) => `<li><code>${esc(x[0])}</code> ${have[i] ? '<span class="muted">(exists: kept)</span>' : ''}</li>`).join('')}</ul><p class="muted">Existing files are never overwritten.</p><p style="text-align:right"><button value="">Cancel</button> <button value="ok" class="pri">Create</button></p></form>`) !== 'ok') return;
        for (let i = 0; i < f.length; i++) if (!have[i]) await S.store.write(f[i][0], f[i][1]); await refresh(); toast('Project tree ready.'); };
    });
    box.querySelector('#pjclean').onclick = async () => { const plan = PJ.normalizePlan([...S.vault.files.values()], m), n = plan.moves.length + plan.duplicates.length;
      const li = (a, f) => a.length ? `<ul>${a.map(f).join('')}</ul>` : '<p class="muted">none</p>';
      const v = await modal(`<form method="dialog"><h3>Normalize tree: preview</h3><div style="max-height:55vh;overflow:auto"><h4>Move (${plan.moves.length})</h4>${li(plan.moves, x => `<li><code>${esc(x.from)}</code> → <code>${esc(x.to)}</code><br><small class="muted">${esc(x.reason)}</small></li>`)}
        <h4>Identical copies → _trash/ (${plan.duplicates.length})</h4>${li(plan.duplicates, x => `<li><code>${esc(x.path)}</code> = <code>${esc(x.of)}</code></li>`)}<h4>Suggestions only (${plan.suggestions.length})</h4>${li(plan.suggestions, x => `<li><code>${esc(x.path)}</code>: ${esc(x.why)}</li>`)}
        ${plan.skipped.length ? `<h4>Skipped</h4>${li(plan.skipped, x => `<li><code>${esc(x.path)}</code>: ${esc(x.why)}</li>`)}` : ''}</div><p class="muted">File names and note content are not changed, so [[wikilinks]] keep working. Nothing runs until you confirm.</p><p style="text-align:right"><button value="">Close</button> ${n ? `<button value="ok" class="pri">Apply ${n} change(s)</button>` : ''}</p></form>`);
      if (v !== 'ok') return; let done = 0;
      for (const x of plan.moves) { try { await S.store.rename(x.from, x.to); done++; } catch (e) { toast(x.from + ': ' + e.message); } }
      for (const x of plan.duplicates) { try { await S.store.remove(x.path); done++; } catch (e) { toast(x.path + ': ' + e.message); } }
      await refresh(); toast(`Applied ${done} change(s). Removed copies are in _trash/.`, 6000); paint(); };
  };
  paint();
}

// ---- Adaptive loops: learning log, AutoML ranking, replay anchors, staged upgrades (approval required), evolution entry point.
export function loopsCard(box, { S, modal, toast, refresh, evolve, ML, LP }) {
  const paint = async () => {
    const ms = S.meta || ML.createMetaStore(), eps = ms.episodes, avg = eps.length ? (eps.reduce((a, e) => a + e.reward, 0) / eps.length).toFixed(2) : '–';
    const auto = LP.candidatesFromEpisodes(eps).candidates.slice(0, 3);
    const files = (await S.store.list()).map(f => f.path).filter(p => p.startsWith(LP.UPGRADE_DIR)), pend = [];
    for (const p of files) { try { const t = await S.store.read(p); if (/^status: pending/m.test(t)) pend.push({ p, t, target: (t.match(/^upgrade_target: "(.*)"$/m) || [])[1] || '?' }); } catch { /* skip */ } }
    box.innerHTML = `<h3>🔁 Adaptive loops</h3><p>Every AI run you score is saved here, so the app can suggest which model and effort worked best. <b>Pin</b> a note to remember its links and tags; <b>Run check</b> later tells you if an edit broke them. <b>Evolve</b> writes better versions of a prompt for you to review. Nothing changes without your OK.</p><p class="muted">Log: <code>${LP.PATHS.meta}</code> (last 500 runs)</p>
      ${stripHTML({ eps }, sparkSVG)}<p><b>${eps.length}</b> logged run(s), average reward <b>${avg}</b> ${eps.length ? gaugeHTML(+avg) + sparkSVG(eps.slice(-30).map(e => e.reward)) : ''} ${auto.length ? '' : '<span class="muted">AutoML ranking needs 2+ runs of the same effort/model.</span>'}</p>
      ${auto.length ? `<table style="width:100%;font-size:12px"><tr><th align="left">Candidate (quality − cost)</th><th>Net</th></tr>${auto.map(c => `<tr><td>${esc(c.label)}</td><td align="center">${c.netScore}</td></tr>`).join('')}</table><p class="muted">Suggestions only: nothing is switched for you.</p>` : ''}
      <p><b>Replay anchors</b> <span class="muted">(${ms.anchors.length}) notes pinned with the links/tags they had, to catch regressions</span><br><button id="lpin">Pin current note</button> <button id="lchk" ${ms.anchors.length ? '' : 'disabled'}>Run replay check</button> <button id="levo">🧬 Evolve current note as prompt…</button></p><div id="lres" class="muted" aria-live="polite"></div>
      <p><b>Pending upgrades</b> ${pend.length ? '' : '<span class="muted">none</span>'}</p>${pend.map((u, i) => `<div class="card"><code>${esc(u.p.split('/').pop())}</code> → <b>${esc(u.target)}</b> <button data-ap="${i}">Review…</button></div>`).join('')}
      <p><button id="lrb">Roll back last project-map change</button></p>`;
    box.querySelector('#lpin').onclick = async () => { const f = S.cur && S.vault.files.get(S.cur); if (!f) return toast('Open a note first.'); const a = LP.anchorFromNote(f); ms.anchors = ms.anchors.filter(x => x.id !== a.id).concat(a).slice(-100); S.meta = ms; await LP.saveMeta(S.store, ms); toast('Pinned.'); paint(); };
    box.querySelector('#lchk').onclick = () => { const r = ML.runContinualReplayCheck(ms.anchors, a => LP.evalAnchor(S.vault, a)); box.querySelector('#lres').innerHTML = `Retention ${(r.retentionRate * 100).toFixed(0)}% (${r.passedCount}/${r.total}) ${r.regressed ? '<span class="er">regression: review the failed notes</span>' : '<span class="ok">ok</span>'}<ul>${r.results.filter(x => !x.passed).map(x => `<li>${esc(x.title)}</li>`).join('')}</ul>`; };
    box.querySelector('#levo').onclick = evolve;
    box.querySelector('#lrb').onclick = async () => { try { const b = await LP.rollbackProjectMap(S.store); await refresh(); toast('Restored the project map from ' + b); } catch (e) { toast(e.message); } };
    box.querySelectorAll('[data-ap]').forEach(b => b.onclick = async () => { const u = pend[+b.dataset.ap], json = (u.t.match(/```json\n([\s\S]*?)\n```/) || [])[1] || '';
      const v = await modal(`<form method="dialog"><h3>Review proposed upgrade</h3><p><b>${esc(u.target)}</b></p><pre class="cfg" style="max-height:40vh;overflow:auto">${esc(json)}</pre><p class="muted">${u.target === 'project-map' ? 'Applying backs up the current map first; roll back any time.' : 'Only project-map upgrades can be applied here. Apply prompt or rule changes by hand if you agree.'}</p><p style="text-align:right"><button value="">Close</button> <button value="no">Dismiss</button> ${u.target === 'project-map' ? '<button value="ok" class="pri">Apply</button>' : ''}</p></form>`);
      try { if (v === 'ok') { await LP.applyProjectMap(S.store, json); await S.store.write(u.p, u.t.replace(/^status: pending/m, 'status: applied')); toast('Applied. Roll back from this card if needed.'); } else if (v === 'no') { await S.store.write(u.p, u.t.replace(/^status: pending/m, 'status: dismissed')); } else return; await refresh(); paint(); } catch (e) { toast(e.message); } });
  };
  paint();
}

// ---- Pull existing files / files referenced in other chats into a project. Copies only (originals are never moved or changed); preview + confirm first.
export function pullCard(box, { S, j, modal, toast, refresh, attach }) {
  const bridge = !!S.session, projs = () => Object.entries(S.pjmap ? S.pjmap.projects : {});
  box.innerHTML = `<b>📥 Pull existing files into a project</b><br><span class="muted">Copies are filed with their source path and fingerprint; your originals are never moved, edited or deleted. Text files up to 1 MB; secret-looking files are refused.</span><br><br>
    <input type="file" id="pfiles" multiple aria-label="Choose files to pull"> <span class="muted">or approve folders${bridge ? '' : ' (needs the bridge)'}:</span>
    <div id="proots" class="muted"></div>
    <p><b>Referenced in other chats</b> <span class="muted">paste chat text, or scan the open note / archived chats</span><br><textarea id="ptext" rows="3" style="width:100%" placeholder="Paste a conversation or session log…"></textarea><br>
    <button id="pscan">Scan pasted text</button> <button id="pnote">Scan open note</button> <button id="parch" ${S.vault.archivePaths.size ? '' : 'disabled'}>Scan archived chats (first 200)</button></p><div id="pres" aria-live="polite"></div>`;
  const roots = async () => { const el = box.querySelector('#proots'); if (!bridge) { el.textContent = ''; return; } const r = (await j('/api/files/roots')).roots;
    el.innerHTML = r.map(x => `<div><code>${esc(x)}</code> <button data-rm="${esc(x)}">Remove</button></div>`).join('') + `<input id="padd" placeholder="Absolute folder path to approve" style="width:70%"> <button id="paddb">Approve folder…</button>`;
    el.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { await j('/api/files/roots/remove', { path: b.dataset.rm }); roots(); });
    el.querySelector('#paddb').onclick = async () => { const v = el.querySelector('#padd').value.trim(); if (!v) return; if (await modal(`<form method="dialog"><h3>Approve this folder for reading?</h3><p><code>${esc(v)}</code></p><p>Nexus will only read text files inside it when you ask (references or pulls), and never change them. Broad locations (drive roots, your whole home folder, system and credential folders) are refused.</p><p style="text-align:right"><button value="">Cancel</button> <button value="ok" class="pri">Approve</button></p></form>`) !== 'ok') return;
      try { await j('/api/files/roots', { path: v, confirm: true }); roots(); } catch (e) { toast(e.message, 6000); } }; };
  roots().catch(() => {});
  const shaOf = t => C.sha(t);
  async function pull(files, project) {
    const have = R.shaSet(S.vault), map = S.pjmap || PJ.emptyMap(), plans = files.map(f => ({ f, p: R.pullPlan(f, map, S.vault, have, { project }) }));
    const opts = projs().map(([s, p]) => `<option value="${s}">${esc(p.title)}</option>`).join('');
    const v = await modal(`<form method="dialog"><h3>Pull ${plans.length} file(s)</h3><div style="max-height:55vh;overflow:auto">${plans.map((x, i) => `<div class="card"><label><input type="checkbox" data-i="${i}" ${x.p.ok && !x.p.duplicate ? 'checked' : 'disabled'}> <b>${esc(x.f.name)}</b></label>
      ${x.p.ok ? `<br>→ <code>${esc(x.p.target)}</code><br><small class="muted">project: ${x.p.project.slug ? esc(x.p.project.slug) + ' (' + esc(x.p.project.signals.join(', ')) + ')' : 'none matched: goes to the inbox'} · source: ${esc(x.p.source)}</small>${x.p.duplicate ? '<br><span class="er">already pulled (same fingerprint)</span>' : ''}${x.p.links.length ? `<br><small>links: ${x.p.links.map(l => `[[${esc(l.name)}]]${l.resolved ? '' : ' <span class="er">unresolved</span>'}`).join(' ')}</small>` : ''}` : `<br><span class="er">${esc(x.p.reason)}</span>`}</div>`).join('')}</div>
      <p class="muted">Copy only. ${project ? '' : `Put them all in <select id="pproj"><option value="">best match</option>${opts}</select>`}</p><p style="text-align:right"><button value="">Cancel</button> <button value="ok" class="pri">Pull selected</button></p></form>`);
    if (v !== 'ok') return; const pick = dlg.querySelector('#pproj'), forced = project || (pick && pick.value) || ''; let n = 0;
    for (const cb of dlg.querySelectorAll('input[data-i]:checked')) { const x = plans[+cb.dataset.i], p = forced ? R.pullPlan(x.f, map, S.vault, have, { project: forced }) : x.p; try { const mt = await S.store.write(p.target, p.text); S.vault.put(p.target, p.text, mt); n++; } catch (e) { toast(x.f.name + ': ' + e.message, 6000); } }
    await refresh(); toast(`Pulled ${n} file(s). Originals untouched.`, 5000);
  }
  const dlg = document.querySelector('dialog');
  box.querySelector('#pfiles').onchange = async e => { const files = []; for (const f of e.target.files) { if (f.size > R.MAX_FILE) { toast(f.name + ' is larger than 1 MB.'); continue; } const text = await f.text(); files.push({ name: f.name, text: R.redact(text).text, srcPath: f.webkitRelativePath || f.name, sha: await shaOf(text) }); } e.target.value = ''; if (files.length) pull(files); };
  const scan = async text => {
    const refs = R.extractRefs(text), out = box.querySelector('#pres'); if (!refs.length) { out.innerHTML = '<p class="muted">No file references found.</p>'; return; }
    let disk = new Map(); if (bridge) { try { const r = await j('/api/files/resolve', { refs: refs.filter(x => x.kind !== 'url').map(x => ({ kind: x.kind, value: x.value })) }); r.results.forEach(x => disk.set(x.ref, x)); } catch { /* bridge optional */ } }
    const rows = refs.map(r => ({ r, s: R.refStatus(r, S.vault, S.pjmap || PJ.emptyMap(), disk.get(r.value)) }));
    out.innerHTML = `<table style="width:100%;font-size:12px">${rows.map((x, i) => `<tr><td><code>${esc(x.r.value)}</code></td><td>${esc(x.s.status)}${x.s.note ? `<br><small class="muted">${esc(x.s.note)}</small>` : ''}</td><td>${x.s.status === 'Found on Disk' ? `<button data-pull="${i}">Pull…</button> <button data-att="${i}">Attach to prompt</button>` : x.s.status === 'In Vault' ? `<button data-open="${i}">Open</button>` : ''}</td></tr>`).join('')}</table>`;
    const read = async x => { const r = await j('/api/files/read', { path: x.s.matches[0] }); return { name: r.name, text: r.text, srcPath: r.path, sha: r.sha }; };
    out.querySelectorAll('[data-pull]').forEach(b => b.onclick = async () => { try { pull([await read(rows[+b.dataset.pull])]); } catch (e) { toast(e.message, 6000); } });
    out.querySelectorAll('[data-att]').forEach(b => b.onclick = async () => { try { attach(await read(rows[+b.dataset.att])); } catch (e) { toast(e.message, 6000); } });
    out.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { S.openNote ? S.openNote(rows[+b.dataset.open].s.path) : toast(rows[+b.dataset.open].s.path); });
  };
  box.querySelector('#pscan').onclick = () => scan(box.querySelector('#ptext').value);
  box.querySelector('#pnote').onclick = () => scan(S.cur ? S.vault.files.get(S.cur).text : '');
  box.querySelector('#parch').onclick = async () => { let t = ''; for (const p of [...S.vault.archivePaths].slice(0, 200)) { try { t += '\n' + (await S.store.read(p)).slice(0, 20000); } catch { /* skip */ } } scan(t); };
}

// ---- Skill finder: local catalogs/folders, GitHub SKILL.md, project fit. Attaching records a reference; nothing is installed or run by Nexus.
export function skillsCard(box, { S, j, modal, toast, refresh }) {
  let all = []; const bridge = !!S.session, save = m => S.store.write(PJ.MAP_PATH, JSON.stringify(m, null, 2)), readMap = async () => { try { return PJ.parseMap(await S.store.read(PJ.MAP_PATH)); } catch { return PJ.emptyMap(); } };
  box.innerHTML = `<h3>🧩 Skills</h3><p class="muted">Open <code>SKILL.md</code> skills from the bundled catalog, folders you approved, or a GitHub repo. External skills are untrusted until you read them: Nexus only records a reference (and, if you choose, a copy of the SKILL.md text). It never installs or runs anything; install commands are for you to run.</p>
    <input id="sksearch" placeholder="Filter skills…" aria-label="Filter skills"> <button id="skload">Load catalog + local</button> <input id="skgh" placeholder="owner/repo[/folder]" style="width:30%"> <button id="skfetch" ${bridge ? '' : 'disabled'}>Fetch from GitHub</button><div id="skout" aria-live="polite"></div><div id="skatt"></div>`;
  const out = box.querySelector('#skout');
  const paintAtt = async () => { const m = await readMap(); box.querySelector('#skatt').innerHTML = '<h4>Attached skills</h4>' + (Object.entries(m.projects).flatMap(([s, p]) => p.skills.map(k => `<div><code>${esc(k.id)}</code> → ${esc(p.title)} <span class="muted">${esc(k.source)} ${k.digest ? '· ' + esc(k.digest.slice(0, 8)) : ''}</span> <button data-det="${s}|${esc(k.id)}">Detach</button></div>`)).join('') || '<p class="muted">none</p>');
    box.querySelectorAll('[data-det]').forEach(b => b.onclick = async () => { const [s, id] = b.dataset.det.split('|'); SK.detach(m, s, id); await save(m); await refresh(); paintAtt(); }); };
  const show = async () => { const m = await readMap(), q = box.querySelector('#sksearch').value.toLowerCase(), list = all.filter(s => !q || (s.name + ' ' + s.description + ' ' + (s.category || '')).toLowerCase().includes(q)).slice(0, 40);
    out.innerHTML = list.map((s, i) => { const fit = Object.entries(m.projects).map(([slug, p]) => ({ slug, p, r: SK.rankSkills([s], p)[0] })).filter(x => x.r).sort((a, b) => b.r.score - a.r.score)[0];
      return `<div class="card"><b>${esc(s.name)}</b> <span class="pill">${esc(s.origin)}</span> <span class="pill">${esc(s.trust)}</span> ${s.hasScripts ? '<span class="pill" title="may include scripts: review before running">scripts</span>' : ''} ${s.paid ? '<span class="pill">paid</span>' : ''}<br><small>${esc(s.description)}</small><br><small class="muted">${esc(s.source)}</small>
        <br>${fit ? `Best fit: <b>${esc(fit.p.title)}</b> <span class="muted">(${esc(fit.r.why.join(', '))})</span> ` : '<span class="muted">no matching project</span> '}<button data-prev="${i}">Preview / attach…</button></div>`; }).join('') || '<p class="muted">Nothing loaded.</p>';
    out.querySelectorAll('[data-prev]').forEach(b => b.onclick = () => preview(list[+b.dataset.prev], m)); };
  async function preview(s, m) {
    const slugs = Object.keys(m.projects); if (!slugs.length) return toast('Create a project first (Settings → Projects).', 5000);
    if (!s.text && s.localPath && bridge) { try { const r = await j('/api/files/read', { path: s.localPath }); s.text = r.text; s.digest = r.sha; } catch { /* attach as a reference only */ } }
    const best = slugs.map(sl => ({ sl, r: SK.rankSkills([s], m.projects[sl])[0] })).filter(x => x.r).sort((a, b) => b.r.score - a.r.score)[0];
    const v = await modal(`<form method="dialog"><h3>${esc(s.name)} <small class="muted">${esc(s.id)}</small></h3><p>${esc(s.description)}</p><p class="muted">Source: ${esc(s.source)} · ${esc(s.trust)}${s.hasScripts ? ' · <b>may include scripts</b>' : ''}</p>${s.text ? `<pre class="cfg" style="max-height:25vh;overflow:auto">${esc(s.text.slice(0, 4000))}</pre>` : ''}
      <label>Attach to project <select id="skp">${slugs.map(sl => `<option value="${sl}" ${best && best.sl === sl ? 'selected' : ''}>${esc(m.projects[sl].title)}</option>`).join('')}</select></label>
      ${s.text ? '<br><label><input type="checkbox" id="skcopy" checked> Save a reviewed copy of the SKILL.md text in the project (no scripts are copied)</label>' : ''}
      ${s.install ? `<p>Install command (<b>you</b> run it; Nexus will not): <code>${esc(s.install)}</code></p>` : ''}<p class="muted">Attaching only adds a reference to the project map so every AI and tool uses the same skill id.</p><p style="text-align:right"><button value="">Cancel</button> ${s.install ? '<button value="cp">Copy command</button>' : ''} <button value="ok" class="pri">Attach</button></p></form>`);
    if (v === 'cp') { await navigator.clipboard.writeText(s.install).catch(() => {}); return toast('Command copied. Review the skill, then run it yourself.', 5000); } if (v !== 'ok') return;
    const slug = dlg().querySelector('#skp').value, copy = !!(dlg().querySelector('#skcopy') || {}).checked && !!s.text; let path = '';
    try { if (copy) { path = SK.skillDir(slug, s.name) + '/SKILL.md'; await S.store.write(path, s.text); }
      const digest = s.digest || (s.text ? await C.sha(s.text) : ''); const rec = SK.attachRecord(s, { digest, copy: path }); const mm = await readMap(); SK.attach(mm, slug, rec); await save(mm); await refresh(); toast(`Attached ${s.id} to ${mm.projects[slug].title}.`, 5000); paintAtt(); } catch (e) { toast(e.message, 6000); }
  }
  const dlg = () => document.querySelector('dialog');
  box.querySelector('#sksearch').oninput = show;
  box.querySelector('#skload').onclick = async () => { all = []; try { all.push(...SK.fromCatalog(await (await fetch('data/scraping-skills.json')).json())); } catch { toast('Bundled catalog not found.'); }
    if (bridge) { try { all.push(...(await j('/api/skills/local')).skills.map(SK.fromLocal)); } catch { /* optional */ } } show(); };
  box.querySelector('#skfetch').onclick = async () => { const src = box.querySelector('#skgh').value.trim(); try { const r = await j('/api/skills/fetch', { source: src }); all.unshift(SK.fromGithub(src, r.text, r.sha)); show(); } catch (e) { toast(e.message, 6000); } };
  paintAtt();
}

// Link a previous session: bridge builds the note (+ optional file snapshots); without the bridge a redacted transcript-only note is written locally.
export function sessionCard(box, { S, j, toast, refresh, addNotes, esc }) {
  const bridge = !!S.session;
  box.innerHTML = `<b>🔗 Link previous session</b><br><span class="muted">Paste a transcript or a shared-chat URL${bridge ? ', or a log path under ~/.claude/projects, ~/.codex/sessions or ~/.gemini' : ''}. Secrets are redacted and re-importing updates the same note.${bridge ? '' : ' (Bridge stopped: transcript-only, written locally.)'}</span><br>
    <input id="slsrc" placeholder="${bridge ? 'https://… or path to a session log (or paste below)' : 'paste the transcript below'}" style="width:100%;margin:6px 0" aria-label="Session URL or log path" ${bridge ? '' : 'disabled'}>
    <textarea id="sltxt" style="width:100%;height:70px;background:var(--bg);border:1px solid var(--bd);border-radius:6px" aria-label="Pasted transcript"></textarea>
    <label><input type="checkbox" id="slfiles" ${bridge ? '' : 'disabled'}> Auto-include referenced files (from the session's project folder)</label><br>
    <button id="sldry">Preview</button> <button id="slgo" class="pri">Link session</button><div id="slout" class="muted" role="status"></div>`;
  const out = t => { box.querySelector('#slout').innerHTML = t; };
  const run = async dry => {
    const src = box.querySelector('#slsrc').value.trim(), text = box.querySelector('#sltxt').value, inc = box.querySelector('#slfiles').checked;
    if (!src && !text.trim()) return out('Paste a transcript first.');
    try {
      if (bridge) {
        const b = { dry_run: dry, confirm: !dry, include_files: inc, ...(/^https?:\/\//i.test(src) ? { url: src } : src ? { path: src } : { text }) };
        const r = await j('/api/import-session', b);
        out(`${dry ? 'Would write' : 'Wrote'} <code>${esc(r.session)}</code>: ${r.turns} turns, ${r.files.length} files, ${r.redactions} redactions.`);
        if (!dry) { toast('Session linked', 4000); refresh && refresh(); }
      } else {
        const red = R.redact(text), sn = SC.sessionNote({ text: red.text, redactions: red.n }), path = SC.existingPath(S.vault.files.values(), sn.id) || sn.path, note = sn.text;
        if (dry) return out(`Would write <code>${esc(path)}</code> (${red.n} redactions).`);
        await addNotes([{ path, text: note }]); out(`Wrote <code>${esc(path)}</code>.`); toast('Session linked', 4000);
      }
    } catch (e) { out(`<span class="er" role="alert">${esc(e.message)}</span>`); }
  };
  box.querySelector('#sldry').onclick = () => run(true); box.querySelector('#slgo').onclick = () => run(false);
}
