// Adaptive loops glue: persistence in _meta/*.json, bounded iteration, staged (never self-applied) upgrades with immutable guards, replay anchors, AutoML candidates.
import { createMetaStore, recordEpisode, computeEpisodeReward } from './meta.js';
import { searchPipelineConfigs } from './evolve.js';
import { parseMap, MAP_PATH } from './projects.js';
export const PATHS = { meta: '_meta/meta-learner.json', rl: '_meta/rl-episodes.json', anchors: '_meta/replay-anchors.json' };
export const UPGRADE_DIR = '_inbox/ai-sync/meta-upgrades/', EVOLVED_DIR = '_inbox/ai-sync/evolved/', BACKUP_DIR = '_meta/backups/';
export const MAX_DEPTH = 2, MAX_PASSES = 5;
// Security/path/SSRF invariants and anything that is code: a proposal naming one of these is refused, not staged.
export const IMMUTABLE = [/bridge_server/i, /sw\.js/i, /\.env/i, /ssrf/i, /allowlist/i, /session[-_ ]?token/i, /vault[-_ ]?root/i, /(^|[\\/])\.\.([\\/]|$)/];
export const ALLOWED_TARGETS = /^(project-map|agent-prompt:[\w-]+|routing-rule:[\w-]+)$/;

const readJson = async (store, p, empty) => { try { const o = JSON.parse(await store.read(p)); return o && typeof o === 'object' ? o : empty; } catch { return empty; } };
export async function loadMeta(store) {
  const m = await readJson(store, PATHS.meta, {}), a = await readJson(store, PATHS.anchors, {});
  return createMetaStore({ episodes: m.episodes, anchors: a.anchors });
}
export const saveMeta = async (store, ms) => { await store.write(PATHS.meta, JSON.stringify({ version: 1, episodes: ms.episodes }, null, 1)); await store.write(PATHS.anchors, JSON.stringify({ version: 1, anchors: ms.anchors }, null, 1)); };
export const loadRl = async store => { const o = await readJson(store, PATHS.rl, {}); return { version: 1, rounds: Array.isArray(o.rounds) ? o.rounds.slice(-500) : [] }; };
export const saveRl = (store, rl) => store.write(PATHS.rl, JSON.stringify({ version: 1, rounds: rl.rounds.slice(-500) }, null, 1));

// Self-play: one bounded reward per judged Arena match (proposer/adversary/judge round).
export function rlFromArena(log, totalLatencyMs = 0) {
  const per = log && log.length && totalLatencyMs > 0 ? Math.round(totalLatencyMs / log.length) : null;      // measured per match (m.ms); an even share only for logs without timing
  return (log || []).map(m => ({ round: m.round, winner: m.winner, reward: computeEpisodeReward({ judgeScore: Math.max(m.totalA, m.totalB) / 100, markerMissing: !m.judged, latencyMs: Number.isFinite(m.ms) ? m.ms : per || 0 }), judged: !!m.judged, judgeScore: Math.max(0, Math.min(1, Math.max(m.totalA, m.totalB) / 100)), latencyMs: Number.isFinite(m.ms) ? m.ms : per }));
}
export const arenaJudgeScore = log => { const l = (log || []).filter(m => m.judged); return l.length ? Math.max(l[l.length - 1].totalA, l[l.length - 1].totalB) / 100 : 0.4; };

// Iterative improvement: run `step(prev, pass)` -> {value, score}; stop at maxPasses (<= MAX_PASSES), budget, or when the gain drops below minGain. Keeps the best pass, never a worse one.
export async function iterate(step, { maxPasses = 3, minGain = 0.02, maxCalls = Infinity, callsPer = 1 } = {}) {
  const cap = Math.max(1, Math.min(MAX_PASSES, Math.floor(maxPasses) || 1)), trace = []; let best = null, prev = null;
  for (let i = 0; i < cap; i++) {
    if ((i + 1) * callsPer > maxCalls) { trace.push({ pass: i + 1, stop: 'budget' }); break; }
    const r = await step(prev, i + 1), score = Math.max(0, Math.min(1, Number(r.score) || 0)); trace.push({ pass: i + 1, score });
    const gain = best ? score - best.score : Infinity; if (!best || score > best.score) best = { value: r.value, score, pass: i + 1 }; prev = r.value;
    if (best && gain < minGain && i > 0) { trace.push({ pass: i + 1, stop: 'converged' }); break; }
  }
  return { best, trace };
}

