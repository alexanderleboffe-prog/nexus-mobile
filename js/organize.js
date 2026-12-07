// Live auto-organizer rules (pure, no I/O). Loose notes (vault root or _inbox/) that clearly belong to one project
// move to Projects/<Name>/. Sessions/ keep their own naming (session_link.py). Run: node tests/test_organize.mjs
import { splitFM } from './md.js';

export const KEYWORDS = { NexusVault: ['nexus vault', 'nexusvault', 'nexus-v2'], UEFN: ['uefn', 'verse', 'fortnite'], Thermo: ['thermo'] };
const ESC = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const safe = s => String(s).replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

// Never organize the second-brain vault on the Desktop (it has its own rules).
export const isGuarded = root => /(^|[\\/])vault[\\/]?$/i.test(String(root || ''));   // any folder named "vault" (Desktop\vault has its own rules)
export const eligible = p => !p.includes('/') || /^_inbox\//.test(p);

export function projectOf(text, known = []) {
  const meta = Object.fromEntries([...splitFM(text || '').fm.matchAll(/^(\w+):\s*["']?(.*?)["']?\s*$/gm)].map(m => [m[1].toLowerCase(), m[2]]));
  if (/^(true|yes)$/i.test(String(meta.pinned ?? ''))) return null;
  if (meta.project) return safe(meta.project) || null;
  const tag = /(?:^|\s)#project\/([\w-]+)/i.exec(text || ''); if (tag) return safe(tag[1]);
  const lower = (text || '').toLowerCase().replace(/\[\[[^\]]*\]\]|\]\([^)]*\)/g, ' '),   /* link targets are not mentions */ words = { ...KEYWORDS }; for (const k of known) if (!words[k]) words[k] = [k.toLowerCase()];
  const score = Object.entries(words).map(([k, ws]) => [k, ws.reduce((n, w) => n + (lower.match(new RegExp('(^|[^a-z0-9])' + ESC(w) + '(?![a-z0-9])', 'g')) || []).length, 0)]).sort((a, b) => b[1] - a[1]);
  return score[0] && score[0][1] >= 2 && score[0][1] > (score[1] ? score[1][1] : 0) ? score[0][0] : null;     // dominant only, never a tie
}

// -> target path or null. `taken(path)` says a note already exists there.
export function routeFor(path, text, { known = [], taken = () => false } = {}) {
  if (!eligible(path)) return null;
  const p = projectOf(text, known); if (!p) return null;
  const t = `Projects/${p}/${path.split('/').pop()}`; return t !== path && !taken(t) ? t : null;
}

// Path-style links/embeds and relative markdown links to `from` now point at `to`. Bare [[Name]] links keep working (same file name).
export function rewriteLinks(text, from, to) {
  const a = from.replace(/\.md$/i, ''), b = to.replace(/\.md$/i, '');
  if (from.includes('/')) text = text.replace(new RegExp('(!?\\[\\[)' + ESC(a) + '(?=(\\.md)?[\\]|#])', 'g'), '$1' + b);     // a root note's [[Name]] is already a bare name
  return text.replace(new RegExp('(\\]\\()(\\.\\/)?' + ESC(encodeURI(from)) + '(?=[)#])', 'g'), '$1' + encodeURI(to)).replace(new RegExp('(\\]\\()(\\.\\/)?' + ESC(from) + '(?=[)#])', 'g'), '$1' + to);
}

// Loop guard: a path organized in the last `ms` is not touched again (external watchers re-report our own moves).
export function guard(ms = 10000, now = () => Date.now()) {
  const seen = new Map();
  return { ok(p) { const t = seen.get(p); return !(t !== undefined && now() - t < ms); }, mark(...ps) { for (const p of ps) seen.set(p, now()); } };
}
