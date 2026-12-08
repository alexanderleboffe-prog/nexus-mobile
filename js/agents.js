// Agents & subagents: definitions, persistence, deterministic auto-routing, effort scaling, routing diagram (SVG + text table).
// Pure logic: no DOM and no storage access except through the `storage` object you pass in (so it is testable in Node).
import { esc } from './md.js';

export const CATS = ['triage', 'linking', 'prompt-refine', 'summarize', 'engineering', 'research', 'custom'];
export const DIFFS = ['low', 'medium', 'high', 'critical'];
export const EFFORTS = ['low', 'medium', 'high', 'max'];
export const PROVS = ['auto', 'ollama', 'gemini', 'claude', 'openai', 'grok'];
export const DESTS = ['current-note-preview', 'inbox-ai-sync', 'handoff-file'];
export const ALIAS = { claude: 'anthropic', grok: 'xai' };           // UI names -> bridge provider ids
export const canon = p => ALIAS[p] || p;

// Editable defaults (Settings → Agents → Model tiers). Not verified against live provider catalogues.
export const TIERS = {
  ollama: { light: 'llama3.2', balanced: 'llama3.1', strong: 'qwen2.5' },
  gemini: { light: 'gemini-3.5-flash-lite', balanced: 'gemini-3.8-flash', strong: 'gemini-3.8-flash' },
  anthropic: { light: 'claude-haiku-5-5', balanced: 'claude-sonnet-5-5', strong: 'claude-opus-5-5' },
  openai: { light: 'gpt-4o-mini', balanced: 'gpt-4o', strong: 'gpt-4o' },
  xai: { light: 'grok-4', balanced: 'grok-4', strong: 'grok-4' },
};
// Ollama is never auto-picked (not even as a fallback): it runs only when the user pins it (Target pill or the agent's provider).
const ORDER = { light: ['gemini', 'openai', 'xai', 'anthropic'], balanced: ['gemini', 'anthropic', 'openai', 'xai'], strong: ['anthropic', 'openai', 'gemini', 'xai'] };
const TIER_IDX = { light: 0, balanced: 1, strong: 2 };
export const REASONING = { low: { maxTokens: 1024, style: 'Answer briefly and directly.' }, medium: { maxTokens: 2048, style: 'Reason step by step, concisely.' },
  high: { maxTokens: 4096, style: 'Reason carefully, check your work, and note uncertainties.' }, max: { maxTokens: 8192, style: 'Reason as deeply as needed; verify each claim against the provided context and flag anything unsupported.' } };
const MAX_CONTEXT_TOKENS = 30000;

const A = (id, name, role, taskCategory, defaultDifficulty, effort, extra = {}) => ({ id, name, role, taskCategory, defaultDifficulty, effort, preferredProvider: 'auto', model: '', subagentIds: [], outputDestination: 'current-note-preview', enabled: true, systemPrompt: '', ...extra });
export const defaultAgents = () => [
  A('sub-refiner', 'Prompt Refiner', 'subagent', 'prompt-refine', 'medium', 'medium', { outputDestination: 'inbox-ai-sync' }),
  A('sub-linker', 'Link Tagger', 'subagent', 'linking', 'low', 'low'),
  A('sub-summary', 'Note Summarizer', 'subagent', 'summarize', 'low', 'low'),
  A('sub-reviewer', 'Code/Spec Reviewer', 'subagent', 'engineering', 'high', 'high'),
  A('sub-research', 'Research Synthesizer', 'subagent', 'research', 'high', 'high'),
  A('agent-assistant', 'Vault Assistant', 'agent', 'triage', 'medium', 'medium', { subagentIds: ['sub-refiner', 'sub-linker'], outputDestination: 'inbox-ai-sync' }),
];

