// Phone quick capture (pure): redacted note in _inbox/ tagged `source: iphone`, with [[Projects/...]] and [[Areas/...]]
// links when the text clearly mentions them. Link targets never count as mentions. Run: node tests/test_mobile.mjs
import { redact } from './refs.js';
import { projectOf } from './organize.js';

export const AREA_WORDS = {
  'Trading-And-Markets': ['trading', 'trade', 'stock', 'stocks', 'kalshi', 'market', 'markets', 'alpaca', 'ticker', 'earnings'],
  'AI-Agents-And-Automation': ['claude', 'codex', 'gemini', 'grok', 'agent', 'agents', 'mcp', 'automation', 'prompt', 'llm'],
  'Engineering-And-CAD': ['cad', 'fusion', 'solidworks', 'engineering', '3d print', 'tolerance', 'onshape'],
  'Local-Hampton-Roads': ['hampton roads', 'norfolk', 'virginia beach', 'chesapeake', 'newport news', 'williamsburg', 'portsmouth'],
};
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const plain = t => String(t).toLowerCase().replace(/\[\[[^\]]*\]\]|\]\([^)]*\)/g, ' ');
const hits = (t, w) => (t.match(new RegExp('(^|[^a-z0-9])' + esc(w) + '(?![a-z0-9])', 'g')) || []).length;
const safe = s => String(s).replace(/[\\/:*?"<>|#^[\]\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

export const areasOf = text => { const t = plain(text); return Object.entries(AREA_WORDS).filter(([, ws]) => ws.some(w => hits(t, w))).map(([a]) => a); };
export const projectsIn = files => [...new Set([...files].map(f => (/^Projects\/([^/]+)\//.exec(f.path || f) || [])[1]).filter(Boolean))];

export function quickNote({ text, title = '', files = [], now = new Date() }) {
  const r = redact(String(text || '').trim()), body = r.text;
  if (!body) throw new Error('Nothing to capture.');
  const day = now.toISOString().slice(0, 10), stamp = now.toISOString().slice(11, 16).replace(':', '');
  const name = safe(title || body.split('\n').find(l => l.trim()).replace(/^#+\s*/, '')) || 'Capture';
  const known = projectsIn(files), proj = projectOf(body, known), areas = areasOf(body);
  const hasHub = (p) => [...files].some(f => (f.path || f) === p);
  const links = [...(proj && known.includes(proj) ? [`[[Projects/${proj}/${proj}|${proj}]]`] : []), ...areas.filter(a => hasHub(`Areas/${a}/Synthesis.md`)).map(a => `[[Areas/${a}/Synthesis|${a}]]`)];
  const fm = ['---', 'source: iphone', `captured: ${now.toISOString()}`, ...(proj ? [`project: ${proj}`] : []), ...(r.n ? [`redactions: ${r.n}`] : []), '---'];
  return { path: `_inbox/${day} ${stamp} - ${name}.md`, redactions: r.n, links, text: `${fm.join('\n')}\n# ${name}\n\n${body}\n${links.length ? '\n## Related\n' + links.map(l => '- ' + l).join('\n') + '\n' : ''}` };
}
