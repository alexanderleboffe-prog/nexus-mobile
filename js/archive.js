// Past-conversation importers -> _archive/<provider>/YYYY-MM/<title> <id>.md. Pure functions: they return candidates and write nothing.
// Candidate: {path (full, with .md), abs: true, text, source_id, provider, month, msgs}. The same path is produced for the same conversation id,
// so re-importing an export is detected as "already archived" by path (and by source_id in frontmatter).
// Formats: ChatGPT mapping/current_node and Claude conversations/projects follow the published export shapes seen in fixtures; Gemini (Takeout
// "My Activity") and Grok shapes are best-effort and NOT verified against a real export: unknown shapes fall back to the generic importer.
import { safeName, sha, withSource } from './collect.js';

const q = s => JSON.stringify(String(s ?? ''));
const toIso = t => { const d = typeof t === 'number' ? new Date(t * (t < 1e12 ? 1000 : 1)) : new Date(t); return isNaN(d) ? '' : d.toISOString(); };
const month = iso => /^\d{4}-\d{2}/.test(iso) ? iso.slice(0, 7) : 'unknown';
const PROVIDERS = ['chatgpt', 'claude', 'gemini', 'grok', 'other'];
export const archiveProviders = PROVIDERS;

function render({ provider, id, title, created, updated, model, tags, extra = [], msgs, appendix = '' }) {
  const fm = [`provider: ${provider}`, `conversation_id: ${q(id)}`, created && `created: ${created}`, updated && `updated: ${updated}`, model && `model: ${q(model)}`, tags && tags.length && `tags: [${tags.map(t => q(t)).join(', ')}]`, ...extra].filter(Boolean).join('\n');
  const body = `# ${title || 'Conversation'}\n\n` + msgs.map(m => `## ${m.role === 'user' ? 'User' : 'Assistant'}${m.t ? ' · ' + m.t : ''}${m.model ? ' · ' + m.model : ''}\n\n${m.text}`).join('\n\n') + appendix;
  return { fm, body };
}
async function candidate(provider, id, parts, srcName) {
  const iso = parts.created, mo = month(iso), source_id = `${provider}:${id}`, h = (await sha(source_id)).slice(0, 6);
  const { fm, body } = render({ provider, id, ...parts });
  const text = await withSource(`---\n${fm}\n---\n${body}`, { source: `${provider} export: ${srcName}`, source_id, created: iso });
  return { path: `_archive/${provider}/${mo}/${safeName(parts.title || 'Conversation')} ${h}.md`, abs: true, text, source_id, provider, month: mo, msgs: parts.msgs.length };
}