// ---- persistence (storage = {getItem,setItem}) and CRUD on a plain state object {agents, tiers}
const KEY = 'nx-agents';
export function load(storage) {
  try { const s = JSON.parse(storage.getItem(KEY)); if (s && Array.isArray(s.agents)) return { agents: s.agents.map(normalize), tiers: { ...TIERS, ...(s.tiers || {}) } }; } catch { /* fall through to defaults */ }
  return { agents: defaultAgents(), tiers: structuredClone(TIERS) };
}
export const save = (storage, st) => storage.setItem(KEY, JSON.stringify(st));
const pick = (v, list, d) => list.includes(v) ? v : d;
export function normalize(a) {
  return { id: String(a.id || 'x' + Math.random().toString(36).slice(2, 8)), name: String(a.name || 'Untitled').slice(0, 60), role: pick(a.role, ['agent', 'subagent'], 'subagent'), taskCategory: pick(a.taskCategory, CATS, 'custom'),
    defaultDifficulty: pick(a.defaultDifficulty, DIFFS, 'medium'), effort: pick(a.effort, EFFORTS, 'medium'), preferredProvider: pick(a.preferredProvider, PROVS, 'auto'), model: String(a.model || '').slice(0, 80).replace(/[^\w.\-:]/g, ''),
    subagentIds: Array.isArray(a.subagentIds) ? a.subagentIds.map(String) : [], outputDestination: pick(a.outputDestination, DESTS, 'current-note-preview'), enabled: a.enabled !== false, systemPrompt: String(a.systemPrompt || '').slice(0, 4000) };
}
export function upsert(st, a) { const n = normalize(a), i = st.agents.findIndex(x => x.id === n.id); i >= 0 ? st.agents[i] = n : st.agents.push(n); st.agents.forEach(x => { x.subagentIds = x.subagentIds.filter(id => id !== x.id); }); return n; }
export function remove(st, id) { st.agents = st.agents.filter(a => a.id !== id); st.agents.forEach(a => { a.subagentIds = a.subagentIds.filter(s => s !== id); }); }
export const byId = (st, id) => st.agents.find(a => a.id === id);

// ---- routing
export const tierOf = (difficulty, effort) => { const s = DIFFS.indexOf(difficulty) + EFFORTS.indexOf(effort); return s <= 1 ? 'light' : s <= 3 ? 'balanced' : 'strong'; };
export function contextPlan(effort, baseTokens = 3000) {
  const m = { low: 1 / 3, medium: 1, high: 2, max: 4 }[effort];
  return { effort, links: effort !== 'low', tags: effort === 'high' || effort === 'max', budget: Math.min(MAX_CONTEXT_TOKENS, Math.max(500, Math.round(baseTokens * m))),
    scope: { low: 'current note only', medium: 'current note + linked notes', high: 'current + linked + same-tag notes', max: 'largest allowed slice (current + linked + tags)' }[effort] };
}
export const usageLabel = (effort, tier) => ['Low', 'Low', 'Medium', 'Medium-High', 'High', 'High'][EFFORTS.indexOf(effort) + TIER_IDX[tier]];

