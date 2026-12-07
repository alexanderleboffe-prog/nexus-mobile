// Session capture in the app without the bridge: recognise pasted chats / share links and build a Sessions/ note
// (same naming and frontmatter as session_link.py: "Sessions/<date> - <Tool> - <Title>.md", source = claude|codex|chatgpt|gemini|grok|other).
const HOSTS = [['chatgpt.com', 'ChatGPT'], ['chat.openai.com', 'ChatGPT'], ['claude.ai', 'Claude'], ['gemini.google.com', 'Gemini'], ['g.co/gemini', 'Gemini'], ['grok.com', 'Grok'], ['x.com/i/grok', 'Grok']];
export const chatHost = url => (HOSTS.find(([h]) => String(url || '').toLowerCase().includes(h)) || [])[1] || null;
// A transcript: at least two speaker turns like "User:", "You said:", "ChatGPT said:", "### assistant", "Human:".
const TURN = /^(?:#{1,3}\s*)?(user|you|human|me|assistant|ai|chatgpt|claude|gemini|grok|codex|model)(?:\s+said)?\s*:?\s*$|^(user|you|human|assistant|chatgpt|claude|gemini|grok)\s*:/gim;
export const looksLikeChat = text => (String(text || '').match(TURN) || []).length >= 2;
export function toolOf(text, url) {
  const h = chatHost(url); if (h) return h;
  const t = String(text || '').slice(0, 4000).toLowerCase();
  return /\bchatgpt\b/.test(t) ? 'ChatGPT' : /\bgemini\b/.test(t) ? 'Gemini' : /\bgrok\b/.test(t) ? 'Grok' : /\bcodex\b/.test(t) ? 'Codex' : /\bclaude\b/.test(t) ? 'Claude' : 'Web';
}
const AI = { claude: 'claude', codex: 'codex', chatgpt: 'chatgpt', gemini: 'gemini', grok: 'grok' };
const hash = s => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16).padStart(8, '0');
// text is already redacted by the caller; url-only (login-gated) gives a stub the user can fill later.
export function sessionNote({ text = '', url = '', source = '', redactions = 0, date = new Date().toISOString().slice(0, 10) }) {
  const tool = source ? ({ chatgpt: 'ChatGPT', gemini: 'Gemini', grok: 'Grok', claude: 'Claude', codex: 'Codex' }[source.toLowerCase()] || toolOf(text, url)) : toolOf(text, url), first = (text.split('\n').map(l => l.replace(/^(?:#{1,3}\s*)?(user|you|human)(\s+said)?\s*:?\s*/i, '').trim()).find(l => l.length > 3) || (url ? 'Shared chat' : 'Session'));
  const title0 = first.replace(/https?:\/\/\S+/g, '').replace(/[^\w\s'-]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 7).join(' ').slice(0, 48) || 'Session', title = title0[0].toUpperCase() + title0.slice(1);
  const id = hash(url || (source ? source + ':' + first.toLowerCase() : text)), body = text.trim() || `Shared chat link: ${url}\n\nThe page needs a login, so nothing was fetched. Open the link, copy the conversation and paste it into Collect to fill this note.`;
  const path = `Sessions/${date} - ${tool} - ${title}.md`;
  const fm = ['---', `title: ${JSON.stringify(title)}`, `source: ${AI[tool.toLowerCase()] || 'other'}`, `source_path: ${JSON.stringify(url || 'pasted')}`, `session_id: ${JSON.stringify(id)}`, ...(url ? [`url: ${JSON.stringify(url)}`] : []), `date: ${date}`, 'tags: [session]', 'linked_files: []', '---'];
  return { path, id, text: `${fm.join('\n')}\n# ${title}\n${redactions} secret redactions.\n\n## Transcript\n${body}\n` };
}
// Same session_id already in the vault -> reuse that path (re-import updates, never duplicates).
export const existingPath = (files, id) => { for (const f of files) if (f.path.startsWith('Sessions/') && String(f.text || '').slice(0, 600).includes(`session_id: ${JSON.stringify(id)}`)) return f.path; return null; };
