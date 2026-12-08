// Prompt & Note Studio (pure, offline): smart input detection, note/prompt documents, merge, refine (Before/After), skills.
// Mirrors scripts/nexus_studio.py so the iPhone PWA (GitHub vault, no bridge) behaves like the desktop. No DOM, no network.
import { splitFM, parseFM } from './md.js';
import { safeName } from './collect.js';

export const SKILLS = [
  { id: 'research-synthesizer', name: 'Research Synthesizer', ins: 'Synthesize the material below into: key findings, agreements and conflicts between sources, open questions, and a 5-line summary. Cite sources by their [[title]].' },
  { id: 'prompt-refiner', name: 'Prompt Refiner', ins: 'Rewrite the prompt below as a crisp structured prompt (Role, Task, Constraints, Output format). Return only the improved prompt, then 3 bullets on what changed.' },
  { id: 'code-system-auditor', name: 'Code/System Auditor', ins: 'Audit the code or system described below: list correctness bugs, security risks, and operational risks ranked by severity, each with a concrete fix. Be specific; no generic advice.' },
  { id: 'stock-thesis-check', name: 'Stock Thesis Check', ins: 'Stress-test the investment thesis below: state the claim, the 3 strongest counter-arguments, what data would falsify it, and a verdict (supported / weak / unsupported). Research only, never place or suggest orders; paper-trading context only.' },
];
export const STAGES = ['Spawn', 'Attack', 'Defend', 'Judge'];
const PROMPT_START = /^(you are|act as|your task|task:|role:|write|summari[sz]e|explain|generate|create|list|analy[sz]e|review|translate|rewrite|give me|help me|please)\b/i;
// 'url' only for one bare link (prose that contains a link is a note: no false URL errors); 'prompt' for instruction-shaped text; else 'note'.
export function detectKind(text) {
  const s = String(text || '').trim(); if (!s) return 'note';
  if (/^https?:\/\/\S+$/i.test(s)) return 'url';
  return PROMPT_START.test(s) || /^(#+\s*)?(role|task|constraints|output format)\s*:?\s*$/im.test(s) || /```prompt/i.test(s) ? 'prompt' : 'note';
}
const q = s => JSON.stringify(String(s));
export const stamp = (d = new Date()) => d.toISOString().slice(0, 10) + ' ' + d.toISOString().slice(11, 16).replace(':', '');
const firstLine = t => (String(t).split('\n').map(l => l.replace(/^#+\s*/, '').trim()).find(Boolean) || 'Untitled').slice(0, 80);
// A saved item: prompts go to Prompts/ (fenced so Saved Prompts and promptCards pick them up), notes to _inbox/.
export function buildItem(kind, text, title, now = new Date()) {
  text = String(text || '').trim(); if (!text) throw new Error('Nothing to save.');
  if (kind !== 'note' && kind !== 'prompt') kind = detectKind(text) === 'prompt' ? 'prompt' : 'note';
  title = (title || firstLine(text)).slice(0, 80); const body = kind === 'prompt' && !text.includes('```') ? '```prompt\n' + text + '\n```' : text;
  return { kind, title, path: `${kind === 'prompt' ? 'Prompts' : '_inbox'}/${stamp(now)} - ${safeName(title)}`,
    text: `---\ntype: ${kind}\ntitle: ${q(title)}\ncreated: ${now.toISOString()}\ntags: [${kind}]\n---\n# ${title}\n\n${body}\n` };
}
// The reusable prompt of a note: first ```prompt block, else the body without frontmatter and top heading.
export function extractPrompt(md) {
  const body = splitFM(md).body, m = body.match(/^(`{3,}|~{3,})(?:prompt|text)?[ \t]*\n([\s\S]*?)^\1[ \t]*$/m);
  return m ? m[2].trim() : body.trim().replace(/^#\s+.*\n+/, '').trim();
}
const typeOf = md => parseFM(splitFM(md).fm || '').type || 'note';
export const titleOf = (md, fallback = 'Untitled') => String(parseFM(splitFM(md).fm || '').title || '').replace(/^"|"$/g, '') || firstLine(splitFM(md).body) || fallback;
// items: [{path, text}] -> {mode, title, text, sources, dropped}. prompt: one master prompt; note: one note with a section per source.
export function mergeItems(items, mode = 'prompt') {
  if (!items.length) throw new Error('Pick at least one note or prompt.'); if (items.length > 12) throw new Error('At most 12 items.');
  const seen = new Set(), parts = [];
  for (const it of items) {
    const body = mode === 'prompt' ? extractPrompt(it.text) : splitFM(it.text).body.trim(), k = body.replace(/\s+/g, ' ').toLowerCase();
    if (!body || seen.has(k)) continue; seen.add(k); parts.push({ it, body, title: titleOf(it.text, it.path.split('/').pop().replace(/\.md$/, '')) });
  }
  const title = parts.slice(0, 3).map(p => p.title.slice(0, 24)).join(' + ') + (parts.length > 3 ? ' …' : '') || 'Merged';
  const text = mode === 'prompt' ? '# Role\nYou are a careful expert. Combine every instruction below; resolve conflicts by preferring the more specific one.\n\n# Instructions\n' + parts.map((p, i) => `## ${i + 1}. ${p.title}\n${p.body}`).join('\n\n') + '\n\n# Output format\nOne unified answer, concise, with a short list of any assumptions.'
    : parts.map(p => `## ${p.title}\n_From [[${p.it.path.split('/').pop().replace(/\.md$/, '')}]]_\n\n${p.body.replace(/^#\s+.*\n+/, '')}`).join('\n\n');
  return { mode, title, text, sources: parts.map(p => p.it.path), dropped: items.length - parts.length };
}
export const mergedItem = (m, now = new Date()) => buildItem(m.mode, m.mode === 'prompt' ? m.text : m.text, 'Merged ' + m.title, now);
// ---- refine: offline structured rewrite (a model may polish it afterwards) ----
const FILLER = /\b(please|kindly|just|really|very|basically|maybe|i (?:think|guess|want you to)|could you|can you|would you)\b[ ,]*/gi;
const GOALS = { concise: 'Keep it short: under ~120 words, no filler.', structured: 'Use the sections Role, Task, Context, Constraints, Output format.', arena: 'Make it a task that several competing answers can be scored against: add explicit success criteria.' };
export const refineGoals = () => Object.keys(GOALS);
export function refinePrompt(raw, goal = 'concise') {
  raw = String(raw || '').trim(); if (!raw) throw new Error('Nothing to refine.'); if (!GOALS[goal]) throw new Error('Unknown goal.');
  const body = /^---|```/.test(raw) ? extractPrompt(raw) : raw;
  let lines = body.split('\n').flatMap(l => l.split(/(?<=[.!?])\s+(?=[A-Za-z])|\s+(?=format\s*:)/i)).map(l => l.replace(FILLER, '').replace(/\s+/g, ' ').replace(/^[\s\-*•]+|[\s\-*•]+$/g, '')).filter(Boolean);
  const role = lines.find(l => /^(you are|act as)\b/i.test(l)) || ''; lines = lines.filter(l => l !== role);
  const cons = lines.filter(l => /\b(must|never|always|do not|don't|avoid|only|at most|no more than|under|max)\b/i.test(l)), rest = lines.filter(l => !cons.includes(l));
  const fmt = rest.filter(l => /\b(format|table|bullet|json|markdown|words|sentences|list)\b/i.test(l)), task = rest.filter(l => !fmt.includes(l));
  const parts = [['Role', role || 'You are a precise expert assistant.'], ['Task', (task.length ? task : lines.slice(0, 1)).join(' ')], ['Constraints', cons.map(c => '- ' + c).join('\n') || '- Be accurate; say so when unsure.\n- No filler.'], ['Output format', fmt.join('\n') || 'Short answer first, then bullets.']];
  if (goal === 'structured') parts.splice(2, 0, ['Context', 'Use only what is given; ask one question if something essential is missing.']);
  if (goal === 'arena') parts.push(['Success criteria', '- Correct and complete\n- Specific, not generic\n- Robust to edge cases\n- Clear']);
  const after = parts.filter(([, t]) => t.trim()).map(([h, t]) => `## ${h}\n${t}`).join('\n\n'), tok = s => Math.max(1, Math.round(s.length / 4));
  return { before: raw, after, goal, tokensBefore: tok(raw), tokensAfter: tok(after), sections: parts.map(p => p[0]) };
}
export const polishPrompt = (after, goal) => `Rewrite this prompt to be crisp and low-token. ${GOALS[goal] || ''} Keep the sections (## Role, ## Task, ## Constraints, ## Output format). Return only the prompt.\n\n${after}`;
// Side-by-side Before / After: a line-level LCS so unchanged lines align and changes stand out.
export function diffLines(a, b) {
  const A = String(a).split('\n'), B = String(b).split('\n'), n = A.length, m = B.length; if (n * m > 40000) return [{ a: String(a), b: String(b), same: false }];
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { out.push({ a: A[i], b: B[j], same: true }); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ a: A[i++], b: '', same: false }); else out.push({ a: '', b: B[j++], same: false }); }
  while (i < n) out.push({ a: A[i++], b: '', same: false }); while (j < m) out.push({ a: '', b: B[j++], same: false }); return out;
}
// ---- skills / arena ----
export const skillById = (id, user = []) => SKILLS.find(s => s.id === id) || user.find(s => s.id === id) || null;
export function userSkills(files) {   // Skills/*.md with a `name:` (or the file name); body = instructions
  const out = []; for (const f of files) { if (!/^Skills\/[^/]+\.md$/.test(f.path)) continue; const { fm, body } = splitFM(f.text), n = parseFM(fm || '').name; out.push({ id: 'user:' + f.path.split('/').pop().replace(/\.md$/, ''), name: String(n || f.path.split('/').pop().replace(/\.md$/, '')).replace(/^"|"$/g, ''), ins: body.trim().slice(0, 8000), user: true }); }
  return out;
}
export const materialText = items => items.map(it => `### [[${it.path.replace(/\.md$/, '')}|${titleOf(it.text, it.path).replace(/[[\]|]/g, '')}]]\n${typeOf(it.text) === 'prompt' ? extractPrompt(it.text) : splitFM(it.text).body.trim()}`).join('\n\n');
export const skillPrompt = (skill, items) => `${skill.ins}\n\n---\nMaterial (${items.length} item(s)):\n\n${materialText(items)}`;
export const arenaHandoff = (items, n = 3) => `Run an Arena on this task: write ${n} competing answers (Spawn), attack each (Attack), revise them (Defend), then pick the best and say why (Judge). Output the winner.\n\n${materialText(items)}`;
export const outputItem = (label, items, text, now = new Date()) => { const t = `${label}: ${titleOf(items[0].text, items[0].path)}`.slice(0, 80); return { path: `_inbox/ai-sync/${stamp(now)} - ${safeName(t, 70)}`, text: `---\ntype: ai-output\ntitle: ${q(t)}\nskill: ${q(label)}\nparent: [${items.map(i => q(i.path)).join(', ')}]\ncreated: ${now.toISOString()}\n---\n# ${t}\n\n${String(text).trim()}\n` }; };
