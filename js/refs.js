// Cross-chat file references and non-destructive pulls. Pure functions: nothing here touches disk or network.
import { splitFM, parseFM } from './md.js';
import { slugify, classify, cleanName } from './projects.js';
const EXT = 'md|txt|py|js|mjs|ts|tsx|jsx|json|yaml|yml|toml|html|css|csv|log|sh|ps1|bat|verse|cfg|ini|xml|rs|go|java|c|h|cpp|cs|png|jpg|jpeg|gif|webp|svg|pdf|docx|xlsx|zip|uasset|umap';
const TEXT_OK = new Set('md txt py js mjs ts tsx jsx json yaml yml toml html css csv log sh ps1 bat verse cfg ini xml rs go java c h cpp cs'.split(' '));
const SECRET = /(^\.env|\.pem$|\.key$|\.pfx$|\.p12$|id_rsa|id_ed25519|credentials|secrets?\.|\.kdbx$|\.sqlite3?$)/i;
export const MAX_FILE = 1_000_000, MAX_REFS = 60;
const SHARE = /^https?:\/\/(?:www\.)?(?:chatgpt\.com\/(?:share|c)\/|chat\.openai\.com\/(?:share|c)\/|claude\.ai\/(?:share|chat)\/|gemini\.google\.com\/(?:share|app)\/|grok\.com\/(?:share|chat)\/)[\w-]+/i;
export const extOf = n => (String(n).match(/\.([A-Za-z0-9]{1,8})$/) || [])[1]?.toLowerCase() || '';
export const baseOf = p => String(p).split(/[\\/]/).pop();

