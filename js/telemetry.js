// Compact telemetry: tabular counters, pentagon radar and sparklines from logged episodes (reward, rounds, markerMissing, userAccepted).
const clamp = x => Math.max(0, Math.min(1, Number.isFinite(+x) ? +x : 0)), mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
export const AXES = ['Reward', 'Reliable', 'Accepted', 'Depth', 'Steady'], BAR_LABELS = [...AXES, 'Judge', 'Speed'];
export function axes(eps) {
  const e = (eps || []).slice(-30); if (!e.length) return AXES.map(() => 0); const r = e.map(x => clamp(x.reward)), m = mean(r), sd = Math.sqrt(mean(r.map(x => (x - m) ** 2))), acc = e.filter(x => x.userAccepted !== null && x.userAccepted !== undefined);
  return [m, 1 - mean(e.map(x => x.markerMissing ? 1 : 0)), acc.length ? mean(acc.map(x => x.userAccepted ? 1 : 0)) : 0, clamp(mean(e.map(x => +x.rounds || 1)) / 5), clamp(1 - sd * 2)].map(clamp);
}
export function radarSVG(vals, size = 64) {
  const c = size / 2, R = c - 6, pt = (i, f) => { const a = -Math.PI / 2 + i * 2 * Math.PI / 5; return [(c + Math.cos(a) * R * f).toFixed(1), (c + Math.sin(a) * R * f).toFixed(1)]; }, poly = f => [0, 1, 2, 3, 4].map(i => pt(i, f).join(',')).join(' ');
  return `<svg class="radar" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${AXES.map((a, i) => a + ' ' + Math.round(clamp(vals[i]) * 100) + '%').join(', ')}"><polygon class="rg" points="${poly(1)}"/><polygon class="rg" points="${poly(.5)}"/><polygon class="rv" points="${[0, 1, 2, 3, 4].map(i => pt(i, Math.max(.04, clamp(vals[i]))).join(',')).join(' ')}"/></svg>`;
}
export function extras(eps) {                                  // judge score 0-1 and latency from episodes that recorded them
  const e = (eps || []).slice(-30), j = e.filter(x => x.judgeScore != null).map(x => +x.judgeScore), l = e.filter(x => x.latencyMs != null).map(x => +x.latencyMs), jm = j.length ? mean(j) : null, lm = l.length ? mean(l) : null;
  return { judge: jm, latencyMs: lm, speed: lm == null ? null : clamp(1 - lm / 60000) };
}
export const fmtLat = ms => ms == null ? '–' : ms < 1000 ? Math.round(ms) + 'ms' : (ms / 1000).toFixed(1) + 's';
export function barsHTML(vals) { return `<span class="tbars" aria-hidden="true">${vals.map((v, i) => `<i title="${BAR_LABELS[i]} ${Math.round(clamp(v) * 100)}%" style="--s:${clamp(v).toFixed(2)}"></i>`).join('')}</span>`; }
export const pad2 = n => String(Math.max(0, Math.min(99, n | 0))).padStart(2, '0');
// live = { turn, round:'2/3', stage } from the running Arena/agent; eps = logged episodes. spark(values) is injected (motion.sparkSVG) to keep this pure.
export function stripHTML({ eps = [], live = {} } = {}, spark = () => '') {
  const a = axes(eps), x = extras(eps), last = eps[eps.length - 1], rr = (live.round || '').split('/');
  return `<div class="tele" role="group" aria-label="Telemetry"><span class="tc"><small>TURN</small><b class="gm">${pad2(live.turn != null ? live.turn : eps.length)}</b></span><span class="tc"><small>ROUND</small><b class="gm">${rr[0] ? pad2(+rr[0]) : '--'}${rr[1] ? '<em>/' + pad2(+rr[1]) + '</em>' : ''}</b></span>`
    + `<span class="tc"><small>REWARD</small><b class="gm">${last ? (+last.reward).toFixed(2) : '–'}</b></span><span class="tc"><small>JUDGE</small><b class="gm">${x.judge == null ? '–' : x.judge.toFixed(2)}</b></span><span class="tc"><small>LATENCY</small><b class="gm">${fmtLat(x.latencyMs)}</b></span>${radarSVG(a)}${barsHTML([...a, x.judge == null ? 0 : x.judge, x.speed == null ? 0 : x.speed])}<span class="tsp">${spark(eps.slice(-30).map(e => e.reward))}</span>${live.stage ? `<span class="tstage">${String(live.stage).replace(/[<>&]/g, '')}</span>` : ''}</div>`;
}
