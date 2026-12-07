// AI feed UI + pure state helpers: connection status for Gemini / Claude / Codex-GPT / Grok, feed direction strip, Auto-Connect (preview + confirm), Pending Edits drawer.
// Nothing is written without a modal that shows the exact change; vault edits proposed by an AI wait here until you press Apply.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ASSISTANTS = [['gemini', 'Gemini', ['gemini']], ['claude', 'Claude', ['claude-mcp', 'claude-hooks', 'desktop']], ['codex', 'Codex/GPT', ['codex']], ['grok', 'Grok', []]];
export const CONFIG_LABEL = { gemini: 'Gemini CLI settings.json', 'claude-mcp': 'Claude Code .mcp.json (vault)', 'claude-hooks': 'Claude Code hooks (SessionStart / PostToolUse / Stop)', codex: 'Codex config.toml', desktop: 'Claude Desktop config' };
export const AUTO_STEPS = ['gemini', 'claude-mcp', 'claude-hooks', 'codex'];   // Grok needs no file: it uses the bridge route + XAI_API_KEY in .env

const done = c => !!c && (c.action === 'unchanged' || (c.action === 'refuse' && /already exists/.test(c.reason || '')));
// status = GET /api/feed/status -> { items:[{id,label,on,last}], dir, pending }
export function feedState(st) {
  const cfg = st.configs || {}, recent = st.recent || [];
  const items = ASSISTANTS.map(([id, label, keys]) => {
    const last = [...recent].reverse().find(e => e.ai === id);
    const on = id === 'grok' ? !!(st.grok_key || (st.connections.grok && st.connections.grok.enabled)) : keys.some(k => done(cfg[k])) || !!(st.connections && st.connections[id] && st.connections[id].enabled);
    return { id, label, on, last: last ? last.direction : '' };
  });
  const lastAny = recent[recent.length - 1];
  return { items, dir: lastAny ? (lastAny.direction === 'vault->ai' ? 'Vault -> AI' : 'AI -> Vault') : 'idle', pending: (st.pending || []).length };
}
export const stripHTML = f => `<div class="feedstrip" aria-label="Connected assistants">${f.items.map(i => `<span class="pill fs ${i.on ? 'on' : 'off'}" data-ai="${i.id}" title="${i.on ? 'connected' : 'not connected'}">${i.on ? '●' : '○'} ${esc(i.label)}${i.last ? ' <small>' + (i.last === 'vault->ai' ? '→' : '←') + '</small>' : ''}</span>`).join(' ')} <span class="pill fd" id="feeddir">${esc(f.dir)}</span></div>`;
// One-line text used by the routing diagram footer.
export const diagramLine = f => f.items.map(i => `${i.on ? '●' : '○'} ${i.label}`).join('  ') + '   ·   ' + f.dir;

