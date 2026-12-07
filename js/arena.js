// Arena tournament: Generate -> Critique/Attack -> Defend/Revise -> Judge, as a small bounded single-elimination bracket.
// Inspired by the published "arena" skill (github.com/Jakeschincariol/arena-skill, MIT); this is an independent, much smaller implementation.
// Rubric weights follow that project's rubric (correctness 30, completeness 25, robustness 20, specificity 15, clarity 10).
// Pure logic + an injectable llm(role, prompt) so it can be tested without a network.
export const RUBRIC = { correctness: 30, completeness: 25, specificity: 15, robustness: 20, clarity: 10 };
export const MAX_VARIANTS = 8, DEFAULT_VARIANTS = 4;
export const CARDS = [
  'Reason from first principles before answering.', 'Start by listing what could go wrong, then design around it (inversion).', 'Prefer the simplest thing that works.',
  'Be maximally rigorous: justify every claim.', 'Think about the user first: what would they do with this right now?', 'Work from edge cases inward.',
  'Draft, critique your own draft, then rewrite.', 'Argue the contrarian position first, then settle on the best answer.',
];

export const total = s => Object.entries(RUBRIC).reduce((a, [k, w]) => a + (Number(s?.[k]) || 0) * w, 0) / 10;
export const estimateCalls = n => n + 5 * (n - 1);                    // n generate + (n-1) matches x (2 attack + 2 defend + 1 judge)
export const roundsFor = n => Math.ceil(Math.log2(Math.max(1, n)));
export const clampN = n => Math.max(2, Math.min(MAX_VARIANTS, Math.floor(Number(n) || DEFAULT_VARIANTS)));
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function dealCards(n, seed) { const r = rng(seed), c = [...CARDS]; for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; } return Array.from({ length: n }, (_, i) => c[i % c.length]); }

// A solution with a verified fatal flaw cannot beat one without; otherwise higher weighted total wins; exact tie -> first competitor (deterministic).
export function decide(a, b) {
  const ta = total(a.scores), tb = total(b.scores);
  if (a.fatal !== b.fatal) return a.fatal ? 'b' : 'a';
  return tb > ta ? 'b' : 'a';
}
export function parseJudge(text) {
  const m = String(text).match(/\{[\s\S]*\}/); if (!m) return null;
  try { const j = JSON.parse(m[0]), ok = s => s && Object.keys(RUBRIC).every(k => Number.isFinite(Number(s[k]))); if (!ok(j.a) || !ok(j.b)) return null;
    const clamp = s => Object.fromEntries(Object.keys(RUBRIC).map(k => [k, Math.max(0, Math.min(10, Number(s[k])))]));
    return { a: { scores: clamp(j.a), fatal: !!j.fatal_a }, b: { scores: clamp(j.b), fatal: !!j.fatal_b } }; } catch { return null; }
}
// No marker (small models often skip it) -> keep the original solution rather than promoting a rebuttal to the answer.
const revised = (t, orig) => { const i = t.indexOf('=== REVISED ==='); const r = i >= 0 ? t.slice(i + 14).trim() : ''; return r || orig; };

// Visual track: Idle > Matching > Pulling > Attacking > Defending > Judging > Staged (pure; the UI only paints it)
export const TRACK = ['Idle', 'Matching', 'Pulling', 'Attacking', 'Defending', 'Judging', 'Staged'];
export const trackFor = e => e.type === 'round' ? 'Matching' : e.type === 'done' ? 'Staged' : e.type === 'start' ? ({ generate: 'Pulling', attack: 'Attacking', defend: 'Defending', judge: 'Judging' }[e.role] || '') : '';
export const trackHTML = (cur, round = '') => { const i = Math.max(0, TRACK.indexOf(cur || 'Idle')); return `<div class="atrack" role="img" aria-label="Arena stage: ${TRACK[i]}${round ? ', round ' + round : ''}"><i class="atbar" style="--s:${(i / (TRACK.length - 1)).toFixed(3)}"></i>${TRACK.map((t, k) => `<span class="${k < i ? 'done' : k === i ? 'on' : ''}">${t}</span>`).join('')}</div>`; };
// Finished bracket: rounds as columns, bars scale with the weighted score (0-100), winner lifted, safe-fallback badge when === REVISED === was missing.
export function bracketHTML(r) {
  const rounds = [...new Set((r.log || []).map(m => m.round))], bar = (id, card, t, win, fb) => `<div class="side${win ? ' win' : ''}"><span>#${id + 1} ${String(card).slice(0, 22)}</span><span class="gauge"><i style="--s:${Math.max(0, Math.min(1, t / 100)).toFixed(3)}"></i></span><b>${Math.round(t)}</b>${fb ? '<em class="badge" title="The model did not write === REVISED ===, so the original solution was kept">kept original</em>' : ''}</div>`;
  const cardOf = id => r.cards && r.cards[id] || '';
  return `<div class="abr" role="group" aria-label="Arena bracket">${rounds.map(k => `<div class="rnd"><h5>Round ${k}</h5>${r.log.filter(m => m.round === k).map(m => `<div class="mt">${bar(m.a, cardOf(m.a), m.totalA, m.winner === m.a, m.fbA)}${bar(m.b, cardOf(m.b), m.totalB, m.winner === m.b, m.fbB)}${m.judged ? '' : '<em class="badge">judge could not score: default</em>'}</div>`).join('')}</div>`).join('')}</div>`;
}

