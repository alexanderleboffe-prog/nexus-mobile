// Today's Brief: open next actions, recently touched projects/sessions, live feed counts. Pure (vault index in, plain object out).
const TASK = /^\s*[-*] \[ \] (.+)$/gm;
// Liquid/active Kalshi contracts in Feeds/bot_signals_latest.json: spread <= 4c and traded in the last 24h.
export const kalshiLive = feed => (feed?.signals || []).filter(s => s.kalshi && (s.kalshi.spread_cents ?? 99) <= 4 && (s.kalshi.volume_24h || 0) > 0).length;
export function brief(vault, now = Date.now(), { actions = 5, recent = 5, signals = null } = {}) {
  const files = [...vault.files.values()], day = new Date(now).toISOString().slice(0, 10);
  const states = files.filter(f => /(^|\/)_STATE\.md$/.test(f.path)), pool = states.length ? states.concat(files.filter(f => !states.includes(f))) : files, acts = [];
  for (const f of pool) { if (/^(Feeds|Sessions|_trash|_archive|_meta)\//.test(f.path) || f.path.includes('/files/')) continue;      // session transcripts quote other people's checklists
    for (const m of String(f.text || '').matchAll(TASK)) { acts.push({ path: f.path, text: m[1].replace(/[*`_]+/g, '').trim() }); if (acts.length >= actions) break; } if (acts.length >= actions) break; }
  const rec = files.filter(f => /^(Projects|Sessions|Areas)\//.test(f.path) && !f.path.includes('/files/')).sort((a, b) => (+b.mtime || 0) - (+a.mtime || 0)).slice(0, recent).map(f => { const p = f.path.split('/'), t = f.title || p.at(-1).replace(/\.md$/, ''); return { path: f.path, title: /^(Synthesis|Lesson-Ledger|_STATE|README|index)$/i.test(t) ? `${p.at(-2)} › ${t}` : t }; });
  const feedNote = files.find(f => f.path === `Feeds/${day} - Live Market & News Pulse.md`) || files.filter(f => /^Feeds\/\d{4}-\d{2}-\d{2} - Live Market/.test(f.path)).sort((a, b) => a.path < b.path ? 1 : -1)[0];
  const lines = feedNote ? String(feedNote.text).split('\n').filter(l => l.startsWith('- ')) : [];
  const hub = files.find(f => f.path === 'Feeds/Live-Market-Pulse.md'), health = hub ? /Feed health: ([^\n]*)\./.exec(hub.text)?.[1] || '' : '';
  return { actions: acts, recent: rec, feed: { path: feedNote ? feedNote.path : '', signals: lines.length, kalshi: signals ? kalshiLive(signals) : lines.filter(l => l.includes('[[Kalshi-Macro]]')).length, degraded: (health.match(/: (degraded|unconfigured)/g) || []).length } };
}
const cut = (s, n = 42) => s.length > n ? s.slice(0, n - 1) + '…' : s;
export function briefHTML(b, esc) {
  const chip = (path, text, cls = '', n = 42) => `<button class="bchip ${cls}" data-open="${esc(path)}" title="${esc(text)}">${esc(cut(text, n))}</button>`;
  return `<span class="bl">TODAY</span>${b.actions.length ? b.actions.map(a => chip(a.path, '☐ ' + a.text)).join('') : '<span class="muted" title="Add “- [ ] task” lines to a note (e.g. a project _STATE.md) and they show here">no open “- [ ]” tasks</span>'}`
    + `<span class="bl">RECENT</span>${b.recent.map(r => chip(r.path, r.title)).join('') || '<span class="muted">—</span>'}`
    + `<span class="bl">FEED</span>${b.feed.path ? chip(b.feed.path, `${b.feed.signals} signals · ${b.feed.kalshi} Kalshi${b.feed.degraded ? ` · ${b.feed.degraded} degraded` : ''}`, 'feed', 64) : '<span class="muted">no feed yet</span>'}`;
}