// ---- Settings → AI connections: Auto-Connect All / per assistant
export function connectCard(box, { S, j, modal, toast }) {
  if (!S.session) { box.innerHTML = '<h3>🔌 Auto-connect assistants</h3><p class="muted">Needs the bridge (<code>bridge_server.py</code>). It previews and writes the config files for you.</p>'; return; }
  const paint = async () => {
    let st; try { st = await j('/api/feed/status'); } catch { box.innerHTML = '<h3>🔌 Auto-connect assistants</h3><p class="muted">Status unavailable.</p>'; return; }
    S.feed = feedState(st);
    box.innerHTML = `<h3>🔌 Auto-connect assistants</h3><p class="muted">Registers this vault so Gemini, Claude, Codex/GPT and Grok can read context from it and stage notes into <code>_inbox/ai-sync/</code>. You see every exact change first; existing files are backed up. No cookies, tokens or logins are read.</p>
      <p class="regs">${[['Claude Code MCP', st.registered?.claude_code], ['Codex CLI MCP', st.registered?.codex], ['Ollama (local)', S.session.providers?.ollama, 'running']].map(([l, on, w]) => `<span class="tpill ${on ? 'on' : ''}" title="${esc(l)}">${esc(l)}: ${on ? (w || 'registered') : (w ? 'not running' : 'not registered')}</span>`).join(' ')}</p>
      ${stripHTML(S.feed)}<div style="margin:8px 0">${ASSISTANTS.map(([id, l]) => `<button data-one="${id}">${esc(l)}…</button>`).join(' ')} <button class="pri" id="acall">Auto-Connect All…</button></div>`;
    box.querySelector('#acall').onclick = () => run(AUTO_STEPS, 'All assistants', st);
    box.querySelectorAll('[data-one]').forEach(b => b.onclick = () => run(b.dataset.one === 'grok' ? ['grok'] : ASSISTANTS.find(a => a[0] === b.dataset.one)[2].filter(k => AUTO_STEPS.includes(k)), ASSISTANTS.find(a => a[0] === b.dataset.one)[1], st));
  };
  async function run(steps, title, st) {
    try {
      const pv = [];
      for (const k of steps.filter(k => k !== 'grok')) pv.push(await j('/api/mcp/config/preview?tool=' + k));
      const grok = steps.includes('grok'), body = pv.map(p => `<h4>${esc(CONFIG_LABEL[p.tool])}</h4><p>File: <code>${esc(p.path)}</code> ${p.exists ? '(exists, backed up first)' : '(will be created)'}</p>` + (p.action === 'refuse' ? `<p class="er">Skipped: ${esc(p.reason)}</p>` : p.action === 'unchanged' ? '<p class="ok">Already configured.</p>' : `<pre class="cfg">${esc(p.shown)}</pre>`)).join('')
        + (grok ? `<h4>Grok</h4><p>${st.grok_key ? 'An XAI_API_KEY is set in .env: the bridge can call api.x.ai on your behalf.' : 'No XAI_API_KEY in .env: Grok works through copy/paste packets only.'} Nothing is written to a file; this marks Grok as connected in <code>_meta/ai-feed.json</code>.</p>` : '');
      const can = pv.some(p => p.action === 'add' || p.action === 'update') || grok;
      const v = await modal(`<form method="dialog"><h3>Connect: ${esc(title)}</h3>${body}<p class="muted">Restart each app afterwards so it reads the new config. Hooks only record file paths and a short session digest, never prompts.</p><p style="text-align:right"><button value="">Cancel</button> ${can ? '<button value="go" class="pri">Write these changes</button>' : ''}</p></form>`);
      if (v !== 'go') return; let n = 0;
      for (const p of pv) if (p.action === 'add' || p.action === 'update') { await j('/api/mcp/config/write', { tool: p.tool, confirm: true }); n++; }
      if (grok) await j('/api/feed/connect', { ai: 'grok', confirm: true });
      toast(`Done: ${n} file${n === 1 ? '' : 's'} written. Restart the apps.`, 7000); paint();
    } catch (e) { toast(e.message, 6000); }
  }
  paint();
}

// ---- AI drawer: feed strip + Pending Edits (reviewable, never auto-applied)
export function feedPanel(box, { S, j, modal, toast, onState, openNote }) {
  if (!S.session) { box.innerHTML = ''; return; }
  const paint = async () => {
    let st; try { st = await j('/api/feed/status'); } catch { return; }
    const f = S.feed = feedState(st); onState && onState(f);
    const pend = st.pending || [];
    box.innerHTML = `<h4>AI feed</h4>${stripHTML(f)}${(st.recent || []).slice(-4).reverse().map(e => `<div class="muted" style="font-size:12px">${e.direction === 'vault->ai' ? 'Vault → ' : ''}${esc(e.ai)}${e.direction === 'vault->ai' ? '' : ' → Vault'}: ${esc(e.title)}${e.path && !e.path.startsWith('_meta') ? ` <button class="row" data-open="${esc(e.path)}" style="display:inline;width:auto">open</button>` : ''}</div>`).join('')}
      <details id="pendbox" ${pend.length ? 'open' : ''}><summary>Pending edits (${pend.length})</summary>${pend.map(e => `<div class="card" data-eid="${esc(e.id)}"><b>${esc(e.path)}</b> <span class="muted">from ${esc(e.ai)}</span><pre class="cfg">${esc(e.content.split('\n').map(l => '+ ' + l).join('\n').slice(0, 1500))}</pre><button data-apply="${esc(e.id)}">Apply (append)</button> <button data-dismiss="${esc(e.id)}">Dismiss</button></div>`).join('') || '<p class="muted">Nothing waiting. AI edits to existing notes appear here for review.</p>'}</details>`;
    box.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openNote && openNote(b.dataset.open));
    const act = apply => async ev => {
      const id = ev.target.dataset[apply ? 'apply' : 'dismiss'], e = pend.find(x => x.id === id);
      if (apply) { const v = await modal(`<form method="dialog"><h3>Apply edit to ${esc(e.path)}?</h3><p>This text will be appended to the note:</p><pre class="cfg">${esc(e.content.slice(0, 3000))}</pre><p style="text-align:right"><button value="">Cancel</button> <button value="go" class="pri">Append it</button></p></form>`); if (v !== 'go') return; }
      try { await j('/api/feed/pending/resolve', { id, action: apply ? 'apply' : 'dismiss', confirm: true }); toast(apply ? 'Applied.' : 'Dismissed.', 3000); paint(); } catch (er) { toast(er.message, 5000); }
    };
    box.querySelectorAll('[data-apply]').forEach(b => b.onclick = act(true)); box.querySelectorAll('[data-dismiss]').forEach(b => b.onclick = act(false));
  };
  paint();
}
