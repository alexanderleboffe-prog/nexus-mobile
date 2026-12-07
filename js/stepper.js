// Staged pipeline stepper: eight numbered stages mapped to nodes of the live routing diagram. Pure helpers (no DOM state).
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const STAGES = [
  { id: 'intent', label: 'Intent', nodes: () => ['in'] },
  { id: 'project', label: 'Project & Tree', nodes: () => ['proj'] },
  { id: 'context', label: 'Context & Files', nodes: () => ['gate'] },
  { id: 'agents', label: 'Skills & Agents', nodes: p => ['agent', ...p.kids.map((_, i) => 'sub' + i)] },
  { id: 'rules', label: 'Rules & Guardrails', nodes: () => ['proj', 'gate'] },
  { id: 'review', label: 'Review / Arena', nodes: () => ['arena'] },
  { id: 'execute', label: 'Execute', nodes: p => (p.kids.length ? p.kids : [p.single]).map((_, i) => 'model' + i) },
  { id: 'ship', label: 'Stage / Ship', nodes: () => ['dest'] },
];
export const pad = n => String(n + 1).padStart(2, '0');
export const nodesFor = (plan, i) => STAGES[i] ? STAGES[i].nodes(plan) : [];
// Which stage a live run is in: Arena stage names win, then running/saved flags.
export function liveStage({ running = false, arenaStage = '', saved = false } = {}) { if (saved) return 7; if (arenaStage) return /generat|attack|defend|judg/i.test(arenaStage) ? 5 : 6; return running ? 6 : -1; }
// Inspectable payload rows for a stage. Only plan facts (no note text, prompts or keys).
export function payload(plan, i, { files = 0, skills = [] } = {}) {
  const rows = plan.kids.length ? plan.kids : [plan.single], pj = plan.project, a = plan.arena;
  switch (STAGES[i] && STAGES[i].id) {
    case 'intent': return [['category', plan.task.category], ['difficulty', plan.task.difficulty], ['effort', plan.task.effort]];
    case 'project': return pj ? [['project', pj.title], ['path', pj.path + '/'], ['match', pj.high ? 'auto' : 'suggested']] : [['project', 'none matched; notes stay where they are']];
    case 'context': return [['scope', plan.ctx.scope], ['budget', '~' + plan.ctx.budget + ' tokens'], ['tier', plan.tier], ['attached files', String(files)]];
    case 'agents': return [['agent', plan.agent.name], ['role', plan.agent.role], ['subagents', rows.length && plan.kids.length ? plan.kids.map(k => k.item.name).join(', ') : 'none'], ['skills', skills.length ? skills.join(', ') : (pj && pj.skills ? pj.skills.length + ' attached' : 'none')]];
    case 'rules': return [['tree rules', pj ? 'project blueprint applies' : 'none'], ['writes', 'new notes only; edits to existing notes are queued'], ['low confidence', 'escalates to fallback model'], ['invariants', 'path, SSRF and secret rules are fixed']];
    case 'review': return [['arena', a && a.stage ? 'running: ' + a.stage + (a.round ? ' (round ' + a.round + ')' : '') : a && a.open ? 'ready' : a && a.on ? 'High/Max only' : 'off'], ['flow', 'generate → attack → defend → judge']];
    case 'execute': return rows.map((r, k) => ['model' + (rows.length > 1 ? ' ' + (k + 1) : ''), r.route.provider ? r.route.provider + ' / ' + r.route.model : 'none available']);
    case 'ship': return [['destination', plan.dest], ['existing notes', 'never overwritten']];
    default: return [];
  }
}
export function stepperHTML(active, live = -1, n = STAGES.length) {
  return `<ol class="stepper" role="list" aria-label="Pipeline stages">${STAGES.slice(0, n).map((s, i) => `<li><button type="button" data-stage="${i}" aria-pressed="${i === active}" ${i === active ? 'aria-current="step"' : ''} class="${i < active ? 'past' : ''}${i === live ? ' live' : ''}"><span class="sn gm">${pad(i)}</span><span class="sl">${esc(s.label)}</span></button></li>`).join('')}</ol>`;
}
export const payloadHTML = rows => `<dl class="spay">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
export const step = (i, d, n = STAGES.length) => Math.min(n - 1, Math.max(0, (i < 0 ? 0 : i) + d));
// Classes per diagram node id for stage `active`: lead (the stage), done (earlier stages), dim (later). null = no stepping (all normal).
export function classesFor(plan, active) {
  if (active == null || active < 0) return null; const out = {}, all = new Set(); const lead = new Set(nodesFor(plan, active));
  for (let i = 0; i < STAGES.length; i++) for (const id of nodesFor(plan, i)) all.add(id);
  for (const id of all) out[id] = lead.has(id) ? 'lead' : STAGES.slice(0, active).some((_, i) => nodesFor(plan, i).includes(id)) ? 'done' : 'dim';
  return out;
}

// Dry run: what a stage WOULD do, computed from the plan only. It never calls a model, the bridge or the vault.
export function dryRun(plan, i, { estimate = n => n, arenaN = 4, ctxNotes = 0, titleCount = 0, skills = [], feed = 0 } = {}) {
  const rows = plan.kids.length ? plan.kids : [plan.single], id = STAGES[i] && STAGES[i].id, calls = { model: 0, arena: 0 }, out = [];
  if (id === 'context') out.push(['would read', ctxNotes + ' linked notes, ' + titleCount + ' titles (local, redacted)'], ['cross-AI feed', feed + ' recent rows from _meta/ai-feed.json (titles only)'], ['would send', 'at most ~' + plan.ctx.budget + ' tokens']);
  else if (id === 'execute') { calls.model = rows.filter(r => r.route.provider).length; out.push(['would make', calls.model + ' model call(s)' + (rows.some(r => r.route.fallback) ? ' + a fallback only if the answer is low confidence' : '')], ...rows.map((r, k) => ['route ' + (k + 1), r.route.provider ? r.route.provider + ' / ' + r.route.model : 'no provider: Run stays disabled'])); }
  else if (id === 'review') { const on = plan.arena && (plan.arena.open || plan.arena.on); calls.arena = on ? estimate(arenaN) : 0; out.push(['would run', on ? 'Arena with ' + arenaN + ' variants, about ' + calls.arena + ' model calls (asks you first)' : 'nothing: Arena is off']); }
  else if (id === 'ship') { const pj = plan.project, dir = plan.dest === 'inbox-ai-sync' ? '_inbox/ai-sync/' : plan.dest === 'handoff-file' ? '_handoff/' : null;
    out.push(['would write', dir ? 'a NEW file at ' + dir + '<title>.md' : 'nothing to disk (preview only)'], ['project folder', pj ? pj.path + '/ (read-only; nothing is moved into it)' : 'none matched'], ['feed entry', dir ? '_meta/ai-feed.json gets one row (title, path, AI name; no prompt text)' : 'none'], ['would touch', 'no existing note']); }
  else if (id === 'project') out.push(['would resolve', plan.project ? plan.project.path + '/' : 'no project: notes stay where they are'], ['would move', 'nothing (resolution is read-only)']);
  else if (id === 'agents') out.push(['skills attached', skills.length ? skills.map(x => 'skill:' + x).join(', ') : plan.project && plan.project.skills && plan.project.skills.length ? plan.project.skills.map(x => 'skill:' + (x.id || x)).join(', ') : 'none'], ['would run', 'no skill script (scripts never run silently)']);
  else out.push(['would send', 'nothing']);
  return { rows: out, calls, sent: false };
}