// Recursive self-improvement: stage a proposal for human approval. Depth is capped, invariants are immutable, nothing is applied here.
export function checkProposal({ target, depth = 1, change }) {
  if (!ALLOWED_TARGETS.test(String(target))) throw new Error('Not an upgradable target: ' + target);
  if (!(depth >= 1) || depth > MAX_DEPTH) throw new Error(`Recursion depth ${depth} exceeds the limit of ${MAX_DEPTH}.`);
  const text = typeof change === 'string' ? change : JSON.stringify(change || '');
  const bad = IMMUTABLE.find(re => re.test(String(target)) || re.test(text)); if (bad) throw new Error('Proposal touches a locked invariant (' + bad + ').');
  if (target === 'project-map') { const m = typeof change === 'string' ? JSON.parse(change) : change; if (!m || typeof m.projects !== 'object') throw new Error('Project map change is invalid.'); }
  return true;
}
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
export async function stageUpgrade(store, { target, depth = 1, summary = '', change, reason = '' }) {
  checkProposal({ target, depth, change });
  const body = typeof change === 'string' ? change : JSON.stringify(change, null, 2), path = `${UPGRADE_DIR}${target.replace(/[^\w-]+/g, '_')} ${stamp()}.md`;
  await store.write(path, `---\nstatus: pending\nupgrade_target: ${JSON.stringify(target)}\nupgrade_depth: ${depth}\n---\n# Proposed upgrade: ${target}\n\n${summary}\n\nWhy: ${reason}\n\n\`\`\`json\n${body}\n\`\`\`\n\nApprove it in Settings → Adaptive loops. Nothing changes until then.\n`); return path;
}
// Apply is only implemented for project-map (validated, with a backup you can roll back to); prompts/rules stay manual.
export async function applyProjectMap(store, change) {
  checkProposal({ target: 'project-map', depth: 1, change }); const next = parseMap(typeof change === 'string' ? change : JSON.stringify(change));
  let old = ''; try { old = await store.read(MAP_PATH); } catch { /* first map */ }
  const bak = `${BACKUP_DIR}project-map.${stamp()}.md`   /* .md: the bridge lists only notes */; await store.write(bak, old || '{}'); await store.write(MAP_PATH, JSON.stringify(next, null, 2)); return bak;
}
export async function rollbackProjectMap(store) {
  const baks = (await store.list()).map(f => f.path).filter(p => p.startsWith(BACKUP_DIR + 'project-map.')).sort(); if (!baks.length) throw new Error('No backup to roll back to.');
  const last = baks[baks.length - 1]; await store.write(MAP_PATH, await store.read(last)); await store.remove(last); return last;
}

// Replay anchors: a note pinned with the links/tags it had. The check fails if a later change dropped them ("forgetting").
export const anchorFromNote = f => ({ id: 'a_' + f.path, title: f.title, path: f.path, links: [...new Set(f.links || [])].slice(0, 50), tags: [...new Set(f.tags || [])].slice(0, 20) });
export const evalAnchor = (vault, a) => { const f = vault.files.get(a.path); if (!f) return false; const L = new Set((f.links || []).map(x => x.toLowerCase())), T = new Set(f.tags || []); return a.links.every(l => L.has(l.toLowerCase())) && a.tags.every(t => T.has(t)); };

// AutoML candidates from logged episodes: (effort, provider/model) groups -> quality = mean reward, cost = effort tier normalized.
const COST = { low: 0.1, medium: 0.35, high: 0.65, max: 1 };
export function candidatesFromEpisodes(episodes) {
  const g = new Map(); for (const e of episodes) { const k = `${e.effort}|${e.provider}|${e.model}`, c = g.get(k) || { sum: 0, n: 0, e }; c.sum += e.reward; c.n++; g.set(k, c); }
  return searchPipelineConfigs([...g.values()].filter(c => c.n >= 2).map(c => ({ id: `${c.e.effort}/${c.e.provider}/${c.e.model}`, label: `${c.e.effort} · ${c.e.provider}/${c.e.model} (${c.n} runs)`, effort: c.e.effort, hops: 1, qualityScore: c.sum / c.n, normalizedCost: COST[c.e.effort] ?? 0.5 })));
}
export const stageEvolved = (store, { title, ranked, history }) => store.write(`${EVOLVED_DIR}${title.replace(/[^\w -]+/g, ' ').trim().slice(0, 50)} ${stamp()}.md`, `---\nstatus: pending\nevolved_generations: ${history.length}\nevolved_best_fitness: ${ranked[0].fitness}\n---\n# Evolved prompt candidates\n\n${ranked.slice(0, 3).map((r, i) => `## Candidate ${i + 1} (fitness ${r.fitness})\n\n${r.prompt}\n`).join('\n')}\nReview and copy what you like; nothing was applied.\n`);
export { recordEpisode };
