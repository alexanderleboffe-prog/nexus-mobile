// Importers: text/markdown, ChatGPT + Claude conversation JSON, safe ZIP. Output candidates only; nothing is written here.
// Candidate: {path, text, source_id, source}
import { checkPath } from './store.js';

export const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
export const safeName = s => (String(s).replace(/[\\/:*?"<>|\x00-\x1f#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled');
const iso = t => { const d = typeof t === 'number' ? new Date(t * 1000) : new Date(t); return isNaN(d) ? '' : d.toISOString(); };
const q = s => JSON.stringify(String(s)); // YAML-safe scalar

export async function withSource(body, { source, source_id, created }) {
  if (/^---\r?\n/.test(body)) { // keep the author's frontmatter; add ours only if the keys are absent
    const m = body.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (m && !/^source_id:/m.test(m[1])) body = body.replace(/^---\r?\n/, `---\nsource: ${q(source)}\nsource_id: ${q(source_id)}\n`);
    return body;
  }
  return `---\nsource: ${q(source)}\nsource_id: ${q(source_id)}\nimported: ${new Date().toISOString()}\n${created ? 'created: ' + created + '\n' : ''}---\n${body}`;
}

export async function fromText(name, text) {
  const id = 'sha:' + await sha(text);
  return { path: safeName(name.replace(/\.(md|txt|markdown)$/i, '')), text: await withSource(text, { source: 'file:' + name, source_id: id }), source_id: id };
}

function chatgpt(c) {
  const m = c.mapping || {}, seq = []; let id = c.current_node;
  while (id && m[id] && seq.length < 10000) { seq.unshift(m[id]); id = m[id].parent; }
  const msgs = seq.map(n => n.message).filter(x => x && x.author && x.author.role !== 'system' && x.content && Array.isArray(x.content.parts))
    .map(x => ({ role: x.author.role, text: x.content.parts.filter(p => typeof p === 'string').join('\n').trim(), t: x.create_time })).filter(x => x.text);
  return { id: 'chatgpt:' + (c.id || c.conversation_id || c.title), title: c.title, created: iso(c.create_time), msgs };
}
function claude(c) {
  const msgs = (c.chat_messages || []).map(x => ({ role: x.sender === 'human' ? 'user' : 'assistant', text: (x.text || (x.content || []).filter(p => p.type === 'text').map(p => p.text).join('\n') || '').trim(), t: x.created_at })).filter(x => x.text);
  return { id: 'claude:' + (c.uuid || c.name), title: c.name, created: iso(c.created_at), msgs };
}
export async function fromConversations(json, name = 'conversations.json') {
  let data; try { data = typeof json === 'string' ? JSON.parse(json) : json; } catch { throw new Error('Not valid JSON.'); }
  if (!Array.isArray(data) || !data.length || typeof data[0] !== 'object') throw new Error('Unsupported JSON: expected a ChatGPT or Claude conversations export (array of conversations).');
  const kind = data[0].mapping ? 'ChatGPT' : data[0].chat_messages ? 'Claude' : null;
  if (!kind) throw new Error('Unrecognised export format (no "mapping" or "chat_messages" in the first conversation).');
  const out = [];
  for (const c of data) {
    const v = kind === 'ChatGPT' ? chatgpt(c) : claude(c); if (!v.msgs.length) continue;
    const body = `# ${v.title || 'Conversation'}\n\n` + v.msgs.map(m => `## ${m.role === 'user' ? 'User' : 'Assistant'}${m.t ? ' · ' + iso(m.t) : ''}\n\n${m.text}`).join('\n\n');
    out.push({ path: 'AI Chats/' + safeName(v.title || 'Conversation'), text: await withSource(body, { source: kind + ' export: ' + name, source_id: v.id, created: v.created }), source_id: v.id });
  }
  if (!out.length) throw new Error('No messages found in this export.');
  return out;
}

// ---- ZIP (central directory; deflate-raw via DecompressionStream). Never executes anything; extracts text only.
const LIM = { entries: 2000, file: 5e6, total: 100e6 };
export async function fromZip(buf, name = 'archive.zip', opts = {}) {   // opts.json: also return raw .json entries ({rawJson, name}) for the archive importers
  const v = new DataView(buf), u8 = new Uint8Array(buf); let e = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Not a ZIP file.');
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
  if (n > LIM.entries) throw new Error('ZIP has too many entries (limit ' + LIM.entries + ').');
  const out = [], skipped = []; let total = 0;
  for (let k = 0; k < n; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Corrupt ZIP directory.');
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const fn = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    if (fn.endsWith('/')) continue;
    const isJson = opts.json && /\.json$/i.test(fn);
    try { checkPath(fn.replace(/\.(txt|markdown)$/i, '.md').replace(/\.json$/i, '.md')); } catch { skipped.push(fn + ' (unsafe or unsupported path)'); continue; }
    if (!isJson && !/\.(md|txt|markdown)$/i.test(fn)) { skipped.push(fn + ' (not a note)'); continue; }
    if (usize > LIM.file || (total += usize) > LIM.total) { skipped.push(fn + ' (too large)'); continue; }
    const lh = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), raw = u8.subarray(lh, lh + csize);
    let bytes;
    if (method === 0) bytes = raw;
    else if (method === 8) {
      const rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = []; let got = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) break; got += value.length; if (got > LIM.file) { rd.cancel(); throw new Error('Entry exceeds size limit: ' + fn); } parts.push(value); }
      bytes = new Uint8Array(got); let o = 0; for (const x of parts) { bytes.set(x, o); o += x.length; }
    } else { skipped.push(fn + ' (unsupported compression)'); continue; }
    const text = new TextDecoder().decode(bytes); if (isJson) { out.push({ rawJson: text, name: fn }); continue; }
    const id = 'sha:' + await sha(text);
    out.push({ path: fn.replace(/\.(md|txt|markdown)$/i, '').split('/').map(safeName).join('/'), text: await withSource(text, { source: 'zip:' + name + '!' + fn, source_id: id }), source_id: id });
  }
  return { items: out, skipped };
}
