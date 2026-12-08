// AI card (pure): Project/Area pill, Target pill, Destination pill and the multi-lens Arena prompt for chat tabs.
import { CARDS, RUBRIC, clampN, DEFAULT_VARIANTS } from './arena.js';

// Targets. 'chat' = a logged-in chat tab (the app calls its API only when a key for it is configured, else copy + open the tab);
// 'mcp' = a CLI with the nexus-vault MCP server; 'local' = Ollama, which runs only when picked here.
export const TARGETS = [
  { id: 'claude', label: 'Claude Chat', kind: 'chat', provider: 'anthropic', web: 'https://claude.ai/new' },
  { id: 'chatgpt', label: 'ChatGPT', kind: 'chat', provider: 'openai', web: 'https://chatgpt.com/' },
  { id: 'gemini', label: 'Gemini', kind: 'chat', provider: 'gemini', web: 'https://gemini.google.com/app' },
  { id: 'grok', label: 'Grok', kind: 'chat', provider: 'xai', web: 'https://grok.com/' },
  // Local open-higgsfield studio (C:\Users\Alexander\Claude Code\open-higgsfield, `npx pnpm@10 dev`); no API, always copy + open.
  { id: 'higgsfield', label: 'Higgsfield Studio', kind: 'chat', provider: 'higgsfield', web: 'http://localhost:3000/' },
  { id: 'claude-code', label: 'Claude Code', kind: 'mcp' },
  { id: 'codex', label: 'Codex', kind: 'mcp' },
  { id: 'gemini-cli', label: 'Gemini CLI', kind: 'mcp' },
  { id: 'ollama', label: 'Local Ollama', kind: 'local', provider: 'ollama' },
  // Cloud Session: compact packet (project, latest session, repo pointer) + checkpoint note, then copy + open claude.ai
  { id: 'cloud', label: 'Cloud Session', kind: 'cloud', web: 'https://claude.ai/new' },
];
const oneLine = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// Self-contained: a claude.ai chat cannot open the private repo, this PC or the bridge, so the task and context travel in the packet.
export function cloudPacket({ proj = '', task = '', latest = null, note = null, repo = '', branch = 'main' } = {}) {
  const t = String(task || '').trim(); if (!t) throw new Error('Type the task first: a Cloud Session needs one.');
  return ['# Nexus Cloud Session', `## Task\n${t.slice(0, 2000)}`, `Project: ${proj || '(none)'}`,
    note && note.body ? `## Open note: ${note.path}\n${String(note.body).trim().slice(0, 4000)}` : '',
    latest ? `## Latest session: ${latest.path}\n${oneLine(latest.summary, 1500)}` : '',
    `Vault repo (private, for reference only): ${repo ? `${repo} @ ${branch}` : '(not configured)'}`,
    'You cannot open my PC, the private repo or my vault: work only from this packet. If one specific file is missing, ask me to paste it. Paper trading only. End with a short summary I can save to Sessions/.'].filter(Boolean).join('\n\n');
}
export const checkpointNote = (proj, packet, now = new Date()) => ({ path: `Sessions/Cloud checkpoint - ${safeFolder((proj || 'General').split('/').pop()) || 'General'}.md`,
  text: `---\ntype: session\nsource: cloud-session\nproject: ${oneLine(proj || 'General', 80)}\nupdated_at: ${now.toISOString()}\n---\n${packet}\n` });
export const DEFAULT_TARGET = 'claude';
export const targetById = id => TARGETS.find(t => t.id === id) || TARGETS.find(t => t.id === DEFAULT_TARGET);
// 'api' = this app calls the model (live stage bar); 'handoff' = copy + open the chat tab; 'mcp' = copy the MCP prompt; 'missing' = Ollama not running.
export const runMode = (t, avail) => t.kind === 'cloud' ? 'cloud' : t.kind === 'mcp' ? 'mcp' : avail.has(t.provider) ? 'api' : t.kind === 'local' ? 'missing' : 'handoff';

