// AI layer: provider list, context packs, prompt refiner, auto-filing. All provider traffic goes through the local bridge.
// Defaults below come from provider docs as known when written; they were NOT re-verified live — edit them in Settings.
import { splitFM } from './md.js';
import { readJson, parseLine, BridgeError, PAGE_MSG } from './net.js';
import { api } from './store.js';   // desktop: 127.0.0.1:8931, never the app's own origin (that answers with index.html)

export const PROVIDERS = {
  anthropic: { label: 'Claude (Anthropic)', model: 'claude-sonnet-5-5', web: 'https://claude.ai/new' },
  openai: { label: 'ChatGPT (OpenAI)', model: 'gpt-4o', web: 'https://chatgpt.com/' },
  gemini: { label: 'Gemini', model: 'gemini-3.8-flash', web: 'https://gemini.google.com/app' },
  xai: { label: 'Grok (xAI)', model: 'grok-4', web: 'https://grok.com/' },
  ollama: { label: 'Ollama (local, no key)', model: 'llama3.1', web: null },
};
export const cfg = {
  get: () => ({ models: {}, browserKeys: {}, zeroKey: true, useHistory: false, budget: 3000, syncOn: false, syncFolder: '', appendToActive: false, ...JSON.parse(localStorage.getItem('nx-ai') || '{}') }),
  set: c => localStorage.setItem('nx-ai', JSON.stringify(c)),
};
export const model = (c, p) => c.models[p] || PROVIDERS[p].model;

export async function call(session, provider, prompt, system = '', test = false, opts = {}) {
  const c = cfg.get();
  const r = await fetch(api(test ? '/api/ai/test' : '/api/ai'), {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nexus-Token': session.token },
    body: JSON.stringify({ provider, model: opts.model || model(c, provider), prompt, system, key: c.zeroKey ? '' : (c.browserKeys[provider] || ''), max_tokens: opts.maxTokens }),
  });
  return (await readJson(r)).text;
}

// Streaming: bridge sends NDJSON ({"t":delta} ... {"done":true} | {"error":msg}); onDelta gets each piece, returns full text.
export async function stream(session, provider, prompt, system, onDelta, opts = {}) {
  const c = cfg.get();
  const r = await fetch(api('/api/ai/stream'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nexus-Token': session.token },
    body: JSON.stringify({ provider, model: opts.model || model(c, provider), prompt, system, key: c.zeroKey ? '' : (c.browserKeys[provider] || ''), max_tokens: opts.maxTokens }) });
  if (!r.ok || /html/i.test(r.headers.get('content-type') || '')) { await readJson(r); throw new BridgeError(PAGE_MSG); }   // readJson throws the precise error first
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', text = '';
  for (;;) {
    const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true });
    let i; while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line) continue;
      const m = parseLine(line); if (m.error) throw new Error(m.error); if (m.t) { text += m.t; onDelta(text); }
    }
  }
  return text;
}

// Context = current note + 1-hop wikilinked notes + notes sharing a tag, trimmed to a token budget (~4 chars/token).
export function contextPack(vault, path, budgetTokens, opts = { links: true, tags: true }) {
  const cur = vault.files.get(path), parts = [{ path, text: splitFM(cur.text).body, kind: 'current' }], seen = new Set([path]);
  if (opts.links) for (const l of cur.links) { const r = vault.resolve(l); if (r.path && !seen.has(r.path)) { seen.add(r.path); parts.push({ path: r.path, text: splitFM(vault.files.get(r.path).text).body, kind: 'linked' }); } }
  if (opts.tags) for (const f of vault.files.values()) if (!seen.has(f.path) && f.tags.some(t => cur.tags.includes(t))) { seen.add(f.path); parts.push({ path: f.path, text: splitFM(f.text).body, kind: 'tag' }); }
  let left = budgetTokens * 4; const used = [];
  for (const p of parts) { if (left <= 200) break; const t = p.text.slice(0, Math.max(200, Math.min(left, p.kind === 'current' ? left : 1500))); left -= t.length; used.push({ ...p, text: t }); }
  const linked = used.filter(u => u.kind === 'linked').length, tagged = used.filter(u => u.kind === 'tag').length;
  return { used, pill: `Sending: Current Note${linked ? ` + ${linked} linked` : ''}${tagged ? ` + ${tagged} by tag` : ''} (~${Math.round((budgetTokens * 4 - left) / 4)} tokens)` };
}
export const packetText = (pack, extra = '') => pack.used.map(u => `### ${u.path}${u.kind === 'current' ? ' (current note)' : ''}\n${u.text}`).join('\n\n') + (extra ? '\n\n---\n' + extra : '');

export const REFINER = titles => `You refine rough prompts. Using ONLY the vault notes provided, rewrite the user's rough prompt as a clear, structured prompt (goal, context, constraints, desired output). If you reference existing notes, use [[wikilinks]] exactly from this title list: ${titles.slice(0, 200).join(', ')}. You may add #tags. Return Markdown only.`;

export function suggestions(text, vault) {
  const links = [...new Set([...text.matchAll(/\[\[([^\]|#\n]+)/g)].map(m => m[1].trim()))];
  return { links, tags: [...new Set([...text.matchAll(/(^|\s)#([A-Za-z_][\w/-]*)/g)].map(m => m[2]))], existing: links.filter(l => vault.resolve(l).path) };
}

// Frontmatter for AI-written notes; `parent_note` ties them back to the note that triggered them.
export const aiNote = (text, { model, parent }) => `---\nsource_model: ${JSON.stringify(model)}\ntimestamp: ${new Date().toISOString()}\nparent_note: ${JSON.stringify('[[' + parent.replace(/\.md$/, '') + ']]')}\n---\n${text.trim()}\n`;

// Which providers the router may use. Zero-Key Mode: only local Ollama; everything else goes through the user's own apps (MCP, CLI, browser) as handoffs.
export function availableProviders(session, c) {
  const a = new Set();
  for (const p of Object.keys(PROVIDERS)) {
    if (c.zeroKey && p !== 'ollama') continue;
    if ((session && session.providers[p]) || (p !== 'ollama' && c.browserKeys[p])) a.add(p);
  }
  return a;
}
// Prompt for an MCP-connected app (Claude Desktop, Claude Code, Codex, Gemini CLI): it reads the vault through the nexus-vault tools and files its answer as a draft.
export const mcpPrompt = (path, task = '') => `Use the nexus-vault MCP tools. Read the note "${path}" with vault_read_note, search related notes with vault_search, and look for relevant past conversations with vault_search_history before answering.${task ? '\n\nTask: ' + task : ''}\n\nWhen done, save your answer with vault_write_draft (it lands in _inbox/ai-sync/ for review). Do not edit existing notes.`;

// Search terms for past-conversation retrieval: the note title plus its most frequent longer words (no model needed).
export function historyQuery(title, body) {
  const stop = new Set('this that with from have will your about there their would which what when where into than then them they been were also just like some more only other very could should because'.split(' '));
  const freq = new Map(); for (const w of (body.toLowerCase().match(/[a-z][a-z'-]{4,}/g) || [])) if (!stop.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
  const top = [...freq].sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x[0]);
  return [...new Set([...title.toLowerCase().match(/[a-z0-9][a-z0-9'-]{2,}/g) || [], ...top])].slice(0, 6).join(' ');
}
export const historyText = hits => hits.length ? '### Past conversations (excerpts)\n' + hits.slice(0, 3).map(h => `- ${h.path}: ${String(h.excerpt || '').replace(/\s+/g, ' ').slice(0, 500)}`).join('\n') : '';
