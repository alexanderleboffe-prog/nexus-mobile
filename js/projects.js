// Project mapper: classify notes into projects, canonical tree skeleton, blueprint map (_meta/project-map.json), tree normalization plan.
// Pure functions (no DOM/store) so they are unit-tested; the UI applies plans only after a preview + confirmation.
import { splitFM, parseFM } from './md.js';
export const MAP_PATH = '_meta/project-map.json', ROOT = 'Projects', HIGH = 0.85;
export const emptyMap = () => ({ version: 1, autosort: false, projects: {} });
export const slugify = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
// Note-file name: no path chars, no " - copy (1)" / " (2)" sprawl suffixes.
export const COPY_RE = /(?:\s*-\s*copy)?(?:\s*\(\d+\))+$|\s*-\s*copy$/i;
export const cleanName = n => String(n || '').replace(/\.md$/i, '').replace(/[\/:*?"<>|#^\[\]\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(COPY_RE, '').trim().slice(0, 100) || 'Untitled';
// Attached skills: canonical id, source, digest and (optional) reviewed copy under Projects/<slug>/Skills/ only.
const cleanSkills = (a, slug) => (Array.isArray(a) ? a : []).filter(x => x && /^skill:[a-z0-9-]{1,60}$/.test(x.id)).slice(0, 30).map(x => ({ id: x.id, name: String(x.name || '').slice(0, 80), description: String(x.description || '').slice(0, 300), source: String(x.source || '').slice(0, 300),
  digest: /^[0-9a-f]{0,64}$/.test(x.digest || '') ? x.digest || '' : '', status: x.status === 'proposed' ? 'proposed' : 'attached', attachedAt: String(x.attachedAt || '').slice(0, 10), copy: typeof x.copy === 'string' && x.copy.startsWith(`${ROOT}/${slug}/Skills/`) && !x.copy.includes('..') ? x.copy.slice(0, 200) : '' }));
export function parseMap(text) {
  let m; try { m = JSON.parse(text); } catch { return emptyMap(); }
  const out = emptyMap(); if (!m || typeof m !== 'object') return out; out.autosort = m.autosort === true;
  for (const [k, v] of Object.entries(m.projects || {})) { const s = slugify(k); if (!s || !v || typeof v !== 'object') continue;
    out.projects[s] = { title: String(v.title || s).slice(0, 80), path: `${ROOT}/${s}`, workspace: typeof v.workspace === 'string' ? v.workspace.slice(0, 300) : '', stack: String(v.stack || '').slice(0, 200), entry: String(v.entry || '').slice(0, 200),
      verify: (Array.isArray(v.verify) ? v.verify : []).map(x => String(x).slice(0, 200)).slice(0, 10), effort: ['low', 'medium', 'high', 'max'].includes(v.effort) ? v.effort : 'medium', agent: String(v.agent || '').slice(0, 60), handoff: `_handoff/${s}`, skills: cleanSkills(v.skills, s) }; }
  return out;
}
export const addProject = (map, title) => { const s = slugify(title); if (!s) throw new Error('Project name needs letters or digits.'); if (map.projects[s]) throw new Error('Project exists: ' + s);
  map.projects[s] = { title: title.trim().slice(0, 80), path: `${ROOT}/${s}`, workspace: '', stack: '', entry: '', verify: [], effort: 'medium', agent: '', handoff: `_handoff/${s}`, skills: [] }; return s; };
// Canonical tree: hub note + one seed note per folder (folders do not exist without a file). Imports/scratch stay out: they go to _archive/ or Notes/.
export const skeleton = (slug, bp) => { const b = `${ROOT}/${slug}`, t = bp.title, fm = k => `---\nproject: ${slug}\ntags: [project/${slug}]\n---\n`;
  return [[`${b}/Project.md`, `${fm()}# ${t}\n\nHub for ${t}.\n\n- Stack: ${bp.stack || '—'}\n- Entry: ${bp.entry || '—'}\n- Verify: ${bp.verify.join('; ') || '—'}\n- Handoff: \`${bp.handoff}/\`\n\n[[Notes ${t}]] · [[Spec ${t}]] · [[Log ${t}]]\n`],
    [`${b}/Notes/Notes ${t}.md`, `${fm()}# Notes ${t}\n\nProject notes go in this folder.\n`], [`${b}/Specs/Spec ${t}.md`, `${fm()}# Spec ${t}\n\nWhat to build and how to verify it.\n`], [`${b}/Logs/Log ${t}.md`, `${fm()}# Log ${t}\n\nDated progress entries.\n`]]; };
// Signals -> {slug, confidence, signals[], ambiguous}. Scores: frontmatter 1.0, tag 0.9, folder 0.9, links to a hub note 0.5 (up to 0.8). Best wins; a close runner-up makes it ambiguous.
export function classify(note, map) {
  const slugs = Object.keys(map.projects); if (!slugs.length) return { slug: '', confidence: 0, signals: [], ambiguous: false };
  const sc = new Map(), add = (s, w, why) => { const e = sc.get(s) || { w: 0, why: [] }; e.w = Math.max(e.w, w); e.why.push(why); sc.set(s, e); };
  const fm = parseFM(splitFM(note.text || '').fm), has = s => slugs.includes(s);
  const p = slugify(Array.isArray(fm.project) ? fm.project[0] : fm.project); if (p && has(p)) add(p, 1, 'frontmatter project');
  const inline = (String(note.text || '').match(/(?:^|\s)#project\/[a-z0-9-]+/gi) || []).map(x => x.trim());
  for (const t of [...(note.tags || []), ...[].concat(fm.tags || []), ...inline]) { const m = String(t).replace(/^#/, '').toLowerCase().match(/^project\/([a-z0-9-]+)/); if (m && has(m[1])) add(m[1], .9, 'tag ' + t); }
  for (const s of slugs) if ((note.path || '').startsWith(map.projects[s].path + '/')) add(s, .9, 'folder');
  const hubs = new Map(slugs.map(s => [map.projects[s].title.toLowerCase(), s])), n = new Map();
  for (const l of note.links || []) { const s = hubs.get(String(l).toLowerCase().replace(/\.md$/, '')); if (s) n.set(s, (n.get(s) || 0) + 1); }
  for (const [s, c] of n) add(s, Math.min(.8, .5 + .15 * (c - 1)), 'links to hub');
  const r = [...sc].sort((a, b) => b[1].w - a[1].w); if (!r.length) return { slug: '', confidence: 0, signals: [], ambiguous: false };
  const [slug, best] = r[0], second = r[1] ? r[1][1].w : 0, ambiguous = second >= best.w - .1 || best.w < HIGH;
  return { slug, confidence: best.w, signals: best.why, ambiguous, high: !ambiguous && best.w >= HIGH };
}
// Plan only; nothing is touched here. Moves keep the file name (wikilinks resolve by name, so links keep working).
export function normalizePlan(files, map) {
  const plan = { moves: [], duplicates: [], suggestions: [], skipped: [] }, byPath = new Map(files.map(f => [f.path, f])), taken = new Set(byPath.keys());
  for (const f of files) {
    const name = f.path.split('/').pop(), stem = name.replace(/\.md$/i, '');
    if (COPY_RE.test(stem)) { const orig = f.path.slice(0, f.path.lastIndexOf('/') + 1) + stem.replace(COPY_RE, '').trim() + '.md', o = byPath.get(orig);
      if (o && o.text === f.text) { plan.duplicates.push({ path: f.path, of: orig, reason: 'identical copy' }); continue; } if (o) plan.suggestions.push({ path: f.path, why: 'copy-named note differs from ' + orig + ': merge by hand' }); }
    const c = classify(f, map); if (!c.slug) { if (!f.path.includes('/')) plan.suggestions.push({ path: f.path, why: 'loose in vault root: assign or create a project' }); continue; }
    const dest = `${map.projects[c.slug].path}/Notes/`;
    if (f.path.startsWith(map.projects[c.slug].path + '/')) continue;
    if (!c.high) { plan.suggestions.push({ path: f.path, why: `maybe project "${c.slug}" (${c.signals.join(', ')})` }); continue; }
    const to = dest + name; if (taken.has(to)) { plan.skipped.push({ path: f.path, why: 'target exists: ' + to }); continue; } taken.add(to); plan.moves.push({ from: f.path, to, reason: `${c.slug}: ${c.signals.join(', ')}` });
  }
  return plan;
}
