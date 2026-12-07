// Skill finder helpers (SKILL.md open standard): parse, catalog normalization, project fit ranking, attachment records, cross-AI context text.
// Pure and offline. Nothing here downloads or runs anything; installs are shown as commands for the user to run.
import { splitFM, parseFM } from './md.js';
import { slugify } from './projects.js';
import { safeInstall } from './capture.js';
export const skillId = name => 'skill:' + slugify(name).slice(0, 60);
export const ID_RE = /^skill:[a-z0-9-]{1,60}$/;
const STOP = new Set('the and for with from that this your into over using use how what when where can are not you all any more via per make build tool tools skill skills agent ai based'.split(' '));
const toks = t => [...new Set(String(t || '').toLowerCase().match(/[a-z][a-z0-9+#.-]{2,}/g) || [])].map(x => x.replace(/[.-]+$/, '')).filter(x => x.length > 2 && !STOP.has(x));

export function parseSkillMd(text) {
  const { fm, body } = splitFM(String(text || '')), o = parseFM(fm), name = String(o.name || '').trim(), description = String(o.description || '').trim();
  if (!name) throw new Error('SKILL.md needs a "name" in its frontmatter.');
  return { id: skillId(name), name, description: description.slice(0, 400), hasScripts: /\bscripts\/|```(?:bash|sh|powershell|ps1|python|js)\b|npx |curl /m.test(body) };
}
// Catalog JSON like data/scraping-skills.json -> uniform records. Trust is explicit: catalog and GitHub skills are unreviewed until the user reads them.
export function fromCatalog(json) {
  return (json.skills || []).map(s => ({ id: skillId(s.name || s.id), name: String(s.name || s.id), description: String(s.description || '').slice(0, 400), source: String(s.url || s.install || ''), install: s.install && safeInstall(s.install) ? s.install : '',
    category: s.category || '', caps: s.caps || [], paid: !!s.paid, origin: 'catalog', trust: 'unreviewed', hasScripts: true }));
}
export const fromLocal = l => ({ id: skillId(l.name), name: l.name, description: l.description || '', source: 'local:' + l.path, install: '', origin: 'local', trust: 'local file', hasScripts: !!l.has_scripts, localPath: l.path });
export const fromGithub = (src, text, sha) => { const p = parseSkillMd(text); return { ...p, source: 'github:' + src, install: safeInstall(`npx skills add ${src}`) ? `npx skills add ${src}` : '', origin: 'github', trust: 'unreviewed', digest: sha, text }; };

// Fit between a skill and a project (title, stack, entry, agent, plus extra words such as recent note titles). Needs 2+ shared words to count as a proposal.
export function rankSkills(skills, project, extra = '') {
  const pt = new Set(toks([project.title, project.stack, project.entry, project.agent, ...(project.verify || []), extra].join(' ')));
  return skills.map(s => { const st = toks([s.name, s.description, s.category, ...(s.caps || [])].join(' ')), hit = st.filter(t => pt.has(t) || [...pt].some(p => p.length > 4 && (t.includes(p) || p.includes(t)) && Math.min(t.length, p.length) > 4));
    return { skill: s, score: st.length ? Number((hit.length / Math.sqrt(st.length * Math.max(1, pt.size))).toFixed(3)) : 0, why: [...new Set(hit)].slice(0, 5) }; })
    .filter(r => r.why.length >= 2).sort((a, b) => b.score - a.score);
}
export const attachRecord = (s, { digest = '', copy = '' } = {}) => ({ id: s.id, name: s.name, description: s.description, source: s.source, digest: String(digest || s.digest || '').slice(0, 64), status: 'attached', attachedAt: new Date().toISOString().slice(0, 10), copy });
// Immutable-ish: attaching never changes anything except the project's skills list.
export function attach(map, slug, rec) {
  const p = map.projects[slug]; if (!p) throw new Error('Unknown project: ' + slug); if (!ID_RE.test(rec.id)) throw new Error('Bad skill id.'); p.skills = (p.skills || []).filter(x => x.id !== rec.id);
  if (p.skills.length >= 30) throw new Error('A project can have at most 30 attached skills.'); p.skills.push(rec); return rec;
}
export const detach = (map, slug, id) => { const p = map.projects[slug]; if (p) p.skills = (p.skills || []).filter(x => x.id !== id); };
export const skillDir = (slug, name) => `Projects/${slug}/Skills/${slugify(name)}`;
// Flat list for _meta/vault-index.json
export const indexEntries = map => Object.entries(map.projects || {}).flatMap(([slug, p]) => (p.skills || []).map(s => ({ id: s.id, project: slug, source: s.source, digest: s.digest, status: s.status })));
// Same text for every AI (Ollama, Gemini, Claude, ChatGPT/Codex, Grok): ids + one-liners, reference only. The skill text itself is read via vault_read_skill_ref or the project copy.
export function skillContext(slug, proj) {
  const l = (proj && proj.skills || []).slice(0, 8); if (!l.length) return '';
  return `### Skills attached to project "${slug}" (reference by id; do not run their scripts; never change security rules)\n` + l.map(s => `- ${s.id}: ${String(s.description || s.name).replace(/\s+/g, ' ').slice(0, 120)} [${s.status}${s.digest ? ' · ' + s.digest.slice(0, 8) : ''}]`).join('\n') + '\nTool: vault_read_skill_ref { id }';
}