// ---------- ChatGPT: walk current_node -> parent; optional alternate branches ----------
const VISIBLE_ROLES = new Set(['user', 'assistant']);
function gptText(msg, unknown) {
  const c = msg.content || {}, t = c.content_type;
  if (t === 'text' || t === 'multimodal_text') return (c.parts || []).map(p => typeof p === 'string' ? p : (p && p.content_type ? `[${p.content_type}]` : '')).filter(Boolean).join('\n').trim();
  if (t === 'code') return '```' + (c.language && c.language !== 'unknown' ? c.language : '') + '\n' + String(c.text || '') + '\n```';
  if (t === 'execution_output' || t === 'thoughts' || t === 'reasoning_recap' || t === 'model_editable_context' || t === 'user_editable_context') return '';   // hidden reasoning / system context: not part of the visible chat
  if (t) unknown.add(t);
  return typeof c.text === 'string' ? c.text.trim() : '';
}
export function walkChatGPT(c, { branches = false } = {}) {
  const m = c.mapping || {}, path = []; let id = c.current_node, guard = 0;
  if (!id || !m[id]) id = Object.keys(m).filter(k => !(m[k].children || []).length).sort((a, b) => ((m[b].message && m[b].message.create_time) || 0) - ((m[a].message && m[a].message.create_time) || 0))[0];   // missing current_node: newest leaf
  while (id && m[id] && guard++ < 20000) { path.unshift(id); id = m[id].parent; }
  const onPath = new Set(path), unknown = new Set(), models = new Set();
  const conv = ids => ids.map(i => m[i] && m[i].message).filter(x => x && x.author && VISIBLE_ROLES.has(x.author.role) && !(x.metadata && x.metadata.is_visually_hidden_from_conversation))
    .map(x => { const mod = x.metadata && x.metadata.model_slug; if (mod) models.add(mod); return { role: x.author.role, text: gptText(x, unknown), t: toIso(x.create_time), model: x.author.role === 'assistant' ? mod : '' }; }).filter(x => x.text);
  const msgs = conv(path); let alt = [], nBranches = 0;
  for (const nid of path) for (const ch of (m[nid].children || [])) if (!onPath.has(ch)) {
    nBranches++; if (!branches || alt.length >= 20) continue;
    const chain = []; let k = ch, g = 0; while (k && m[k] && g++ < 30) { chain.push(k); k = (m[k].children || [])[0]; }
    const part = conv(chain); if (part.length) alt.push({ at: msgs.length, part });
  }
  return { msgs, models: [...models], unknown: [...unknown], nBranches, alt };
}
export async function fromChatGPT(data, { name = 'conversations.json', branches = false } = {}) {
  const out = [];
  for (const c of data) {
    const w = walkChatGPT(c, { branches }); if (!w.msgs.length) continue;
    const appendix = w.alt.length ? '\n\n## Alternate branches\n\n' + w.alt.map((a, i) => `### Branch ${i + 1} (diverges after message ${a.at})\n\n` + a.part.map(x => `**${x.role === 'user' ? 'User' : 'Assistant'}:** ${x.text}`).join('\n\n')).join('\n\n') : '';
    out.push(await candidate('chatgpt', c.conversation_id || c.id || await sha(c.title + c.create_time), {
      title: c.title, created: toIso(c.create_time), updated: toIso(c.update_time), model: w.models.join(', ') || c.default_model_slug || '', msgs: w.msgs, appendix,
      extra: [`branches: ${w.nBranches}`, w.unknown.length && `unrecognized_content_types: [${w.unknown.map(q).join(', ')}]`, c.gizmo_id && `gpt: ${q(c.gizmo_id)}`, c.is_archived && 'was_archived: true'] }, name));
  }
  return out;
}

// ---------- Claude: conversations.json (+ optional projects.json for project names / project notes) ----------
function claudeText(x) {
  const parts = (x.content || []).filter(p => p && p.type === 'text' && typeof p.text === 'string').map(p => p.text);
  let t = (parts.join('\n') || x.text || '').trim();
  const att = (x.attachments || []).filter(a => a && a.file_name).map(a => `- attachment: ${a.file_name}`); if (att.length) t += (t ? '\n\n' : '') + att.join('\n');
  return t;
}
export async function fromClaude(data, { name = 'conversations.json', projects = [] } = {}) {
  const pm = new Map(projects.map(p => [p.uuid, p.name])), out = [];
  for (const c of data) {
    const msgs = (c.chat_messages || []).map(x => ({ role: x.sender === 'human' ? 'user' : 'assistant', text: claudeText(x), t: toIso(x.created_at) })).filter(x => x.text); if (!msgs.length) continue;
    const proj = pm.get(c.project_uuid || (c.project && c.project.uuid)) || (c.project && c.project.name) || '';
    out.push(await candidate('claude', c.uuid || await sha(c.name + c.created_at), { title: c.name || (msgs[0].text.slice(0, 60)), created: toIso(c.created_at), updated: toIso(c.updated_at), tags: proj ? ['project/' + safeName(proj).replace(/ /g, '-')] : [],
      extra: [proj && `project: ${q(proj)}`, c.summary && `summary: ${q(String(c.summary).slice(0, 500))}`], msgs }, name));
  }
  for (const p of projects) {     // project notes: description + document names, with document text capped
    const docs = (p.docs || []).map(d => `### ${d.filename || 'document'}\n\n${String(d.content || '').slice(0, 20000)}`).join('\n\n');
    const text = await withSource(`---\nprovider: claude\nkind: project\ncreated: ${toIso(p.created_at)}\n---\n# ${p.name || 'Project'}\n\n${p.description || ''}\n\n${p.prompt_template ? '## Instructions\n\n' + p.prompt_template + '\n\n' : ''}${docs}`, { source: `claude export: projects.json`, source_id: 'claude-project:' + p.uuid, created: toIso(p.created_at) });
    out.push({ path: `_archive/claude/projects/${safeName(p.name || 'Project')}.md`, abs: true, text, source_id: 'claude-project:' + p.uuid, provider: 'claude', month: 'projects', msgs: 0 });
  }
  return out;
}

