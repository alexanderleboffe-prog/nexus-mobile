// Active recall: cards live ONLY in _meta/review-queue.json (never written into note prose). SM-2-style scheduling, daily goal counters. Pure.
export const PATH = '_meta/review-queue.json', MAX_CARDS = 2000, DAY = 86400000;
export const emptyQueue = () => ({ version: 1, cards: [], goals: { target: 10, log: {} } });
const day = t => new Date(t).toISOString().slice(0, 10);
export function parseQueue(text) {
  let o; try { o = JSON.parse(text); } catch { return emptyQueue(); } if (!o || !Array.isArray(o.cards)) return emptyQueue();
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '', num = (v, d, lo, hi) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d;
  const cards = o.cards.slice(0, MAX_CARDS).filter(c => c && str(c.q, 1) && str(c.a, 1)).map(c => ({ id: str(c.id, 40) || cardId(c.path, c.q), path: str(c.path, 300), q: str(c.q, 500), a: str(c.a, 2000), due: num(c.due, 0, 0, 9e15), interval: num(c.interval, 0, 0, 3650), ease: num(c.ease, 2.5, 1.3, 3), reps: num(c.reps, 0, 0, 1000), lapses: num(c.lapses, 0, 0, 1000) }));
  const log = {}; for (const [k, v] of Object.entries(o.goals && o.goals.log || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(k)) log[k] = num(v, 0, 0, 100000);
  return { version: 1, cards, goals: { target: num(o.goals && o.goals.target, 10, 1, 500), log } };
}
export function cardId(path, q) { let h = 5381; const s = path + '\n' + q; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return 'c' + h.toString(36); }
// Cards a note declares itself:  "Q:: question :: answer"  or  "question ?? answer"  (one per line; read-only extraction).
export function extractCards(path, text) {
  const out = []; for (const line of String(text).split('\n')) { const m = /^\s*(?:[-*]\s+)?(?:Q::\s*(.+?)\s*::\s*(.+)|(.{3,200}?)\s\?\?\s(.+))$/.exec(line); if (!m) continue; const q = (m[1] || m[3]).trim(), a = (m[2] || m[4]).trim(); if (q && a) out.push({ path, q, a }); }
  return out.slice(0, 50);
}
export function addCards(queue, cards, now = Date.now()) {
  let n = 0; const have = new Set(queue.cards.map(c => c.id));
  for (const c of cards) { const id = cardId(c.path, c.q); if (have.has(id) || queue.cards.length >= MAX_CARDS) continue; queue.cards.push({ id, path: c.path, q: c.q.slice(0, 500), a: c.a.slice(0, 2000), due: now, interval: 0, ease: 2.5, reps: 0, lapses: 0 }); have.add(id); n++; }
  return n;
}
export const dueCards = (queue, now = Date.now()) => queue.cards.filter(c => c.due <= now).sort((a, b) => a.due - b.due);
// grade: 0 again, 1 hard, 2 good, 3 easy. Intervals in days, ease clamped to [1.3, 3].
export function grade(card, g, now = Date.now()) {
  const c = card;
  if (g === 0) { c.lapses++; c.reps = 0; c.interval = 0; c.ease = Math.max(1.3, c.ease - .2); c.due = now + 10 * 60000; }
  else { c.reps++; c.interval = c.reps === 1 ? (g === 3 ? 4 : 1) : c.reps === 2 ? (g === 3 ? 8 : 3) : Math.max(c.interval + 1, Math.round(c.interval * c.ease * (g === 1 ? .8 : g === 3 ? 1.3 : 1))); c.ease = Math.min(3, Math.max(1.3, c.ease + (g === 1 ? -.15 : g === 3 ? .1 : 0))); c.interval = Math.min(c.interval, 3650); c.due = now + c.interval * DAY; }
  return c;
}
export function record(queue, now = Date.now()) { const k = day(now); queue.goals.log[k] = (queue.goals.log[k] || 0) + 1; const keys = Object.keys(queue.goals.log).sort(); for (const old of keys.slice(0, Math.max(0, keys.length - 120))) delete queue.goals.log[old]; }
export const goalStatus = (queue, now = Date.now()) => { const done = queue.goals.log[day(now)] || 0, t = queue.goals.target; return { done, target: t, left: Math.max(0, t - done), met: done >= t, due: dueCards(queue, now).length, label: `${Math.min(done, t)}/${t}` }; };
export const streak = (queue, now = Date.now()) => { let s = 0; for (let i = 0; i < 400; i++) { const k = day(now - i * DAY); if ((queue.goals.log[k] || 0) >= 1) s++; else if (i > 0) break; } return s; };
