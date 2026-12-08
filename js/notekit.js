// Finding notes and prompts (pure): note strip (Prompts & Code / Decisions & Next Steps), readable session titles,
// search filters with content snippets, and the Saved Prompts list.
import { splitFM, parseFM } from './md.js';

const MAX_CARDS = 60;
// Every fenced block, every user turn of a session transcript, and the "Key prompts" bullets, as copyable cards (deduplicated).
export function promptCards(md) {
  const body = splitFM(md).body, out = [], seen = new Set();
  const add = (kind, label, text) => { text = String(text).trim(); if (!text || seen.has(text) || out.length >= MAX_CARDS) return; seen.add(text); out.push({ kind, label, text }); };
  const parts = body.split(/^(###\s+(?:user|assistant)\s*)$/im);   // [pre, '### user', text, '### assistant', text, ...]
  for (let i = 1; i < parts.length; i += 2) if (/user/i.test(parts[i])) add('prompt', 'Prompt', parts[i + 1]);
  if (!out.length) { const kp = section(body, /^key prompts$/i); if (kp) for (const l of kp.split('\n')) { const m = l.match(/^\s*[-*]\s+(.+)$/); if (m) add('prompt', 'Prompt', m[1]); } }
  for (const m of body.matchAll(/^(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)^\1[ \t]*$/gm)) add('code', m[2].trim() || 'code', m[3]);
  return out;
}
// Sections as {h, level, text}; text runs to the next heading of the same or a higher level.
export function sections(body) {
  const lines = body.split('\n'), out = [];
  lines.forEach((l, i) => { const m = l.match(/^(#{1,6})\s+(.+?)\s*#*$/); if (m) out.push({ h: m[2], level: m[1].length, start: i }); });
  return out.map((s, k) => { const end = out.slice(k + 1).find(n => n.level <= s.level); return { h: s.h, level: s.level, text: lines.slice(s.start + 1, end ? end.start : lines.length).join('\n').trim() }; });
}
const section = (body, re) => (sections(body).find(s => re.test(s.h)) || {}).text || '';
const DECIDE = /decision|next step|takeaway|last reply|action item|to-?do|outcome|conclusion|summary|open question/i;
// Decisions & Next Steps: matching sections and task items, from the note itself (never from inside a session transcript).
export function decisions(md) {
  const body = splitFM(md).body.split(/^##\s+Transcript\s*$/m)[0];
  return { sections: sections(body).filter(s => DECIDE.test(s.h) && s.text).map(s => ({ title: s.h, text: s.text })),
    tasks: [...body.matchAll(/^\s*[-*]\s+\[( |x|X)\]\s+(.+)$/gm)].map(m => ({ done: m[1] !== ' ', text: m[2].trim() })) };
}
export const stripChips = (cards, dec) => [['prompts', `Prompts & Code (${cards.length})`], ['decisions', `Decisions & Next Steps (${dec.sections.length + dec.tasks.length})`], ['full', 'Full Note']];

// Readable sidebar title + subtitle for session notes (frontmatter title, else first heading, else first prompt); others keep their name.
const GENERIC = /^(session|untitled|background from|base directory|using superpowers)/i;
// First readable line of a prompt: skips the hand-off prefix, headings, tags, URLs and pasted skill headers.
export const promptHead = t => String(t).replace(/^background \(from the session that started this one\):\s*/i, '').split('\n').map(l => l.trim()).find(l => /^[\p{L}"'(]/u.test(l) && !/^(https?:|base directory|<)/i.test(l) && l.split(/\s+/).length >= 3) || '';
const firstPrompt = body => { for (const c of promptCards(body)) if (c.kind === 'prompt') { const h = promptHead(c.text); if (h) return h; } return ''; };
export function displayTitle(path, text = '') {
  const name = path.split('/').pop().replace(/\.md$/i, '');
  if (!/^Sessions\/[^/]+$/.test(path)) return { title: name, sub: '' };   // session notes only, not their attachments
  const { fm, body } = splitFM(text), meta = parseFM(fm), h = (body.match(/^#\s+(.+)$/m) || [])[1] || '';
  let title = [meta.title, h].map(x => typeof x === 'string' ? x.trim() : '').find(Boolean) || '';
  if (!title || GENERIC.test(title)) title = firstPrompt(body).slice(0, 120) || title || name;
  const fn = name.match(/^(\d{4}-\d{2}-\d{2})\s*-\s*([^-]+?)\s*-/), date = (typeof meta.date === 'string' && meta.date) || (fn && fn[1]) || '', src = (typeof meta.source === 'string' && meta.source) || (fn && fn[2]) || '';
  return { title, sub: [date, src && src[0].toUpperCase() + src.slice(1)].filter(Boolean).join(' · ') };
}

// Search filters (one click each).
export const FILTERS = ['All', 'Prompts', 'Projects', 'Trading', 'Sessions'];
const has = (f, t) => (f.tags || []).some(x => String(x).toLowerCase() === t);
export function matchFilter(kind, f) {
  const p = f.path;
  if (kind === 'Projects') return /^(Projects|Areas)\//.test(p);
  if (kind === 'Trading') return /^Trading\//.test(p) || /^(Projects|Areas)\/[^/]*trading/i.test(p) || has(f, 'trading');
  if (kind === 'Sessions') return /^Sessions\//.test(p);
  if (kind === 'Prompts') return /^Prompts\//.test(p) || has(f, 'prompt') || /^```|^###\s+user\s*$/im.test(f.text || '');
  return true;
}

// Saved Prompts: notes under Prompts/, notes tagged #prompt, and ```prompt fenced blocks anywhere.
export function savedPrompts(files, limit = 200) {
  const out = [];
  for (const f of files) {
    if (out.length >= limit) break; const name = f.path.split('/').pop().replace(/\.md$/i, ''), body = splitFM(f.text || '').body;
    if (/^Prompts\//.test(f.path) || has(f, 'prompt')) { if (body.trim()) out.push({ title: name, path: f.path, text: body.trim() }); continue; }
    for (const m of body.matchAll(/^```prompt[^\n]*\n([\s\S]*?)^```[ \t]*$/gm)) if (m[1].trim()) out.push({ title: name, path: f.path, text: m[1].trim() });
  }
  return out.slice(0, limit);
}
// Collect → Save Note: plain text and/or a title, no URL needed. Returns {name, text} or null when both are empty.
export function noteFromPaste({ title = '', text = '', date = '' } = {}) {
  const t = String(title).trim(), b = String(text).trim(); if (!t && !b) return null;
  const name = t || (b.split('\n').find(l => l.trim()) || '').replace(/^#+\s*/, '').trim().slice(0, 60) || 'Note ' + date;
  return { name, text: t && !b.startsWith('# ') ? `# ${t}\n\n${b}${b ? '\n' : ''}` : b + '\n' };
}
// Phone capture of a link while the PC bridge is offline: a plain note the desktop crawler upgrades later
// (nexus_core.hydrate_pending: screenshot + numbered citations, then status: crawled).
export function pendingClipNote(url, { title = '', excerpt = '', now = new Date() } = {}) {
  const u = new URL(url); if (!/^https?:$/.test(u.protocol)) throw new Error('Only http(s) links can be crawled');
  const t = String(title || u.hostname).replace(/[\r\n"]+/g, ' ').trim().slice(0, 120);
  return `---\ntype: clip\nsource_url: ${u.href}\ntitle: "${t}"\nstatus: pending_visual_crawl\ncaptured_at: ${now.toISOString()}\n---\n# ${t}\n\n> [${u.hostname}](${u.href}) · saved from the phone; the desktop adds the screenshot and cited excerpts on its next sync.\n` + (excerpt ? `\n${String(excerpt).trim().slice(0, 2000)}\n` : '');
}
// Numbered excerpts of a clip note: [n] "quote" — *section*
export const clipCitations = md => [...String(md).matchAll(/^\[(\d+)\] "(.+)"(?: — \*(.+)\*)?$/gm)].map(m => ({ n: +m[1], quote: m[2], section: m[3] || '' }));