// Find file paths (Windows and POSIX), bare file names with known extensions, and shared-chat URLs. Order kept, duplicates dropped.
export function extractRefs(text, max = MAX_REFS) {
  const out = [], seen = new Set(), add = (kind, value) => { value = value.replace(/[.,;:)\]}'"`]+$/, ''); const k = kind + '|' + value.toLowerCase(); if (value.length > 2 && !seen.has(k) && out.length < max) { seen.add(k); out.push({ kind, value, ext: extOf(value) }); } };
  let t = String(text || '').slice(0, 2_000_000);
  for (const m of t.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) { const u = m[0].replace(/[.,;:]+$/, ''); if (SHARE.test(u)) add('url', u); }
  t = t.replace(/https?:\/\/[^\s<>"')\]]+/g, ' ');                                           // domains are not file names
  const re = new RegExp(`[A-Za-z]:[\\\\/](?:[^\\s"'<>|*?\\r\\n\`]+[\\\\/])*[^\\s"'<>|*?\\r\\n\`\\\\/]+\\.(?:${EXT})\\b`, 'gi');
  for (const m of t.matchAll(re)) add('path', m[0]);
  t = t.replace(re, ' ');
  for (const m of t.matchAll(new RegExp(`(?:^|[\\s("'\`=:])((?:~|\\.{1,2})?/(?:[\\w.@+-]+/)*[\\w.@+-]+\\.(?:${EXT}))\\b`, 'gim'))) { const v = m[1]; add(v.startsWith('/') || v.startsWith('~') ? 'path' : 'name', v); }
  t = t.replace(new RegExp(`(?:~|\\.{0,2})?/(?:[\\w.@+-]+/)*[\\w.@+-]+\\.(?:${EXT})\\b`, 'gi'), ' ');
  for (const m of t.matchAll(new RegExp(`(?:^|[^\\w.@/-])([\\w@+-][\\w.@+-]*\\.(?:${EXT}))\\b`, 'gim'))) if (/[A-Za-z]/.test(m[1].split('.')[0])) add('name', m[1]);
  return out;
}
const norm = p => String(p).replace(/\\/g, '/').toLowerCase();
// Where does this reference already live? vault note / archive item / project workspace (not readable until its folder is approved) / unknown.
export function lookupLocal(ref, vault, map) {
  const base = baseOf(ref.value).toLowerCase(); if (ref.kind === 'url') return null;
  for (const f of vault.files.values()) if (baseOf(f.path).toLowerCase() === base) return { where: 'vault', path: f.path };
  for (const p of vault.archivePaths) if (baseOf(p).toLowerCase() === base) return { where: 'archive', path: p };
  if (ref.kind === 'path') for (const [slug, p] of Object.entries(map.projects || {})) if (p.workspace && norm(ref.value).startsWith(norm(p.workspace).replace(/\/+$/, '') + '/')) return { where: 'workspace', project: slug };
  return null;
}
// Final status for the "Referenced in other chats" list. disk = result from the bridge's approved-folder lookup ({status, matches}).
export function refStatus(ref, vault, map, disk) {
  if (ref.kind === 'url') return { status: 'chat-url', note: 'shared chat link: import its export instead' };
  const loc = lookupLocal(ref, vault, map);
  if (loc && loc.where !== 'workspace') return { status: 'In Vault', path: loc.path };
  if (disk && disk.status === 'found') return { status: 'Found on Disk', matches: disk.matches };
  if (loc) return { status: 'Missing / Needs Path', note: `inside project "${loc.project}" workspace: approve that folder to read it` };
  return { status: 'Missing / Needs Path' };
}

const redactRx = [[/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED KEY]'], [/\bsk-[A-Za-z0-9_-]{16,}/g, '[REDACTED]'], [/\bAIza[0-9A-Za-z_-]{30,}/g, '[REDACTED]'], [/\bgh[pousr]_[A-Za-z0-9]{30,}/g, '[REDACTED]'], [/\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/g, 'Bearer [REDACTED]'],
  [/^([ \t]*[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD)[A-Z0-9_]*[ \t]*=[ \t]*).+$/gim, '$1[REDACTED]']];
export function redact(t) { let n = 0; for (const [rx, rep] of redactRx) t = t.replace(rx, (...a) => { n++; return rep.includes('$1') ? rep.replace('$1', a[1]) : rep; }); return { text: t, n }; }

export function importable(name, size) {
  if (SECRET.test(name)) return 'secret-looking file name';
  if (!TEXT_OK.has(extOf(name))) return 'not a text file type (only a reference note can be made)';
  if (size > MAX_FILE) return 'larger than 1 MB';
  return '';
}
// Project fit: classify() signals (frontmatter, tags, folder, hub links) plus path segments and workspace prefix of the SOURCE path.
export function matchProject(file, map) {
  const slugs = Object.keys(map.projects || {}); if (!slugs.length) return { slug: '', score: 0, signals: [], high: false };
  const base = classify({ text: file.text, path: '' }, map), sc = new Map(), add = (s, w, why) => { const e = sc.get(s) || { w: 0, why: [] }; e.w = Math.max(e.w, w); e.why.push(why); sc.set(s, e); };
  if (base.slug) add(base.slug, base.confidence, ...[base.signals.join(', ')]);
  const src = norm(file.srcPath || ''), segs = new Set(src.split('/').filter(Boolean));
  for (const s of slugs) { const p = map.projects[s], ws = p.workspace ? norm(p.workspace).replace(/\/+$/, '') + '/' : '';
    if (ws && src.startsWith(ws)) add(s, .95, 'inside project workspace');
    else if (segs.has(s) || segs.has(slugify(p.title))) add(s, .6, 'source folder name'); else if (slugify(baseOf(file.name).replace(/\.[^.]+$/, '')).includes(s)) add(s, .5, 'file name'); }
  const r = [...sc].sort((a, b) => b[1].w - a[1].w); if (!r.length) return { slug: '', score: 0, signals: [], high: false };
  const [slug, best] = r[0], second = r[1] ? r[1][1].w : 0, high = best.w >= .85 && second < best.w - .1;
  return { slug, score: best.w, signals: best.why, high };
}
const wl = t => [...new Set([...t.matchAll(/\[\[([^\]|#\n]+)/g)].map(m => m[1].trim()))].slice(0, 50);
// Build the pull preview. Writes nothing. file: {name, text, srcPath, sha}; have: Set of source_sha already in the vault.
export function pullPlan(file, map, vault, have = new Set(), opts = {}) {
  const bad = importable(file.name, (file.text || '').length); const m = opts.project ? { slug: opts.project, score: 1, signals: ['chosen by you'], high: true } : matchProject(file, map);
  const ext = extOf(file.name), isMd = ext === 'md', stem = cleanName(file.name.replace(/\.[^.]+$/, '')), title = isMd ? stem : `${stem} (${ext || 'file'})`;
  const dir = m.slug && (m.high || opts.project) ? `${map.projects[m.slug].path}/Notes` : '_inbox/imports'; let target = `${dir}/${title}.md`, n = 2;
  while (vault.files.has(target)) target = `${dir}/${title} ${n++}.md`;
  const links = wl(file.text || '').map(l => ({ name: l, resolved: !!vault.resolve(l, target).path }));
  const meta = [`source_path: ${JSON.stringify(file.srcPath || file.name)}`, `source_sha: ${JSON.stringify(file.sha || '')}`, `imported: ${new Date().toISOString().slice(0, 10)}`, ...(m.slug && (m.high || opts.project) ? [`project: ${m.slug}`, `tags: [project/${m.slug}]`] : [])];
  let text;
  if (isMd) { const { fm, body } = splitFM(file.text); const o = parseFM(fm); const add = meta.filter(l => !(l.split(':')[0] in o)); text = `---\n${fm ? fm + '\n' : ''}${add.join('\n')}\n---\n${body}`; }
  else text = `---\n${meta.join('\n')}\n---\n# ${title}\n\nImported from \`${file.srcPath || file.name}\`.\n\n\`\`\`${ext}\n${String(file.text || '').replace(/`{3,}/g, m2 => m2.replace(/`/g, "'"))}\n\`\`\`\n`;
  return { ok: !bad, reason: bad, project: m, target, text, duplicate: !!file.sha && have.has(file.sha), links, mode: 'copy', source: file.srcPath || file.name };
}
export const shaSet = vault => new Set([...vault.files.values()].map(f => (f.text.match(/^source_sha: "([0-9a-f]{64})"/m) || [])[1]).filter(Boolean));