// avail: Set of canonical provider ids that can run now (configured keys, or local Ollama reachable)
export function route(item, { difficulty, effort }, avail, tiers = TIERS) {
  const tier = tierOf(difficulty, effort), notes = []; let prov = null;
  const pin = canon(item.preferredProvider);
  if (pin !== 'auto') { if (avail.has(pin)) prov = pin; else notes.push(`pinned provider "${item.preferredProvider}" is not available; auto-routing instead`); }
  if (!prov) prov = ORDER[tier].find(p => avail.has(p)) || null;
  if (!prov) return { provider: null, model: null, tier, fallback: null, notes: [...notes, avail.has('ollama') ? 'no cloud provider; Ollama runs only when picked as the Target' : 'no provider available; use Handoff or configure one'], reasoning: REASONING[effort] };
  const model = item.model || tiers[prov]?.[tier] || '';
  let fallback = null;
  if (effort === 'max' || effort === 'high') {      // stronger second opinion if the first answer looks weak (see lowConfidence)
    const fp = ORDER.strong.find(p => avail.has(p) && p !== prov), fm = fp && tiers[fp]?.strong;
    if (fp) fallback = { provider: fp, model: fm }; else if (tiers[prov]?.strong && tiers[prov].strong !== model) fallback = { provider: prov, model: tiers[prov].strong };
  }
  return { provider: prov, model, tier, fallback, notes, reasoning: REASONING[effort] };
}
export const lowConfidence = t => !t || t.trim().length < 40 || /\b(i('| a)?m not sure|i cannot|i can't|unable to determine|as an ai)\b/i.test(t);

// Build the whole plan for the task runner. Runner difficulty/effort override every node so the diagram stays deterministic.
export function plan(st, agentId, { difficulty, effort }, env = {}) {
  const agent = byId(st, agentId); if (!agent) return null; const avail = env.avail || new Set(), ctx = contextPlan(effort, env.baseTokens ?? 3000);
  const kids = agent.subagentIds.map(id => byId(st, id)).filter(a => a && a.enabled);
  const mk = it => ({ item: it, route: route(env.pin ? { ...it, preferredProvider: env.pin } : it, { difficulty, effort }, avail, st.tiers) });   // env.pin = the Target pill's provider
  const nodes = kids.length ? kids.map(mk) : [mk(agent)];
  const main = nodes[0].route, usage = usageLabel(effort, main.tier);
  const where = nodes.map(n => n.route.provider ? `${n.route.provider}/${n.route.model}` : env.handoff ? 'handoff: ' + env.handoff : 'none').join(', ');
  const explanation = `Task: ${agent.taskCategory} · Difficulty: ${difficulty} · Effort: ${effort} → Routed to ${where}` + ` · Context: ${env.notes != null ? env.notes + ' note(s)' : ctx.scope} (~${ctx.budget} tokens) · Est. usage: ${usage}`;
  return { agent, task: { category: agent.taskCategory, difficulty, effort }, ctx, kids: kids.length ? nodes : [], single: kids.length ? null : nodes[0], dest: agent.outputDestination, usage, explanation, tier: main.tier, handoff: env.handoff || '' };
}
export const projLabel = j => !j ? 'no project matched: notes stay where they are' : `${j.title} · ${j.path}/ · ${j.high ? 'auto' : 'suggested'}${j.skills && j.skills.length ? ' · skills: ' + j.skills.join(', ') : ''}`;
export const destLabel = d => ({ 'current-note-preview': 'Preview (current note panel)', 'inbox-ai-sync': '_inbox/ai-sync/', 'handoff-file': '_handoff/' }[d]);

// ---- diagram: one row per routed item. Columns: Input → Effort gate → Agent → [Subagents] → Model → Destination
const W = 150, H = 46, GX = 28, GY = 20;
export function steps(p) {
  const rows = p.kids.length ? p.kids : [p.single], s = [];
  s.push(['Input task', `${p.task.category} · ${p.task.difficulty} · effort ${p.task.effort}`]);
  s.push(['Project resolver → blueprint & tree rules', projLabel(p.project)]);
  s.push(['Auto-router / effort gate', `${p.tier} tier · ${p.ctx.scope} · ~${p.ctx.budget} tokens`]);
  s.push([p.kids.length ? 'Agent' : p.agent.role === 'agent' ? 'Agent' : 'Subagent', p.agent.name]);
  if (p.kids.length) rows.forEach(r => s.push(['Subagent', r.item.name]));
  rows.forEach(r => s.push(['Model', r.route.provider ? `${r.route.provider} / ${r.route.model}${r.route.fallback ? ` (fallback ${r.route.fallback.provider} / ${r.route.fallback.model})` : ''}` : p.handoff ? 'handoff to ' + p.handoff : 'none available']));
  s.push(['Arena tournament', 'Spawn → Attack → Defend → Judge · ' + arenaLabel(p.arena)]);
  s.push(['Destination', p.destLabel || destLabel(p.dest)]);
  return s;
}
// Arena branch state is supplied by the UI: {on:boolean (user enabled), open:boolean (dialog open), stage:'Generating'|'Attacking'|'Defending'|'Judging'|'', round:'1/2'}.
export const ARENA_STAGES = { generate: 'Generating', attack: 'Attacking', defend: 'Defending', judge: 'Judging' };
export const arenaHot = (a, effort) => !!a && (!!a.open || !!a.stage || (!!a.on && (effort === 'high' || effort === 'max')));
export const arenaLabel = a => !a ? 'off' : a.stage ? `running: ${a.stage}${a.round ? ' (round ' + a.round + ')' : ''}` : a.open ? 'ready to run' : a.on ? 'enabled for High/Max effort' : 'off';
export const summaryText = p => steps(p).map(([a, b]) => `${a}: ${b}`).join('; ');
export const tableHTML = p => `<table class="rtab" aria-label="Routing summary"><tbody>${steps(p).map(([a, b]) => `<tr><th scope="row" title="${esc(a)}">${esc(a)}</th><td title="${esc(b)}">${esc(b)}</td></tr>`).join('')}</tbody></table>`;

export function diagramSVG(p, prev) {
  const rows = p.kids.length ? p.kids : [p.single], n = rows.length, hasSub = p.kids.length > 0;
  const cols = hasSub ? ['Input', 'Proj', 'Gate', 'Agent', 'Sub', 'Model', 'Arena', 'Dest'] : ['Input', 'Proj', 'Gate', 'Agent', 'Model', 'Arena', 'Dest'], cx = c => 10 + cols.indexOf(c) * (W + GX);
  const h = Math.max(110, n * (H + GY + 14) + 20), mid = h / 2, rowY = i => 12 + i * (H + GY + 14), nodes = [], edges = [], key = x => x.id;
  const node = (id, x, y, title, sub, cls = '') => { const ch = prev && prev[id] !== undefined && prev[id] !== sub ? ' pulse' : ''; nodes.push({ id, sub }); return `<g class="nd ${cls}${ch}" data-n="${id}"><rect x="${x}" y="${y}" width="${W}" height="${H}" rx="8"/><text x="${x + 8}" y="${y + 17}" class="t1">${esc(title)}</text><text x="${x + 8}" y="${y + 34}" class="t2">${esc(sub.length > 24 ? sub.slice(0, 23) + '…' : sub)}</text></g>`; };
  const edge = (x1, y1, x2, y2, cls = '') => `<path class="edge ${cls}" d="M${x1} ${y1} C${x1 + 14} ${y1} ${x2 - 14} ${y2} ${x2} ${y2}"/>`;
  let g = ''; const hot = arenaHot(p.arena, p.task.effort);
  g += node('in', cx('Input'), mid - H / 2, 'Input task', `${p.task.category} · ${p.task.difficulty} · ${p.task.effort}`, 'in');
  g += node('gate', cx('Gate'), mid - H / 2, `Effort gate: ${p.tier}`, `${p.ctx.budget} tok · ${p.usage}`, 'gate');
  g += node('proj', cx('Proj'), mid - H / 2, p.project ? 'Project & tree' : 'No project', p.project ? p.project.title.slice(0, 18) + ' · ' + p.project.path.slice(0, 16) + (p.project.skills && p.project.skills.length ? ' · ' + p.project.skills.length + ' skill' + (p.project.skills.length > 1 ? 's' : '') : '') : 'pick a project pill', 'proj');
  g += node('agent', cx('Agent'), mid - H / 2, p.kids.length || p.agent.role === 'agent' ? 'Agent' : 'Subagent', p.agent.name, 'agent');
  edges.push(edge(cx('Input') + W, mid, cx('Proj'), mid, 'on'), edge(cx('Proj') + W, mid, cx('Gate'), mid, p.project ? 'on' : 'off'), edge(cx('Gate') + W, mid, cx('Agent'), mid, 'on'));
  rows.forEach((r, i) => {
    const y = hasSub ? rowY(i) : mid - H / 2, ym = y + H / 2, mc = cx('Model'), r0 = r.route;
    if (hasSub) { g += node('sub' + i, cx('Sub'), y, 'Subagent', r.item.name, 'sub'); edges.push(edge(cx('Agent') + W, mid, cx('Sub'), ym, 'on')); }
    g += node('model' + i, mc, y, r0.provider ? 'Model' : p.handoff ? 'Handoff' : 'No provider', r0.provider ? `${r0.provider}/${r0.model}` : p.handoff || 'configure a key', r0.provider || p.handoff ? 'model' : 'model none');
    edges.push(edge((hasSub ? cx('Sub') : cx('Agent')) + W, hasSub ? ym : mid, mc, ym, r0.provider ? 'on' : 'off'));
    if (r0.fallback) { edges.push(`<path class="edge fb" d="M${mc + W / 2} ${y + H} v8"/>`); g += `<text x="${mc + 4}" y="${y + H + 20}" class="t2">↳ fallback ${esc(r0.fallback.provider)}/${esc(r0.fallback.model.slice(0, 18))}</text>`; }
    edges.push(edge(mc + W, ym, cx('Arena'), mid, hot ? 'on' : 'off'));
  });
  g += node('arena', cx('Arena'), mid - H / 2, p.arena && p.arena.stage ? 'Arena: ' + p.arena.stage : 'Arena tournament', p.arena && p.arena.stage ? (p.arena.round ? 'round ' + p.arena.round : 'in progress') : hot ? 'Spawn→Attack→Defend→Judge' : 'optional (off)', 'arena' + (hot ? ' hot' : ''));
  edges.push(edge(cx('Arena') + W, mid, cx('Dest'), mid, hot ? 'on' : 'off'));
  g += node('dest', cx('Dest'), mid - H / 2, 'Vault destination', (p.destLabel || destLabel(p.dest)).slice(0, 26), 'dest' + (p.arena && p.arena.track === 'Staged' ? ' hot' : ''));
  const vw = cx('Dest') + W + 10, fy = h + 14, fl = p.feed ? `<text class="t2 feedline" x="10" y="${fy}">${esc('Feed: ' + p.feed.items.map(i => (i.on ? '● ' : '○ ') + i.label).join('  ') + '   ·   ' + p.feed.dir)}</text>` : '', h2 = p.feed ? h + 22 : h;
  const changed = prev && nodes.some(x => prev[x.id] !== undefined && prev[x.id] !== x.sub), svg = `<svg class="rd${changed ? ' flash' : ''}" viewBox="0 0 ${vw} ${h2}" width="${vw}" height="${h2}" role="img" aria-label="${esc('Routing diagram. ' + summaryText(p))}">${edges.join('')}${g}${fl}</svg>`;
  return { svg, state: Object.fromEntries(nodes.map(x => [x.id, x.sub])) };
}

// ---- prompts per task category (reasoning style comes from the effort level)
export const SYS = {
  triage: 'Classify the user task, say which kinds of work it needs (summarize, link, refine, review, research) and why. Be brief.',
  linking: 'Suggest [[wikilinks]] and #tags for this note. Use ONLY note titles from the provided title list. Return a short bullet list with a reason for each.',
  'prompt-refine': 'Rewrite the rough prompt as a clear structured prompt (goal, context, constraints, desired output) using only the provided vault notes. Use [[wikilinks]] only from the title list. Return Markdown only.',
  summarize: 'Summarize the note in at most 8 bullet points. Keep names and numbers exact.',
  engineering: 'Review the note as a code/spec reviewer. List concrete issues, risks and missing cases, most important first, each with a suggested fix.',
  research: 'Synthesize the provided notes into findings, contradictions and open questions. Cite note titles as [[links]].',
  custom: 'Follow the instruction in the note carefully.',
};
export const systemFor = (item, titles, effort) => `${item.systemPrompt || SYS[item.taskCategory]}\n${REASONING[effort].style}\nExisting note titles: ${titles.slice(0, 200).join(', ')}`;