// Project / Area pills: one per folder directly under Projects/ or Areas/.
export function projectOptions(paths) {
  const seen = new Map();
  for (const p of paths) { const s = p.split('/'); if (s.length >= 3 && (s[0] === 'Projects' || s[0] === 'Areas') && s[1]) seen.set(s[0] + '/' + s[1], { kind: s[0], name: s[1], path: s[0] + '/' + s[1] }); }
  return [...seen.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}
const words = s => String(s).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4);
// Preselect: the open note's folder, the resolver's guess, a project the note links into, then name words in the task or path (Projects before Areas).
export function guessProject(opts, curPath = '', task = '', fallback = '', linked = []) {
  const byPath = opts.find(o => curPath.startsWith(o.path + '/')); if (byPath) return byPath.path;
  if (opts.some(o => o.path === fallback)) return fallback;
  const byLink = opts.find(o => linked.some(p => String(p).startsWith(o.path + '/'))); if (byLink) return byLink.path;
  const hay = (task + ' ' + curPath).toLowerCase(), byWord = [...opts].sort((a, b) => (a.kind === 'Projects' ? 0 : 1) - (b.kind === 'Projects' ? 0 : 1)).find(o => words(o.name).some(w => hay.includes(w)));
  return byWord ? byWord.path : '';
}
// Destination follows the project; Preview, the project itself, Sessions/ and every other project/area are one click away.
export const destOptions = (proj, opts = []) => ['Preview', ...(proj ? [proj] : []), 'Sessions', ...opts.map(o => o.path).filter(p => p !== proj)];
export const destDefault = proj => proj || 'Preview';
export const destLabel = d => d === 'Preview' ? 'Preview' : d.replace(/\/?$/, '/');
export const safeFolder = n => String(n).trim().replace(/[\\/:*?"<>|#^[\]]+/g, '-').replace(/^\.+/, '').slice(0, 60);

// Prompts for handoff targets. The Arena becomes one structured multi-lens prompt the chat model runs stage by stage.
export const chatPrompt = (task, context = '') => `${task.trim()}${context ? '\n\n---\nContext from my notes (read-only reference):\n\n' + context : ''}`;
export function arenaPrompt(task, context = '', n = DEFAULT_VARIANTS) {
  n = clampN(n); const lenses = CARDS.slice(0, n), w = Object.entries(RUBRIC).map(([k, v]) => `${k} ${v}`).join(', ');
  return `Run an Arena tournament on the task below. Show every stage under its own heading.

## 1. Spawn
Write ${n} independent complete solutions, one per lens:
${lenses.map((c, i) => `${i + 1}. ${c}`).join('\n')}

## 2. Attack
For each solution, list up to 5 attacks (what is wrong, what requirement it misses, what input breaks it), each labelled FATAL, MAJOR or MINOR.

## 3. Defend
For each solution, concede or rebut each attack with evidence, then write the revised solution.

## 4. Judge
Score each revised solution 0-10 on: ${w} (weights out of 100). A verified FATAL flaw always loses. Show the scores as a table.

## 5. Winner
Print the winning revised solution in full.

${chatPrompt('Task:\n' + task, context)}`;
}
// "+ New" project/area: folders only exist through files, so it writes a small hub note like the existing ones.
export const hubNote = (kind, name) => ({ path: `${kind}/${name}/${name}.md`, text: `---\ntype: ${kind === 'Areas' ? 'area' : 'project'}\ntitle: ${name}\nstatus: active\n---\n# ${name}\n` });
// Save-to pills: short whole words (the full path is the tooltip), never clipped mid-word.
export const destShort = d => d === 'Preview' ? 'Preview' : d === 'Sessions' ? 'Session' : d.startsWith('Areas/') ? 'Area' : 'Project';
// Chat delivery: the bridge queues the packet; the companion extension inserts it into an open tab and acks.
// Wait up to `timeout` ms for the ack (longer once the extension has claimed it). Returns 'delivered' | 'claimed' | 'none'.
export async function waitAck(check, { timeout = 1500, claimedTimeout = 3000, every = 250, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let st = 'none';
  for (let t = 0; t <= claimedTimeout; t += every) {
    const s = await check().catch(() => null); st = s && s.state === 'delivered' ? 'delivered' : s && s.state === 'claimed' ? 'claimed' : 'none';
    if (st === 'delivered' || (st !== 'claimed' && t >= timeout)) return st;
    await sleep(every);
  }
  return st;
}
export const deliveryText = (st, label) => st === 'delivered' ? `Delivered to the open ${label} tab` : `Copied + opened ${label}`;
// CLI targets: one-line PowerShell command that starts the CLI in the vault on the handoff file.
const CLI = { 'claude-code': ['claude', 'claude'], codex: ['codex', 'codex'], 'gemini-cli': ['gemini', 'gemini -i'] };
export const cliTool = id => (CLI[id] || [])[0] || '';
export function cliCommand(id, vaultPath, rel) {
  const c = CLI[id]; if (!c) return ''; const q = s => String(s).replace(/'/g, "''");
  return `${vaultPath ? `Set-Location -LiteralPath '${q(vaultPath)}'; ` : ''}${c[1]} "Read the handoff file ${String(rel).replace(/"/g, '')} in this folder and follow it."`;
}