export async function runArena({ task, n = DEFAULT_VARIANTS, seed = 1, llm, onEvent = () => {}, clock = Date.now }) {
  n = clampN(n); let calls = 0; const ask = async (role, prompt) => { onEvent({ type: 'start', role }); calls++; const t = await llm(role, prompt); onEvent({ type: 'call', role, calls }); return String(t || ''); };
  const cards = dealCards(n, seed), total_rounds = roundsFor(n), log = [];
  let pool = [];
  for (let i = 0; i < n; i++) pool.push({ id: i, card: cards[i], sol: (await ask('generate', `Task:\n${task}\n\nApproach: ${cards[i]}\nGive your best complete solution.`)).trim() });
  let round = 0;
  while (pool.length > 1) {
    round++; onEvent({ type: 'round', round, of: total_rounds, left: pool.length }); const next = [];
    for (let i = 0; i < pool.length; i += 2) {
      const A = pool[i], B = pool[i + 1], t0 = clock(); if (!B) { next.push(A); continue; }                                // odd one out gets a bye
      const atkOnB = await ask('attack', `Task:\n${task}\n\nApproach: ${A.card}\nAttack this solution: what is wrong, what requirement does it miss, what input breaks it. Up to 5 attacks, each labelled FATAL, MAJOR or MINOR.\n\nSolution:\n${B.sol}`);
      const atkOnA = await ask('attack', `Task:\n${task}\n\nApproach: ${B.card}\nAttack this solution: what is wrong, what requirement does it miss, what input breaks it. Up to 5 attacks, each labelled FATAL, MAJOR or MINOR.\n\nSolution:\n${A.sol}`);
      const rawA = await ask('defend', `Task:\n${task}\n\nYour solution:\n${A.sol}\n\nAttacks against it:\n${atkOnA}\n\nConcede or rebut each attack with evidence, then write the improved solution after a line that says === REVISED ===`), fbA = !rawA.includes('=== REVISED ==='), dA = revised(rawA, A.sol);
      const rawB = await ask('defend', `Task:\n${task}\n\nYour solution:\n${B.sol}\n\nAttacks against it:\n${atkOnB}\n\nConcede or rebut each attack with evidence, then write the improved solution after a line that says === REVISED ===`), fbB = !rawB.includes('=== REVISED ==='), dB = revised(rawB, B.sol);
      const verdict = parseJudge(await ask('judge', `Judge two solutions to the task. Score each 0-10 on: ${Object.keys(RUBRIC).join(', ')}. Check each attack yourself; set fatal_a / fatal_b true only for a VERIFIED fatal flaw. Reply with JSON only: {"a":{"correctness":0,"completeness":0,"specificity":0,"robustness":0,"clarity":0},"b":{...},"fatal_a":false,"fatal_b":false}\n\nTask:\n${task}\n\nSolution A:\n${dA}\n\nAttacks on A:\n${atkOnA}\n\nSolution B:\n${dB}\n\nAttacks on B:\n${atkOnB}`));
      const v = verdict || { a: { scores: {}, fatal: false }, b: { scores: {}, fatal: false } }, w = decide(v.a, v.b);
      log.push({ round, a: A.id, b: B.id, totalA: total(v.a.scores), totalB: total(v.b.scores), fatalA: v.a.fatal, fatalB: v.b.fatal, winner: w === 'a' ? A.id : B.id, judged: !!verdict, fbA, fbB, ms: Math.max(0, Math.round(clock() - t0)) });
      next.push(w === 'a' ? { ...A, sol: dA } : { ...B, sol: dB });
    }
    pool = next;
  }
  const win = pool[0]; onEvent({ type: 'done', winner: win.id });
  return { winner: win, rounds: round, calls, seed, n, log, cards, unjudged: log.filter(m => !m.judged).length };
}
export const arenaMeta = r => [`arena_variants: ${r.n}`, `arena_rounds: ${r.rounds}`, `arena_calls: ${r.calls}`, `arena_seed: ${r.seed}`, `arena_winner_card: ${JSON.stringify(r.winner.card)}`, `arena_unjudged_matches: ${r.unjudged}`];
