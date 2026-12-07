// Tools launcher: Arena, self-improvement, video/web digest, session capture/resume, bot & risk status.
// Pure helpers (vault index in, plain data out) + one HTML renderer; app.js wires the buttons.
import { sessionsByAi } from './insight.js';
const md = files => [...files].filter(f => /\.md$/i.test(f.path));
const fmv = (text, k) => (new RegExp(`^${k}:\\s*"?([^"\\n]*)"?\\s*$`, 'm').exec(String(text || '').split('\n---', 2)[0] || '') || [])[1] || '';
export const AREAS = ['Trading-And-Markets', 'AI-Agents-And-Automation', 'Engineering-And-CAD', 'Local-Hampton-Roads'];

// Lesson:/Rule: lines in session summaries (never the transcript) -> missing rows in the linked Area's Lesson-Ledger.
export function distill(files, day = new Date().toISOString().slice(0, 10)) {
  const all = md(files), byPath = new Map(all.map(f => [f.path, f])), add = {};
  for (const f of all) {
    if (!/^Sessions\/[^/]+\.md$/.test(f.path)) continue;
    const head = String(f.text || '').split('\n## Transcript', 1)[0], area = (/\[\[Areas\/([^/\]|]+)\//.exec(head) || [])[1];
    if (!area || !AREAS.includes(area)) continue;
    for (const m of head.matchAll(/^\s*[-*]?\s*(Lesson|Rule):\s*(.+)$/gim)) (add[area] = add[area] || []).push({ kind: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), text: m[2].trim().slice(0, 200), src: f.path.slice(9, -3) });
  }
  const out = {};
  for (const [area, items] of Object.entries(add)) {
    const p = `Areas/${area}/Lesson-Ledger.md`, cur = byPath.get(p); if (!cur) continue;
    let t = String(cur.text); const fresh = items.filter(i => !t.includes(i.text));
    if (!fresh.length) continue;
    t = t.replace(/\s*$/, '\n') + fresh.map(i => { const x = i.text.replace(/\|/g, '/'); return `| ${day} | [[${i.src}]] | ${i.kind === 'Lesson' ? x : ''} | ${i.kind === 'Rule' ? x : ''} |`; }).join('\n') + '\n';
    out[p] = t;
  }
  return out;
}
export const ruleCount = files => md(files).filter(f => /^Areas\/[^/]+\/Lesson-Ledger\.md$/.test(f.path)).reduce((n, f) => n + (String(f.text).match(/^\|\s*\d{4}-\d{2}-\d{2}\s*\|/gm) || []).length, 0);

export function botStatus(files) {
  const all = md(files), audits = all.filter(f => /^Trading\/\d{4}-\d{2}-\d{2} - Trade & Signal Audit\.md$/.test(f.path)).sort((a, b) => a.path < b.path ? 1 : -1);
  const ks = all.find(f => f.path === 'Trading/Kill-Switch.md'), pend = all.find(f => f.path === 'Trading/Pending-Intents.md');
  const mode = (fmv(audits[0]?.text, 'mode') || 'paper').toLowerCase();
  return { mode: /live/.test(mode) ? 'LIVE' : 'PAPER', paused: /^paused:\s*true\s*$/m.test(String(ks?.text || '')), audit: audits[0]?.path || null, pending: pend ? (String(pend.text).match(/^- \[ \]/gm) || []).length : 0, pendingPath: pend ? pend.path : null };
}
export const killNote = paused => `---\ntype: kill_switch\npaused: ${paused}\nupdated: ${new Date().toISOString()}\n---\n# Kill Switch\nWhile \`paused: true\`, bot_pipeline's risk guard blocks every order (paper and live). Toggled from Nexus → Tools → Bot.\nSee [[Pending-Intents]] and [[Live-Market-Pulse]].\n`;

export function sessionStatus(files) {
  const by = sessionsByAi(md(files), ['claude', 'codex', 'gemini', 'grok', 'chatgpt']), last = {};
  for (const f of md(files)) { const m = /^Sessions\/(\d{4}-\d{2}-\d{2}) - ([^-]+?) - /.exec(f.path); if (m) { const k = m[2].toLowerCase(); if (!last[k] || m[1] > last[k]) last[k] = m[1]; } }
  return { by, last };
}

// Plugins & skills: rows of the manifest note (| kind | name | purpose | where | status |).
export const PLUGIN_NOTE = 'Areas/AI-Agents-And-Automation/Claude-Plugins-And-Skills.md';
export function pluginStatus(files) {
  const f = md(files).find(x => x.path === PLUGIN_NOTE), items = [];
  for (const m of String(f ? f.text : '').matchAll(/^\|\s*(plugin|skill)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|[^|]*\|\s*([^|]*?)\s*\|$/gm)) items.push({ kind: m[1], name: m[2], purpose: m[3], status: m[4] });
  return { path: f ? PLUGIN_NOTE : '', items };
}

const cut = (s, n = 64) => (s = String(s), s.length > n ? s.slice(0, n - 1) + '…' : s);
export function toolsHTML(st, esc) {
  const card = (id, icon, title, desc, body) => `<section class="tcard" data-tool="${id}"><h4>${icon} ${esc(title)}</h4><p class="tdesc" title="${esc(desc)}">${esc(cut(desc))}</p>${body}</section>`;
  const btn = (act, label, cls = '', tip = '') => `<button type="button" data-act="${act}" class="${cls}" title="${esc(tip || label)}">${esc(label)}</button>`;
  const ses = Object.entries(st.sessions.by).map(([k, n]) => `<span class="tpill ${n ? 'on' : ''}" title="${esc(k)}: ${n} sessions${st.sessions.last[k] ? ', last ' + st.sessions.last[k] : ''}">${esc(k)} ${n}</span>`).join('');
  const cal = st.calibration ? Object.entries(st.calibration).sort((a, b) => b[1] - a[1]) : [];
  return `<div class="tgrid">
  ${card('arena', '🏟', 'Arena', 'Compare Claude, Codex, Gemini and Grok on the open note: variants compete in a bracket; copy a resume/cloud handoff for any CLI.',
    `<div class="trow">${btn('arena', 'Run Arena', 'pri', 'Run the Arena on the open note')}${btn('copy-resume', 'Copy nexus-resume')}${btn('copy-cloud', 'Copy nexus-cloud')}</div>`)}
  ${card('improve', '🧠', 'Self-improvement', 'Distill Lesson:/Rule: lines from session summaries into each Area Lesson-Ledger; source calibration from Trading/outcomes.jsonl.',
    `<p class="tstat" title="${esc(cal.map(([k, v]) => `${k} ×${v}`).join(' · ') || 'No source calibration yet')}">${st.rules} ledger rows · ${cal.length ? cal.slice(0, 3).map(([k, v]) => `${esc(cut(k, 14))} ×${v}`).join(' · ') : 'no calibration yet'}</p><div class="trow">${btn('improve', 'Run improvement', 'pri', 'Evolve the open note prompt; candidates are staged for review')}${btn('distill', 'Distill lessons')}${btn('open:Areas/Trading-And-Markets/Lesson-Ledger.md', 'Lesson-Ledger')}${btn('open:Areas/Trading-And-Markets/Synthesis.md', 'Synthesis')}${st.hasCalibration ? btn('open:Feeds/source_calibration.json', 'Calibration') : ''}${btn('copy-learn', 'Copy learner command', '', 'Run the outcome learner from your project environment')}</div>`)}
  ${card('video', '🎬', 'Video & web digest', 'Paste a video or page URL: yt-dlp metadata + captions become a note in Resources/Video-Notes, linked to tickers, topics and Areas.',
    `<div class="trow"><input id="tvurl" placeholder="https://youtube.com/…" aria-label="Video or page URL">${btn('copy-video', 'Copy digest cmd', 'pri')}${btn('folder:Resources/Video-Notes', 'Video notes')}</div>`)}
  ${card('sessions', '🔗', 'Session capture & resume', 'Session notes by assistant; copy resume/cloud handoffs or paste a ChatGPT, Gemini or Grok conversation in Collect.',
    `<p class="tstat">${ses}</p><div class="trow">${btn('copy-resume', 'Copy nexus-resume', 'pri')}${btn('copy-cloud', 'Copy nexus-cloud')}${btn('latest-session', 'Latest session')}${btn('collect', 'Paste a chat')}</div>`)}
  ${card('bot', '🤖', 'Bot & risk guard', 'Mode is read-only here (EXECUTION_MODE, default PAPER). The kill switch blocks every order until you turn it off.',
    `<p class="tstat"><span class="tpill ${st.bot.mode === 'LIVE' ? 'live' : 'on'}" title="From the latest trade audit note">${st.bot.mode}</span> <span class="tpill ${st.bot.paused ? 'live' : ''}">${st.bot.paused ? 'PAUSED' : 'running'}</span> ${st.bot.pending} pending</p><div class="trow">${btn('kill', st.bot.paused ? 'Resume trading' : 'Pause trading (kill switch)', st.bot.paused ? 'pri' : 'dng')}${st.bot.pendingPath ? btn('open:' + st.bot.pendingPath, 'Pending intents') : ''}${st.bot.audit ? btn('open:' + st.bot.audit, 'Latest audit') : ''}</div>`)}
  ${st.plugins && st.plugins.path ? card('plugins', '🧩', 'Plugins & skills', 'Installed Claude Code plugins and skills with what each is for. Hover a chip for details; open the list for all of them.',
    `<p class="tstat">${st.plugins.items.filter(i => i.kind === 'plugin').length} plugins · ${st.plugins.items.filter(i => i.kind === 'skill').length} skills</p><p class="tstat">${st.plugins.items.filter(i => i.kind === 'plugin').map(i => `<span class="tpill ${/^enabled/.test(i.status) ? 'on' : ''}" title="${esc(i.name + ': ' + (i.purpose || i.kind) + ' (' + i.status + ')')}">${esc(cut(i.name, 18))}</span>`).join(' ')}</p><div class="trow">${btn('open:' + st.plugins.path, 'Open list', 'pri')}</div>`) : ''}
  </div>`;
}
