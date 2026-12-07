// Two-click navigation helpers (pure): core section chips, breadcrumb segments, clean truncation.
export const SECTIONS = [['Sessions', 'Sessions'], ['Projects', 'Projects'], ['Areas', 'Areas'], ['Feeds', 'Feeds'], ['Trading', 'Trading'], ['Graph', null]];
export const trunc = (s, n = 40) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
// Vault > Area/Project > Note. Each folder crumb carries the folder filter it opens (one click back to that hub's list).
export function crumbs(path) {
  const out = [{ label: 'Vault', folder: '' }]; if (!path) return out;
  const p = path.split('/'), name = p.pop().replace(/\.md$/i, '');
  if (p.length) { const hub = ['Areas', 'Projects'].includes(p[0]) && p[1] ? 2 : 1; out.push({ label: p.slice(0, hub).join(' / '), folder: p.slice(0, hub).join('/') }); }
  out.push({ label: name, path }); return out;
}
export const crumbHTML = (path, esc) => `<button class="cb" data-home title="Home: all notes">⌂</button><button class="cb" data-back title="Back">←</button>` +
  crumbs(path).map(c => c.path ? `<span class="ct" title="${esc(c.path)}">${esc(trunc(c.label, 48))}</span>` : `<button class="cb" data-folder="${esc(c.folder)}" title="${esc(c.folder || 'All notes')}">${esc(trunc(c.label, 28))}</button>`).join('<i class="cs">›</i>');
export const sectionHTML = (counts, esc) => SECTIONS.map(([l, f]) => `<button class="sec" ${f ? `data-sec="${esc(f)}"` : 'data-graph'} title="${esc(l)}">${esc(l)}${f && counts[f] ? ` <small>${counts[f]}</small>` : ''}</button>`).join('');
// The note a section chip opens: Sessions -> newest session; others -> their hub note, else the newest note in the folder.
const HUBS = { Feeds: ['Feeds/Live-Market-Pulse.md'], Trading: ['Trading/Trading.md', 'Trading/README.md'], Projects: ['Projects/Projects.md', 'Projects/README.md', 'Projects/index.md'], Areas: ['Areas/Areas.md', 'Areas/README.md', 'Areas/index.md'] };
export function hubFor(sec, files) {
  const has = p => files.has(p), hub = (HUBS[sec] || []).concat([`${sec}/${sec}.md`, `${sec}/index.md`, `${sec}/README.md`]).find(has); if (hub && sec !== 'Sessions') return hub;
  // Newest = date in the name ("2026-12-06 - …") first, then file mtime (mtimes reset on sync/clone, so they can't be trusted alone).
  const key = (p, f) => [(/(\d{4}-\d{2}-\d{2})[^/]*$/.exec(p) || [])[1] || '', f?.mtime || 0];
  let best = null, bk = ['', -1]; for (const [p, f] of files) { if (!p.startsWith(sec + '/') || !/\.md$/i.test(p) || isAttachment(p)) continue; const k = key(p, f); if (k[0] > bk[0] || (k[0] === bk[0] && k[1] > bk[1])) { best = p; bk = k; } }
  return best;
}
// Session attachments (Sessions/<session>/files/...) are not notes of their own.
export const isAttachment = p => p.includes('/files/');
export const sectionCounts = paths => { const c = {}; for (const p of paths) { const k = p.split('/')[0]; if (p.includes('/') && !isAttachment(p)) c[k] = (c[k] || 0) + 1; } return c; };