// ---------- Gemini Takeout "My Activity" (best-effort) ----------
const stripHtml = h => String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
export async function fromGeminiActivity(data, name = 'MyActivity.json') {
  const out = [];
  for (const it of data) {
    const prompt = String(it.title || '').replace(/^(Prompted|Asked)\s+/i, '').trim(), reply = stripHtml((it.safeHtmlItem || []).map(x => x.html || x.text || '').join('\n')); if (!prompt) continue;
    out.push(await candidate('gemini', await sha(it.time + prompt), { title: prompt.slice(0, 70), created: toIso(it.time), msgs: [{ role: 'user', text: prompt, t: toIso(it.time) }, ...(reply ? [{ role: 'assistant', text: reply }] : [])], extra: ['format: "takeout-activity (unverified)"'] }, name));
  }
  return out;
}

// ---------- generic: {title, messages:[{role|author|sender, text|content|message, time|created_at}]} or an array of those ----------
const roleOf = r => /^(user|human|me|you)$/i.test(r) ? 'user' : /^(assistant|ai|model|gemini|grok|claude|chatgpt|bot)$/i.test(r) ? 'assistant' : '';
export async function fromGeneric(data, provider = 'other', name = 'export.json') {
  const list = Array.isArray(data) ? data : [data], out = [];
  for (const c of list) {
    const arr = c.messages || c.chat_messages || c.conversation || c.turns || []; if (!Array.isArray(arr)) continue;
    const msgs = arr.map(x => ({ role: roleOf(x.role || x.author || x.sender || x.from || ''), text: String(typeof x.content === 'string' ? x.content : x.text || x.message || (Array.isArray(x.content) ? x.content.map(p => p.text || '').join('\n') : '') || '').trim(), t: toIso(x.time || x.timestamp || x.created_at || x.create_time) })).filter(x => x.role && x.text);
    if (!msgs.length) continue; const first = msgs[0].text.slice(0, 60);
    out.push(await candidate(provider, c.id || c.uuid || await sha(JSON.stringify(msgs).slice(0, 4000)), { title: c.title || c.name || first, created: toIso(c.created_at || c.create_time || c.time) || msgs[0].t, msgs }, name));
  }
  return out;
}

// Markdown/text thread: kept verbatim, filed by provider and file date.
export async function fromMarkdownArchive(name, text, provider = 'other', mtime = 0) {
  const iso = mtime ? new Date(mtime).toISOString() : '', id = 'sha:' + await sha(text), mo = month(iso), title = (text.match(/^#\s+(.+)$/m) || [])[1] || name.replace(/\.(md|txt|markdown)$/i, '');
  return { path: `_archive/${provider}/${mo}/${safeName(title)} ${id.slice(4, 10)}.md`, abs: true, text: await withSource(text, { source: 'file:' + name, source_id: id, created: iso }), source_id: id, provider, month: mo, msgs: 0 };
}

// Detect the export kind; `hint` (a provider name) forces the generic path.
export async function fromArchiveJson(json, { name = 'export.json', provider = '', branches = false, projects = [] } = {}) {
  let data; try { data = typeof json === 'string' ? JSON.parse(json) : json; } catch { throw new Error('Not valid JSON.'); }
  if (data && !Array.isArray(data) && typeof data === 'object') { if (Array.isArray(data.conversations)) data = data.conversations; else data = [data]; }
  if (!Array.isArray(data) || !data.length || typeof data[0] !== 'object') throw new Error('Unsupported JSON: expected an array of conversations.');
  const f = data[0]; let out;
  if (!provider || provider === 'chatgpt') { if (f.mapping) out = await fromChatGPT(data, { name, branches }); }
  if (!out && (!provider || provider === 'claude') && f.chat_messages) out = await fromClaude(data, { name, projects });
  if (!out && (!provider || provider === 'gemini') && (f.safeHtmlItem || /gemini/i.test(f.header || '')) && f.title) out = await fromGeminiActivity(data, name);
  if (!out) out = await fromGeneric(data, provider || 'other', name);
  if (!out.length) throw new Error('No conversations with messages found in this file.');
  return out;
}
export const isProjectsJson = d => Array.isArray(d) && d.length && typeof d[0] === 'object' && 'uuid' in d[0] && ('docs' in d[0] || 'prompt_template' in d[0] || ('name' in d[0] && !('chat_messages' in d[0]) && !('mapping' in d[0])));
