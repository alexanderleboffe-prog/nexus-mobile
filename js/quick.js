// Quick Actions: the six one-tap buttons (Today, Tools, Ctrl+K), the Arena pipeline view, and the off-desktop fallbacks.
export const ACTIONS = [
  ['save', '✎', 'Save Note', 'Quick note: auto-filed, secrets redacted, linked to Projects/Areas'],
  ['arena', '🏟', 'Run Arena', 'Run the Arena on the open note with smart defaults'],
  ['sharpen', '✦', 'Sharpen Prompt', 'Turn the open note into a sharp Goal / Context / Constraints / Output prompt'],
  ['handoff', '⇄', 'Copy Handoff', 'Copy the 4-part handoff block (state, done, constraints, next step)'],
  ['sync', '⟳', 'Sync & Heal', 'Stop duplicate bridges, validate the vault, push it (phone: flush the GitHub queue)'],
  ['pulse', '◔', 'Paper Pulse', 'Feed pulse + bot pipeline in PAPER mode, 3-line summary'],
  ['stock', '▲', 'Run Stock Agent', 'Memory + feeds + 5 risk gates, PAPER orders only; brief in Trading/Stock-Agent-<date>.md'],
];
export const gridHTML = esc => `<div class="qgrid" role="group" aria-label="Quick actions">${ACTIONS.map(([id, ic, label, tip]) =>
  `<button class="qa" data-quick="${id}" title="${esc(tip)}"><span aria-hidden="true">${ic}</span>${esc(label)}</button>`).join('')}</div>`;

// Arena events -> the 4 visible stages
export const STAGES = ['Frame', 'Compete', 'Score', 'Verdict'];
export function stageOf(e) {
  if (!e) return 0;
  if (e.type === 'done') return 3;
  if (e.type === 'start' || e.type === 'call') return e.role === 'judge' ? 2 : 1;
  return e.type === 'round' ? 1 : 0;
}
export const pipelineHTML = (stage, line, esc) => `<ol class="pipe" aria-live="polite">${STAGES.map((s, i) =>
  `<li class="${i < stage ? 'done' : i === stage ? 'on' : ''}">${i < stage ? '✓ ' : ''}${s}</li>`).join('')}</ol><p class="muted">${esc(line || '')}</p>`;

// Sharpen Prompt without a model: a structured template from the note body
export function sharpen(text, title = '') {
  const body = String(text || '').replace(/^---[\s\S]*?\n---\s*/, '').trim(), lines = body.split('\n').map(l => l.trim()).filter(Boolean);
  const goal = (lines.find(l => !l.startsWith('#')) || title || 'Describe the goal').replace(/^[-*]\s*/, '');
  const cons = lines.filter(l => /\b(must|never|always|only|don't|do not|keep)\b/i.test(l)).slice(0, 6);
  return `## Goal\n${goal}\n\n## Context\n${body.slice(0, 1500) || '-'}\n\n## Constraints\n${cons.map(c => '- ' + c.replace(/^[-*]\s*/, '')).join('\n') || '- Keep the change small; ask if anything is ambiguous.'}\n\n## Output\nA concise answer with the exact steps or code, then one line on what was not checked.\n`;
}

// Copy Handoff off-desktop: same 4 parts as scripts/nexus_resume.py, from the notes already loaded
const CONSTRAINTS = ['Never read or touch C:\\Users\\Alexander\\Desktop\\vault or any folder named `vault` outside Documents\\NexusVault.',
  'Trading stays PAPER (EXECUTION_MODE=paper); feed signals are signal_only: true.', 'Never commit secrets or .env files; files stay under 10 MB.'];
export function handoffText(files) {
  const all = [...files], ses = all.filter(f => /^Sessions\/[^/]+\.md$/.test(f.path)).sort((a, b) => b.path.localeCompare(a.path)).slice(0, 3);
  const states = all.filter(f => /^Projects\/[^/]+\/_STATE\.md$/.test(f.path)).sort((a, b) => (b.mtime || 0) - (a.mtime || 0)).slice(0, 2);
  const texts = [...states, ...ses.slice(0, 1)].map(f => f.text || ''), tasks = texts.flatMap(t => [...t.matchAll(/^\s*[-*] \[( |x|X)\] (.+)$/gm)]);
  const done = tasks.filter(m => m[1] !== ' ').map(m => m[2]).slice(0, 6), todo = tasks.filter(m => m[1] === ' ').map(m => m[2]);
  const name = f => f.path.split('/').pop().replace(/\.md$/, '');
  return ['Continue my work from my Nexus Vault notes below; ask only if something is ambiguous.',
    '## Current state\n' + (ses.length ? 'Latest session: ' + name(ses[0]) : 'No sessions yet') + (states.length ? ' · Projects: ' + states.map(s => s.path.split('/')[1]).join(', ') : ''),
    '## Completed steps\n' + (done.map(d => '- ' + d).join('\n') || '- none recorded'),
    '## Active constraints\n' + CONSTRAINTS.map(c => '- ' + c).join('\n'),
    '## Exact next step\n' + (todo[0] || (ses.length ? 'Continue from session ' + name(ses[0]) : 'No open next step found: ask what to do next'))].join('\n\n') + '\n';
}

// Paper Pulse off-desktop: read-only summary of the committed feed
export function pulseLines(feedText, bot) {
  let f = {}; try { f = JSON.parse(feedText || '{}'); } catch { /* unreadable feed */ }
  const bad = Object.entries(f.feed_health || {}).filter(([, s]) => s !== 'ok').map(([k]) => k);
  const age = f.generated_at ? Math.round((Date.now() - Date.parse(f.generated_at)) / 60000) + ' min old' : 'age unknown';
  return [`Feed: ${(f.signals || []).length} signals, ${age}${bad.length ? ', degraded: ' + bad.join(', ') : ''}`,
    `Bot (PAPER): ${bot && bot.paused ? 'paused by kill switch' : 'armed, paper only'}`, 'Run the bot from the desktop app or `nexus pulse` for fresh intents.'];
}
